import { Database } from '../database/connection';
import { SeedService } from '../database/seed';
import { AuditService } from '../services/audit';
import { PriceData, FeaturesHourly, FeaturesDaily } from '../types';
import { subtractDays, startOfDay, startOfHour } from '../utils/date';
import logger from '../utils/logger';

export class FeaturesService {
  private db: Database;
  private seedService: SeedService;
  private auditService: AuditService;
  
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.auditService = new AuditService();
  }
  
  /**
   * Calculate hourly features
   */
  public async calculateHourlyFeatures(
    symbol?: string,
    fromDate?: Date,
    toDate?: Date
  ): Promise<void> {
    const auditId = await this.auditService.startJob('calculate_features_hourly', symbol);
    
    try {
      const symbols = symbol ? [{ symbol }] : await this.seedService.getSymbols();
      let totalRecords = 0;
      
      for (const sym of symbols) {
        logger.info(`Calculating hourly features for ${sym.symbol}`);
        
        const records = await this.calculateSymbolHourlyFeatures(
          sym.symbol,
          fromDate,
          toDate
        );
        
        totalRecords += records;
        logger.debug(`Calculated ${records} hourly features for ${sym.symbol}`);
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('Hourly features calculation completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Calculate daily features
   */
  public async calculateDailyFeatures(
    symbol?: string,
    fromDate?: Date,
    toDate?: Date
  ): Promise<void> {
    const auditId = await this.auditService.startJob('calculate_features_daily', symbol);
    
    try {
      const symbols = symbol ? [{ symbol }] : await this.seedService.getSymbols();
      let totalRecords = 0;
      
      for (const sym of symbols) {
        logger.info(`Calculating daily features for ${sym.symbol}`);
        
        const records = await this.calculateSymbolDailyFeatures(
          sym.symbol,
          fromDate,
          toDate
        );
        
        totalRecords += records;
        logger.debug(`Calculated ${records} daily features for ${sym.symbol}`);
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('Daily features calculation completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Calculate hourly features for a specific symbol
   */
  private async calculateSymbolHourlyFeatures(
    symbol: string,
    fromDate?: Date,
    toDate?: Date
  ): Promise<number> {
    // Get hourly price data
    const matchCriteria: any = { symbol };
    if (fromDate || toDate) {
      matchCriteria.t = {};
      if (fromDate) matchCriteria.t.$gte = fromDate;
      if (toDate) matchCriteria.t.$lte = toDate;
    }
    
    const priceData = await this.db.prices1h
      .find(matchCriteria)
      .sort({ t: 1 })
      .toArray();
    
    if (priceData.length === 0) {
      return 0;
    }
    
    const features: FeaturesHourly[] = [];
    
    for (let i = 0; i < priceData.length; i++) {
      const current = priceData[i];
      
      // Calculate 1h percentage change
      const pct_1h = i > 0 ? 
        (current.c - priceData[i - 1].c) / priceData[i - 1].c : 0;
      
      // Calculate 24h percentage change
      const pct_24h = i >= 24 ? 
        (current.c - priceData[i - 24].c) / priceData[i - 24].c : 0;
      
      // Calculate 24h volatility (standard deviation of returns)
      const volatility_24h = i >= 24 ? 
        this.calculateVolatility(priceData.slice(i - 24, i + 1)) : 0;
      
      // Calculate 7-day volume ratio
      const volume_ratio_7d = await this.calculateVolumeRatio(
        symbol, 
        current.t, 
        7 * 24 // 7 days in hours
      );
      
      features.push({
        symbol,
        t: current.t,
        pct_1h,
        pct_24h,
        volatility_24h,
        volume_ratio_7d
      });
    }
    
    // Bulk upsert features
    if (features.length > 0) {
      await this.upsertHourlyFeatures(features);
    }
    
    return features.length;
  }
  
  /**
   * Calculate daily features for a specific symbol
   */
  private async calculateSymbolDailyFeatures(
    symbol: string,
    fromDate?: Date,
    toDate?: Date
  ): Promise<number> {
    // Get daily price data
    const matchCriteria: any = { symbol };
    if (fromDate || toDate) {
      matchCriteria.t = {};
      if (fromDate) matchCriteria.t.$gte = fromDate;
      if (toDate) matchCriteria.t.$lte = toDate;
    }
    
    const priceData = await this.db.prices1d
      .find(matchCriteria)
      .sort({ t: 1 })
      .toArray();
    
    if (priceData.length < 30) { // Need at least 30 days for meaningful calculations
      return 0;
    }
    
    const features: FeaturesDaily[] = [];
    
    for (let i = 29; i < priceData.length; i++) { // Start from day 30
      const current = priceData[i];
      
      // Calculate percentage changes
      const pct_1d = i > 0 ? 
        (current.c - priceData[i - 1].c) / priceData[i - 1].c : 0;
      
      const pct_7d = i >= 7 ? 
        (current.c - priceData[i - 7].c) / priceData[i - 7].c : 0;
      
      // Get last 20 days for moving averages and highs/lows
      const last20 = priceData.slice(i - 19, i + 1);
      const last30 = priceData.slice(i - 29, i + 1);
      
      // Calculate moving averages
      const sma20 = this.calculateSMA(last20);
      const ema20 = this.calculateEMA(last20);
      
      // Calculate highest high and lowest low in 20 days
      const hh20 = Math.max(...last20.map(p => p.h));
      const ll20 = Math.min(...last20.map(p => p.l));
      
      // Calculate 30-day volatility
      const volatility_30d = this.calculateVolatility(last30);
      
      // Calculate 7-day volume ratio
      const volume_ratio_7d = await this.calculateVolumeRatio(symbol, current.t, 7);
      
      features.push({
        symbol,
        t: current.t,
        pct_1d,
        pct_7d,
        sma20,
        ema20,
        hh20,
        ll20,
        volatility_30d,
        volume_ratio_7d
      });
    }
    
    // Bulk upsert features
    if (features.length > 0) {
      await this.upsertDailyFeatures(features);
    }
    
    return features.length;
  }
  
  /**
   * Calculate Simple Moving Average
   */
  private calculateSMA(data: PriceData[]): number {
    const sum = data.reduce((acc, item) => acc + item.c, 0);
    return sum / data.length;
  }
  
  /**
   * Calculate Exponential Moving Average
   */
  private calculateEMA(data: PriceData[]): number {
    const multiplier = 2 / (data.length + 1);
    let ema = data[0].c;
    
    for (let i = 1; i < data.length; i++) {
      ema = (data[i].c * multiplier) + (ema * (1 - multiplier));
    }
    
    return ema;
  }
  
  /**
   * Calculate volatility (standard deviation of returns)
   */
  private calculateVolatility(data: PriceData[]): number {
    if (data.length < 2) return 0;
    
    // Calculate returns
    const returns: number[] = [];
    for (let i = 1; i < data.length; i++) {
      returns.push((data[i].c - data[i - 1].c) / data[i - 1].c);
    }
    
    // Calculate standard deviation
    const mean = returns.reduce((sum, ret) => sum + ret, 0) / returns.length;
    const variance = returns.reduce((sum, ret) => sum + Math.pow(ret - mean, 2), 0) / returns.length;
    
    return Math.sqrt(variance);
  }
  
  /**
   * Calculate volume ratio compared to historical average
   */
  private async calculateVolumeRatio(
    symbol: string,
    currentDate: Date,
    lookbackDays: number
  ): Promise<number> {
    try {
      const endDate = subtractDays(currentDate, 1); // Exclude current day
      const startDate = subtractDays(endDate, lookbackDays);
      
      // Get historical volume data
      const historicalData = await this.db.prices1d
        .find({
          symbol,
          t: { $gte: startDate, $lte: endDate }
        })
        .toArray();
      
      if (historicalData.length === 0) {
        return 1.0; // Default ratio
      }
      
      // Get current volume
      const currentData = await this.db.prices1d.findOne({
        symbol,
        t: startOfDay(currentDate)
      });
      
      if (!currentData) {
        return 1.0;
      }
      
      // Calculate average historical volume
      const avgVolume = historicalData.reduce((sum, item) => sum + item.v, 0) / historicalData.length;
      
      // Return ratio
      return avgVolume > 0 ? currentData.v / avgVolume : 1.0;
      
    } catch (error) {
      logger.error('Failed to calculate volume ratio', { error, symbol, currentDate });
      return 1.0;
    }
  }
  
  /**
   * Upsert hourly features
   */
  private async upsertHourlyFeatures(features: FeaturesHourly[]): Promise<void> {
    const operations = features.map(feature => ({
      updateOne: {
        filter: { symbol: feature.symbol, t: feature.t },
        update: { $set: feature },
        upsert: true
      }
    }));
    
    try {
      await this.db.featuresHourly.bulkWrite(operations, { ordered: false });
    } catch (error) {
      if ((error as any).code !== 11000) {
        throw error;
      }
    }
  }
  
  /**
   * Upsert daily features
   */
  private async upsertDailyFeatures(features: FeaturesDaily[]): Promise<void> {
    const operations = features.map(feature => ({
      updateOne: {
        filter: { symbol: feature.symbol, t: feature.t },
        update: { $set: feature },
        upsert: true
      }
    }));
    
    try {
      await this.db.featuresDaily.bulkWrite(operations, { ordered: false });
    } catch (error) {
      if ((error as any).code !== 11000) {
        throw error;
      }
    }
  }
  
  /**
   * Get latest feature timestamps
   */
  public async getLatestFeatureTimestamps(symbol: string): Promise<{
    latestHourly?: Date;
    latestDaily?: Date;
  }> {
    const [latestHourly, latestDaily] = await Promise.all([
      this.getLatestTimestamp(this.db.featuresHourly, symbol),
      this.getLatestTimestamp(this.db.featuresDaily, symbol)
    ]);
    
    return { latestHourly, latestDaily };
  }
  
  private async getLatestTimestamp(collection: any, symbol: string): Promise<Date | undefined> {
    const result = await collection
      .findOne(
        { symbol },
        { sort: { t: -1 } }
      );
    
    return result?.t;
  }
  
  /**
   * Calculate features incrementally since last update
   */
  public async incrementalFeaturesCalculation(): Promise<void> {
    const symbols = await this.seedService.getSymbols();
    
    for (const symbol of symbols) {
      try {
        const timestamps = await this.getLatestFeatureTimestamps(symbol.symbol);
        
        // Calculate hourly features since last update
        if (timestamps.latestHourly) {
          const fromDate = startOfHour(timestamps.latestHourly);
          await this.calculateHourlyFeatures(symbol.symbol, fromDate);
        } else {
          // Calculate all available hourly features
          await this.calculateHourlyFeatures(symbol.symbol);
        }
        
        // Calculate daily features since last update
        if (timestamps.latestDaily) {
          const fromDate = startOfDay(timestamps.latestDaily);
          await this.calculateDailyFeatures(symbol.symbol, fromDate);
        } else {
          // Calculate all available daily features
          await this.calculateDailyFeatures(symbol.symbol);
        }
        
      } catch (error) {
        logger.error(`Failed incremental features calculation for ${symbol.symbol}`, { error });
      }
    }
  }
}
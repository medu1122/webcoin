import { Database } from '../database/connection';
import { SeedService } from '../database/seed';
import { AuditService } from '../services/audit';
import { MarketInsights, FeaturesHourly, FeaturesDaily, TimeFrame } from '../types';
import { nowUTC, startOfHour, startOfDay } from '../utils/date';
import logger from '../utils/logger';

export class MarketInsightsService {
  private db: Database;
  private seedService: SeedService;
  private auditService: AuditService;
  
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.auditService = new AuditService();
  }
  
  /**
   * Generate market insights for hourly timeframe
   */
  public async generateHourlyInsights(timestamp?: Date): Promise<void> {
    const auditId = await this.auditService.startJob('generate_insights_1h');
    
    try {
      const targetTime = timestamp || startOfHour(nowUTC());
      
      logger.info('Generating hourly market insights', { timestamp: targetTime });
      
      const insights = await this.generateInsights('1h', targetTime);
      
      if (insights) {
        await this.upsertInsights(insights);
        logger.info('Hourly market insights generated', { timestamp: targetTime });
      }
      
      await this.auditService.completeJob(auditId, 1);
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Generate market insights for daily timeframe
   */
  public async generateDailyInsights(timestamp?: Date): Promise<void> {
    const auditId = await this.auditService.startJob('generate_insights_1d');
    
    try {
      const targetTime = timestamp || startOfDay(nowUTC());
      
      logger.info('Generating daily market insights', { timestamp: targetTime });
      
      const insights = await this.generateInsights('1d', targetTime);
      
      if (insights) {
        await this.upsertInsights(insights);
        logger.info('Daily market insights generated', { timestamp: targetTime });
      }
      
      await this.auditService.completeJob(auditId, 1);
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Generate insights for a specific timeframe
   */
  private async generateInsights(
    frame: TimeFrame,
    timestamp: Date
  ): Promise<MarketInsights | null> {
    try {
      const symbols = await this.seedService.getSymbols();
      const symbolList = symbols.map(s => s.symbol);
      
      // Get features data
      const features = frame === '1h' 
        ? await this.getHourlyFeatures(symbolList, timestamp)
        : await this.getDailyFeatures(symbolList, timestamp);
      
      if (features.length === 0) {
        logger.warn('No features data available for insights generation', { frame, timestamp });
        return null;
      }
      
      // Detect breakouts
      const breakouts = this.detectBreakouts(features, frame);
      
      // Detect volume spikes
      const volumeSpikes = this.detectVolumeSpikes(features);
      
      // Create summary
      const summary = this.createSummary(features, frame);
      
      return {
        frame,
        t: timestamp,
        breakouts,
        volume_spike: volumeSpikes,
        summary
      };
      
    } catch (error) {
      logger.error('Failed to generate insights', { error, frame, timestamp });
      throw error;
    }
  }
  
  /**
   * Get hourly features for symbols at specific timestamp
   */
  private async getHourlyFeatures(
    symbols: string[],
    timestamp: Date
  ): Promise<FeaturesHourly[]> {
    return await this.db.featuresHourly
      .find({
        symbol: { $in: symbols },
        t: timestamp
      })
      .toArray();
  }
  
  /**
   * Get daily features for symbols at specific timestamp
   */
  private async getDailyFeatures(
    symbols: string[],
    timestamp: Date
  ): Promise<FeaturesDaily[]> {
    return await this.db.featuresDaily
      .find({
        symbol: { $in: symbols },
        t: timestamp
      })
      .toArray();
  }
  
  /**
   * Detect breakouts (price above HH20 or below LL20)
   */
  private detectBreakouts(
    features: (FeaturesHourly | FeaturesDaily)[],
    frame: TimeFrame
  ): { up: string[]; down: string[] } {
    const upBreakouts: string[] = [];
    const downBreakouts: string[] = [];
    
    if (frame === '1d') {
      // For daily, we need price data to compare with HH20/LL20
      for (const feature of features as FeaturesDaily[]) {
        // Get current price data
        this.db.prices1d
          .findOne({
            symbol: feature.symbol,
            t: feature.t
          })
          .then(priceData => {
            if (priceData) {
              // Upward breakout: high price > HH20
              if (priceData.h > feature.hh20) {
                upBreakouts.push(feature.symbol);
              }
              // Downward breakout: low price < LL20
              else if (priceData.l < feature.ll20) {
                downBreakouts.push(feature.symbol);
              }
            }
          });
      }
    } else {
      // For hourly, use percentage changes for breakout detection
      for (const feature of features as FeaturesHourly[]) {
        // Consider significant percentage moves as breakouts
        if (feature.pct_24h > 0.1) { // +10% in 24h
          upBreakouts.push(feature.symbol);
        } else if (feature.pct_24h < -0.1) { // -10% in 24h
          downBreakouts.push(feature.symbol);
        }
      }
    }
    
    return { up: upBreakouts, down: downBreakouts };
  }
  
  /**
   * Detect volume spikes (volume ratio > 2.0)
   */
  private detectVolumeSpikes(
    features: (FeaturesHourly | FeaturesDaily)[]
  ): string[] {
    return features
      .filter(feature => feature.volume_ratio_7d > 2.0)
      .map(feature => feature.symbol);
  }
  
  /**
   * Create summary of percentage changes
   */
  private createSummary(
    features: (FeaturesHourly | FeaturesDaily)[],
    frame: TimeFrame
  ): Array<{
    symbol: string;
    pct_1d?: number;
    pct_7d?: number;
    pct_1h?: number;
    pct_24h?: number;
  }> {
    return features.map(feature => {
      const base = { symbol: feature.symbol };
      
      if (frame === '1h') {
        const hourlyFeature = feature as FeaturesHourly;
        return {
          ...base,
          pct_1h: hourlyFeature.pct_1h,
          pct_24h: hourlyFeature.pct_24h
        };
      } else {
        const dailyFeature = feature as FeaturesDaily;
        return {
          ...base,
          pct_1d: dailyFeature.pct_1d,
          pct_7d: dailyFeature.pct_7d
        };
      }
    });
  }
  
  /**
   * Upsert market insights
   */
  private async upsertInsights(insights: MarketInsights): Promise<void> {
    try {
      await this.db.marketInsights.updateOne(
        { frame: insights.frame, t: insights.t },
        { $set: insights },
        { upsert: true }
      );
      
      logger.debug('Market insights upserted', { 
        frame: insights.frame, 
        timestamp: insights.t,
        breakoutsUp: insights.breakouts.up.length,
        breakoutsDown: insights.breakouts.down.length,
        volumeSpikes: insights.volume_spike.length
      });
      
    } catch (error) {
      logger.error('Failed to upsert market insights', { error, insights });
      throw error;
    }
  }
  
  /**
   * Get latest market insights
   */
  public async getLatestInsights(frame: TimeFrame): Promise<MarketInsights | null> {
    try {
      return await this.db.marketInsights
        .findOne(
          { frame },
          { sort: { t: -1 } }
        );
    } catch (error) {
      logger.error('Failed to get latest insights', { error, frame });
      throw error;
    }
  }
  
  /**
   * Get market insights for a date range
   */
  public async getInsightsRange(
    frame: TimeFrame,
    fromDate: Date,
    toDate: Date
  ): Promise<MarketInsights[]> {
    try {
      return await this.db.marketInsights
        .find({
          frame,
          t: { $gte: fromDate, $lte: toDate }
        })
        .sort({ t: 1 })
        .toArray();
    } catch (error) {
      logger.error('Failed to get insights range', { error, frame, fromDate, toDate });
      throw error;
    }
  }
  
  /**
   * Generate historical insights for missing data
   */
  public async backfillInsights(frame: TimeFrame, fromDate: Date, toDate: Date): Promise<void> {
    const auditId = await this.auditService.startJob(`backfill_insights_${frame}`);
    
    try {
      logger.info('Backfilling market insights', { frame, fromDate, toDate });
      
      const timeIncrement = frame === '1h' ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000; // 1 hour or 1 day in ms
      let current = new Date(fromDate);
      let totalRecords = 0;
      
      while (current <= toDate) {
        const timestamp = frame === '1h' ? startOfHour(current) : startOfDay(current);
        
        // Check if insights already exist
        const existing = await this.db.marketInsights.findOne({
          frame,
          t: timestamp
        });
        
        if (!existing) {
          const insights = await this.generateInsights(frame, timestamp);
          if (insights) {
            await this.upsertInsights(insights);
            totalRecords++;
          }
        }
        
        current = new Date(current.getTime() + timeIncrement);
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('Market insights backfill completed', { frame, totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Get market summary statistics
   */
  public async getMarketSummary(frame: TimeFrame, limit: number = 10): Promise<any> {
    try {
      const pipeline = [
        { $match: { frame } },
        { $sort: { t: -1 } },
        { $limit: limit },
        {
          $group: {
            _id: null,
            totalBreakoutsUp: { $sum: { $size: '$breakouts.up' } },
            totalBreakoutsDown: { $sum: { $size: '$breakouts.down' } },
            totalVolumeSpikes: { $sum: { $size: '$volume_spike' } },
            avgBreakoutsUp: { $avg: { $size: '$breakouts.up' } },
            avgBreakoutsDown: { $avg: { $size: '$breakouts.down' } },
            avgVolumeSpikes: { $avg: { $size: '$volume_spike' } },
            count: { $sum: 1 }
          }
        }
      ];
      
      const result = await this.db.marketInsights.aggregate(pipeline).toArray();
      return result[0] || null;
      
    } catch (error) {
      logger.error('Failed to get market summary', { error, frame });
      throw error;
    }
  }
}
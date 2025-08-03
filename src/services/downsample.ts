import { Database } from '../database/connection';
import { SeedService } from '../database/seed';
import { AuditService } from '../services/audit';
import { PriceData } from '../types';
import { startOfHour, startOfDay, addHours, addDays } from '../utils/date';
import logger from '../utils/logger';

export class DownsampleService {
  private db: Database;
  private seedService: SeedService;
  private auditService: AuditService;
  
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.auditService = new AuditService();
  }
  
  /**
   * Downsample 1m data to 1h
   */
  public async downsample1mTo1h(
    symbol?: string,
    fromDate?: Date,
    toDate?: Date
  ): Promise<void> {
    const auditId = await this.auditService.startJob('downsample_1m_to_1h', symbol);
    
    try {
      const symbols = symbol ? [{ symbol }] : await this.seedService.getSymbols();
      let totalRecords = 0;
      
      for (const sym of symbols) {
        logger.info(`Downsampling 1m to 1h for ${sym.symbol}`);
        
        const records = await this.downsampleSymbol(
          sym.symbol,
          '1m',
          '1h',
          fromDate,
          toDate
        );
        
        totalRecords += records;
        logger.debug(`Downsampled ${records} 1h records for ${sym.symbol}`);
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('1m to 1h downsampling completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Downsample 1h data to 1d
   */
  public async downsample1hTo1d(
    symbol?: string,
    fromDate?: Date,
    toDate?: Date
  ): Promise<void> {
    const auditId = await this.auditService.startJob('downsample_1h_to_1d', symbol);
    
    try {
      const symbols = symbol ? [{ symbol }] : await this.seedService.getSymbols();
      let totalRecords = 0;
      
      for (const sym of symbols) {
        logger.info(`Downsampling 1h to 1d for ${sym.symbol}`);
        
        const records = await this.downsampleSymbol(
          sym.symbol,
          '1h',
          '1d',
          fromDate,
          toDate
        );
        
        totalRecords += records;
        logger.debug(`Downsampled ${records} 1d records for ${sym.symbol}`);
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('1h to 1d downsampling completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Downsample data for a specific symbol
   */
  private async downsampleSymbol(
    symbol: string,
    fromInterval: '1m' | '1h',
    toInterval: '1h' | '1d',
    fromDate?: Date,
    toDate?: Date
  ): Promise<number> {
    const sourceCollection = fromInterval === '1m' ? this.db.prices1m : this.db.prices1h;
    const targetCollection = toInterval === '1h' ? this.db.prices1h : this.db.prices1d;
    
    // Build match criteria
    const matchCriteria: any = { symbol };
    
    if (fromDate || toDate) {
      matchCriteria.t = {};
      if (fromDate) matchCriteria.t.$gte = fromDate;
      if (toDate) matchCriteria.t.$lte = toDate;
    }
    
    // Create aggregation pipeline
    const groupBy = toInterval === '1h' ? 
      this.createHourlyGrouping() : 
      this.createDailyGrouping();
    
    const pipeline = [
      { $match: matchCriteria },
      { $sort: { t: 1 } },
      {
        $group: {
          _id: groupBy,
          symbol: { $first: '$symbol' },
          t: { $first: groupBy },
          o: { $first: '$o' },
          h: { $max: '$h' },
          l: { $min: '$l' },
          c: { $last: '$c' },
          v: { $sum: '$v' },
          count: { $sum: 1 }
        }
      },
      { $sort: { t: 1 } }
    ];
    
    const results = await sourceCollection.aggregate(pipeline).toArray();
    
    if (results.length === 0) {
      return 0;
    }
    
    // Prepare bulk operations
    const operations = results.map((result: any) => ({
      updateOne: {
        filter: { symbol: result.symbol, t: result.t },
        update: {
          $set: {
            symbol: result.symbol,
            t: result.t,
            o: result.o,
            h: result.h,
            l: result.l,
            c: result.c,
            v: result.v
          }
        },
        upsert: true
      }
    }));
    
    try {
      await targetCollection.bulkWrite(operations, { ordered: false });
      return results.length;
      
    } catch (error) {
      // Ignore duplicate key errors
      if ((error as any).code !== 11000) {
        throw error;
      }
      return results.length;
    }
  }
  
  /**
   * Create hourly grouping expression
   */
  private createHourlyGrouping(): any {
    return {
      $dateFromParts: {
        year: { $year: '$t' },
        month: { $month: '$t' },
        day: { $dayOfMonth: '$t' },
        hour: { $hour: '$t' }
      }
    };
  }
  
  /**
   * Create daily grouping expression
   */
  private createDailyGrouping(): any {
    return {
      $dateFromParts: {
        year: { $year: '$t' },
        month: { $month: '$t' },
        day: { $dayOfMonth: '$t' }
      }
    };
  }
  
  /**
   * Get latest timestamps for downsampling
   */
  public async getLatestTimestamps(symbol: string): Promise<{
    latest1m?: Date;
    latest1h?: Date;
    latest1d?: Date;
  }> {
    const [latest1m, latest1h, latest1d] = await Promise.all([
      this.getLatestTimestamp(this.db.prices1m, symbol),
      this.getLatestTimestamp(this.db.prices1h, symbol),
      this.getLatestTimestamp(this.db.prices1d, symbol)
    ]);
    
    return { latest1m, latest1h, latest1d };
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
   * Incremental downsample since last update
   */
  public async incrementalDownsample(): Promise<void> {
    const symbols = await this.seedService.getSymbols();
    
    for (const symbol of symbols) {
      try {
        const timestamps = await this.getLatestTimestamps(symbol.symbol);
        
        // Downsample 1m to 1h since latest 1h
        if (timestamps.latest1m && timestamps.latest1h) {
          const fromDate = startOfHour(timestamps.latest1h);
          await this.downsample1mTo1h(symbol.symbol, fromDate);
        }
        
        // Downsample 1h to 1d since latest 1d
        if (timestamps.latest1h && timestamps.latest1d) {
          const fromDate = startOfDay(timestamps.latest1d);
          await this.downsample1hTo1d(symbol.symbol, fromDate);
        }
        
      } catch (error) {
        logger.error(`Failed incremental downsample for ${symbol.symbol}`, { error });
      }
    }
  }
  
  /**
   * Validate downsampled data against source
   */
  public async validateDownsample(
    symbol: string,
    date: Date,
    fromInterval: '1m' | '1h',
    toInterval: '1h' | '1d'
  ): Promise<boolean> {
    try {
      const sourceCollection = fromInterval === '1m' ? this.db.prices1m : this.db.prices1h;
      const targetCollection = toInterval === '1h' ? this.db.prices1h : this.db.prices1d;
      
      const startTime = toInterval === '1h' ? startOfHour(date) : startOfDay(date);
      const endTime = toInterval === '1h' ? addHours(startTime, 1) : addDays(startTime, 1);
      
      // Get source records
      const sourceRecords = await sourceCollection
        .find({
          symbol,
          t: { $gte: startTime, $lt: endTime }
        })
        .sort({ t: 1 })
        .toArray();
      
      if (sourceRecords.length === 0) {
        return true; // No source data to validate
      }
      
      // Get target record
      const targetRecord = await targetCollection.findOne({
        symbol,
        t: startTime
      });
      
      if (!targetRecord) {
        logger.warn('Missing downsampled record', { symbol, startTime, toInterval });
        return false;
      }
      
      // Validate OHLCV
      const expectedHigh = Math.max(...sourceRecords.map(r => r.h));
      const expectedLow = Math.min(...sourceRecords.map(r => r.l));
      const expectedVolume = sourceRecords.reduce((sum, r) => sum + r.v, 0);
      const expectedOpen = sourceRecords[0].o;
      const expectedClose = sourceRecords[sourceRecords.length - 1].c;
      
      const tolerance = 0.0001; // Small tolerance for floating point comparison
      
      const isValid = 
        Math.abs(targetRecord.o - expectedOpen) < tolerance &&
        Math.abs(targetRecord.h - expectedHigh) < tolerance &&
        Math.abs(targetRecord.l - expectedLow) < tolerance &&
        Math.abs(targetRecord.c - expectedClose) < tolerance &&
        Math.abs(targetRecord.v - expectedVolume) < tolerance;
      
      if (!isValid) {
        logger.warn('Downsampled data validation failed', {
          symbol,
          startTime,
          expected: { o: expectedOpen, h: expectedHigh, l: expectedLow, c: expectedClose, v: expectedVolume },
          actual: { o: targetRecord.o, h: targetRecord.h, l: targetRecord.l, c: targetRecord.c, v: targetRecord.v }
        });
      }
      
      return isValid;
      
    } catch (error) {
      logger.error('Failed to validate downsample', { error, symbol, date });
      return false;
    }
  }
}
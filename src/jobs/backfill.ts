import { Database } from '../database/connection';
import { SeedService } from '../database/seed';
import { BinanceService } from '../services/binance';
import { CoinGeckoService } from '../services/coingecko';
import { AuditService } from '../services/audit';
import { PriceData, Interval } from '../types';
import { 
  subtractYears, 
  subtractMonths, 
  subtractDays, 
  createDateRanges, 
  nowUTC 
} from '../utils/date';
import { config } from '../config';
import logger from '../utils/logger';

export class BackfillService {
  private db: Database;
  private seedService: SeedService;
  private binanceService: BinanceService;
  private coingeckoService: CoinGeckoService;
  private auditService: AuditService;
  
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.binanceService = new BinanceService();
    this.coingeckoService = new CoinGeckoService();
    this.auditService = new AuditService();
  }
  
  /**
   * Backfill daily prices using Binance (more reliable than CoinGecko)
   */
  public async backfillDaily(): Promise<void> {
    const auditId = await this.auditService.startJob('backfill_prices_1d');
    
    try {
      const symbols = await this.seedService.getSymbols();
      const endDate = nowUTC();
      const startDate = subtractYears(endDate, config.backfill1dYears);
      
      logger.info('Starting daily backfill using Binance', { 
        startDate, 
        endDate, 
        years: config.backfill1dYears,
        symbols: symbols.length 
      });
      
      let totalRecords = 0;
      
      for (const symbol of symbols) {
        logger.info(`Backfilling daily data for ${symbol.symbol}`);
        
        try {
          const data = await this.binanceService.getKlinesRange(
            symbol.binance_symbol,
            '1d',
            startDate,
            endDate
          );
          
          if (data.length > 0) {
            await this.upsertPriceData(data, '1d');
            totalRecords += data.length;
            
            logger.debug(`Upserted ${data.length} daily records for ${symbol.symbol}`, {
              from: startDate,
              to: endDate
            });
          }
          
          // Small delay to respect rate limits
          await new Promise(resolve => setTimeout(resolve, 2000));
          
        } catch (error) {
          logger.error(`Failed to backfill daily data for ${symbol.symbol}`, {
            error,
            from: startDate,
            to: endDate
          });
          
          await this.auditService.logDataGap(
            symbol.symbol,
            '1d',
            startDate,
            endDate,
            `Backfill error: ${error}`
          );
        }
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('Daily backfill completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Backfill hourly prices using Binance (more reliable than CoinGecko)
   */
  public async backfillHourly(): Promise<void> {
    const auditId = await this.auditService.startJob('backfill_prices_1h');
    
    try {
      const symbols = await this.seedService.getSymbols();
      const endDate = nowUTC();
      const startDate = subtractMonths(endDate, config.backfill1hMonths);
      
      logger.info('Starting hourly backfill using Binance', { 
        startDate, 
        endDate, 
        months: config.backfill1hMonths,
        symbols: symbols.length 
      });
      
      let totalRecords = 0;
      
      for (const symbol of symbols) {
        logger.info(`Backfilling hourly data for ${symbol.symbol}`);
        
        try {
          const data = await this.binanceService.getKlinesRange(
            symbol.binance_symbol,
            '1h',
            startDate,
            endDate
          );
          
          if (data.length > 0) {
            await this.upsertPriceData(data, '1h');
            totalRecords += data.length;
            
            logger.debug(`Upserted ${data.length} hourly records for ${symbol.symbol}`, {
              from: startDate,
              to: endDate
            });
          }
          
          // Small delay to respect rate limits
          await new Promise(resolve => setTimeout(resolve, 2000));
          
        } catch (error) {
          logger.error(`Failed to backfill hourly data for ${symbol.symbol}`, {
            error,
            from: startDate,
            to: endDate
          });
          
          await this.auditService.logDataGap(
            symbol.symbol,
            '1h',
            startDate,
            endDate,
            `Backfill error: ${error}`
          );
        }
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('Hourly backfill completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Backfill 1-minute prices using Binance (60-90 days)
   */
  public async backfillMinute(): Promise<void> {
    const auditId = await this.auditService.startJob('backfill_prices_1m');
    
    try {
      const symbols = await this.seedService.getSymbols();
      const endDate = nowUTC();
      const startDate = subtractDays(endDate, config.backfill1mDays);
      
      logger.info('Starting 1-minute backfill', { 
        startDate, 
        endDate, 
        days: config.backfill1mDays,
        symbols: symbols.length 
      });
      
      let totalRecords = 0;
      
      for (const symbol of symbols) {
        logger.info(`Backfilling 1-minute data for ${symbol.symbol}`);
        
        try {
          const data = await this.binanceService.getKlinesRange(
            symbol.binance_symbol,
            '1m',
            startDate,
            endDate
          );
          
          if (data.length > 0) {
            await this.upsertPriceData(data, '1m');
            totalRecords += data.length;
            
            logger.info(`Upserted ${data.length} 1-minute records for ${symbol.symbol}`);
          }
          
        } catch (error) {
          logger.error(`Failed to backfill 1-minute data for ${symbol.symbol}`, { error });
          
          await this.auditService.logDataGap(
            symbol.symbol,
            '1m',
            startDate,
            endDate,
            `Backfill error: ${error}`
          );
        }
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.info('1-minute backfill completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      throw error;
    }
  }
  
  /**
   * Upsert price data to the appropriate collection
   */
  private async upsertPriceData(
    data: PriceData[], 
    interval: Interval
  ): Promise<void> {
    if (data.length === 0) return;
    
    const collection = interval === '1m' ? this.db.prices1m :
                      interval === '1h' ? this.db.prices1h :
                      this.db.prices1d;
    
    const operations = data.map(item => ({
      updateOne: {
        filter: { symbol: item.symbol, t: item.t },
        update: { $set: item },
        upsert: true
      }
    }));
    
    try {
      await collection.bulkWrite(operations, { ordered: false });
    } catch (error) {
      // Ignore duplicate key errors (11000)
      if ((error as any).code !== 11000) {
        throw error;
      }
    }
  }
  
  /**
   * Run all backfill jobs
   */
  public async backfillAll(): Promise<void> {
    logger.info('Starting complete backfill process');
    
    try {
      // Ensure symbols are seeded
      await this.seedService.seedSymbols();
      
      // Run backfill jobs in sequence
      await this.backfillDaily();
      await this.backfillHourly();
      await this.backfillMinute();
      
      logger.info('Complete backfill process finished');
      
    } catch (error) {
      logger.error('Backfill process failed', { error });
      throw error;
    }
  }
  
  /**
   * Get backfill progress
   */
  public async getBackfillProgress(): Promise<any> {
    try {
      const symbols = await this.seedService.getSymbols();
      const progress: any = {};
      
      for (const symbol of symbols) {
        const daily = await this.db.prices1d.countDocuments({ symbol: symbol.symbol });
        const hourly = await this.db.prices1h.countDocuments({ symbol: symbol.symbol });
        const minute = await this.db.prices1m.countDocuments({ symbol: symbol.symbol });
        
        // Get date ranges
        const dailyRange = await this.getDateRange(symbol.symbol, '1d');
        const hourlyRange = await this.getDateRange(symbol.symbol, '1h');
        const minuteRange = await this.getDateRange(symbol.symbol, '1m');
        
        progress[symbol.symbol] = {
          daily: { count: daily, ...dailyRange },
          hourly: { count: hourly, ...hourlyRange },
          minute: { count: minute, ...minuteRange }
        };
      }
      
      return progress;
      
    } catch (error) {
      logger.error('Failed to get backfill progress', { error });
      throw error;
    }
  }
  
  private async getDateRange(symbol: string, interval: Interval): Promise<any> {
    const collection = interval === '1m' ? this.db.prices1m :
                      interval === '1h' ? this.db.prices1h :
                      this.db.prices1d;
    
    const pipeline = [
      { $match: { symbol } },
      {
        $group: {
          _id: null,
          earliest: { $min: '$t' },
          latest: { $max: '$t' }
        }
      }
    ];
    
    const result = await collection.aggregate(pipeline).toArray();
    
    if (result.length === 0) {
      return { earliest: null, latest: null };
    }
    
    return {
      earliest: result[0].earliest,
      latest: result[0].latest
    };
  }
}
import cron from 'node-cron';
import { Database } from '../database/connection';
import { SeedService } from '../database/seed';
import { BinanceService } from '../services/binance';
import { DownsampleService } from '../services/downsample';
import { FeaturesService } from '../services/features';
import { MarketInsightsService } from '../services/insights';
import { AuditService } from '../services/audit';
import { nowUTC, subtractMinutes, startOfHour, startOfDay } from '../utils/date';
import logger from '../utils/logger';

export class SchedulerService {
  private db: Database;
  private seedService: SeedService;
  private binanceService: BinanceService;
  private downsampleService: DownsampleService;
  private featuresService: FeaturesService;
  private insightsService: MarketInsightsService;
  private auditService: AuditService;
  
  private jobs: Map<string, cron.ScheduledTask> = new Map();
  private isRunning = false;
  
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.binanceService = new BinanceService();
    this.downsampleService = new DownsampleService();
    this.featuresService = new FeaturesService();
    this.insightsService = new MarketInsightsService();
    this.auditService = new AuditService();
  }
  
  /**
   * Start all scheduled jobs
   */
  public async start(): Promise<void> {
    if (this.isRunning) {
      logger.warn('Scheduler is already running');
      return;
    }
    
    logger.info('Starting scheduler service...');
    
    // 1-minute job: Update latest 1m prices from Binance
    this.scheduleMinuteJob();
    
    // 1-hour job: Downsample 1m→1h, calculate hourly features, generate hourly insights
    this.scheduleHourlyJob();
    
    // Daily job: Downsample 1h→1d, calculate daily features, generate daily insights
    this.scheduleDailyJob();
    
    // Monitoring job: Check for failures and data gaps
    this.scheduleMonitoringJob();
    
    this.isRunning = true;
    logger.info('Scheduler service started successfully');
  }
  
  /**
   * Stop all scheduled jobs
   */
  public async stop(): Promise<void> {
    if (!this.isRunning) {
      logger.warn('Scheduler is not running');
      return;
    }
    
    logger.info('Stopping scheduler service...');
    
    for (const [jobName, task] of this.jobs) {
      task.stop();
      logger.info(`Stopped job: ${jobName}`);
    }
    
    this.jobs.clear();
    this.isRunning = false;
    
    logger.info('Scheduler service stopped');
  }
  
  /**
   * Schedule 1-minute job for real-time price updates
   */
  private scheduleMinuteJob(): void {
    const task = cron.schedule('* * * * *', async () => {
      await this.runMinuteJob();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });
    
    this.jobs.set('minute-update', task);
    task.start();
    
    logger.info('Scheduled 1-minute job for price updates');
  }
  
  /**
   * Schedule hourly job
   */
  private scheduleHourlyJob(): void {
    // Run at 2 minutes past each hour
    const task = cron.schedule('2 * * * *', async () => {
      await this.runHourlyJob();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });
    
    this.jobs.set('hourly-processing', task);
    task.start();
    
    logger.info('Scheduled hourly job for processing');
  }
  
  /**
   * Schedule daily job
   */
  private scheduleDailyJob(): void {
    // Run at 00:05 UTC every day
    const task = cron.schedule('5 0 * * *', async () => {
      await this.runDailyJob();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });
    
    this.jobs.set('daily-processing', task);
    task.start();
    
    logger.info('Scheduled daily job for processing');
  }
  
  /**
   * Schedule monitoring job
   */
  private scheduleMonitoringJob(): void {
    // Run every 15 minutes
    const task = cron.schedule('*/15 * * * *', async () => {
      await this.runMonitoringJob();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });
    
    this.jobs.set('monitoring', task);
    task.start();
    
    logger.info('Scheduled monitoring job');
  }
  
  /**
   * Execute 1-minute job: Update latest prices
   */
  private async runMinuteJob(): Promise<void> {
    const auditId = await this.auditService.startJob('minute_price_update');
    
    try {
      logger.debug('Running 1-minute price update job');
      
      const symbols = await this.seedService.getSymbols();
      let totalRecords = 0;
      
      for (const symbol of symbols) {
        try {
          // Get latest timestamp for this symbol
          const latestRecord = await this.db.prices1m
            .findOne(
              { symbol: symbol.symbol },
              { sort: { t: -1 } }
            );
          
          // Get data since last record (or last 2 minutes as fallback)
          const since = latestRecord?.t || subtractMinutes(nowUTC(), 2);
          
          const newData = await this.binanceService.getLatestKlines(
            symbol.binance_symbol,
            '1m',
            since,
            100 // Limited to avoid rate limits
          );
          
          if (newData.length > 0) {
            // Upsert new data
            const operations = newData.map(item => ({
              updateOne: {
                filter: { symbol: item.symbol, t: item.t },
                update: { $set: item },
                upsert: true
              }
            }));
            
            await this.db.prices1m.bulkWrite(operations, { ordered: false });
            totalRecords += newData.length;
            
            logger.debug(`Updated ${newData.length} 1m records for ${symbol.symbol}`);
          }
          
        } catch (error) {
          logger.error(`Failed to update 1m prices for ${symbol.symbol}`, { error });
          
          // Log data gap
          await this.auditService.logDataGap(
            symbol.symbol,
            '1m',
            subtractMinutes(nowUTC(), 2),
            nowUTC(),
            `Minute update error: ${error}`
          );
        }
      }
      
      await this.auditService.completeJob(auditId, totalRecords);
      logger.debug('1-minute price update job completed', { totalRecords });
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      logger.error('1-minute price update job failed', { error });
    }
  }
  
  /**
   * Execute hourly job: Downsample, calculate features, generate insights
   */
  private async runHourlyJob(): Promise<void> {
    const auditId = await this.auditService.startJob('hourly_processing');
    
    try {
      logger.info('Running hourly processing job');
      
      const currentHour = startOfHour(nowUTC());
      
      // 1. Downsample 1m to 1h
      await this.downsampleService.incrementalDownsample();
      
      // 2. Calculate hourly features
      await this.featuresService.incrementalFeaturesCalculation();
      
      // 3. Generate hourly insights
      await this.insightsService.generateHourlyInsights(currentHour);
      
      await this.auditService.completeJob(auditId);
      logger.info('Hourly processing job completed');
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      logger.error('Hourly processing job failed', { error });
    }
  }
  
  /**
   * Execute daily job: Downsample, calculate features, generate insights
   */
  private async runDailyJob(): Promise<void> {
    const auditId = await this.auditService.startJob('daily_processing');
    
    try {
      logger.info('Running daily processing job');
      
      const currentDay = startOfDay(nowUTC());
      
      // 1. Downsample 1h to 1d
      await this.downsampleService.incrementalDownsample();
      
      // 2. Calculate daily features
      await this.featuresService.incrementalFeaturesCalculation();
      
      // 3. Generate daily insights
      await this.insightsService.generateDailyInsights(currentDay);
      
      await this.auditService.completeJob(auditId);
      logger.info('Daily processing job completed');
      
    } catch (error) {
      await this.auditService.failJob(auditId, error as Error);
      logger.error('Daily processing job failed', { error });
    }
  }
  
  /**
   * Execute monitoring job: Check for failures and data gaps
   */
  private async runMonitoringJob(): Promise<void> {
    try {
      logger.debug('Running monitoring job');
      
      // Check for recent job failures
      const recentFailures = await this.auditService.getRecentFailures(undefined, 1);
      
      if (recentFailures.length > 0) {
        logger.warn('Recent job failures detected', { 
          count: recentFailures.length,
          failures: recentFailures.map(f => ({ job: f.job, error: f.error, time: f.runAt }))
        });
      }
      
      // Check for unresolved data gaps
      const unresolvedGaps = await this.auditService.getUnresolvedGaps();
      
      if (unresolvedGaps.length > 0) {
        logger.warn('Unresolved data gaps detected', { 
          count: unresolvedGaps.length,
          gaps: unresolvedGaps.map(g => ({ 
            symbol: g.symbol, 
            interval: g.interval, 
            from: g.from, 
            to: g.to,
            reason: g.reason 
          }))
        });
        
        // Attempt to resolve old gaps (simple retry mechanism)
        for (const gap of unresolvedGaps.slice(0, 5)) { // Limit to 5 gaps per run
          await this.attemptGapResolution(gap);
        }
      }
      
      logger.debug('Monitoring job completed');
      
    } catch (error) {
      logger.error('Monitoring job failed', { error });
    }
  }
  
  /**
   * Attempt to resolve a data gap
   */
  private async attemptGapResolution(gap: any): Promise<void> {
    try {
      logger.info('Attempting to resolve data gap', { 
        symbol: gap.symbol, 
        interval: gap.interval, 
        from: gap.from, 
        to: gap.to 
      });
      
      if (gap.interval === '1m') {
        // Try to fetch from Binance
        const symbol = await this.seedService.getSymbol(gap.symbol);
        if (symbol) {
          const data = await this.binanceService.getKlinesRange(
            symbol.binance_symbol,
            '1m',
            gap.from,
            gap.to
          );
          
          if (data.length > 0) {
            // Upsert the data
            const operations = data.map(item => ({
              updateOne: {
                filter: { symbol: item.symbol, t: item.t },
                update: { $set: item },
                upsert: true
              }
            }));
            
            await this.db.prices1m.bulkWrite(operations, { ordered: false });
            
            // Mark gap as resolved
            await this.auditService.resolveDataGap(
              gap.symbol,
              gap.interval,
              gap.from,
              gap.to
            );
            
            logger.info('Data gap resolved', { 
              symbol: gap.symbol, 
              interval: gap.interval,
              records: data.length
            });
          }
        }
      }
      // Add logic for 1h and 1d gaps using CoinGecko
      
    } catch (error) {
      logger.error('Failed to resolve data gap', { 
        error, 
        gap: { 
          symbol: gap.symbol, 
          interval: gap.interval, 
          from: gap.from, 
          to: gap.to 
        }
      });
    }
  }
  
  /**
   * Get scheduler status
   */
  public getStatus(): any {
    return {
      isRunning: this.isRunning,
      jobs: Array.from(this.jobs.keys()),
      jobCount: this.jobs.size
    };
  }
  
  /**
   * Run a specific job manually
   */
  public async runJobManually(jobName: string): Promise<void> {
    logger.info(`Running job manually: ${jobName}`);
    
    switch (jobName) {
      case 'minute-update':
        await this.runMinuteJob();
        break;
      case 'hourly-processing':
        await this.runHourlyJob();
        break;
      case 'daily-processing':
        await this.runDailyJob();
        break;
      case 'monitoring':
        await this.runMonitoringJob();
        break;
      default:
        throw new Error(`Unknown job: ${jobName}`);
    }
  }
}
import { Database } from './database/connection';
import { SeedService } from './database/seed';
import { BackfillService } from './jobs/backfill';
import { SchedulerService } from './services/scheduler';
import { ApiServer } from './api/server';
import { config } from './config';
import logger from './utils/logger';

class CryptoDataService {
  private db: Database;
  private seedService: SeedService;
  private backfillService: BackfillService;
  private schedulerService: SchedulerService;
  private apiServer: ApiServer;
  
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.backfillService = new BackfillService();
    this.schedulerService = new SchedulerService();
    this.apiServer = new ApiServer(3000);
  }
  
  public async start(): Promise<void> {
    try {
      logger.info('Starting Crypto Data Service...');
      
      // 1. Connect to database
      await this.db.connect();
      logger.info('✅ Database connected');
      
      // 2. Seed symbols
      await this.seedService.seedSymbols();
      logger.info('✅ Symbols seeded');
      
      // 3. Check if initial backfill is needed
      const progress = await this.backfillService.getBackfillProgress();
      const needsBackfill = this.checkBackfillNeeded(progress);
      
      if (needsBackfill) {
        logger.info('Initial backfill needed, starting backfill process...');
        await this.backfillService.backfillAll();
        logger.info('✅ Initial backfill completed');
      } else {
        logger.info('✅ Data already available, skipping initial backfill');
      }
      
      // 4. Start scheduler for real-time updates
      await this.schedulerService.start();
      logger.info('✅ Scheduler started');
      
      // 5. Start API server
      await this.apiServer.start();
      logger.info('✅ API server started');
      
      logger.info('🚀 Crypto Data Service is running successfully!');
      logger.info('API endpoints:');
      logger.info('  - GET /health - Health check');
      logger.info('  - GET /status - System status');
      logger.info('  - GET /symbols - Available symbols');
      logger.info('  - GET /market/timeseries/:symbol?interval=1m|1h|1d&from=&to= - Price data');
      logger.info('  - GET /market/features/:symbol?frame=1h|1d&window=30 - Features data');
      logger.info('  - GET /market/summary?frame=1h|1d - Market insights');
      
      // Setup graceful shutdown
      this.setupGracefulShutdown();
      
    } catch (error) {
      logger.error('Failed to start Crypto Data Service', { error });
      process.exit(1);
    }
  }
  
  private checkBackfillNeeded(progress: any): boolean {
    // Skip backfill if all config values are 0
    if (config.backfill1dYears === 0 && 
        config.backfill1hMonths === 0 && 
        config.backfill1mDays === 0) {
      return false;
    }
    
    // Check if we have reasonable amount of data for each symbol
    const symbols = Object.keys(progress);
    
    for (const symbol of symbols) {
      const symbolProgress = progress[symbol];
      
      // Check if we have at least some recent data
      if (symbolProgress.minute.count < 1000 || // Less than ~17 hours of 1m data
          symbolProgress.hourly.count < 100 ||  // Less than ~4 days of 1h data
          symbolProgress.daily.count < 30) {    // Less than 1 month of 1d data
        return true;
      }
    }
    
    return false;
  }
  
  private setupGracefulShutdown(): void {
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}, starting graceful shutdown...`);
      
      try {
        // Stop scheduler
        await this.schedulerService.stop();
        logger.info('✅ Scheduler stopped');
        
        // Stop API server
        await this.apiServer.stop();
        logger.info('✅ API server stopped');
        
        // Disconnect from database
        await this.db.disconnect();
        logger.info('✅ Database disconnected');
        
        logger.info('Graceful shutdown completed');
        process.exit(0);
        
      } catch (error) {
        logger.error('Error during shutdown', { error });
        process.exit(1);
      }
    };
    
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    
    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught exception', { error });
      shutdown('uncaughtException');
    });
    
    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled rejection', { reason, promise });
      shutdown('unhandledRejection');
    });
  }
}

// CLI commands for manual operations
if (require.main === module) {
  const command = process.argv[2];
  
  const service = new CryptoDataService();
  
  switch (command) {
    case 'start':
      service.start();
      break;
      
    case 'backfill':
      (async () => {
        try {
          await Database.getInstance().connect();
          await new SeedService().seedSymbols();
          await new BackfillService().backfillAll();
          process.exit(0);
        } catch (error) {
          logger.error('Backfill failed', { error });
          process.exit(1);
        }
      })();
      break;
      
    case 'status':
      (async () => {
        try {
          await Database.getInstance().connect();
          const progress = await new BackfillService().getBackfillProgress();
          console.log(JSON.stringify(progress, null, 2));
          process.exit(0);
        } catch (error) {
          logger.error('Status check failed', { error });
          process.exit(1);
        }
      })();
      break;
      
    default:
      console.log('Usage:');
      console.log('  npm start           - Start the service');
      console.log('  npm run dev         - Start in development mode');
      console.log('  node dist/index.js backfill - Run backfill only');
      console.log('  node dist/index.js status   - Check data status');
      
      if (!command) {
        // Default to start if no command provided
        service.start();
      } else {
        process.exit(1);
      }
  }
}
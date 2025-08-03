const { Database } = require('./dist/database/connection');
const { SeedService } = require('./dist/database/seed');
const { BinanceService } = require('./dist/services/binance');
const logger = require('./dist/utils/logger').default;

class BTCRealTimeService {
  constructor() {
    this.db = Database.getInstance();
    this.seedService = new SeedService();
    this.binanceService = new BinanceService();
    this.isRunning = false;
    this.updateInterval = null;
  }
  
  async start() {
    try {
      logger.info('🚀 Starting BTC Real-Time Service...');
      
      // Connect to database
      await this.db.connect();
      logger.info('✅ Database connected');
      
      // Ensure BTC symbol exists
      await this.seedService.seedSymbols();
      const btcSymbol = await this.seedService.getSymbol('BTC');
      if (!btcSymbol) {
        throw new Error('BTC symbol not found');
      }
      
      logger.info('BTC Real-Time Configuration:', {
        symbol: btcSymbol.symbol,
        binanceSymbol: btcSymbol.binance_symbol,
        updateInterval: '1 minute'
      });
      
      this.isRunning = true;
      
      // Start real-time updates
      await this.startRealTimeUpdates(btcSymbol);
      
    } catch (error) {
      logger.error('Failed to start BTC Real-Time Service', { error });
      throw error;
    }
  }
  
  async startRealTimeUpdates(btcSymbol) {
    logger.info('⏱️ Starting real-time BTC price updates...');
    
    // Initial update
    await this.updateBTCPrice(btcSymbol);
    
    // Schedule updates every minute
    this.updateInterval = setInterval(async () => {
      if (this.isRunning) {
        await this.updateBTCPrice(btcSymbol);
      }
    }, 60 * 1000); // 1 minute
    
    // Setup graceful shutdown
    this.setupGracefulShutdown();
  }
  
  async updateBTCPrice(btcSymbol) {
    try {
      const now = new Date();
      const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);
      
      // Get latest 1-minute data
      const data = await this.binanceService.getKlinesRange(
        btcSymbol.binance_symbol,
        '1m',
        oneMinuteAgo,
        now
      );
      
      if (data.length > 0) {
        // Insert/update latest data
        const operations = data.map(item => ({
          updateOne: {
            filter: { symbol: item.symbol, t: item.t },
            update: { $set: item },
            upsert: true
          }
        }));
        
        await this.db.prices1m.bulkWrite(operations, { ordered: false });
        
        const latest = data[data.length - 1];
        logger.info(`📊 BTC Price Update: $${latest.c} (${latest.t})`, {
          open: latest.o,
          high: latest.h,
          low: latest.l,
          close: latest.c,
          volume: latest.v
        });
      } else {
        logger.warn('No new BTC price data available');
      }
      
    } catch (error) {
      logger.error('Failed to update BTC price', { error });
    }
  }
  
  async getBTCStatus() {
    try {
      const btcCount = await this.db.prices1m.countDocuments({ symbol: 'BTC' });
      const latestBTC = await this.db.prices1m.findOne(
        { symbol: 'BTC' },
        { sort: { t: -1 } }
      );
      
      return {
        symbol: 'BTC',
        totalRecords: btcCount,
        latestPrice: latestBTC ? latestBTC.c : null,
        latestTimestamp: latestBTC ? latestBTC.t : null,
        serviceStatus: this.isRunning ? 'running' : 'stopped'
      };
    } catch (error) {
      logger.error('Failed to get BTC status', { error });
      return null;
    }
  }
  
  setupGracefulShutdown() {
    const shutdown = async (signal) => {
      logger.info(`Received ${signal}, stopping BTC Real-Time Service...`);
      this.isRunning = false;
      
      if (this.updateInterval) {
        clearInterval(this.updateInterval);
      }
      
      try {
        await this.db.disconnect();
        logger.info('✅ Database disconnected');
        logger.info('✅ BTC Real-Time Service stopped');
        process.exit(0);
      } catch (error) {
        logger.error('Error during shutdown', { error });
        process.exit(1);
      }
    };
    
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }
  
  async stop() {
    logger.info('Stopping BTC Real-Time Service...');
    this.isRunning = false;
    
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
    }
    
    await this.db.disconnect();
    logger.info('✅ BTC Real-Time Service stopped');
  }
}

// CLI commands
if (require.main === module) {
  const command = process.argv[2];
  const service = new BTCRealTimeService();
  
  switch (command) {
    case 'start':
      service.start();
      break;
      
    case 'status':
      (async () => {
        try {
          await Database.getInstance().connect();
          const status = await service.getBTCStatus();
          console.log(JSON.stringify(status, null, 2));
          await Database.getInstance().disconnect();
          process.exit(0);
        } catch (error) {
          logger.error('Status check failed', { error });
          process.exit(1);
        }
      })();
      break;
      
    default:
      console.log('Usage:');
      console.log('  node btc-realtime.js start   - Start real-time updates');
      console.log('  node btc-realtime.js status  - Check BTC status');
      
      if (!command) {
        // Default to start
        service.start();
      } else {
        process.exit(1);
      }
  }
}

module.exports = BTCRealTimeService; 
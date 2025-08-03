const { Database } = require('./dist/database/connection');
const { SeedService } = require('./dist/database/seed');
const { BinanceService } = require('./dist/services/binance');
const logger = require('./dist/utils/logger').default;

async function completeBTCHistoryBackfill() {
  const startTime = Date.now();
  
  try {
    logger.info('🚀 Starting COMPLETE BTC history backfill (from 2010)...');
    
    // Connect to database
    const db = Database.getInstance();
    await db.connect();
    logger.info('✅ Database connected');
    
    // Seed symbols (only BTC)
    const seedService = new SeedService();
    await seedService.seedSymbols();
    logger.info('✅ BTC symbol seeded');
    
    // Initialize Binance service
    const binanceService = new BinanceService();
    
    // Get BTC symbol
    const btcSymbol = await seedService.getSymbol('BTC');
    if (!btcSymbol) {
      throw new Error('BTC symbol not found');
    }
    
    logger.info('BTC Configuration:', {
      symbol: btcSymbol.symbol,
      binanceSymbol: btcSymbol.binance_symbol,
      name: btcSymbol.name
    });
    
    const endDate = new Date();
    
    // 1. BACKFILL DAILY DATA (Từ 2010 đến nay) - Toàn bộ lịch sử
    logger.info('📊 Starting daily backfill (COMPLETE HISTORY from 2010)...');
    const dailyStartDate = new Date('2010-07-17T00:00:00.000Z'); // BTC bắt đầu từ 2010
    
    try {
      const dailyStart = Date.now();
      const dailyData = await binanceService.getKlinesRange(
        btcSymbol.binance_symbol,
        '1d',
        dailyStartDate,
        endDate
      );
      
      if (dailyData.length > 0) {
        const operations = dailyData.map(item => ({
          updateOne: {
            filter: { symbol: item.symbol, t: item.t },
            update: { $set: item },
            upsert: true
          }
        }));
        
        await db.prices1d.bulkWrite(operations, { ordered: false });
        const dailyTime = ((Date.now() - dailyStart) / 1000).toFixed(2);
        logger.info(`✅ Daily backfill completed: ${dailyData.length} records in ${dailyTime}s`);
        logger.info(`📅 Daily range: ${dailyStartDate.toISOString()} to ${endDate.toISOString()}`);
      } else {
        logger.warn('No daily data found for BTC');
      }
    } catch (error) {
      logger.error('Failed to backfill daily data for BTC', { error });
    }
    
    // Delay between intervals
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    // 2. BACKFILL HOURLY DATA (Từ 2017 đến nay) - Toàn bộ lịch sử có sẵn
    logger.info('📈 Starting hourly backfill (COMPLETE HISTORY from 2017)...');
    const hourlyStartDate = new Date('2017-01-01T00:00:00.000Z');
    
    try {
      const hourlyStart = Date.now();
      const hourlyData = await binanceService.getKlinesRange(
        btcSymbol.binance_symbol,
        '1h',
        hourlyStartDate,
        endDate
      );
      
      if (hourlyData.length > 0) {
        const operations = hourlyData.map(item => ({
          updateOne: {
            filter: { symbol: item.symbol, t: item.t },
            update: { $set: item },
            upsert: true
          }
        }));
        
        await db.prices1h.bulkWrite(operations, { ordered: false });
        const hourlyTime = ((Date.now() - hourlyStart) / 1000).toFixed(2);
        logger.info(`✅ Hourly backfill completed: ${hourlyData.length} records in ${hourlyTime}s`);
        logger.info(`📅 Hourly range: ${hourlyStartDate.toISOString()} to ${endDate.toISOString()}`);
      } else {
        logger.warn('No hourly data found for BTC');
      }
    } catch (error) {
      logger.error('Failed to backfill hourly data for BTC', { error });
    }
    
    // Delay between intervals
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    // 3. BACKFILL MINUTE DATA (Từ 2020 đến nay) - Toàn bộ lịch sử có sẵn
    logger.info('⏱️ Starting minute backfill (COMPLETE HISTORY from 2020)...');
    const minuteStartDate = new Date('2020-01-01T00:00:00.000Z');
    
    try {
      const minuteStart = Date.now();
      const minuteData = await binanceService.getKlinesRange(
        btcSymbol.binance_symbol,
        '1m',
        minuteStartDate,
        endDate
      );
      
      if (minuteData.length > 0) {
        const operations = minuteData.map(item => ({
          updateOne: {
            filter: { symbol: item.symbol, t: item.t },
            update: { $set: item },
            upsert: true
          }
        }));
        
        await db.prices1m.bulkWrite(operations, { ordered: false });
        const minuteTime = ((Date.now() - minuteStart) / 1000).toFixed(2);
        logger.info(`✅ Minute backfill completed: ${minuteData.length} records in ${minuteTime}s`);
        logger.info(`📅 Minute range: ${minuteStartDate.toISOString()} to ${endDate.toISOString()}`);
      } else {
        logger.warn('No minute data found for BTC');
      }
    } catch (error) {
      logger.error('Failed to backfill minute data for BTC', { error });
    }
    
    // 4. VERIFY DATA
    logger.info('🔍 Verifying backfill results...');
    
    const dailyCount = await db.prices1d.countDocuments({ symbol: 'BTC' });
    const hourlyCount = await db.prices1h.countDocuments({ symbol: 'BTC' });
    const minuteCount = await db.prices1m.countDocuments({ symbol: 'BTC' });
    
    const totalTime = ((Date.now() - startTime) / 1000 / 60).toFixed(2);
    
    logger.info('📊 BTC COMPLETE HISTORY Summary:', {
      daily: dailyCount,
      hourly: hourlyCount,
      minute: minuteCount,
      total: dailyCount + hourlyCount + minuteCount,
      totalTimeMinutes: totalTime
    });
    
    // Get date ranges
    const dailyRange = await db.prices1d.aggregate([
      { $match: { symbol: 'BTC' } },
      { $group: { _id: null, earliest: { $min: '$t' }, latest: { $max: '$t' } } }
    ]).toArray();
    
    const hourlyRange = await db.prices1h.aggregate([
      { $match: { symbol: 'BTC' } },
      { $group: { _id: null, earliest: { $min: '$t' }, latest: { $max: '$t' } } }
    ]).toArray();
    
    const minuteRange = await db.prices1m.aggregate([
      { $match: { symbol: 'BTC' } },
      { $group: { _id: null, earliest: { $min: '$t' }, latest: { $max: '$t' } } }
    ]).toArray();
    
    logger.info('📅 BTC COMPLETE HISTORY Ranges:', {
      daily: dailyRange[0] || { earliest: null, latest: null },
      hourly: hourlyRange[0] || { earliest: null, latest: null },
      minute: minuteRange[0] || { earliest: null, latest: null }
    });
    
    // Calculate years of data
    const dailyYears = dailyRange[0] ? 
      ((new Date(dailyRange[0].latest) - new Date(dailyRange[0].earliest)) / (1000 * 60 * 60 * 24 * 365)).toFixed(1) : 0;
    
    logger.info(`🎉 BTC COMPLETE HISTORY backfill completed successfully in ${totalTime} minutes!`);
    logger.info(`📈 Total years of BTC data: ${dailyYears} years`);
    
    // Disconnect from database
    await db.disconnect();
    logger.info('✅ Database disconnected');
    
  } catch (error) {
    logger.error('BTC complete history backfill failed', { error });
    process.exit(1);
  }
}

// Run the complete BTC history backfill
completeBTCHistoryBackfill(); 
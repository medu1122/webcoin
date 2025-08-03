import dotenv from 'dotenv';
import { Config } from '../types';

dotenv.config();

export const config: Config = {
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/coin_data',
  binanceBase: process.env.BINANCE_BASE || 'https://api.binance.com',
  coingeckoBase: process.env.COINGECKO_BASE || 'https://api.coingecko.com/api/v3',
  retryMax: parseInt(process.env.RETRY_MAX || '3'),
  retryBackoffMs: parseInt(process.env.RETRY_BACKOFF_MS || '1000'),
  logLevel: process.env.LOG_LEVEL || 'info',
  backfill1dYears: parseInt(process.env.BACKFILL_1D_YEARS || '3'),
  backfill1hMonths: parseInt(process.env.BACKFILL_1H_MONTHS || '12'),
  backfill1mDays: parseInt(process.env.BACKFILL_1M_DAYS || '60')
};

// Fixed symbols for the service - Only BTC for now
export const SYMBOLS = {
  BTC: {
    symbol: 'BTC',
    name: 'Bitcoin',
    coingecko_id: 'bitcoin',
    binance_symbol: 'BTCUSDT',
    decimals: 8,
    aliases: ['BTC']
  }
};

export const COLLECTION_NAMES = {
  PRICES_1M: 'prices_1m',
  PRICES_1H: 'prices_1h',
  PRICES_1D: 'prices_1d',
  FEATURES_HOURLY: 'features_hourly',
  FEATURES_DAILY: 'features_daily',
  MARKET_INSIGHTS: 'market_insights',
  SYMBOLS: 'symbols',
  JOBS_AUDIT: 'jobs_audit',
  DATA_GAPS: 'data_gaps'
};
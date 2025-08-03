export interface PriceData {
  symbol: string;
  t: Date;
  o: number; // open
  h: number; // high
  l: number; // low
  c: number; // close
  v: number; // volume
}

export interface Symbol {
  symbol: string;
  name: string;
  coingecko_id: string;
  binance_symbol: string;
  decimals: number;
  aliases: string[];
}

export interface JobAudit {
  job: string;
  symbol?: string;
  interval?: string;
  start: Date;
  end: Date;
  status: 'success' | 'error' | 'running';
  records?: number;
  duration_ms?: number;
  error?: string;
  runAt: Date;
}

export interface DataGap {
  symbol: string;
  interval: '1m' | '1h' | '1d';
  from: Date;
  to: Date;
  reason: string;
  status: 'unresolved' | 'resolved';
}

export interface FeaturesHourly {
  symbol: string;
  t: Date;
  pct_1h: number;
  pct_24h: number;
  volatility_24h: number;
  volume_ratio_7d: number;
}

export interface FeaturesDaily {
  symbol: string;
  t: Date;
  pct_1d: number;
  pct_7d: number;
  sma20: number;
  ema20: number;
  hh20: number;
  ll20: number;
  volatility_30d: number;
  volume_ratio_7d: number;
}

export interface MarketInsights {
  frame: '1h' | '1d';
  t: Date;
  breakouts: {
    up: string[];
    down: string[];
  };
  volume_spike: string[];
  summary: Array<{
    symbol: string;
    pct_1d?: number;
    pct_7d?: number;
    pct_1h?: number;
    pct_24h?: number;
  }>;
}

export interface BinanceKlineResponse {
  symbol: string;
  data: Array<[
    number, // Open time
    string, // Open price
    string, // High price
    string, // Low price
    string, // Close price
    string, // Volume
    number, // Close time
    string, // Quote asset volume
    number, // Number of trades
    string, // Taker buy base asset volume
    string, // Taker buy quote asset volume
    string  // Ignore
  ]>;
}

export interface CoinGeckoMarketChart {
  prices: Array<[number, number]>;
  market_caps: Array<[number, number]>;
  total_volumes: Array<[number, number]>;
}

export type Interval = '1m' | '1h' | '1d';
export type TimeFrame = '1h' | '1d';

export interface Config {
  mongoUri: string;
  binanceBase: string;
  coingeckoBase: string;
  retryMax: number;
  retryBackoffMs: number;
  logLevel: string;
  backfill1dYears: number;
  backfill1hMonths: number;
  backfill1mDays: number;
}
import axios, { AxiosInstance } from 'axios';
import { config } from '../config';
import { PriceData, BinanceKlineResponse } from '../types';
import { retryOperation, RateLimiter } from '../utils/retry';
import logger from '../utils/logger';

export class BinanceService {
  private api: AxiosInstance;
  private rateLimiter: RateLimiter;
  
  constructor() {
    this.api = axios.create({
      baseURL: config.binanceBase,
      timeout: 30000
    });
    
    // Binance allows 1200 requests per minute
    this.rateLimiter = new RateLimiter(1000, 60 * 1000);
  }
  
  /**
   * Get klines data from Binance
   */
  public async getKlines(
    symbol: string,
    interval: '1m' | '1h' | '1d' = '1m',
    startTime?: number,
    endTime?: number,
    limit: number = 1000
  ): Promise<PriceData[]> {
    await this.rateLimiter.waitIfNeeded();
    
    return retryOperation(async () => {
      const params: any = {
        symbol,
        interval,
        limit
      };
      
      if (startTime) params.startTime = startTime;
      if (endTime) params.endTime = endTime;
      
      logger.debug('Fetching Binance klines', { symbol, interval, startTime, endTime, limit });
      
      const response = await this.api.get('/api/v3/klines', { params });
      
      const priceData: PriceData[] = response.data.map((kline: any[]) => ({
        symbol: symbol.replace('USDT', ''), // Convert BTCUSDT -> BTC
        t: new Date(kline[0]), // Open time
        o: parseFloat(kline[1]), // Open price
        h: parseFloat(kline[2]), // High price
        l: parseFloat(kline[3]), // Low price
        c: parseFloat(kline[4]), // Close price
        v: parseFloat(kline[5])  // Volume
      }));
      
      logger.debug('Binance klines fetched', { 
        symbol, 
        interval, 
        count: priceData.length,
        first: priceData[0]?.t,
        last: priceData[priceData.length - 1]?.t
      });
      
      return priceData;
      
    }, { operation: `Binance getKlines ${symbol} ${interval}` });
  }
  
  /**
   * Get latest klines since a specific timestamp
   */
  public async getLatestKlines(
    symbol: string,
    interval: '1m' | '1h' | '1d' = '1m',
    since: Date,
    limit: number = 1000
  ): Promise<PriceData[]> {
    const startTime = since.getTime();
    return this.getKlines(symbol, interval, startTime, undefined, limit);
  }
  
  /**
   * Get klines for a specific date range
   */
  public async getKlinesRange(
    symbol: string,
    interval: '1m' | '1h' | '1d' = '1m',
    startDate: Date,
    endDate: Date
  ): Promise<PriceData[]> {
    const startTime = startDate.getTime();
    const endTime = endDate.getTime();
    
    const allData: PriceData[] = [];
    let currentStart = startTime;
    
    // Binance API limit is 1000 records per request
    while (currentStart < endTime) {
      const data = await this.getKlines(
        symbol,
        interval,
        currentStart,
        endTime,
        1000
      );
      
      if (data.length === 0) break;
      
      allData.push(...data);
      
      // Update start time to the last record's time + 1ms
      const lastRecord = data[data.length - 1];
      currentStart = lastRecord.t.getTime() + 1;
      
      // Avoid infinite loop
      if (data.length < 1000) break;
    }
    
    return allData;
  }
  
  /**
   * Get exchange info to validate symbols
   */
  public async getExchangeInfo(): Promise<any> {
    return retryOperation(async () => {
      const response = await this.api.get('/api/v3/exchangeInfo');
      return response.data;
    }, { operation: 'Binance getExchangeInfo' });
  }
}
import axios, { AxiosInstance } from 'axios';
import { config } from '../config';
import { PriceData, CoinGeckoMarketChart } from '../types';
import { retryOperation, RateLimiter } from '../utils/retry';
import { dateToUnix } from '../utils/date';
import logger from '../utils/logger';

export class CoinGeckoService {
  private api: AxiosInstance;
  private rateLimiter: RateLimiter;
  
  constructor() {
    this.api = axios.create({
      baseURL: config.coingeckoBase,
      timeout: 30000
    });
    
    // CoinGecko free tier: 10-50 calls/minute - be more conservative
    this.rateLimiter = new RateLimiter(30, 60 * 1000);
  }
  
  /**
   * Get market chart data from CoinGecko
   */
  public async getMarketChart(
    coinId: string,
    vsCurrency: string = 'usd',
    fromDate: Date,
    toDate: Date
  ): Promise<CoinGeckoMarketChart> {
    await this.rateLimiter.waitIfNeeded();
    
    return retryOperation(async () => {
      const from = dateToUnix(fromDate);
      const to = dateToUnix(toDate);
      
      const params = {
        vs_currency: vsCurrency,
        from,
        to
      };
      
      logger.debug('Fetching CoinGecko market chart', { coinId, from, to });
      
      const response = await this.api.get(`/coins/${coinId}/market_chart/range`, { params });
      
      logger.debug('CoinGecko market chart fetched', { 
        coinId,
        pricesCount: response.data.prices?.length || 0,
        volumesCount: response.data.total_volumes?.length || 0
      });
      
      return response.data as CoinGeckoMarketChart;
      
    }, { operation: `CoinGecko getMarketChart ${coinId}` });
  }
  
  /**
   * Convert CoinGecko market chart to PriceData array
   */
  public marketChartToPriceData(
    marketChart: CoinGeckoMarketChart,
    symbol: string,
    interval: '1h' | '1d' = '1d'
  ): PriceData[] {
    const { prices, total_volumes } = marketChart;
    
    if (!prices || !total_volumes) {
      logger.warn('Invalid market chart data', { symbol, interval });
      return [];
    }
    
    // Create a map for volumes by timestamp
    const volumeMap = new Map<number, number>();
    total_volumes.forEach(([timestamp, volume]) => {
      volumeMap.set(timestamp, volume);
    });
    
    const priceData: PriceData[] = [];
    
    for (let i = 0; i < prices.length; i++) {
      const [timestamp, price] = prices[i];
      const volume = volumeMap.get(timestamp) || 0;
      
      // For CoinGecko, we only have price and volume, so we approximate OHLC
      const data: PriceData = {
        symbol,
        t: new Date(timestamp),
        o: price, // Use price as open
        h: price, // Use price as high
        l: price, // Use price as low
        c: price, // Use price as close
        v: volume
      };
      
      priceData.push(data);
    }
    
    logger.debug('Converted market chart to price data', { 
      symbol, 
      interval, 
      count: priceData.length 
    });
    
    return priceData;
  }
  
  /**
   * Get hourly data for a date range
   */
  public async getHourlyData(
    coinId: string,
    symbol: string,
    fromDate: Date,
    toDate: Date
  ): Promise<PriceData[]> {
    const marketChart = await this.getMarketChart(coinId, 'usd', fromDate, toDate);
    return this.marketChartToPriceData(marketChart, symbol, '1h');
  }
  
  /**
   * Get daily data for a date range
   */
  public async getDailyData(
    coinId: string,
    symbol: string,
    fromDate: Date,
    toDate: Date
  ): Promise<PriceData[]> {
    const marketChart = await this.getMarketChart(coinId, 'usd', fromDate, toDate);
    return this.marketChartToPriceData(marketChart, symbol, '1d');
  }
  
  /**
   * Get coin list to validate IDs
   */
  public async getCoinsList(): Promise<any[]> {
    return retryOperation(async () => {
      const response = await this.api.get('/coins/list');
      return response.data;
    }, { operation: 'CoinGecko getCoinsList' });
  }
  
  /**
   * Ping CoinGecko API
   */
  public async ping(): Promise<boolean> {
    try {
      await this.api.get('/ping');
      return true;
    } catch (error) {
      logger.error('CoinGecko ping failed', { error });
      return false;
    }
  }
}
import { Database } from '../database/connection';
import { MarketInsightsService } from '../services/insights';
import { AuditService } from '../services/audit';
import { Interval, TimeFrame } from '../types';
import { fromUTCString } from '../utils/date';
import logger from '../utils/logger';

export class ApiRoutes {
  private db: Database;
  private insightsService: MarketInsightsService;
  private auditService: AuditService;
  
  constructor() {
    this.db = Database.getInstance();
    this.insightsService = new MarketInsightsService();
    this.auditService = new AuditService();
  }
  
  /**
   * GET /market/timeseries/:symbol?interval=1m|1h|1d&from=&to=
   */
  public async getTimeseries(params: {
    symbol: string;
    interval: Interval;
    from?: string;
    to?: string;
    limit?: number;
  }): Promise<any> {
    try {
      const { symbol, interval, from, to, limit = 1000 } = params;
      
      // Validate parameters
      if (!symbol) {
        throw new Error('Symbol is required');
      }
      
      if (!['1m', '1h', '1d'].includes(interval)) {
        throw new Error('Invalid interval. Must be 1m, 1h, or 1d');
      }
      
      // Get the appropriate collection
      const collection = interval === '1m' ? this.db.prices1m :
                        interval === '1h' ? this.db.prices1h :
                        this.db.prices1d;
      
      // Build query
      const query: any = { symbol: symbol.toUpperCase() };
      
      if (from || to) {
        query.t = {};
        if (from) query.t.$gte = fromUTCString(from);
        if (to) query.t.$lte = fromUTCString(to);
      }
      
      // Execute query
      const data = await collection
        .find(query)
        .sort({ t: 1 })
        .limit(Math.min(limit, 10000)) // Max 10k records
        .toArray();
      
      logger.debug('Timeseries data retrieved', { 
        symbol, 
        interval, 
        count: data.length,
        from,
        to
      });
      
      return {
        symbol,
        interval,
        count: data.length,
        data: data.map(item => ({
          timestamp: item.t,
          open: item.o,
          high: item.h,
          low: item.l,
          close: item.c,
          volume: item.v
        }))
      };
      
    } catch (error) {
      logger.error('Failed to get timeseries data', { error, params });
      throw error;
    }
  }
  
  /**
   * GET /market/features/:symbol?frame=1h|1d&window=30
   */
  public async getFeatures(params: {
    symbol: string;
    frame: TimeFrame;
    window?: number;
  }): Promise<any> {
    try {
      const { symbol, frame, window = 30 } = params;
      
      // Validate parameters
      if (!symbol) {
        throw new Error('Symbol is required');
      }
      
      if (!['1h', '1d'].includes(frame)) {
        throw new Error('Invalid frame. Must be 1h or 1d');
      }
      
      // Get the appropriate collection
      const collection = frame === '1h' ? this.db.featuresHourly : this.db.featuresDaily;
      
      // Get latest features
      const data = await collection
        .find({ symbol: symbol.toUpperCase() })
        .sort({ t: -1 })
        .limit(Math.min(window, 1000))
        .toArray();
      
      logger.debug('Features data retrieved', { 
        symbol, 
        frame, 
        count: data.length,
        window
      });
      
      return {
        symbol,
        frame,
        window: data.length,
        data: data.reverse() // Return in chronological order
      };
      
    } catch (error) {
      logger.error('Failed to get features data', { error, params });
      throw error;
    }
  }
  
  /**
   * GET /market/summary?frame=1h|1d
   */
  public async getMarketSummary(params: {
    frame: TimeFrame;
    limit?: number;
  }): Promise<any> {
    try {
      const { frame, limit = 1 } = params;
      
      // Validate parameters
      if (!['1h', '1d'].includes(frame)) {
        throw new Error('Invalid frame. Must be 1h or 1d');
      }
      
      // Get latest market insights
      const insights = await this.db.marketInsights
        .find({ frame })
        .sort({ t: -1 })
        .limit(Math.min(limit, 100))
        .toArray();
      
      // Get market summary statistics
      const summary = await this.insightsService.getMarketSummary(frame, 24);
      
      logger.debug('Market summary retrieved', { 
        frame, 
        insightsCount: insights.length
      });
      
      return {
        frame,
        latest: insights,
        statistics: summary
      };
      
    } catch (error) {
      logger.error('Failed to get market summary', { error, params });
      throw error;
    }
  }
  
  /**
   * GET /status
   */
  public async getSystemStatus(): Promise<any> {
    try {
      // Get database stats
      const collections = [
        { name: 'prices_1m', collection: this.db.prices1m },
        { name: 'prices_1h', collection: this.db.prices1h },
        { name: 'prices_1d', collection: this.db.prices1d },
        { name: 'features_hourly', collection: this.db.featuresHourly },
        { name: 'features_daily', collection: this.db.featuresDaily },
        { name: 'market_insights', collection: this.db.marketInsights }
      ];
      
      const stats: any = {};
      
      for (const { name, collection } of collections) {
        const count = await collection.countDocuments();
        const latest = await collection.findOne({}, { sort: { t: -1 } });
        
        stats[name] = {
          count,
          latest: latest?.t || null
        };
      }
      
      // Get recent job stats
      const recentFailures = await this.auditService.getRecentFailures(undefined, 24);
      const unresolvedGaps = await this.auditService.getUnresolvedGaps();
      
      // Get job statistics for key jobs
      const jobStats = await Promise.all([
        this.auditService.getJobStats('minute_price_update', 24),
        this.auditService.getJobStats('hourly_processing', 24),
        this.auditService.getJobStats('daily_processing', 24)
      ]);
      
      return {
        timestamp: new Date(),
        database: stats,
        health: {
          recent_failures: recentFailures.length,
          unresolved_gaps: unresolvedGaps.length,
          job_statistics: {
            minute_updates: jobStats[0],
            hourly_processing: jobStats[1],
            daily_processing: jobStats[2]
          }
        }
      };
      
    } catch (error) {
      logger.error('Failed to get system status', { error });
      throw error;
    }
  }
  
  /**
   * GET /symbols
   */
  public async getSymbols(): Promise<any> {
    try {
      const symbols = await this.db.symbols.find({}).toArray();
      
      return {
        count: symbols.length,
        symbols
      };
      
    } catch (error) {
      logger.error('Failed to get symbols', { error });
      throw error;
    }
  }
  
  /**
   * GET /health
   */
  public async getHealth(): Promise<any> {
    try {
      // Simple health check
      const ping = await this.db.getDatabase().admin().ping();
      
      return {
        status: 'healthy',
        timestamp: new Date(),
        database: ping.ok === 1 ? 'connected' : 'disconnected'
      };
      
    } catch (error) {
      logger.error('Health check failed', { error });
      return {
        status: 'unhealthy',
        timestamp: new Date(),
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
}
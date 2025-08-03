import { Database } from '../database/connection';
import { JobAudit, DataGap } from '../types';
import logger from '../utils/logger';

export class AuditService {
  private db: Database;
  
  constructor() {
    this.db = Database.getInstance();
  }
  
  /**
   * Start a job audit
   */
  public async startJob(
    job: string,
    symbol?: string,
    interval?: string
  ): Promise<string> {
    const audit: JobAudit = {
      job,
      symbol,
      interval,
      start: new Date(),
      end: new Date(),
      status: 'running',
      runAt: new Date()
    };
    
    try {
      const result = await this.db.jobsAudit.insertOne(audit);
      const auditId = result.insertedId.toString();
      
      logger.info('Job started', { job, symbol, interval, auditId });
      return auditId;
      
    } catch (error) {
      logger.error('Failed to start job audit', { error, job, symbol, interval });
      throw error;
    }
  }
  
  /**
   * Complete a job audit successfully
   */
  public async completeJob(
    auditId: string,
    records?: number,
    metadata?: any
  ): Promise<void> {
    const endTime = new Date();
    
    try {
      const existingAudit = await this.db.jobsAudit.findOne({ 
        _id: auditId as any 
      });
      
      if (!existingAudit) {
        throw new Error(`Job audit not found: ${auditId}`);
      }
      
      const duration = endTime.getTime() - existingAudit.start.getTime();
      
      await this.db.jobsAudit.updateOne(
        { _id: auditId as any },
        {
          $set: {
            end: endTime,
            status: 'success',
            records,
            duration_ms: duration,
            error: null,
            ...metadata
          }
        }
      );
      
      logger.info('Job completed successfully', { 
        auditId, 
        job: existingAudit.job,
        symbol: existingAudit.symbol,
        records, 
        duration 
      });
      
    } catch (error) {
      logger.error('Failed to complete job audit', { error, auditId });
      throw error;
    }
  }
  
  /**
   * Fail a job audit
   */
  public async failJob(
    auditId: string,
    error: string | Error
  ): Promise<void> {
    const endTime = new Date();
    const errorMessage = typeof error === 'string' ? error : error.message;
    
    try {
      const existingAudit = await this.db.jobsAudit.findOne({ 
        _id: auditId as any 
      });
      
      if (!existingAudit) {
        throw new Error(`Job audit not found: ${auditId}`);
      }
      
      const duration = endTime.getTime() - existingAudit.start.getTime();
      
      await this.db.jobsAudit.updateOne(
        { _id: auditId as any },
        {
          $set: {
            end: endTime,
            status: 'error',
            duration_ms: duration,
            error: errorMessage
          }
        }
      );
      
      logger.error('Job failed', { 
        auditId, 
        job: existingAudit.job,
        symbol: existingAudit.symbol,
        error: errorMessage, 
        duration 
      });
      
    } catch (err) {
      logger.error('Failed to fail job audit', { error: err, auditId });
      throw err;
    }
  }
  
  /**
   * Log a data gap
   */
  public async logDataGap(
    symbol: string,
    interval: '1m' | '1h' | '1d',
    from: Date,
    to: Date,
    reason: string
  ): Promise<void> {
    const gap: DataGap = {
      symbol,
      interval,
      from,
      to,
      reason,
      status: 'unresolved'
    };
    
    try {
      await this.db.dataGaps.updateOne(
        { symbol, interval, from, to },
        { $set: gap },
        { upsert: true }
      );
      
      logger.warn('Data gap logged', { symbol, interval, from, to, reason });
      
    } catch (error) {
      logger.error('Failed to log data gap', { error, symbol, interval, from, to });
      throw error;
    }
  }
  
  /**
   * Resolve a data gap
   */
  public async resolveDataGap(
    symbol: string,
    interval: '1m' | '1h' | '1d',
    from: Date,
    to: Date
  ): Promise<void> {
    try {
      await this.db.dataGaps.updateOne(
        { symbol, interval, from, to },
        { $set: { status: 'resolved' } }
      );
      
      logger.info('Data gap resolved', { symbol, interval, from, to });
      
    } catch (error) {
      logger.error('Failed to resolve data gap', { error, symbol, interval, from, to });
      throw error;
    }
  }
  
  /**
   * Get unresolved data gaps
   */
  public async getUnresolvedGaps(): Promise<DataGap[]> {
    try {
      return await this.db.dataGaps
        .find({ status: 'unresolved' })
        .sort({ from: 1 })
        .toArray();
    } catch (error) {
      logger.error('Failed to get unresolved gaps', { error });
      throw error;
    }
  }
  
  /**
   * Get recent job failures
   */
  public async getRecentFailures(
    job?: string,
    hours: number = 24
  ): Promise<JobAudit[]> {
    try {
      const since = new Date(Date.now() - hours * 60 * 60 * 1000);
      
      const filter: any = {
        status: 'error',
        runAt: { $gte: since }
      };
      
      if (job) {
        filter.job = job;
      }
      
      return await this.db.jobsAudit
        .find(filter)
        .sort({ runAt: -1 })
        .toArray();
        
    } catch (error) {
      logger.error('Failed to get recent failures', { error, job, hours });
      throw error;
    }
  }
  
  /**
   * Get job statistics
   */
  public async getJobStats(job: string, hours: number = 24): Promise<any> {
    try {
      const since = new Date(Date.now() - hours * 60 * 60 * 1000);
      
      const pipeline = [
        {
          $match: {
            job,
            runAt: { $gte: since }
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            avgDuration: { $avg: '$duration_ms' },
            totalRecords: { $sum: '$records' }
          }
        }
      ];
      
      return await this.db.jobsAudit.aggregate(pipeline).toArray();
      
    } catch (error) {
      logger.error('Failed to get job stats', { error, job, hours });
      throw error;
    }
  }
}
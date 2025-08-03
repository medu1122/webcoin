import { MongoClient, Db, Collection } from 'mongodb';
import { config, COLLECTION_NAMES } from '../config';
import logger from '../utils/logger';
import { 
  PriceData, 
  Symbol, 
  JobAudit, 
  DataGap, 
  FeaturesHourly, 
  FeaturesDaily, 
  MarketInsights 
} from '../types';

export class Database {
  private static instance: Database;
  private client: MongoClient;
  private db!: Db; // Use definite assignment assertion
  
  private constructor() {
    this.client = new MongoClient(config.mongoUri);
  }
  
  public static getInstance(): Database {
    if (!Database.instance) {
      Database.instance = new Database();
    }
    return Database.instance;
  }
  
  public async connect(): Promise<void> {
    try {
      await this.client.connect();
      this.db = this.client.db();
      logger.info('Connected to MongoDB', { uri: config.mongoUri });
      
      // Create indexes
      await this.createIndexes();
      
    } catch (error) {
      logger.error('Failed to connect to MongoDB', { error });
      throw error;
    }
  }
  
  public async disconnect(): Promise<void> {
    await this.client.close();
    logger.info('Disconnected from MongoDB');
  }
  
  private async createIndexes(): Promise<void> {
    try {
      logger.info('Creating database indexes...');
      
      // Prices collections - unique {symbol, t}
      await this.db.collection(COLLECTION_NAMES.PRICES_1M)
        .createIndex({ symbol: 1, t: 1 }, { unique: true });
      await this.db.collection(COLLECTION_NAMES.PRICES_1H)
        .createIndex({ symbol: 1, t: 1 }, { unique: true });
      await this.db.collection(COLLECTION_NAMES.PRICES_1D)
        .createIndex({ symbol: 1, t: 1 }, { unique: true });
      
      // Features collections - unique {symbol, t}
      await this.db.collection(COLLECTION_NAMES.FEATURES_HOURLY)
        .createIndex({ symbol: 1, t: 1 }, { unique: true });
      await this.db.collection(COLLECTION_NAMES.FEATURES_DAILY)
        .createIndex({ symbol: 1, t: 1 }, { unique: true });
      
      // Market insights - {frame, t}
      await this.db.collection(COLLECTION_NAMES.MARKET_INSIGHTS)
        .createIndex({ frame: 1, t: 1 });
      
      // Symbols - unique {symbol}
      await this.db.collection(COLLECTION_NAMES.SYMBOLS)
        .createIndex({ symbol: 1 }, { unique: true });
      
      // Jobs audit - {job, runAt desc}
      await this.db.collection(COLLECTION_NAMES.JOBS_AUDIT)
        .createIndex({ job: 1, runAt: -1 });
      
      // Data gaps - {symbol, interval, from}
      await this.db.collection(COLLECTION_NAMES.DATA_GAPS)
        .createIndex({ symbol: 1, interval: 1, from: 1 });
      
      logger.info('Database indexes created successfully');
      
    } catch (error) {
      logger.error('Failed to create database indexes', { error });
      throw error;
    }
  }
  
  // Collection getters
  public get prices1m(): Collection<PriceData> {
    return this.db.collection(COLLECTION_NAMES.PRICES_1M);
  }
  
  public get prices1h(): Collection<PriceData> {
    return this.db.collection(COLLECTION_NAMES.PRICES_1H);
  }
  
  public get prices1d(): Collection<PriceData> {
    return this.db.collection(COLLECTION_NAMES.PRICES_1D);
  }
  
  public get featuresHourly(): Collection<FeaturesHourly> {
    return this.db.collection(COLLECTION_NAMES.FEATURES_HOURLY);
  }
  
  public get featuresDaily(): Collection<FeaturesDaily> {
    return this.db.collection(COLLECTION_NAMES.FEATURES_DAILY);
  }
  
  public get marketInsights(): Collection<MarketInsights> {
    return this.db.collection(COLLECTION_NAMES.MARKET_INSIGHTS);
  }
  
  public get symbols(): Collection<Symbol> {
    return this.db.collection(COLLECTION_NAMES.SYMBOLS);
  }
  
  public get jobsAudit(): Collection<JobAudit> {
    return this.db.collection(COLLECTION_NAMES.JOBS_AUDIT);
  }
  
  public get dataGaps(): Collection<DataGap> {
    return this.db.collection(COLLECTION_NAMES.DATA_GAPS);
  }
  
  public getDatabase(): Db {
    return this.db;
  }
}
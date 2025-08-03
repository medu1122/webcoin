import { Database } from './connection';
import { SYMBOLS } from '../config';
import logger from '../utils/logger';
import { Symbol } from '../types';

export class SeedService {
  private db: Database;
  
  constructor() {
    this.db = Database.getInstance();
  }
  
  public async seedSymbols(): Promise<void> {
    try {
      logger.info('Seeding symbols data...');
      
      const symbolsToSeed: Symbol[] = Object.values(SYMBOLS);
      
      for (const symbol of symbolsToSeed) {
        await this.db.symbols.updateOne(
          { symbol: symbol.symbol },
          { $set: symbol },
          { upsert: true }
        );
        
        logger.info(`Seeded symbol: ${symbol.symbol}`, { symbol });
      }
      
      logger.info('Symbols seeding completed', { 
        count: symbolsToSeed.length 
      });
      
    } catch (error) {
      logger.error('Failed to seed symbols', { error });
      throw error;
    }
  }
  
  public async getSymbols(): Promise<Symbol[]> {
    try {
      return await this.db.symbols.find({}).toArray();
    } catch (error) {
      logger.error('Failed to get symbols', { error });
      throw error;
    }
  }
  
  public async getSymbol(symbol: string): Promise<Symbol | null> {
    try {
      return await this.db.symbols.findOne({ symbol });
    } catch (error) {
      logger.error('Failed to get symbol', { error, symbol });
      throw error;
    }
  }
}
import http from 'http';
import url from 'url';
import { ApiRoutes } from './routes';
import logger from '../utils/logger';

export class ApiServer {
  private server: http.Server;
  private routes: ApiRoutes;
  private port: number;
  
  constructor(port: number = 3000) {
    this.port = port;
    this.routes = new ApiRoutes();
    this.server = http.createServer(this.handleRequest.bind(this));
  }
  
  public start(): Promise<void> {
    return new Promise((resolve) => {
      this.server.listen(this.port, () => {
        logger.info(`API server listening on port ${this.port}`);
        resolve();
      });
    });
  }
  
  public stop(): Promise<void> {
    return new Promise((resolve) => {
      this.server.close(() => {
        logger.info('API server stopped');
        resolve();
      });
    });
  }
  
  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    
    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }
    
    try {
      const parsedUrl = url.parse(req.url || '', true);
      const pathname = parsedUrl.pathname || '';
      const query = parsedUrl.query;
      
      logger.debug('API request', { method: req.method, pathname, query });
      
      let result: any;
      
      // Route handling
      if (req.method === 'GET') {
        if (pathname === '/health') {
          result = await this.routes.getHealth();
        }
        else if (pathname === '/status') {
          result = await this.routes.getSystemStatus();
        }
        else if (pathname === '/symbols') {
          result = await this.routes.getSymbols();
        }
        else if (pathname.startsWith('/market/timeseries/')) {
          const symbol = pathname.split('/')[3];
          const params = {
            symbol,
            interval: query.interval as any,
            from: query.from as string,
            to: query.to as string,
            limit: query.limit ? parseInt(query.limit as string) : undefined
          };
          result = await this.routes.getTimeseries(params);
        }
        else if (pathname.startsWith('/market/features/')) {
          const symbol = pathname.split('/')[3];
          const params = {
            symbol,
            frame: query.frame as any,
            window: query.window ? parseInt(query.window as string) : undefined
          };
          result = await this.routes.getFeatures(params);
        }
        else if (pathname === '/market/summary') {
          const params = {
            frame: query.frame as any,
            limit: query.limit ? parseInt(query.limit as string) : undefined
          };
          result = await this.routes.getMarketSummary(params);
        }
        else {
          this.sendError(res, 404, 'Not Found');
          return;
        }
      }
      else {
        this.sendError(res, 405, 'Method Not Allowed');
        return;
      }
      
      this.sendSuccess(res, result);
      
    } catch (error) {
      logger.error('API request failed', { 
        error: error instanceof Error ? error.message : error,
        url: req.url,
        method: req.method
      });
      
      this.sendError(res, 500, error instanceof Error ? error.message : 'Internal Server Error');
    }
  }
  
  private sendSuccess(res: http.ServerResponse, data: any): void {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(200);
    res.end(JSON.stringify({
      success: true,
      data,
      timestamp: new Date().toISOString()
    }));
  }
  
  private sendError(res: http.ServerResponse, statusCode: number, message: string): void {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(statusCode);
    res.end(JSON.stringify({
      success: false,
      error: message,
      timestamp: new Date().toISOString()
    }));
  }
}
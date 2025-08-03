# Crypto Data Service

24/7 Cryptocurrency data service for BTC/ETH/BNB with real-time updates, historical backfill, and market insights.

## Features

- **Real-time Data Collection**: 1-minute price updates from Binance
- **Historical Backfill**: 
  - Daily prices: 3-5 years (CoinGecko)
  - Hourly prices: 12-24 months (CoinGecko) 
  - 1-minute prices: 60-90 days (Binance)
- **Data Processing**: Automatic downsampling (1m→1h→1d)
- **Technical Features**: SMA/EMA, volatility, percentage changes, volume ratios
- **Market Insights**: Breakout detection, volume spikes, market summaries
- **Monitoring**: Job auditing, data gap detection, automatic retries
- **REST API**: Query price data, features, and insights

## Quick Start

### Using Docker (Recommended)

1. Clone the repository:
```bash
git clone <repository-url>
cd crypto-data-service
```

2. Start the services:
```bash
docker-compose up -d
```

3. Check service health:
```bash
curl http://localhost:3000/health
```

### Manual Installation

1. Install dependencies:
```bash
npm install
```

2. Copy environment variables:
```bash
cp env.example .env
```

3. Update `.env` with your MongoDB connection string:
```bash
MONGO_URI=mongodb://localhost:27017/coin_data
```

4. Build and start:
```bash
npm run build
npm start
```

## API Endpoints

### System Status
- `GET /health` - Health check
- `GET /status` - Detailed system status
- `GET /symbols` - Available symbols

### Market Data
- `GET /market/timeseries/:symbol?interval=1m|1h|1d&from=&to=` - OHLCV price data
- `GET /market/features/:symbol?frame=1h|1d&window=30` - Technical features
- `GET /market/summary?frame=1h|1d` - Market insights and breakouts

### Examples

```bash
# Get BTC 1-hour data for last 24 hours
curl "http://localhost:3000/market/timeseries/BTC?interval=1h&from=2025-01-01T00:00:00Z&to=2025-01-02T00:00:00Z"

# Get ETH daily features
curl "http://localhost:3000/market/features/ETH?frame=1d&window=30"

# Get market summary
curl "http://localhost:3000/market/summary?frame=1d"
```

## Database Schema

### Collections

#### Price Data
- `prices_1m` - 1-minute OHLCV data (60-90 days retention)
- `prices_1h` - 1-hour OHLCV data (12-24 months retention)  
- `prices_1d` - Daily OHLCV data (3-5 years retention)

#### Features
- `features_hourly` - Hourly technical indicators
- `features_daily` - Daily technical indicators

#### Insights
- `market_insights` - Breakouts, volume spikes, market summaries

#### System
- `symbols` - Symbol metadata (BTC/ETH/BNB)
- `jobs_audit` - Job execution logs
- `data_gaps` - Missing data tracking

### Document Structure

```javascript
// Price Data
{
  "symbol": "BTC",
  "t": { "$date": "2025-01-01T10:00:00Z" },
  "o": 64600,  // open
  "h": 64750,  // high  
  "l": 64550,  // low
  "c": 64720,  // close
  "v": 530.12  // volume
}

// Daily Features
{
  "symbol": "ETH", 
  "t": { "$date": "2025-01-01T00:00:00Z" },
  "pct_1d": 0.018,      // 1-day % change
  "pct_7d": 0.073,      // 7-day % change
  "sma20": 3450.3,      // 20-day SMA
  "ema20": 3458.1,      // 20-day EMA
  "hh20": 3520.0,       // 20-day highest high
  "ll20": 3305.0,       // 20-day lowest low
  "volatility_30d": 0.62, // 30-day volatility
  "volume_ratio_7d": 2.1  // 7-day volume ratio
}

// Market Insights
{
  "frame": "1d",
  "t": { "$date": "2025-01-01T00:05:00Z" },
  "breakouts": { "up": ["ETH"], "down": [] },
  "volume_spike": ["BNB"],
  "summary": [
    { "symbol": "BTC", "pct_1d": 0.012, "pct_7d": 0.034 }
  ]
}
```

## Scheduled Jobs

### Real-time Updates
- **Every 1 minute**: Fetch latest 1m prices from Binance
- **Every hour (02 minutes past)**: Downsample 1m→1h, calculate hourly features, generate hourly insights
- **Daily (00:05 UTC)**: Downsample 1h→1d, calculate daily features, generate daily insights

### Monitoring
- **Every 15 minutes**: Check for job failures and data gaps, attempt gap resolution

## Data Sources

### Binance API
- **Endpoint**: `/api/v3/klines`
- **Usage**: 1-minute price data, real-time updates
- **Rate Limit**: 1000 requests/minute
- **Symbols**: BTCUSDT, ETHUSDT, BNBUSDT

### CoinGecko API  
- **Endpoint**: `/coins/{id}/market_chart/range`
- **Usage**: Historical hourly/daily data
- **Rate Limit**: 45 requests/minute (free tier)
- **Coins**: bitcoin, ethereum, binancecoin

## Architecture

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   Binance API   │    │   CoinGecko API  │    │   MongoDB       │
│   (1m prices)   │    │   (1h/1d prices) │    │   (Storage)     │
└─────────┬───────┘    └─────────┬────────┘    └─────────┬───────┘
          │                      │                       │
          └──────────────────────┼───────────────────────┘
                                 │
                    ┌────────────▼──────────────┐
                    │     Crypto Data Service   │
                    │                           │
                    │  ┌─────────────────────┐  │
                    │  │   Cron Scheduler    │  │
                    │  │   - 1m updates      │  │
                    │  │   - 1h processing   │  │
                    │  │   - 1d processing   │  │
                    │  └─────────────────────┘  │
                    │                           │
                    │  ┌─────────────────────┐  │
                    │  │   Data Pipeline     │  │
                    │  │   - Backfill        │  │
                    │  │   - Downsample      │  │
                    │  │   - Features        │  │
                    │  │   - Insights        │  │
                    │  └─────────────────────┘  │
                    │                           │
                    │  ┌─────────────────────┐  │
                    │  │   REST API          │  │
                    │  │   - Timeseries      │  │
                    │  │   - Features        │  │
                    │  │   - Insights        │  │
                    │  └─────────────────────┘  │
                    └───────────────────────────┘
```

## Development

### Prerequisites
- Node.js 18+
- MongoDB 7.0+
- TypeScript

### Commands
```bash
# Development
npm run dev         # Start with hot reload
npm run build       # Build TypeScript
npm run lint        # Run ESLint

# Manual Operations  
npm start                    # Start service
node dist/index.js backfill  # Run backfill only
node dist/index.js status    # Check data status

# Docker
docker-compose up -d         # Start all services
docker-compose logs -f       # View logs
docker-compose down          # Stop services
```

### Environment Variables

```bash
# Database
MONGO_URI=mongodb://localhost:27017/coin_data

# API Endpoints
BINANCE_BASE=https://api.binance.com
COINGECKO_BASE=https://api.coingecko.com/api/v3

# Configuration
TZ=UTC
RETRY_MAX=3
RETRY_BACKOFF_MS=1000
LOG_LEVEL=info

# Backfill Periods
BACKFILL_1D_YEARS=3
BACKFILL_1H_MONTHS=12  
BACKFILL_1M_DAYS=60
```

## Monitoring

### Health Checks
- Service health: `GET /health`
- System status: `GET /status`
- Database connection monitoring
- Job failure detection
- Data gap tracking

### Logging
- Structured JSON logging with Winston
- Log levels: error, warn, info, debug
- Log files: `logs/error.log`, `logs/combined.log`
- Console output with colors

### Alerts
- Recent job failures (24h)
- Unresolved data gaps
- API rate limit issues
- Database connection problems

## Production Deployment

### VPS Setup
```bash
# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sh get-docker.sh

# Clone and start
git clone <repository-url>
cd crypto-data-service
docker-compose up -d

# Setup log rotation
sudo logrotate -d docker-compose.yml
```

### Monitoring Stack (Optional)
Add Grafana + Prometheus for advanced monitoring:

```yaml
# Add to docker-compose.yml
  grafana:
    image: grafana/grafana:latest
    ports:
      - "3001:3000"
    volumes:
      - grafana_data:/var/lib/grafana
```

## Acceptance Criteria ✅

- ✅ **Historical Data**: 3+ years daily, 12+ months hourly, 60+ days 1-minute
- ✅ **Unique Indexes**: `{symbol, t}` prevents duplicates on backfill reruns  
- ✅ **Technical Features**: %Δ, volatility, SMA/EMA, HH20/LL20, volume ratios
- ✅ **Market Insights**: Breakout detection, volume spike alerts for 1h/1d timeframes
- ✅ **24/7 Operations**: Cron jobs (1m/1h/1d), job auditing, automatic gap resolution
- ✅ **Monitoring**: Jobs audit logging, data gap detection and resolution

## License

MIT License - see LICENSE file for details.
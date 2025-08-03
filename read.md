this is database struct (mongodb)

url:mongodb://localhost:27017/
name:thinh
dbname : coin_data

collection 

prices_1m
{
  "symbol": "BTC",
  "t": { "$date": "2025-08-02T10:00:00Z" },
  "o": 64600,
  "h": 64750,
  "l": 64550,
  "c": 64720,
  "v": 530.12
}

prices_1h
{
  "symbol": "ETH",
  "t": { "$date": "2025-08-02T10:00:00Z" },
  "o": 3450.1, "h": 3479.9, "l": 3422.0, "c": 3475.0, "v": 12890.5
}

prices_1d
{
  "symbol": "BNB",
  "t": { "$date": "2025-08-01T00:00:00Z" },
  "o": 570.2, "h": 582.0, "l": 565.0, "c": 579.8, "v": 934123.7
}

symbols
{
  "symbol": "ETH",
  "name": "Ethereum",
  "coingecko_id": "ethereum",
  "binance_symbol": "ETHUSDT",
  "decimals": 18,
  "aliases": ["WETH", "ETH"]
}

jobs_audit
{
  "job": "backfill_prices_1d",
  "symbol": "BTC",
  "interval": "1d",
  "start": { "$date": "2025-08-01T00:00:00Z" },
  "end":   { "$date": "2025-08-02T00:00:00Z" },
  "status": "success",
  "records": 30,
  "duration_ms": 512,
  "error": null,
  "runAt": { "$date": "2025-08-02T01:00:00Z" }
}

data_gaps
{
  "symbol": "BNB",
  "interval": "1h",
  "from":   { "$date": "2025-07-31T22:00:00Z" },
  "to":     { "$date": "2025-07-31T23:00:00Z" },
  "reason": "API timeout",
  "status": "unresolved"
}

Gợi ý index (Mongo shell hoặc mongosh)
js
Copy
Edit
db.prices_1m.createIndex({ symbol: 1, t: 1 }, { unique: true });
db.prices_1h.createIndex({ symbol: 1, t: 1 }, { unique: true });
db.prices_1d.createIndex({ symbol: 1, t: 1 }, { unique: true });

db.symbols.createIndex({ symbol: 1 }, { unique: true });

db.jobs_audit.createIndex({ job: 1, runAt: -1 });
db.data_gaps.createIndex({ symbol: 1, interval: 1, from: 1 });
Lưu ý:

Luôn dùng UTC trong chuỗi ISO khi đặt vào "$date".

Nếu bạn thích epoch milli-seconds: {"t":{"$date": 1751431200000}} cũng hợp lệ.

Upsert theo {symbol, t} để job backfill chạy lại không sinh trùng.


prompt

Mục tiêu
Xây dựng dịch vụ chạy 24/7 trên VPS để:

Backfill lịch sử giá OHLCV cho BTC/ETH/BNB (1d: 3–5 năm, 1h: 12–24 tháng, 1m: 60–90 ngày).

Cập nhật liên tục dữ liệu 1m từ Binance, downsample thành 1h/1d.

Tiền tính features (hourly/daily) và tổng hợp market_insights (breakout, volume spike…).

Lưu vào MongoDB theo schema chuẩn, timestamp dùng BSON Extended JSON $date (UTC)

✅ Ràng buộc & yêu cầu kỹ thuật
Ngôn ngữ: Node.js (TypeScript ưu tiên nhưng không bắt buộc).

DB: MongoDB; tạo index { symbol: 1, t: 1 } unique cho prices_*.

Timestamp: tất cả dùng UTC, field thời gian { "$date": "YYYY-MM-DDTHH:mm:ssZ" }.

Idempotent: mọi ghi dữ liệu phải upsert theo {symbol, t}.

Rate limit: có retry + backoff; log job vào jobs_audit; phát hiện thiếu nến → ghi data_gaps.

Môi trường: Dockerfile + docker-compose (Mongo/Redis nếu dùng queue).


Collections bắt buộc (Giai đoạn 1)
prices_1m – OHLCV phút (retention 60–90 ngày)

prices_1h – OHLCV giờ (retention 12–24 tháng)

prices_1d – OHLCV ngày (retention 3–5 năm)

features_hourly – pct change, volatility ngắn hạn, volume_ratio…

features_daily – SMA/EMA, %Δ 1d/7d, HH20/LL20, volatility_30d…

market_insights – top biến động/breakout/volume spike theo 1h/1d

symbols – metadata (coingecko_id, binance_symbol, decimals, aliases)

jobs_audit – log job (start/end/status/error/duration)

data_gaps – log khoảng trống dữ liệu (from/to/reason/status)

Tạo index:

prices_*, features_*: { symbol: 1, t: 1 } unique

market_insights: { frame: 1, t: 1 }

symbols: { symbol: 1 } unique

jobs_audit: { job: 1, runAt: -1 }

data_gaps: { symbol: 1, interval: 1, from: 1 }

Cấu hình & biến môi trường
.env:

MONGO_URI=...

BINANCE_BASE=https://api.binance.com

COINGECKO_BASE=https://api.coingecko.com/api/v3

TZ=UTC

(Nếu có) HTTP_PROXY, RETRY_MAX, RETRY_BACKOFF_MS

Nguồn dữ liệu & phạm vi
Binance klines (1m): /api/v3/klines?symbol=BTCUSDT&interval=1m&startTime=&endTime=&limit=1000
→ backfill 60–90 ngày + cập nhật 24/7.

CoinGecko market_chart/range (hourly/daily):
/coins/{id}/market_chart/range?vs_currency=usd&from={unix}&to={unix}
→ backfill 1h (12–24 tháng) và 1d (3–5 năm).

Symbols cố định:

BTC → bitcoin, BTCUSDT

ETH → ethereum, ETHUSDT

BNB → binancecoin, BNBUSDT

Seed symbols cho BTC/ETH/BNB.

Backfill prices_1d (3–5 năm) – CoinGecko

Lặp theo cửa sổ 30–60 ngày, from/to (UNIX seconds).

Map về tài liệu {symbol, t: {"$date": ...}, o,h,l,c,v}; upsert.

Ghi jobs_audit; lỗi/thiếu → data_gaps.

Backfill prices_1h (12–24 tháng) – CoinGecko

Lặp theo cửa sổ 7–30 ngày; upsert như trên.

Backfill prices_1m (60–90 ngày) – Binance

Phân trang bằng startTime (ms) + limit=1000 cho từng symbol; upsert.

Downsample & chuẩn hóa

Job gộp 1m→1h, 1h→1d (nếu muốn đồng nhất nguồn).

Đối chiếu daily close giữa nguồn CoinGecko và dữ liệu downsample; chênh lệch > ngưỡng → log cảnh báo.

Tính features_hourly

Từ prices_1h: %Δ 1h/24h, volatility ngắn hạn (std returns n phiên), volume_ratio_7d.

Tính features_daily

Từ prices_1d: %Δ 1d/7d, SMA/EMA, HH20/LL20, volatility_30d.

Sinh market_insights (frame=1h & 1d)

Liệt kê coin có breakout (giá > HH20 hoặc < LL20), volume spike (vol_ratio > 2.0), bảng tóm tắt %Δ.

Thiết lập Cron 24/7

Mỗi 1 phút: lấy nến 1m mới (Binance) kể từ t cuối cùng; upsert prices_1m.

Mỗi 1 giờ: downsample 1m→1h; tính features_hourly; cập nhật market_insights 1h.

Mỗi ngày (UTC 00:05): downsample 1h→1d; tính features_daily; cập nhật market_insights 1d.

Thiếu nến → ghi data_gaps + worker re-backfill khoảng thiếu.

Giám sát & log

Log jobs_audit (start/end/status/duration/error).

Cảnh báo khi một job fail liên tiếp N lần hoặc data_gaps chưa resolve > X giờ.

API tối thiểu (đọc DB):

GET /market/timeseries/:symbol?interval=1m|1h|1d&from=&to=

GET /market/features/:symbol?frame=1h|1d&window=30

GET /market/summary?frame=1h|1d (đọc market_insights)

🧪 Tiêu chí nghiệm thu (Acceptance)
prices_1d: ≥ 3 năm dữ liệu cho 3 coin; prices_1h: ≥ 12 tháng; prices_1m: ≥ 60 ngày.

Index unique {symbol,t} hoạt động, chạy backfill lặp lại không sinh trùng.

features_hourly/daily có đủ các cột: %Δ, volatility, SMA/EMA, HH20/LL20, volume_ratio.

market_insights sinh được list breakout/volume spike hợp lý cho cả 1h và 1d.

Cron 1m/1h/1d chạy ổn ≥ 24 giờ, không gián đoạn; jobs_audit có log; data_gaps được xử lý tự động.

Ví dụ tài liệu (mẫu, dùng $date)
prices_1h

json
Copy
Edit
{
  "symbol": "BTC",
  "t": { "$date": "2025-08-02T10:00:00Z" },
  "o": 64600, "h": 64820, "l": 64480, "c": 64750, "v": 12850.42
}
features_daily

json
Copy
Edit
{
  "symbol": "ETH",
  "t": { "$date": "2025-08-02T00:00:00Z" },
  "pct_1d": 0.018,
  "pct_7d": 0.073,
  "sma20": 3450.3,
  "ema20": 3458.1,
  "hh20": 3520.0,
  "ll20": 3305.0,
  "volatility_30d": 0.62,
  "volume_ratio_7d": 2.1
}
market_insights

json
Copy
Edit
{
  "frame": "1d",
  "t": { "$date": "2025-08-02T00:05:00Z" },
  "breakouts": { "up": ["ETH"], "down": [] },
  "volume_spike": ["BNB"],
  "summary": [
    { "symbol": "BTC", "pct_1d": 0.012, "pct_7d": 0.034 },
    { "symbol": "ETH", "pct_1d": 0.018, "pct_7d": 0.073 },
    { "symbol": "BNB", "pct_1d": -0.006, "pct_7d": 0.028 }
  ]
}

 Seed symbols (BTC/ETH/BNB)

 Viết 3 job backfill: 1d (CG), 1h (CG), 1m (Binance)

 Upsert + UTC $date, log jobs_audit, quản lý data_gaps

 Downsample + tính features_*

 Sinh market_insights 1h/1d

 Cron 1m/1h/1d + monitoring
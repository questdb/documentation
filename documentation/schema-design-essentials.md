---
title: Schema design
sidebar_label: Schema design
description:
  Learn how to design efficient schemas in QuestDB. Covers timestamps,
  partitioning, data types, deduplication, and retention strategies.
---

New to QuestDB? This guide covers the essential concepts for designing efficient time-series tables.

## Your first table

Here's a minimal, well-designed QuestDB table:

```questdb-sql
CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    side SYMBOL,
    price DOUBLE,
    quantity DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

Key elements:
- **`TIMESTAMP(timestamp)`** — designates the time column (required for time-series)
- **`PARTITION BY DAY`** — splits data into daily partitions for efficient queries
- **`SYMBOL`** — optimized type for categorical data like tickers

## Designated timestamp

Every time-series table needs a **designated timestamp**. This column:

- Determines physical storage order (data is sorted by this column)
- Enables partition pruning (queries skip irrelevant time ranges)
- Powers time-series functions like `SAMPLE BY` and `LATEST ON`

```questdb-sql
CREATE TABLE market_data (
    ts TIMESTAMP,        -- Will be the designated timestamp
    symbol SYMBOL,
    price DOUBLE
) TIMESTAMP(ts) PARTITION BY DAY;
```

Without a designated timestamp, you lose most of QuestDB's performance benefits.

See [Designated Timestamp](/docs/concepts/designated-timestamp/) for details.

## Partitioning

Partitioning splits your table into time-based chunks. Target 30-80 million
rows per partition for tables with average-sized rows. Tables with many
columns should aim for the lower end; tables with few columns can go higher.
Choose the interval based on your data volume:

| Data volume | Recommended partition |
|-------------|----------------------|
| > 2 billion rows/day | `30 MINUTES` or less |
| 1-2 billion rows/day | `HOUR` |
| 30-500 million rows/day | `DAY` |
| 5-30 million rows/day | `WEEK` |
| 1-5 million rows/day | `MONTH` |
| < 1 million rows/day | `YEAR` |

**Guidelines:**
- Too many small partitions = more filesystem operations and syscall overhead
- Too few large partitions = more data rewritten when out-of-order rows arrive

```questdb-sql
-- High-volume tick data
CREATE TABLE trades (...)
TIMESTAMP(ts) PARTITION BY DAY;

-- Lower-volume end-of-day prices
CREATE TABLE eod_prices (...)
TIMESTAMP(ts) PARTITION BY YEAR;
```

See [Partitions](/docs/concepts/partitions/) for details.

### Out-of-order writes

QuestDB accepts data in any timestamp order. Rows that arrive behind already-
committed data are merged into the correct position automatically. The cost
is write amplification, which scales with partition size and how far behind
the data arrives.

If late or replayed data is part of your workload (exchange corrections,
Kafka replay, sensor backfill), see
[Out-of-order data](/docs/concepts/out-of-order-data/) for behavior per
ingestion method and tuning guidance.

## Indexing

Index your primary filter columns to speed up `WHERE` clause queries. QuestDB
supports two index types for SYMBOL columns:

```questdb-sql
-- Default bitmap index — low overhead, good for most cases
CREATE TABLE trades (
    ts TIMESTAMP,
    symbol SYMBOL INDEX,
    price DOUBLE
) TIMESTAMP(ts) PARTITION BY DAY;

-- Posting index with covering columns — best for read-heavy, selective queries
CREATE TABLE trades (
    ts TIMESTAMP,
    symbol SYMBOL INDEX TYPE POSTING INCLUDE (price),
    price DOUBLE,
    raw_data VARCHAR  -- not in INCLUDE, read from column files
) TIMESTAMP(ts) PARTITION BY DAY;
-- The designated timestamp (ts) is automatically included in the covering index.
```

**When to choose each:**

| Scenario | Recommendation |
|----------|---------------|
| General purpose, write-heavy | Bitmap index (`INDEX`) |
| Read-heavy, filtering on symbol | Posting index (`INDEX TYPE POSTING`) |
| Frequent queries on a few columns | Posting with `INCLUDE` |
| Wide table, queries select subset | Posting with `INCLUDE` — biggest win |

The covering index (`INCLUDE`) lets queries that only select covered columns
read from compact sidecar files instead of full column files. The designated
timestamp is automatically included, so timestamp-filtered queries benefit
without explicit listing. Use `EXPLAIN` to verify your queries use the
`CoveringIndex` plan.

See [Indexes](/docs/concepts/deep-dive/indexes/) and
[Posting index](/docs/concepts/deep-dive/posting-index/) for details.

## Data types

### SYMBOL vs VARCHAR

**When to use SYMBOL:**
- Repetitive string values (stock tickers, country codes, status flags)
- Up to tens of millions of distinct values
- Columns used in `WHERE` filters or `GROUP BY`

**When to use VARCHAR:**
- Unique/high-cardinality values (hundreds of millions of distinct)
- User-generated text (comments, log messages)
- UUIDs (though the `UUID` type is better)

**Why it matters:**
- SYMBOL uses dictionary encoding (integer lookups vs string comparisons)
- Faster filtering, faster grouping, less storage

```questdb-sql
CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol SYMBOL,       -- Stock ticker: AAPL, GOOGL, etc.
    side SYMBOL,         -- BUY or SELL
    price DOUBLE,
    quantity DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

See [Symbol](/docs/concepts/symbol/) for details.

### Timestamps

QuestDB stores all timestamps in **UTC** with microsecond precision.

```questdb-sql
CREATE TABLE trades (
    ts TIMESTAMP,              -- Microsecond precision (recommended)
    exchange_ts TIMESTAMP_NS,  -- Nanosecond precision (if needed)
    symbol SYMBOL,
    price DOUBLE
) TIMESTAMP(ts);
```

Use `TIMESTAMP` unless you specifically need nanosecond precision.

For timezone handling at query time, see
[Working with Timestamps and Timezones](/docs/concepts/timestamps-timezones/).

### Other types

| Type | Use case |
|------|----------|
| `VARCHAR` | Free-text strings |
| `DOUBLE` / `FLOAT` | Floating point numbers |
| `DECIMAL(precision, scale)` | Exact decimal numbers (financial data) |
| `LONG` / `INT` / `SHORT` | Integers |
| `BOOLEAN` | True/false flags |
| `UUID` | Unique identifiers (more efficient than VARCHAR) |
| `IPv4` | IP addresses |
| `BINARY` | Binary data |
| `ARRAY` | N-dimensional arrays (e.g. `DOUBLE[3][4]`) |

**Numeric type storage sizes:**

| Type | Storage | Range |
|------|---------|-------|
| `BYTE` | 8 bits | -128 to 127 |
| `SHORT` | 16 bits | -32,768 to 32,767 |
| `INT` | 32 bits | -2.1B to 2.1B |
| `LONG` | 64 bits | -9.2E18 to 9.2E18 |
| `FLOAT` | 32 bits | Single precision IEEE 754 |
| `DOUBLE` | 64 bits | Double precision IEEE 754 |
| `DECIMAL` | 1-32 bytes | [Variable based on precision](/docs/query/datatypes/decimal/#storage) |

Choose the smallest type that fits your data to save storage.

For arrays and geospatial data, see [Data Types](/docs/query/datatypes/overview/).

### STRING vs VARCHAR

QuestDB has two string types:

| Type | Encoding | Status |
|------|----------|--------|
| `VARCHAR` | UTF-8 | Recommended |
| `STRING` | UTF-16 | Legacy, not recommended |

**Always use `VARCHAR` for new tables.** The `STRING` type exists for backward
compatibility but is less efficient. If you have existing tables with `STRING`
columns, they will continue to work, but consider migrating to `VARCHAR` when
convenient.

## Deduplication

QuestDB allows duplicates by default. To enforce uniqueness, use `DEDUP UPSERT KEYS`:

```questdb-sql
CREATE TABLE quotes (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    bid DOUBLE,
    ask DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY
DEDUP UPSERT KEYS(timestamp, symbol);
```

When a row arrives with the same `timestamp` and `symbol`, the old row is replaced.
To keep the first row and discard later duplicates instead, declare
`DEDUP SKIP KEYS(timestamp, symbol)`.

**Deduplication has no noticeable performance penalty.**

See [Deduplication](/docs/concepts/deduplication/) for details.

## Data retention with TTL

QuestDB doesn't support individual row deletes. Instead, use TTL to automatically
drop old partitions:

```questdb-sql
CREATE TABLE tick_data (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE,
    size LONG
) TIMESTAMP(timestamp) PARTITION BY DAY TTL 90 DAYS;
```

This keeps the last 90 days of data and automatically removes older partitions.

See [TTL](/docs/concepts/ttl/) for details.

## Materialized views

For frequently-run aggregations, pre-compute results with materialized views:

```questdb-sql
CREATE MATERIALIZED VIEW ohlc_1h AS
  SELECT
    timestamp,
    symbol,
    first(price) as open,
    max(price) as high,
    min(price) as low,
    last(price) as close,
    sum(quantity) as volume
  FROM trades
  SAMPLE BY 1h;
```

QuestDB automatically refreshes the view as new data arrives. Queries against
the view are instant regardless of base table size.

See [Materialized Views](/docs/concepts/materialized-views/) for details.

## Views

When query performance is acceptable, or for less frequent queries where you don't need materialization, use views to abstract complex queries:

```questdb-sql
CREATE VIEW recent_trades AS (
  SELECT * FROM trades
  WHERE timestamp > dateadd('d', -7, now())
);
```

Views can be parameterized using `DECLARE OVERRIDABLE`:

```questdb-sql
CREATE VIEW trades_above AS (
  DECLARE OVERRIDABLE @min_price := 100
  SELECT * FROM trades WHERE price >= @min_price
);

-- Override at query time
DECLARE @min_price := 500 SELECT * FROM trades_above;
```

See [Views](/docs/concepts/views/) for details.

## Common mistakes

### Using VARCHAR for categorical data

```questdb-sql
-- Bad: VARCHAR for repeated values
CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol VARCHAR,        -- Slow filtering and grouping
    ...
);

-- Good: SYMBOL for categorical data
CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol SYMBOL,         -- Fast filtering and grouping
    ...
);
```

### Wrong partition size

```questdb-sql
-- Bad: Yearly partitions for high-volume data
CREATE TABLE trades (...)
PARTITION BY YEAR;          -- Partitions will be huge

-- Good: Match partition size to data volume
CREATE TABLE trades (...)
PARTITION BY DAY;
```

### Forgetting the designated timestamp

```questdb-sql
-- Bad: No designated timestamp
CREATE TABLE trades (
    ts TIMESTAMP,
    price DOUBLE
);

-- Good: Explicit designated timestamp
CREATE TABLE trades (
    ts TIMESTAMP,
    price DOUBLE
) TIMESTAMP(ts);
```

## Schema changes

Some properties **cannot be changed** after table creation:

| Property | Can modify? |
|----------|-------------|
| Designated timestamp column | No |
| Partitioning strategy | No |
| Add new columns | Yes |
| Drop columns | Yes |
| Rename columns | Yes |
| Change column type | Limited |

To change immutable properties, create a new table and migrate data:

```questdb-sql
-- 1. Create new table with desired schema
CREATE TABLE trades_new (...) PARTITION BY HOUR;

-- 2. Copy data
INSERT INTO trades_new SELECT * FROM trades;

-- 3. Swap tables
DROP TABLE trades;
RENAME TABLE trades_new TO trades;
```

## Multi-tenancy

QuestDB uses a **single database per instance**. For multi-tenant applications,
use table name prefixes:

```questdb-sql
-- Client-specific tables
CREATE TABLE acme_trades (...);
CREATE TABLE globex_trades (...);

-- Environment and region tables
CREATE TABLE prod_us_trades (...);
CREATE TABLE prod_eu_trades (...);
CREATE TABLE staging_trades (...);

-- Asset class tables
CREATE TABLE equities_trades (...);
CREATE TABLE fx_trades (...);
CREATE TABLE crypto_trades (...);
```

**Naming conventions:**
- Use consistent prefixes: `{client}_`, `{env}_{region}_`, `{asset_class}_`
- Keep names lowercase with underscores
- Consider query patterns when choosing prefix granularity

With [QuestDB Enterprise](/docs/security/rbac/), you can enforce per-table
permissions for access control.

## PostgreSQL compatibility

QuestDB supports the [PostgreSQL wire protocol](/docs/connect/compatibility/pgwire/overview/),
so most PostgreSQL client libraries work. However, QuestDB is not PostgreSQL:

- No `PRIMARY KEY`, `FOREIGN KEY`, or `NOT NULL` constraints
- Limited system catalog compatibility
- Some PostgreSQL functions may not be available

## Migrating from other databases

<details>
<summary>PostgreSQL / TimescaleDB</summary>

```questdb-sql
-- PostgreSQL
CREATE TABLE metrics (
    timestamp TIMESTAMP PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    value DOUBLE PRECISION NOT NULL
);
INSERT INTO metrics VALUES (...)
ON CONFLICT (timestamp) DO UPDATE SET value = EXCLUDED.value;

-- QuestDB equivalent
CREATE TABLE metrics (
    timestamp TIMESTAMP,
    name SYMBOL,
    value DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY
DEDUP UPSERT KEYS(timestamp, name);
-- For ON CONFLICT ... DO NOTHING, use DEDUP SKIP KEYS(timestamp, name)
```

</details>

<details>
<summary>InfluxDB</summary>

```text
# InfluxDB line protocol
metrics,name=cpu,region=us value=0.64
```

```questdb-sql
-- QuestDB equivalent
CREATE TABLE metrics (
    timestamp TIMESTAMP,
    name SYMBOL,
    region SYMBOL,
    value DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

</details>

<details>
<summary>ClickHouse</summary>

```questdb-sql
-- ClickHouse
CREATE TABLE metrics (
    timestamp DateTime,
    name String,
    value Float64
) ENGINE = ReplacingMergeTree
ORDER BY (name, timestamp);

-- QuestDB equivalent
CREATE TABLE metrics (
    timestamp TIMESTAMP,
    name SYMBOL,
    value DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY
DEDUP UPSERT KEYS(timestamp, name);
```

</details>

<details>
<summary>DuckDB</summary>

```questdb-sql
-- DuckDB
CREATE TABLE metrics (
    timestamp TIMESTAMP,
    name VARCHAR,
    value DOUBLE
);

-- QuestDB equivalent
CREATE TABLE metrics (
    timestamp TIMESTAMP,
    name SYMBOL,          -- Use SYMBOL for repeated strings
    value DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

</details>

## Schema management

For schema migrations, QuestDB supports [Flyway](https://documentation.red-gate.com/fd/questdb-305791448.html).

You can also let the QuestDB
[client libraries](/docs/connect/overview/#client-libraries) create tables and
add columns on the fly for dynamic schemas, though auto-created tables use
default settings.

## Next steps

- [Quick Start](/docs/getting-started/quick-start/) — Create your first table and run queries
- [Capacity Planning](/docs/getting-started/capacity-planning/) — Size your deployment for production
- [Connect & Ingest](/docs/connect/overview/) — Load data into QuestDB
- [Materialized Views](/docs/concepts/materialized-views/) — Pre-compute aggregations for fast dashboards

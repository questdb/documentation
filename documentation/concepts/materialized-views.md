---
title: Materialized views
sidebar_label: Materialized views
description:
  Materialized views are designed to maintain the speed of your queries as you scale your data.
  Understand how to structure your queries to take advantage of this feature.
---

A materialized view is a special QuestDB table that stores the pre-computed
results of a query. Unlike [regular views](/docs/concepts/views/), which compute
their results at query time, materialized views persist their data to disk,
making them particularly efficient for expensive aggregate queries that are run
frequently.

Most materialized views summarise data. They group base rows into time buckets
with `SAMPLE BY` or a time-based `GROUP BY`. A view can also be a
[passthrough view](#passthrough-views), which copies base rows one-for-one
instead of summarising them.

## What are materialized views for?

Let's say your application ingests trade data into a table like this:

```questdb-sql title="trades table"
CREATE TABLE trades (
  symbol SYMBOL,
  side SYMBOL,
  price DOUBLE,
  amount DOUBLE,
  timestamp TIMESTAMP
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

As your QuestDB instance grows from gigabytes to terabytes, aggregation queries
become a bottleneck. A common pattern is using `SAMPLE BY` to bucket data by
time - for example, calculating notional value (price × amount) by the minute:

```questdb-sql title="SAMPLE BY query" demo
SELECT
  timestamp,
  symbol,
  side,
  sum(price * amount) AS notional
FROM trades
WHERE timestamp IN today()
SAMPLE BY 1m;
```

Thanks to partition pruning, this query only scans today's data. But even so,
aggregating millions of rows takes time - and dashboards or applications may run
this query repeatedly.

Materialized views solve this by pre-computing and storing the aggregated
results. When new data arrives, only the new rows are processed incrementally.
Querying the materialized view becomes a simple lookup rather than a
re-aggregation, making dashboard refreshes near-instant.

When you create a materialized view you register your time-based grouping
query with the QuestDB database against a base table.

![sampling into a materialized view](/images/docs/concepts/mat-view-agg.svg)

Conceptually a materialized view is an on-disk table tied to a query:
As you add new data to the base table, the materialized view will efficiently
update itself. You can then query the materialized view as a regular table
without the impact of a full table scan of the base table.

## Quick example

Create a materialized view that calculates 15-minute OHLC bars:

```questdb-sql title="Create a materialized view"
CREATE MATERIALIZED VIEW trades_ohlc_15m AS
SELECT
  timestamp,
  symbol,
  first(price) AS open,
  max(price) AS high,
  min(price) AS low,
  last(price) AS close,
  sum(amount) AS volume
FROM trades
SAMPLE BY 15m;
```

Query it like any table:

```questdb-sql title="Query the materialized view" demo
SELECT * FROM trades_ohlc_15m
WHERE timestamp IN today();
```

That's it. The view refreshes incrementally as new data arrives in `trades`.
Details on customization and options follow below.

## When to use materialized views

Materialized views are ideal for:

- **Heavy aggregations over large datasets**: Queries that scan millions of rows
- **Frequently accessed summaries**: Dashboard queries that run repeatedly
- **Historical summaries**: Data that doesn't need real-time accuracy
- **OHLC calculations**: Candlestick charts, time-bucketed analytics

Use a [live view](/docs/concepts/live-views/) instead when you need to
incrementally maintain a row-per-input window computation, such as a moving
average, running total, or ranking.

Use regular [views](/docs/concepts/views/) instead when:

- Query execution cost is acceptable for your workload
- You need parameterized queries with `DECLARE`
- You need patterns not supported by materialized views (e.g., data enrichment)
- Storage cost is a concern (materialized views consume disk space)

The key tradeoff: views execute the full query each time (multi-threaded, can
be resource-intensive), while materialized views pre-compute results so queries
become simple lookups. For dashboards with many concurrent users, running
parallel aggregations doesn't scale - materialized views reduce this to O(1)
reads on a smaller, pre-aggregated dataset.

### Not suited for: data enrichment

Materialized views support JOINs, but only in a query that aggregates. A
[passthrough view](#passthrough-views) keeps raw rows, but it can only read one
table. So neither kind lets you keep raw rows and add columns from another table
at the same time.

For example, joining aggregated trades with instrument metadata works:

```questdb-sql title="Supported: aggregation with JOIN"
CREATE MATERIALIZED VIEW trades_with_metadata AS
SELECT
  t.timestamp,
  t.symbol,
  m.description,
  sum(t.amount) AS volume
FROM trades t
JOIN instruments m ON t.symbol = m.symbol
SAMPLE BY 1h;
```

But this pattern does not work:

```questdb-sql title="Not supported: enrichment without aggregation"
-- Users try this but it won't work
CREATE MATERIALIZED VIEW enriched_trades AS
SELECT
  t.timestamp,
  t.symbol,
  t.price,
  t.amount,
  h.hourly_vwap    -- aggregated value from another table
FROM trades t
ASOF JOIN hourly_stats h ON t.symbol = h.symbol;
```

The view cannot maintain a 1:1 row mapping with the base table.

Also note: only changes to the base table (the one in `SAMPLE BY`) trigger a
refresh. Changes to joined tables do not trigger updates.

**Coming soon**: We are actively developing a new type of materialized view that
will support data enrichment use cases. Stay tuned for updates.

## Passthrough views

Not every materialized view summarises data. A **passthrough view** copies base
rows one-for-one instead of grouping them, so the view is a live copy of its base
table. You can narrow it to some columns, some rows, or both. Its query has no
`SAMPLE BY` and no time-based `GROUP BY`:

```questdb-sql title="Passthrough view: a maintained, filtered copy of trades"
CREATE MATERIALIZED VIEW trades_btc AS (
  SELECT timestamp, symbol, price, amount
  FROM trades
  WHERE symbol = 'BTC'
);
```

Use one when you want a live *slice* of a large table instead of a summary of it:

- **A narrowed copy**: one symbol, one tenant, one region, or a few columns out
  of a wide table, kept up to date automatically and queried without scanning
  the base table.
- **A place to apply row-level retention**: attach an
  [`EXPIRE ROWS`](/docs/concepts/expire-rows/) policy to keep only some of the
  view's rows. The base table is not touched.

Passthrough views refresh as new data arrives, like any other materialized view,
and accept the same `REFRESH IMMEDIATE` (the default), `REFRESH MANUAL`, and
`REFRESH EVERY` strategies. `REFRESH PERIOD` is rejected, because there are no
time buckets for a period to line up with.

### Use cases

On its own, a passthrough view is a live copy of the base table. Add an
[`EXPIRE ROWS`](/docs/concepts/expire-rows/) policy and it becomes a live
*slice*: you say which rows are worth keeping, and QuestDB keeps that set up to
date as new data arrives. The three examples below come from sensor data and
from finance, and each keeps a different kind of slice.

#### IoT: The current reading from every sensor

A building management platform records temperature and humidity from tens of
thousands of sensors, and its operations screen shows the newest reading from
each one.

A view can give every application the newest reading per sensor without requiring
each application to write its own `LATEST ON` query:

```questdb-sql title="Latest reading per sensor"
CREATE MATERIALIZED VIEW sensor_current AS (
  SELECT * FROM sensor_readings
) EXPIRE ROWS KEEP LATEST ON timestamp PARTITION BY sensor_id;
```

Applications can query `sensor_current` with a simple `SELECT` and get one row
per `sensor_id`. As the view refreshes, new readings replace older ones in query
results. QuestDB still finds the latest rows at query time, and older readings
remain on disk. This simplifies application queries; it does not by itself make
the lookup faster.

A [TTL](/docs/concepts/ttl/) can limit disk usage by removing old partitions.
However, if a sensor stops reporting, TTL can remove its last reading too. Use TTL
only if it is acceptable for sensors with no recent readings to disappear from
results.

#### Finance: Options that have not expired yet

A market maker quotes an options chain where contracts expire every Friday, and
the pricing screen must never show a contract that has already expired.

That rule cannot go in the view's query. The query runs when rows are written
into the view, and it is not allowed to call `now()`, so there is no way to say
"expiry is still in the future" in a `WHERE` clause. An `EXPIRE ROWS WHEN`
condition is checked on every read, which is exactly what this case needs:

```questdb-sql title="Options that have not expired yet"
CREATE MATERIALIZED VIEW options_live AS (
  SELECT * FROM options_quotes
) EXPIRE ROWS WHEN expiry < now();
```

Contracts drop out of `options_live` as they expire. There is no job to schedule
and nothing to recreate.

There is one thing to note, about disk space rather than results. QuestDB only
deletes expired rows when it can be sure a row, once expired, can never come
back. It can be sure of that for a cutoff on the view's designated timestamp,
which only moves forward. `expiry` is a different column, so QuestDB plays it
safe: expired contracts disappear from queries right away, but their rows stay on
disk. Add a [TTL](/docs/concepts/ttl/) to get that space back, and see
[when expired rows are deleted from disk](/docs/concepts/expire-rows/#monotonicity-and-cleanup-safety).

#### Finance: The largest trades per symbol

A surveillance desk watches for block trades and wants the ten biggest prints
for every instrument on hand at all times.

A trade does not change once it has happened, so "the ten biggest so far" is a
set that only gets sharper as larger trades arrive. That is what a top-N policy
keeps:

```questdb-sql title="Ten largest trades per symbol"
CREATE MATERIALIZED VIEW trades_largest AS (
  SELECT * FROM trades
) EXPIRE ROWS KEEP 10 HIGHEST ON amount PARTITION BY symbol;
```

Applications can query `trades_largest` directly and get ten rows per symbol,
without writing the ranking in every query. When a larger trade arrives, the
smallest result may drop out. If two trades tie on `amount` for the last place,
the newer one stays (decided by the designated timestamp).

QuestDB still stores every row and works out the ranking each time you query the
view. A [TTL](/docs/concepts/ttl/) can reduce the number of rows stored and
ranked, but it changes the result from "the biggest so far" to "the biggest still
kept". See
[combining with TTL](/docs/concepts/expire-rows/#combining-with-ttl).

The ranking covers everything the view holds, not just a recent window, so
`KEEP N` fits records that stay true once written. For a value that gets replaced
later, such as a resting order that is then cancelled, use `KEEP LATEST` instead,
which tracks the current version.

### What a passthrough view inherits

A passthrough view gets its shape from the base table, not from a `SAMPLE BY`
clause:

- **Designated timestamp and partitioning** come from the base table. The query
  has to keep the designated timestamp; a query that drops it is rejected with
  `materialized view query is required to have designated timestamp`. You can
  still set `PARTITION BY` and `TTL` yourself.
- **Symbol indexes are inherited.** A base column declared `SYMBOL INDEX` stays
  indexed in the view, under whatever name the query gives it, so an indexed
  lookup on the view costs the same as on the base table. An aggregating view
  never inherits an index, because its rows are not base rows.

### Columns after base table changes {#columns-are-fixed-at-creation}

A passthrough view's columns are set when you create it, from the columns its
query produces at that moment. Like any materialized view, it
[maps query columns to view columns by name](#how-refresh-maps-columns), so a
`SELECT *` view follows later base-table column changes like this:

- A column that the base table gains, through `ALTER TABLE ... ADD COLUMN` or a
  new field in InfluxDB Line Protocol (ILP) ingestion, does not appear in the
  view. Refresh ignores it, and
  [`materialized_views()`](/docs/query/functions/meta/#materialized_views) lists
  it in `ignored_query_columns`.
- A column that the base table drops or renames holds `NULL` in the rows that
  refresh writes from then on, and `unmapped_view_columns` lists it.

The view stays valid in both cases. To include a new base-table column, add it
to the view. The `SELECT *` query already produces it, so refresh fills it from
then on:

```questdb-sql title="Include a column that the base table gained"
CREATE MATERIALIZED VIEW trades_copy AS (SELECT * FROM trades);

-- later
ALTER TABLE trades ADD COLUMN venue SYMBOL;
ALTER MATERIALIZED VIEW trades_copy ADD COLUMN venue SYMBOL;
```

Rows that the view already holds keep `NULL` in the new column. To fill them,
run a [`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) over their
time range. Rows whose base rows are gone stay `NULL`. See
[Changing a materialized view](#changing-a-materialized-view).

A query that lists its columns by name, instead of `SELECT *`, becomes invalid
at its next refresh when the base table drops or renames one of them. See
[View invalidation](#view-invalidation).

:::note Views created before QuestDB 10.3.0 and QuestDB Enterprise 4.3.0

Earlier versions stored a passthrough view's `SELECT *` expanded into the base
table's columns at creation. For such views, the `view_sql` column of
`materialized_views()` shows a column list, and the views behave like views
whose query lists its columns. From QuestDB 10.3.0 and QuestDB Enterprise 4.3.0,
a view stores `SELECT *` as written.

:::

### Which queries are passthrough

The rule is simple: each view row must match one base row. A query that reads a
single table and picks columns from it qualifies, with or without a filter:

| Query | |
| ----- | --- |
| `SELECT * FROM trades` | Passthrough |
| `SELECT timestamp, symbol, price FROM trades` | Passthrough: column subset |
| `SELECT timestamp, symbol AS ticker FROM trades` | Passthrough: aliases are fine |
| `SELECT timestamp, price * amount AS notional FROM trades` | Passthrough: a row-local expression |
| `SELECT * FROM trades WHERE symbol = 'BTC'` | Passthrough: a filter only removes rows |
| `... SAMPLE BY 1h`, or `GROUP BY` on a timestamp | Aggregating view |
| `SELECT DISTINCT ...` | Rejected |
| `... LATEST ON timestamp PARTITION BY symbol` | Rejected |
| `JOIN`, `UNION` | Rejected |
| `row_number() OVER (...)` and other window functions, also inside an expression such as `row_number() OVER (...) + 1` | Rejected |
| `LIMIT` | Rejected |
| `ORDER BY` a non-timestamp column | Rejected: the view loses its designated timestamp |

Everything in the rejected group gives a result that depends on rows *other than*
the one being written. Each refresh only sees the rows that just arrived, so it
cannot work those out correctly. A `LIMIT 100` would let in 100 rows per refresh
rather than 100 in total, and a `row_number()` would start over on each batch.

A query that is neither passthrough nor aggregating is rejected when you create
it. Most give `materialized view query requires a sampling interval, use
SAMPLE BY or GROUP BY timestamp_floor()`: the query looked like it meant to
summarise, but named no time bucket. `LIMIT` and window functions have their own
messages.

To keep only some of a passthrough view's rows over time, such as the latest per
key, the top-N per group, or rows that match a condition, attach an
[`EXPIRE ROWS`](/docs/concepts/expire-rows/) policy. That page also explains
[when to put a condition in the view's `WHERE` clause instead](/docs/concepts/expire-rows/#where-filter-or-expire-rows).

## Creating a materialized view

### Basic syntax

The simplest form requires only a `SAMPLE BY` query:

```questdb-sql title="Basic materialized view"
CREATE MATERIALIZED VIEW trades_hourly AS
SELECT
  timestamp,
  symbol,
  avg(price) AS avg_price,
  sum(amount) AS volume
FROM trades
SAMPLE BY 1h;
```

For full syntax, see
[CREATE MATERIALIZED VIEW](/docs/query/sql/create-mat-view).

### Extended syntax

For more control, use the extended syntax with parentheses:

```questdb-sql title="Extended syntax"
CREATE MATERIALIZED VIEW trades_ohlc_15m
WITH BASE trades REFRESH IMMEDIATE AS (
  SELECT
    timestamp,
    symbol,
    first(price) AS open,
    max(price) AS high,
    min(price) AS low,
    last(price) AS close,
    sum(amount) AS volume
  FROM trades
  SAMPLE BY 15m
) PARTITION BY MONTH;
```

This allows specifying:

- `WITH BASE`: Explicit base table (required for JOINs)
- `REFRESH`: Refresh strategy
- `PARTITION BY`: Partitioning scheme
- `TTL`: Data retention policy

You can also list the view's columns and their types after the view name, as in
`CREATE TABLE`. Refresh fills them from the query columns of the same names. See
[Column list](/docs/query/sql/create-mat-view/#column-list).

### Naming conventions

We recommend naming views with reference to the base table, purpose, and sample
interval:

- `trades_ohlc_15m` - trades table, OHLC purpose, 15-minute buckets
- `sensors_avg_1h` - sensors table, averages, hourly buckets

### The query

An aggregating materialized view uses a `SAMPLE BY` or time-based `GROUP BY`
query. (The other kind is a [passthrough view](#passthrough-views), which does
not summarise data; the rules below are for aggregating views.)

**Supported:**

- Aggregate functions: `sum`, `avg`, `min`, `max`, `first`, `last`, `count`
- `JOIN` with other tables (only the base table triggers refresh)
- `WHERE` clauses

**Not supported:**

- `FILL` clause
- `FROM-TO` clause
- `ALIGN TO FIRST OBSERVATION`
- [`GROUPING SETS`, `ROLLUP`, and `CUBE`](/docs/query/sql/grouping-sets/)
- Non-deterministic functions like `now()` or `rnd_uuid4()`

Keep queries simple. Move complex transformations to queries that run on the
materialized view.

The query of any materialized view, aggregating or passthrough, also has to name
its columns, because [refresh maps them to view columns by name](#how-refresh-maps-columns):

- Give every computed column, constant, and repeated column name an alias, such
  as `avg(price) AS avg_price`.
- Write zero-argument functions with parentheses, such as `count()`.
- Bucket the base table's designated timestamp. QuestDB rejects a `SAMPLE BY`
  over another timestamp column.

See [Column names](/docs/query/sql/create-mat-view/#column-names) for the
errors these rules give.

### Refresh strategies

#### IMMEDIATE (default)

Incrementally updates the view when new data is inserted into the base table:

```questdb-sql
CREATE MATERIALIZED VIEW my_view
REFRESH IMMEDIATE AS
SELECT ... FROM base_table SAMPLE BY 1h;
```

This is the recommended strategy for most use cases. Only new data is processed,
minimizing write overhead.

#### MANUAL

Requires explicit refresh via SQL:

```questdb-sql
CREATE MATERIALIZED VIEW my_view
REFRESH MANUAL AS
SELECT ... FROM base_table SAMPLE BY 1h;
```

Refresh manually with:

```questdb-sql
REFRESH MATERIALIZED VIEW my_view;
```

#### EVERY interval

Refreshes on a timer:

```questdb-sql
CREATE MATERIALIZED VIEW my_view
REFRESH EVERY 5m AS
SELECT ... FROM base_table SAMPLE BY 1h;
```

#### PERIOD refresh

For data that arrives at fixed intervals (e.g., end-of-day prices):

```questdb-sql title="Period refresh"
CREATE MATERIALIZED VIEW trades_daily
REFRESH PERIOD (LENGTH 1d TIME ZONE 'Europe/London' DELAY 2h) AS
SELECT
  timestamp,
  symbol,
  avg(price) AS avg_price
FROM trades
SAMPLE BY 1d;
```

Or use compact syntax to match the `SAMPLE BY` interval:

```questdb-sql title="Period refresh matching SAMPLE BY"
CREATE MATERIALIZED VIEW trades_daily
REFRESH PERIOD (SAMPLE BY INTERVAL) AS
SELECT timestamp, symbol, avg(price) AS avg_price
FROM trades
SAMPLE BY 1d;
```

Period refresh reduces transaction overhead during intensive real-time
ingestion.

Change refresh strategy anytime with
[`ALTER MATERIALIZED VIEW SET REFRESH`](/docs/query/sql/alter-mat-view-set-refresh/).

### Partitioning

Specify a partitioning scheme larger than the sampling interval:

```questdb-sql
CREATE MATERIALIZED VIEW my_view AS (
  SELECT timestamp, symbol, sum(amount) AS total_amount FROM trades SAMPLE BY 8h
) PARTITION BY DAY;
```

An `8h` sample fits nicely with `DAY` partitioning (3 buckets per partition).

#### Default partitioning

If omitted, partitioning is inferred from `SAMPLE BY`:

| Interval        | Default partitioning |
| --------------- | -------------------- |
| &gt; 1 hour     | `PARTITION BY YEAR`  |
| &gt; 1 minute   | `PARTITION BY MONTH` |
| &lt;= 1 minute  | `PARTITION BY DAY`   |

### TTL (Time-To-Live)

Limit how much history the materialized view retains:

```questdb-sql title="Materialized view with TTL"
CREATE MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price
  FROM trades
  SAMPLE BY 1h
) PARTITION BY WEEK TTL 8 WEEKS;
```

The view's TTL is independent of the base table's TTL.

### Initial refresh

When created, materialized views start an **asynchronous full refresh**:

- `CREATE MATERIALIZED VIEW` returns immediately
- The view is queryable right away but **returns no data** until refresh
  completes
- For large base tables, this may take significant time

Check if the initial refresh is complete:

```questdb-sql
SELECT view_name, view_status, refresh_base_table_txn, base_table_txn
FROM materialized_views()
WHERE view_name = 'your_view';
```

When `refresh_base_table_txn` equals `base_table_txn`, the view is fully
populated.

To defer initial refresh, use `DEFERRED`:

```questdb-sql
CREATE MATERIALIZED VIEW my_view
REFRESH MANUAL DEFERRED AS
SELECT ... FROM trades SAMPLE BY 1h;
```

## Querying materialized views

:::note

The example `trades_ohlc_15m` view is available on our
[demo](https://demo.questdb.io), and contains realtime crypto data - try it out!

:::

Materialized views support **all the same queries** as regular QuestDB tables:

```questdb-sql title="Query today's data" demo
SELECT * FROM trades_ohlc_15m
WHERE timestamp IN today();
```

| timestamp                   | symbol   | open    | high    | low     | close   | volume             |
| --------------------------- | -------- | ------- | ------- | ------- | ------- | ------------------ |
| 2025-03-31T00:00:00.000000Z | ETH-USD  | 1807.94 | 1813.32 | 1804.69 | 1808.58 | 1784.144071999995  |
| 2025-03-31T00:00:00.000000Z | BTC-USD  | 82398.4 | 82456.5 | 82177.6 | 82284.5 | 34.47331241        |
| ...                         | ...      | ...     | ...     | ...     | ...     | ...                |

### Performance comparison

Without a materialized view, aggregating 1 month of data:

```questdb-sql title="Direct query - slow" demo
SELECT
  timestamp, symbol,
  first(price) AS open, max(price) AS high,
  min(price) AS low, last(price) AS close,
  sum(amount) AS volume
FROM trades
WHERE timestamp > dateadd('M', -1, now())
SAMPLE BY 15m;
```

This takes hundreds of milliseconds, scanning tens of millions of rows.

With the materialized view:

```questdb-sql title="Materialized view - fast" demo
SELECT * FROM trades_ohlc_15m
WHERE timestamp > dateadd('M', -1, now());
```

This returns in single-digit milliseconds. The data is pre-aggregated, so no
aggregation work is needed at query time.

### Performance with row expiry

`EXPIRE ROWS` adds work when you query the view:

- **`WHEN`** checks which rows have expired. A cutoff on the designated timestamp
  can let QuestDB skip older partitions.
- **`KEEP LATEST`** finds the newest row for each key. An index on the symbol key
  can speed this up.
- **`KEEP HIGHEST/LOWEST`, `KEEP N`, and window conditions** compare rows across
  the view. Keeping ten rows per group does not mean QuestDB only reads ten rows
  per group.

Only a per-row `WHEN` policy can delete expired rows from disk. QuestDB does
this when it can tell that an expired row will never be needed again. For
example, cleanup works with a cutoff on the designated timestamp:

```questdb-sql
EXPIRE ROWS WHEN timestamp < dateadd('d', -7, now())
```

Deleting rows saves disk space and gives later queries fewer rows to scan. The
`expire_enforcement` column returned by `materialized_views()` shows whether
QuestDB will do this:

- `FILTER_AND_RECLAIM`: hide expired rows, then delete them in the background.
- `FILTER_ONLY`: hide expired rows, but leave them on disk.

The `KEEP` modes and window conditions are always `FILTER_ONLY`. Their stored
data keeps growing, which can make queries slower. TTL can remove old partitions,
but the policy then works only with the rows that remain.

Cleanup also uses disk resources, especially when it rewrites a partition to
remove only some rows. `CLEANUP EVERY` sets how often cleanup runs. Expired rows
are hidden from queries even before cleanup runs.

See [How EXPIRE ROWS works](/docs/concepts/expire-rows/#how-it-works) for details.

## Managing materialized views

### Listing views

```questdb-sql title="List all materialized views" demo
SELECT
  view_name,
  base_table_name,
  view_status,
  last_refresh_finish_timestamp
FROM materialized_views();
```

### Monitoring refresh status

```questdb-sql title="Check refresh lag"
SELECT
  view_name,
  refresh_base_table_txn,
  base_table_txn,
  base_table_txn - refresh_base_table_txn AS lag
FROM materialized_views();
```

When `refresh_base_table_txn` equals `base_table_txn`, the view is fully
up-to-date.

### Base table changes

A view stays valid through most base table changes. Refresh decides whether a
change breaks the view: the view becomes invalid only when refresh can no longer
run its query, or can no longer write a query column into its view column.

- **Column types.** `ALTER TABLE ... ALTER COLUMN ... TYPE` keeps the view
  valid. Refresh converts the query column to the view column's type, as
  `INSERT INTO ... SELECT` does.
- **Other columns.** Adding, dropping, or renaming a base column that the view's
  query does not read keeps the view valid.
- **Changed rows.** `UPDATE` and `ATTACH PARTITION` keep the view valid. Refresh
  recomputes the time ranges they change.
- **Removed rows.** `DROP PARTITION`, `DETACH PARTITION`, `TRUNCATE`, and the
  base table's [TTL](/docs/concepts/ttl/) keep the view valid, and the view
  keeps the rows it computed from the removed data. See
  [Removed base rows](#removed-base-rows).
- **Parent views.** A failed refresh or a `REFRESH ... FULL` of a materialized
  view keeps the materialized views built on it valid.

#### Removed base rows

The view keeps the rows it computed from base table rows that are gone.
Incremental refreshes and `REFRESH ... RANGE` recompute only the buckets that
overlap a partition the base table still holds, so they leave such rows in
place. To remove them from the view too, use
[`ALTER MATERIALIZED VIEW DROP PARTITION`](/docs/query/sql/alter-mat-view-drop-partition/)
or the view's own [TTL](#ttl-time-to-live).

A [`REFRESH ... FULL`](/docs/query/sql/refresh-mat-view/#full) rebuilds the
view from the rows that the base table holds now, so it removes such rows. It
keeps the rows older than the view's
[`REFRESH LIMIT`](/docs/query/sql/alter-mat-view-set-refresh-limit/) boundary.

Keeping these rows slows down the refresh. A refresh whose range spans many
removed base partitions that still have view rows can run up to about 100 times
slower. On a view with a `REFRESH LIMIT`, every gap between base partitions adds
this cost. To avoid it, drop the matching view partitions, or give the view a
TTL.

### View invalidation

A view becomes invalid when refresh cannot continue:

- **The query stops working.** The base table drops or renames a column that
  the view's query reads, or a query column is no longer convertible to the
  type of its view column. The view becomes invalid at its next refresh, not at
  the base table change.
- **The base table goes away.** The base table is dropped or renamed.
- **The base table is replaced.**
  [`ALTER MATERIALIZED VIEW ... WITH BASE`](/docs/query/sql/alter-mat-view-as/#move-the-view-to-another-base-table)
  moves the view to another base table.
- **A name changes meaning.** Before QuestDB 10.3.0 and QuestDB Enterprise
  4.3.0, a view's query could call a zero-argument function without
  parentheses, such as `count` instead of `count()`. If the base table gains a
  column of that name, the name switches from the function to the column, so the
  view becomes invalid. Rewrite the query with
  [`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/), using
  `count()`.
- **Out-of-memory failures.** A refresh that fails with an out-of-memory error,
  including going over the
  [refresh memory limit](/docs/configuration/cairo-engine/#memory-limits), is
  retried on a timer. The view is invalidated once it runs out of
  [retries](/docs/configuration/materialized-views/#cairomatviewrefreshbusyretrylimit).
  Before setting that limit, measure what a refresh needs by running the view's
  query over one refresh worth of data, as described in
  [Sizing a limit](/docs/configuration/cairo-engine/#sizing-a-limit).
- **An `EXPIRE ROWS` policy on a source view.** If a view reads a materialized
  view that has an active
  [`EXPIRE ROWS` policy](/docs/concepts/expire-rows/#dependent-materialized-and-live-views),
  its next refresh notices the policy and invalidates the view. You are allowed
  to run `SET EXPIRE` while dependents exist, and the invalidation does not
  happen at the same moment as the `ALTER`: an idle dependent keeps its current
  status until it next refreshes, and a refresh already running finishes with the
  data it started from. The policy does not go back and remove rows the dependent
  already stored, so the dependent keeps serving them.
- **Changes the view cannot record.** The view's WAL is suspended and
  [`cairo.wal.apply.suspended.write.denied`](/docs/configuration/wal/#cairowalapplysuspendedwritedenied)
  is `true`, so the WAL rejects writes. A base table `UPDATE` or
  `ATTACH PARTITION` in that state invalidates the view once its WAL resumes.

An invalid view keeps serving the rows it has, and stays invalid until you
recover it: undoing the base table change, freeing memory, or dropping the source
policy does not make the view valid again on its own.

Check for invalid views:

```questdb-sql title="Find invalid views"
SELECT view_name, view_status, invalidation_reason
FROM materialized_views()
WHERE view_status = 'invalid';
```

`REFRESH ... INCREMENTAL` and `REFRESH ... RANGE` fail on an invalid view.

### Refreshing an invalid view

Fix the cause first. For example, replace a query that no longer compiles with
[`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/#fix-a-view-that-no-longer-refreshes),
raise
[`cairo.mat.view.refresh.memory.limit.bytes`](/docs/configuration/cairo-engine/#memory-limits)
if `invalidation_reason` reports a memory limit breach, or drop the policy on the
source view if it reports an `EXPIRE ROWS` conflict. Then recover the view with
one of these statements:

| Statement | View rows | Use when |
| --------- | --------- | -------- |
| [`REFRESH ... RESUME`](/docs/query/sql/refresh-mat-view/#resume) | Kept. The next refresh recomputes the base table changes made while the view was invalid | Most cases |
| `REFRESH ... RESUME SKIP BACKLOG` | Kept. Refresh skips the base table changes made while the view was invalid. Recompute the time ranges you need with `REFRESH ... RANGE` | `RESUME` reports that the backlog is lost, for example after a `WITH BASE` move to another base table |
| [`REFRESH ... FULL`](/docs/query/sql/refresh-mat-view/#full) | Rebuilt from the base table, apart from rows older than the `REFRESH LIMIT` boundary | You want to rebuild the view |

```questdb-sql title="Recover an invalid view, keeping its rows"
REFRESH MATERIALIZED VIEW trades_hourly RESUME;
```

While a view is invalid, QuestDB records the time ranges in which its base
table changes, so that `RESUME` can recompute them. These time ranges are the
view's backlog. Recording the backlog adds a small write to the view every 15
seconds while the base table changes. Drop invalid views that you no longer
need.

A full refresh can take significant time on large tables. Cancel it with
[`CANCEL QUERY`](/docs/query/sql/cancel-query/) if needed.

## Changing a materialized view

You can change a view's columns and query in place. The view keeps its rows,
refresh settings, partitioning, `TTL`, `EXPIRE ROWS` policy, indexes, and grants:

| Statement | Change |
| --------- | ------ |
| [`ALTER MATERIALIZED VIEW ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/) | Add a view column |
| [`ALTER MATERIALIZED VIEW DROP COLUMN`](/docs/query/sql/alter-mat-view-drop-column/) | Remove a view column |
| [`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/) | Replace the query, or move the view to another base table with `WITH BASE` |
| [`ALTER MATERIALIZED VIEW DROP PARTITION`](/docs/query/sql/alter-mat-view-drop-partition/) | Remove view rows by time range |

A changed query applies to the buckets that refresh computes from then on. To
recompute rows that the view already holds, run a
[`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) over their time
range.

The recompute covers only the rows that the base table still holds. Rows whose
base rows are gone, for example through a base table TTL, keep their current
values.

### How refresh maps columns

Refresh writes each query column into the view column of the same name, in any
order, converting its type as `INSERT INTO ... SELECT` would:

- A view column that the query does not produce holds `NULL` in the rows that
  refresh writes.
- A query column that the view lacks is ignored.

`materialized_views()` lists both kinds:

```questdb-sql title="Check the column mapping"
SELECT view_name, unmapped_view_columns, ignored_query_columns
FROM materialized_views();
```

| view_name     | unmapped_view_columns | ignored_query_columns |
| ------------- | --------------------- | --------------------- |
| trades_hourly | max_price             |                       |

Two kinds of views copy query columns by position instead:

- Views created before QuestDB 10.3.0 and QuestDB Enterprise 4.3.0 from a
  query with unnamed columns, such as `avg(price)`. Name their columns with
  [`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/#views-from-earlier-versions)
  before you add or drop view columns.
- Views whose query reads a column with a name longer than
  [`cairo.sql.column.alias.generated.max.size`](/docs/configuration/cairo-engine/#cairosqlcolumnaliasgeneratedmaxsize)
  without an alias. Changing that setting can switch such a view between the two
  ways of copying.

### Add a column

Add the column, then change the query to produce it:

```questdb-sql title="Add a column to an hourly view"
ALTER MATERIALIZED VIEW trades_hourly ADD COLUMN max_price DOUBLE;

ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume,
    max(price) AS max_price
  FROM trades
  SAMPLE BY 1h
);
```

Add the column before you change the query: until the view has the column,
refresh ignores the query column.

### Remove a column

Drop the column, then remove it from the query so that refresh stops computing
it:

```questdb-sql title="Remove a column"
ALTER MATERIALIZED VIEW trades_hourly DROP COLUMN max_price;

ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume
  FROM trades
  SAMPLE BY 1h
);
```

### Rename a column

You can't rename a view column in place. Add a column with the new name, change
the query to produce it, then drop the old column:

```questdb-sql title="Rename volume to total_volume"
ALTER MATERIALIZED VIEW trades_hourly ADD COLUMN total_volume DOUBLE;

ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS total_volume
  FROM trades
  SAMPLE BY 1h
);

ALTER MATERIALIZED VIEW trades_hourly DROP COLUMN volume;
```

The new column holds `NULL` in the rows that the view held before the change.
Recompute them with `REFRESH ... RANGE`. Rows whose base rows are gone stay
`NULL`. To change a column's type, follow the same steps with a new column of
the new type.

## Backfill past the `REFRESH LIMIT`

Refresh never recomputes the buckets of a view that are older than its
[`REFRESH LIMIT`](/docs/query/sql/alter-mat-view-set-refresh-limit/) boundary.
You can write rows into those buckets directly, with `INSERT`,
[InfluxDB Line Protocol (ILP)](/docs/connect/compatibility/ilp/overview/), QWP, or
CSV import through `/imp`. Refresh keeps them. Use this to load history that the
base table no longer holds, or never held, such as aggregates exported from
another system.

Only views with a `REFRESH LIMIT` accept writes. Other views refuse them with
`cannot modify materialized view`.

`backfill_max_ts` in
[`materialized_views()`](/docs/query/functions/meta/#materialized_views) tells
how far a backfill can go. A view accepts rows with timestamps before it:

```questdb-sql title="Backfill a view with a REFRESH LIMIT"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH LIMIT 1 DAY;

-- The new limit takes effect once the view's WAL applies it
SELECT wait_wal_table('trades_hourly');

SELECT backfill_max_ts FROM materialized_views()
WHERE view_name = 'trades_hourly';
```

| backfill_max_ts             |
| --------------------------- |
| 2025-06-09T10:00:00.000000Z |

```questdb-sql
INSERT INTO trades_hourly (timestamp, symbol, avg_price, volume) VALUES
  ('2024-01-01T00:00:00Z', 'BTC-USDT', 42000.5, 12.3),
  ('2024-01-01T01:00:00Z', 'BTC-USDT', 42110.0, 8.1);
```

Until the view's [WAL](/docs/concepts/write-ahead-log/) applies a new limit,
the view has no limit yet: `backfill_max_ts` is `NULL`, and `INSERT`, CSV
import, and ILP over TCP refuse the rows with `cannot modify materialized view`.
Run [`wait_wal_table()`](/docs/query/functions/meta/#wait_wal_table) on the
view before you backfill, as in the example. ILP over HTTP and QWP answer with
an error that the sender retries.

### Rules for backfill

- **Whole commits.** A commit with a row at or after `backfill_max_ts` fails
  whole and writes nothing, with
  `backfill row falls in or past the managed zone of materialized view`.
  CSV import through `/imp` stops at the first such batch, and keeps the batches
  it committed before. Over ILP on TCP, the server cannot report the error: it
  drops the whole batch and only logs the error. Use ILP over HTTP or QWP, which
  report it, as described below.
- **Retried refusals.** The boundary moves as refreshes run and base rows
  arrive, so ILP over HTTP and QWP answer a row past the boundary with an error
  that the sender retries: HTTP status `503` over ILP, `WRITE_ERROR` over QWP.
  The sender reports the failure only once its retries run out, after about 10
  seconds with the default ILP over HTTP retry timeout. Send backfill in
  requests that write only the view:
  - Over ILP on HTTP, if the request also wrote other tables and their rows
    committed, each retry writes those rows again.
  - Over QWP, once rows that the sender has not seen acknowledged have
    committed to the view, the server answers with a `SCHEMA_MISMATCH` error
    that the sender does not retry, so that a retry does not write those view
    rows twice.
- **No new columns.** ILP and QWP do not add columns to a view. A field that the
  view lacks fails the write. Add the column first with
  [`ALTER MATERIALIZED VIEW ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/).
- **Rows are appended.** A backfilled row does not replace a row that the view
  already has for the same bucket and key. To replace rows, drop their
  partitions first with
  [`ALTER MATERIALIZED VIEW DROP PARTITION`](/docs/query/sql/alter-mat-view-drop-partition/).
- **No `COPY`.** SQL `COPY` does not import into materialized views.

### Where the boundary is

The `REFRESH LIMIT` counts back from the timestamp of the base table's newest
row, or from the current time if that is earlier, so the boundary moves forward
as new rows arrive. `backfill_max_ts` is that boundary rounded down to the start
of its bucket, with these exceptions:

- It does not pass the boundary that the last refresh committed, so on a
  `MANUAL` or timer view it moves forward only when the view refreshes.
- While a refresh runs, it does not pass the lower end of the time range that
  refresh replaces. A backfill refused for that reason succeeds once the refresh
  finishes.
- On a view with a [`REFRESH PERIOD`](#period-refresh), it does not pass the end
  of the last period that a refresh computed, nor the start of the current
  period. Backfill into a newer period waits until a refresh computes that
  period.

Check `backfill_max_ts` right before a backfill, since it can move between two
reads.

### What keeps and what replaces backfilled rows

- Incremental refreshes and
  [`REFRESH ... FULL`](/docs/query/sql/refresh-mat-view/#full) keep rows older
  than the boundary.
- [`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) recomputes the
  buckets of its range that overlap a partition of the base table, and replaces
  backfilled rows there.
- A longer `REFRESH LIMIT` moves the boundary back. Refresh can then replace
  backfilled rows in the buckets that the limit covers again.
- Removing the limit with `SET REFRESH LIMIT 0h`, then running
  `REFRESH ... FULL`, rebuilds every bucket and removes all backfilled rows.
- `DROP PARTITION` and the view's [TTL](#ttl-time-to-live) remove them like any
  other rows.

A refresh that started before you added the `REFRESH LIMIT` runs without the
limit. While it runs, the view refuses backfill rows in the time range that the
refresh may replace, so that the refresh does not delete rows that the view
accepted. A `REFRESH ... FULL` refuses every backfill row until it has planned
its range. Wait for the refresh to finish before you backfill into a view whose
limit you just added.

### Turn backfill off

Set
[`cairo.mat.view.refresh.limit.wall.clock.enabled`](/docs/configuration/materialized-views/#cairomatviewrefreshlimitwallclockenabled)
to `true` to restore the behavior of versions before QuestDB 10.3.0 and QuestDB
Enterprise 4.3.0: views refuse writes, the `REFRESH LIMIT` counts back from the
current time, and `REFRESH ... FULL` rebuilds every bucket. `backfill_max_ts` is
then `NULL`.

### Permissions (Enterprise)

A backfill requires the `INSERT` and `INSERT INTO MATERIALIZED VIEW` permissions
on the view:

```questdb-sql
GRANT INSERT, INSERT INTO MATERIALIZED VIEW ON trades_hourly TO loader;
```

## Advanced: LATEST ON optimization

`LATEST ON` queries can be slow when some symbols are infrequently updated,
requiring scans across large amounts of data:

```questdb-sql title="Slow LATEST ON" demo
SELECT * FROM trades LATEST ON timestamp PARTITION BY symbol;
```

This might scan billions of rows to find the latest entry for rarely-updated
symbols.

:::note `KEEP LATEST` does not replace this optimization

[`EXPIRE ROWS KEEP LATEST`](/docs/concepts/expire-rows/#keep-latest-per-key-keep-latest)
lets applications use a simple `SELECT`, but older rows stay on disk. Each query
still finds the latest row for every key from the rows stored in the view. Use
the pre-aggregation below to give that lookup fewer rows to search.

:::

### Solution: Pre-aggregate with a materialized view

Create a view that stores one row per symbol per day:

```questdb-sql title="LATEST ON materialized view"
CREATE MATERIALIZED VIEW trades_latest_1d AS
SELECT
  timestamp,
  symbol,
  side,
  last(price) AS price,
  last(amount) AS amount,
  last(timestamp) AS latest
FROM trades
SAMPLE BY 1d;
```

Then query the view:

```questdb-sql title="Fast LATEST ON" demo
SELECT symbol, side, price, amount, latest AS timestamp
FROM (
  trades_latest_1d
  LATEST ON timestamp
  PARTITION BY symbol, side
)
ORDER BY timestamp DESC;
```

**Result**: Seconds down to milliseconds - 100x to 1000x faster.

Instead of scanning ~1.3 billion rows, the database scans ~25,000 pre-aggregated
rows.

## Technical reference

### Query constraints

Materialized view queries:

- Must either aggregate with `SAMPLE BY` / `GROUP BY` on the base table's
  designated timestamp, or be a [passthrough](#passthrough-views) projection
  over a single table
- Must name every column: computed columns, constants, and repeated column
  names need an alias, and zero-argument functions need parentheses, such as
  `count()` (see [Column names](/docs/query/sql/create-mat-view/#column-names))
- Must not use `LIMIT` or window functions on the base table (see
  [Which queries are passthrough](#which-queries-are-passthrough))
- Must not use `FROM-TO`, `FILL`, or `ALIGN TO FIRST OBSERVATION`
- Must not use `GROUPING SETS`, `ROLLUP`, or `CUBE`
- Must not use non-deterministic functions (`now()`, `rnd_uuid4()`)
- Must not read
  [catalogue functions](/docs/query/sql/create-mat-view/#catalogue-functions),
  such as `tables()`, through a regular view. In QuestDB Enterprise, calling
  them in the view's own query requires `SYSTEM ADMIN`
- Must not use Enterprise administrative functions, which check the
  permissions of the calling session and so cannot run in a background
  refresh: `active_grants()`, `active_permissions()`, `backup_instance_name()`,
  `backup_status()`, `backups()`, `permissions()`, `reload_tick_calendars()`,
  and `reload_tls()`
- Must not use `SHOW CREATE DATABASE` with any ACL category when Enterprise
  access control is enabled. The default includes ACL output; use
  `INCLUDE (SCHEMA)` under the
  [catalogue rules](/docs/query/sql/create-mat-view/#catalogue-functions)
- Must use join conditions compatible with incremental refresh
- When the base table uses [deduplication](/docs/concepts/deduplication/), non-aggregate
  columns must be a subset of the `DEDUP` keys

### Base table relationship

Every materialized view is tied to a base table:

- For single-table queries, the base table is automatically determined
- For JOINs, specify the base table with `WITH BASE`

Only inserts to the base table trigger `IMMEDIATE` refresh. Changes to joined
tables do not trigger refresh.

### Storage model

Materialized views use the same storage engine as regular tables:

- Columnar storage
- Partitioning
- Independent TTL management

### Refresh mechanism

Incremental refresh process:

1. New data is inserted into the base table
2. The time-range of new data is identified
3. Only affected time slices are recomputed

This happens asynchronously, minimizing write performance impact.

## Enterprise features

### Restricted access with row expiry

An `EXPIRE ROWS` policy on a passthrough materialized view hides expired rows
from queries before the background job removes them from disk. In Enterprise, if
a reader has column-level SELECT grants, they also need permission on the columns
the policy uses, even if those columns are not in the query's output.

#### Direct materialized-view access

Grant the columns the reader asks for, plus the columns the policy uses in its
condition, its `PARTITION BY`, and its ordering. For example, on a materialized
view `mv` with columns `sym`, `k`, `v`, `secret`, and designated timestamp `ts`:

| Expiry policy | Grants needed for `SELECT sym FROM mv` |
| --- | --- |
| `WHEN v < 2.0` | `SELECT ON mv(sym, v)` |
| `WHEN ts < '2026-01-01T00:00:01.000000Z'` | `SELECT ON mv(sym)` |
| `KEEP LATEST ON ts PARTITION BY k` | `SELECT ON mv(sym, k)` |
| `KEEP HIGHEST ON v PARTITION BY k` | `SELECT ON mv(sym, v, k)` |

A column-level grant always includes the designated timestamp. A table-level
SELECT grant covers every column, including the ones the policy needs.

Review these grants whenever you turn expiry on or change it. Granting a policy
column also lets the reader query that column directly. If a column must stay
hidden, use an ordinary SQL view instead, as shown below. Different readers can
use whichever approach fits.

**COUNT limitation:** `SELECT count() FROM mv` may need SELECT on unrelated
columns as well as policy columns. If you have the policy-column grants, count
the kept rows by selecting the timestamp explicitly:

```questdb-sql
SELECT count() FROM (SELECT ts FROM mv);
```

This still needs the policy-column permissions. A plain `count()` also works if
the reader has a table-level SELECT grant.

#### Hide policy columns with an ordinary view

Once expiry is set up and has taken effect, an administrator can create an
ordinary SQL view that exposes only the columns readers should see:

```questdb-sql
CREATE VIEW mv_public AS (SELECT sym FROM mv);
GRANT SELECT ON mv_public TO reader;
```

The reader needs a connection permission, such as `PGWIRE` or `HTTP`, and SELECT
on `mv_public`. They need no grant on `mv` or its policy columns. Both SELECT and
`count()` through `mv_public` see only the kept rows, and the view exposes only
`sym`. If you want to expose different sets of columns, create a separate view
for each.

#### Change expiry beneath an existing ordinary view

Adding expiry, or replacing a policy with one that uses a new hidden column, can
make reads through an existing ordinary view fail with "access denied". You have
to refresh the view's saved dependencies by running its complete, unchanged
original definition again:

```questdb-sql
ALTER MATERIALIZED VIEW mv SET EXPIRE ROWS WHEN secret < 20;
SELECT wait_wal_table('mv');
ALTER VIEW mv_public AS (SELECT sym FROM mv);
```

Run these statements in order as an administrator, and wait for each one to
finish. The WAL wait makes sure the policy has taken effect before `ALTER VIEW`
collects its dependencies. An `ALTER` acknowledgement on its own, including over
the PostgreSQL protocol, does not mean the policy has taken effect yet.

`ALTER VIEW` keeps the existing grants on `mv_public`. Use the view's original
definition, including any filters and column restrictions. Readers may get
"access denied" errors in the gap between the policy taking effect and the
`ALTER VIEW`. Running the definition again *before* the policy takes effect does
not pick up the new dependencies.

Background view compilation and `COMPILE VIEW` do not refresh these dependency
permissions. This also applies to timestamp-only expiry when the ordinary view
existed before the policy: the automatic timestamp permission on a direct
materialized-view grant does not carry over to a reader who only has the ordinary
view.

After `ALTER MATERIALIZED VIEW mv DROP EXPIRE` takes effect, you do not need to
repair the ordinary view. Rows that have already been deleted from disk are not
brought back.

### Replicated views

Replication of the base table is independent of materialized view maintenance.

Promoting a replica to primary may trigger a full materialized view refresh if
the replica's view was not fully up-to-date.

Upgrade replicas before the primary runs `ALTER MATERIALIZED VIEW ... AS` or
`ALTER MATERIALIZED VIEW DROP PARTITION`: replicas on versions before QuestDB
Enterprise 4.3.0 cannot replicate these statements. See
[Upgrade QuestDB](/docs/operations/upgrade/#materialized-view-changes).

## Related documentation

- **Related Concepts**
  - [Views](/docs/concepts/views/): Virtual tables that compute results at query
    time
  - [Live views](/docs/concepts/live-views/): Incrementally maintained
    row-per-input window-function results

- **SQL Commands**

  - [`CREATE MATERIALIZED VIEW`](/docs/query/sql/create-mat-view/): Create a
    new materialized view
  - [`DROP MATERIALIZED VIEW`](/docs/query/sql/drop-mat-view/): Remove a
    materialized view
  - [`REFRESH MATERIALIZED VIEW`](/docs/query/sql/refresh-mat-view/):
    Manually refresh a materialized view, or recover an invalid one
  - [`ALTER MATERIALIZED VIEW ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/):
    Adds a column to a materialized view
  - [`ALTER MATERIALIZED VIEW AS`](/docs/query/sql/alter-mat-view-as/):
    Replaces the query of a materialized view, or moves it to another base table
  - [`ALTER MATERIALIZED VIEW DROP COLUMN`](/docs/query/sql/alter-mat-view-drop-column/):
    Removes a column from a materialized view
  - [`ALTER MATERIALIZED VIEW DROP PARTITION`](/docs/query/sql/alter-mat-view-drop-partition/):
    Drops partitions of a materialized view
  - [`ALTER MATERIALIZED VIEW ADD INDEX`](/docs/query/sql/alter-mat-view-alter-column-add-index/):
    Adds an index to a materialized view
  - [`ALTER MATERIALIZED VIEW DROP INDEX`](/docs/query/sql/alter-mat-view-alter-column-drop-index/):
    Removes an index from a materialized view
  - [`ALTER MATERIALIZED VIEW RESUME WAL`](/docs/query/sql/alter-mat-view-resume-wal/):
    Resume WAL for a materialized view
  - [`ALTER MATERIALIZED VIEW SET REFRESH`](/docs/query/sql/alter-mat-view-set-refresh/):
    Changes a materialized view's refresh strategy and parameters
  - [`ALTER MATERIALIZED VIEW SET REFRESH LIMIT`](/docs/query/sql/alter-mat-view-set-refresh-limit/):
    Sets the time limit for incremental refresh on a materialized view
  - [`ALTER MATERIALIZED VIEW SET TTL`](/docs/query/sql/alter-mat-view-set-ttl/):
    Sets the time-to-live (TTL) period on a materialized view

- **Configuration**
  - [Materialized views configs](/docs/configuration/materialized-views/):
    Server configuration options for materialized views from `server.conf`

---
title: CREATE MATERIALIZED VIEW
sidebar_label: CREATE MATERIALIZED VIEW
description:
  Documentation for the CREATE MATERIALIZED VIEW SQL keyword in QuestDB.
---

Creates a materialized view that stores pre-computed query results and refreshes
incrementally as new data arrives. For conceptual overview, see
[Materialized Views](/docs/concepts/materialized-views/).

## Syntax

```
CREATE MATERIALIZED VIEW [ IF NOT EXISTS ] viewName
[ ( columnName typeDef [, columnName typeDef ...] ) ]
[ WITH BASE baseTableName ]
[ REFRESH ( IMMEDIATE | MANUAL | EVERY interval ) [ DEFERRED ]
           [ START timestamp ] [ TIME ZONE timezone ]
           [ PERIOD ( LENGTH length [ TIME ZONE tz ] [ DELAY delay ] ) ]
           [ PERIOD ( SAMPLE BY INTERVAL ) ] ]
AS
{ query
| ( query )
  [ TIMESTAMP ( columnRef ) ]
  [ PARTITION BY ( YEAR | MONTH | WEEK | DAY | HOUR | n MINUTES )
        [ TTL n timeUnit ] ]
  [ EXPIRE ROWS expirePolicy [ CLEANUP EVERY duration ] ]
  [ OWNED BY ownerName ]
  [ REPLICATE TO { ( destination [, destination ...] ) [ WITHOUT HA ] | NONE } ]
}
```

You can leave out the parentheses around `query` only when the query is the last
thing in the statement. They are required if any clause comes after the query,
such as `TIMESTAMP`, `PARTITION BY`, `TTL`, `EXPIRE ROWS`, `OWNED BY`, or
`REPLICATE TO`. `OWNED BY` and `REPLICATE TO` may come in either order.

Where:

- `interval`: Duration like `1m`, `10m`, `1h`, `1d`
- `timeUnit`: `HOURS | DAYS | WEEKS | MONTHS | YEARS`
- `n MINUTES`: a sub-hour partition size, one of `5`, `10`, `15`, `20` or `30`
- `query`: Either an aggregating query (with `SAMPLE BY` or a time-based
  `GROUP BY`), or a
  [passthrough](/docs/concepts/materialized-views/#passthrough-views) query that
  copies rows from a single table
- `expirePolicy`: `WHEN predicate | KEEP LATEST [ON timestamp] PARTITION BY cols | KEEP [N] (HIGHEST|LOWEST) ON col [PARTITION BY cols]`.
  This policy is meant for passthrough views (see below).
- `columnName typeDef`: a column of the view, as in
  [`CREATE TABLE`](/docs/query/sql/create-table/). See
  [Column list](#column-list).

## Parameters

| Parameter | Description |
| --------- | ----------- |
| `viewName` | Name for the materialized view |
| `IF NOT EXISTS` | Create only if view doesn't already exist |
| Column list | The view's columns and their types. Without it, the view takes the columns of the query |
| `WITH BASE` | Specify base table (required for JOINs) |
| `REFRESH` | Refresh strategy (default: `IMMEDIATE`) |
| `DEFERRED` | Skip initial refresh on creation |
| `query` | An aggregating (`SAMPLE BY` / time-based `GROUP BY`) or [passthrough](/docs/concepts/materialized-views/#passthrough-views) query |
| `TIMESTAMP` | Designate timestamp column for the view |
| `PARTITION BY` | Partitioning unit for view storage |
| `TTL` | Retention period for view data |
| `EXPIRE ROWS` | Row-level retention for passthrough views (see below) |
| `OWNED BY` | Gives the creator's permissions to another user, group, or service account (Enterprise) |
| `REPLICATE TO` | The object stores the view replicates to, independent of its base table's, with the same rules as in [`CREATE TABLE`](/docs/query/sql/create-table/#replicate-to). Without it, the view takes the destinations in [`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto). See [Replication destinations](/docs/high-availability/replication-destinations/) (Enterprise) |

## Rules and defaults

| Rule | Description |
| ---- | ----------- |
| Query must aggregate or be passthrough | Either `SAMPLE BY` / `GROUP BY` on the base table's designated timestamp, or a [passthrough](/docs/concepts/materialized-views/#passthrough-views) query that copies rows one-for-one from a single table |
| Columns need names | Computed columns, constants, and repeated column names need an alias, and zero-argument functions need parentheses. See [Column names](#column-names) |
| Columns set at creation | The view's columns come from the column list, or from the query's columns at creation. A column that the base table gains later does not reach the view until you add it with [`ALTER MATERIALIZED VIEW ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/). See [Columns after base table changes](/docs/concepts/materialized-views/#columns-are-fixed-at-creation) |
| Default refresh | `IMMEDIATE` (refreshes after each base table transaction) |
| WITH BASE required | Must specify when query contains JOINs |
| PARTITION BY sizing | Should be larger than or equal to `SAMPLE BY` interval |
| PERIOD requires SAMPLE BY | The `PERIOD` clause only works with `SAMPLE BY` queries |
| EVERY minimum | Minimum timer interval is `1m` |

### Column names

Refresh writes each query column into the view column of the same name, so the
query has to give every column a name:

- A computed column, such as `avg(price)` or `price * amount`, needs an alias.
- A constant, such as `1` or `'x'`, needs an alias.
- A column name that appears twice needs an alias for one of them.
- A select list takes at most one wildcard, such as `*` or `t.*`.
- A zero-argument function needs parentheses, such as `count()`. A bare `count`
  names a column.

```questdb-sql title="Rejected: unnamed column"
CREATE MATERIALIZED VIEW trades_hourly AS
SELECT timestamp, symbol, avg(price) FROM trades SAMPLE BY 1h;
```

```text title="Error"
column 'avg(price)' requires an explicit alias. Use: avg(price) AS your_column_name
```

`count` without parentheses fails with
`count is not a column; write count() to call the function`.

The query must also bucket the base table's designated timestamp, without
transforming it. A `SAMPLE BY` over another timestamp column, for example
through `TIMESTAMP(ts2)`, fails with
`aggregating materialized view timestamp must bucket the base table designated timestamp without transformation`.
Refresh recomputes the time ranges of the base table's designated timestamp, so
such a view would miss rows.

:::warning Breaking change in QuestDB 10.4.0 and QuestDB Enterprise 5.0.0

QuestDB 10.3.0, QuestDB Enterprise 4.2.2, and earlier versions accepted
unaliased constants, repeated column names, and a `SAMPLE BY` over a timestamp
other than the base table's designated timestamp. Computed columns have needed
an alias since QuestDB 9.0.0, and zero-argument functions their parentheses
since QuestDB 10.2.0 and QuestDB Enterprise 4.2.1, so views created on earlier
versions may also lack those.

Materialized views that already use them keep refreshing after the upgrade, but
recreating one requires the rules above. `SHOW CREATE MATERIALIZED VIEW` adds the
aliases and parentheses that such a view's query needs to replay.
To use [`ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/) or
[`DROP COLUMN`](/docs/query/sql/alter-mat-view-drop-column/) on such a view,
first give its columns names with
[`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/#views-from-earlier-versions).

:::

### Column list

List the view's columns and their types after the view name, as in
`CREATE TABLE`. The view gets exactly these columns, in this order, instead of
the columns of the query:

```questdb-sql title="View with a column list"
CREATE MATERIALIZED VIEW trades_hourly (
  timestamp TIMESTAMP,
  symbol SYMBOL CAPACITY 1024 INDEX,
  avg_price FLOAT,
  volume DOUBLE,
  note VARCHAR
) AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume,
    count() AS trade_count
  FROM trades
  SAMPLE BY 1h
) PARTITION BY DAY;
```

Refresh fills each listed column from the query column of the same name,
converting its type as `INSERT INTO ... SELECT` would. Here the view stores
`avg_price` as `FLOAT`, `note` holds `NULL` because the query does not produce
it, and refresh ignores the query's `trade_count` column. `unmapped_view_columns`
and `ignored_query_columns` in
[`materialized_views()`](/docs/query/functions/meta/#materialized_views) list
such columns.

The list:

- Must include the query's designated timestamp column, with its name and the
  same type, such as `TIMESTAMP` or `TIMESTAMP_NS`. Otherwise `CREATE` fails with
  `column list must include the designated timestamp column` or
  `timestamp type mismatch between materialized view and query`.
- Must give each other column a type that its query column is convertible to.
  Otherwise `CREATE` fails with `inconvertible types`.
- Takes the column options of `CREATE TABLE`, such as `SYMBOL` capacity, `CACHE`,
  and `INDEX`, apart from Parquet column settings.
- Is not a list of new names for the query's columns by position, as in
  PostgreSQL. Each entry maps to the query column of the same name.

[`SHOW CREATE MATERIALIZED VIEW`](/docs/query/sql/show/#show-create-materialized-view)
prints a column list for views whose columns differ from those of their query.

### LIMIT and window function restrictions

Any part of the query that reads the base table, including nested queries,
cannot use:

- `LIMIT`. A `LIMIT` in a subquery over a *different* table is still allowed.
- A window function, wherever it appears in a column. This includes a window
  function inside an operator, a cast, a function call, or a `CASE`, such as
  `row_number() OVER (ORDER BY timestamp) + 1`.

This applies to both aggregating and passthrough views. Each refresh runs the
query over the rows that just changed, so a `LIMIT 100` would cap each batch
rather than the view as a whole, and a `row_number()` would start over on each
batch.

```questdb-sql title="Rejected: window function inside an expression"
CREATE MATERIALIZED VIEW trades_numbered AS (
  SELECT timestamp, symbol,
    row_number() OVER (ORDER BY timestamp) + 1 AS rn
  FROM trades
);
```

```text title="Error"
window function on base table is not supported for materialized views: trades
```

A `LIMIT` fails the same way, with
`LIMIT on base table is not supported for materialized views: trades`.

:::warning Breaking change in QuestDB 10.2.0 and QuestDB Enterprise 4.2.1

Before QuestDB 10.2.0 and QuestDB Enterprise 4.2.1, the base-table query could
contain a `LIMIT`, or a window function nested inside an expression. A window
function that makes up a whole column was rejected in earlier versions too.

Materialized views that already contain either one keep refreshing after the
upgrade. But if you
recreate one, you have to rework the query first. The same applies when you
replay `SHOW CREATE MATERIALIZED VIEW` output during an upgrade, migration, or
restore.

- If the `LIMIT` was only there to cap how many rows your application receives,
  remove it from the view and instead use `ORDER BY ... LIMIT ...` when you query
  the view. Moving the limit changes which rows the view stores, so it does not
  behave exactly like the original.
- Move a window function out of the view and into the query you run against the
  view, where it sees all of the view's rows.

:::

## Valid clause combinations

| Refresh | DEFERRED | PERIOD | Valid |
| ------- | -------- | ------ | ----- |
| IMMEDIATE | ✓ | ✓ | ✓ |
| MANUAL | ✓ | ✓ | ✓ |
| EVERY interval | ✓ | ✓ | ✓ |
| _(none specified)_ | ✗ | ✗ | ✓ (defaults to IMMEDIATE) |

## Basic example

```questdb-sql title="Base table"
CREATE TABLE trades (
  symbol SYMBOL,
  side SYMBOL,
  price DOUBLE,
  amount DOUBLE,
  timestamp TIMESTAMP
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

```questdb-sql title="Materialized view with hourly aggregation"
CREATE MATERIALIZED VIEW trades_hourly AS
SELECT
  timestamp,
  symbol,
  avg(price) AS avg_price
FROM trades
SAMPLE BY 1h;
```

The view refreshes incrementally each time `trades` receives new data.

## Refresh strategies

### IMMEDIATE (default)

Refreshes incrementally after each base table transaction:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly
REFRESH IMMEDIATE AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;
```

Best for: Real-time dashboards where data freshness matters.

### EVERY interval

Checks for new data and refreshes on a timer schedule:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly
REFRESH EVERY 10m AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;
```

Every 10 minutes, QuestDB checks if the base table has new data and performs an
incremental refresh if needed.

With start time and timezone:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly
REFRESH EVERY 1h START '2025-01-01T00:00:00Z' TIME ZONE 'Europe/Berlin' AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;
```

| Option | Description |
| ------ | ----------- |
| `EVERY interval` | How often to check for updates (e.g., `10m`, `1h`) |
| `START timestamp` | When to begin the schedule |
| `TIME ZONE` | Timezone for schedule alignment |

Best for: Reducing refresh overhead when real-time accuracy isn't required.

:::note
Minimum interval is `1m`. For faster refresh, use `IMMEDIATE`.
:::

### MANUAL

Refreshes only when explicitly triggered:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly
REFRESH MANUAL AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;
```

Trigger refresh with [`REFRESH MATERIALIZED VIEW`](/docs/query/sql/refresh-mat-view/).

Best for: Full control over refresh timing, batch processing workflows.

### DEFERRED

Skips the initial full refresh on creation. Applies to any strategy:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly
REFRESH IMMEDIATE DEFERRED AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;
```

The view remains empty until:
- `IMMEDIATE`: Next base table transaction
- `EVERY`: Next scheduled refresh time
- `MANUAL`: Explicit `REFRESH` command

## PERIOD clause

For data arriving at fixed intervals (e.g., end-of-day prices), use `PERIOD` to
define an in-flight time window that won't refresh until complete.

### Full PERIOD syntax

```questdb-sql
CREATE MATERIALIZED VIEW trades_daily
REFRESH PERIOD (LENGTH 1d TIME ZONE 'Europe/London' DELAY 2h) AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1d;
```

| Option | Description |
| ------ | ----------- |
| `LENGTH` | Period duration (e.g., `1d`) |
| `TIME ZONE` | Timezone for period boundaries |
| `DELAY` | Grace period before period closes (e.g., `2h` for late data) |

In this example, each day's data refreshes at 2AM London time.

### Compact PERIOD syntax

Matches period to the `SAMPLE BY` interval:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly
REFRESH PERIOD (SAMPLE BY INTERVAL) AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades
SAMPLE BY 1h ALIGN TO CALENDAR TIME ZONE 'Europe/London';
```

Ignores the latest incomplete interval, reducing refresh transactions during
high-velocity ingestion.

### PERIOD with other strategies

Combine `PERIOD` with `EVERY` or `MANUAL`:

```questdb-sql title="Period with timer refresh"
CREATE MATERIALIZED VIEW hourly_stats
REFRESH EVERY 15m PERIOD (LENGTH 1h DELAY 5m) AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;
```

This configuration:
- Checks for updates every 15 minutes (`EVERY 15m`)
- Processes data in 1-hour chunks (`LENGTH 1h`)
- Waits 5 minutes after each hour ends before refreshing it (`DELAY 5m`)

The `DELAY` allows late-arriving data to be included before the period closes.

```questdb-sql title="Period with manual refresh"
CREATE MATERIALIZED VIEW trades_daily
REFRESH MANUAL PERIOD (LENGTH 1d TIME ZONE 'UTC' DELAY 1h) AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1d;
```

With `MANUAL`, refresh only occurs when you run
[`REFRESH MATERIALIZED VIEW`](/docs/query/sql/refresh-mat-view/) explicitly.

## WITH BASE (for JOINs)

When querying multiple tables, specify which table triggers refresh:

```questdb-sql
CREATE MATERIALIZED VIEW trades_with_metadata
WITH BASE trades AS
SELECT
  t.timestamp,
  t.symbol,
  m.description,
  avg(t.price) AS avg_price
FROM trades t
JOIN instruments m ON t.symbol = m.symbol
SAMPLE BY 1h;
```

Only changes to `trades` trigger refresh. Changes to `instruments` do not.

## Partitioning

Specify storage partitioning with `PARTITION BY`:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h
) PARTITION BY DAY;
```

Options: `YEAR`, `MONTH`, `WEEK`, `DAY`, `HOUR`, or `5`, `10`, `15`, `20` or
`30 MINUTES`.

If omitted, partitioning is
[inferred from SAMPLE BY](/docs/concepts/materialized-views/#default-partitioning).

:::warning
Partitioning cannot be changed after creation.
:::

## TTL (Time-To-Live)

Limit data retention with `TTL`:

```questdb-sql
CREATE MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h
) PARTITION BY DAY TTL 7 DAYS;
```

Time units: `HOURS`, `DAYS`, `WEEKS`, `MONTHS`, `YEARS`

The view's TTL is independent of the base table's TTL. See
[TTL documentation](/docs/concepts/ttl/) for details.

## EXPIRE ROWS

Add a row-level retention policy with `EXPIRE ROWS`. Where `TTL` drops whole
partitions by age, `EXPIRE ROWS` keeps a chosen set of rows: the latest per key,
the top-N per group, or rows that match a condition. QuestDB keeps that set up to
date as the view refreshes.

`EXPIRE ROWS` is built for
[**passthrough (non-aggregating) views**](/docs/concepts/materialized-views/#passthrough-views):
a query over a single table with no `SAMPLE BY` / `GROUP BY`, where each view row
matches one base row. An aggregating view is allowed, but only with a warning in
the log, because a later refresh can rebuild rows that were deleted. The query
must not read another view that has a policy, whether as its base table or
through a join:

```questdb-sql title="Passthrough view that keeps the latest row per symbol"
CREATE MATERIALIZED VIEW trades_latest AS (
  SELECT * FROM trades
) EXPIRE ROWS KEEP LATEST ON timestamp PARTITION BY symbol;
```

A `WHEN` condition is for rules that depend on the **current time**, such as a
rolling `timestamp < dateadd('d', -7, now())` window. The view's query cannot do
this, because it is not allowed to call functions like `now()`. A rule that only
looks at a row's own values belongs in the query's `WHERE` clause instead, which
keeps those rows out of the view completely; see
[`WHERE` filter or `EXPIRE ROWS`?](/docs/concepts/expire-rows/#where-filter-or-expire-rows).

The clause goes after the query (and after `PARTITION BY` if present):

```
EXPIRE ROWS
  { WHEN predicate
  | KEEP LATEST [ ON timestampColumn ] PARTITION BY col [, col ...]
  | KEEP [ N ] ( HIGHEST | LOWEST ) ON col [ PARTITION BY col [, col ...] ] }
  [ CLEANUP EVERY duration ]
```

A `WHEN` threshold that is a fixed value at definition time and comes out as
`NULL` is rejected, because it would expire nothing. This covers the obvious
`timestamp < CAST(NULL AS TIMESTAMP)` and also math that overflows onto the
reserved `NULL` value, such as `timestamp < 2147483647 + 1`. See
[A `NULL` threshold is rejected](/docs/concepts/expire-rows/#a-null-threshold-is-rejected).

For how expired rows are filtered and freed from disk, see
[How `EXPIRE ROWS` works](/docs/concepts/expire-rows/#how-it-works). Change or
remove a policy with
[`ALTER MATERIALIZED VIEW SET EXPIRE`](/docs/query/sql/alter-mat-view-set-expire/).

A view can have both `TTL` and `EXPIRE ROWS`. `TTL` comes first in the statement
and first in effect: it removes rows from the view, and the `EXPIRE ROWS` policy
then applies to what is left. See
[Combining with TTL](/docs/concepts/expire-rows/#combining-with-ttl).

See the [Expiring rows](/docs/concepts/expire-rows/) concept page for all modes,
examples, and details (NULLs, ties, and when rows are deleted from disk).

## Larger example

Create a materialized view that:

- Checks for updates every 15 minutes (`EVERY 15m`)
- Processes data in 1-hour chunks, waiting 5 minutes for late data (`PERIOD`)
- Aggregates from `trades` table (`WITH BASE trades`)
- Stores hourly averages and volumes (`SAMPLE BY 1h`)
- Keeps 30 days of data (`TTL 30 DAYS`)

```questdb-sql title="Fully specified materialized view"
CREATE MATERIALIZED VIEW IF NOT EXISTS trades_hourly_stats
WITH BASE trades
REFRESH EVERY 15m
  START '2025-01-01T00:00:00Z'
  TIME ZONE 'UTC'
  PERIOD (LENGTH 1h DELAY 5m)
AS (
  SELECT
    timestamp,
    symbol,
    avg(price) AS avg_price,
    sum(amount) AS total_volume
  FROM trades
  SAMPLE BY 1h
)
PARTITION BY DAY TTL 30 DAYS;
```

## Metadata

Query view metadata with `materialized_views()`:

```questdb-sql
SELECT view_name, base_table_name, view_status, last_refresh_finish_timestamp
FROM materialized_views();
```

See [meta functions](/docs/query/functions/meta/) for all available columns.

## Query constraints

Materialized view queries must:

- Either aggregate with `SAMPLE BY` or `GROUP BY` on the designated timestamp,
  or be a [passthrough](/docs/concepts/materialized-views/#passthrough-views)
  query over a single table
- Not use `LIMIT` or window functions on the base table (see
  [LIMIT and window function restrictions](#limit-and-window-function-restrictions))
- Not use `FROM-TO`, `FILL`, or `ALIGN TO FIRST OBSERVATION`
- Not use `GROUPING SETS`, `ROLLUP`, or `CUBE`
- Not use non-deterministic functions (`now()`, `rnd_*`)
- Not read [catalogue functions](#catalogue-functions) through a regular view,
  and in QuestDB Enterprise call them only with `SYSTEM ADMIN`
- Not use Enterprise administrative functions, such as `permissions()` or
  `backups()`, or `SHOW CREATE DATABASE` with any ACL category. Use
  `INCLUDE (SCHEMA)` for schema metadata, subject to the catalogue rules below

See [query constraints](/docs/concepts/materialized-views/#query-constraints)
for the full list.

### Catalogue functions

Catalogue functions and statements list database objects or read their
metadata:

- `tables()`, `all_tables()`, `views()`, `materialized_views()`,
  `live_views()`, `wal_tables()`, and `table_storage()`
- `table_columns()`, `table_partitions()`, `wal_transactions()`, and, in
  QuestDB Enterprise, `table_cold_partitions()`
- `information_schema.tables()`, `information_schema.columns()`,
  `information_schema.questdb_columns()`, `pg_class()`, `pg_attribute()`, and
  `pg_attrdef()`
- `reader_pool()`, `writer_pool()`, `query_activity()`, `export_activity()`,
  `files()`, and `glob()`
- `SHOW TABLES`, `SHOW COLUMNS`, `SHOW PARTITIONS`, `SHOW CREATE TABLE`,
  `SHOW CREATE VIEW`, `SHOW CREATE MATERIALIZED VIEW`, `SHOW CREATE LIVE VIEW`,
  and schema-only
  [`SHOW CREATE DATABASE`](/docs/query/sql/show/#use-in-views), such as
  `SHOW CREATE DATABASE INCLUDE (SCHEMA)`

In QuestDB Enterprise 4.2.1 and later, with access control enabled, a database
dump that includes any ACL category is administrative, not just a catalogue
query. Materialized and live views reject it for every principal, even one
holding `SYSTEM ADMIN` or `DATABASE ADMIN`. This includes plain
`SHOW CREATE DATABASE`, since its default is `INCLUDE ALL`. The check applies at
creation and refresh.

A materialized view refreshes under a context that sees every object, and every
reader of the view reads what the refresh stored. To keep a view from
publishing objects its readers cannot
[see](/docs/security/rbac/#object-visibility), these functions and statements
are restricted:

- In the view's own query, `CREATE MATERIALIZED VIEW` accepts them only from
  the built-in admin, unless it has assumed a service account, or from a
  principal holding `SYSTEM ADMIN`, which `DATABASE ADMIN` includes. This check
  applies to QuestDB Enterprise only.
- Reached through a regular view that the query reads, they are rejected at
  `CREATE` and at every refresh, for every principal, because anyone who can
  alter that view could change what the refresh stores. A system view, such as
  [`storage_policies`](/docs/query/functions/meta/#storage_policies), counts as
  part of the view's own query.

After an upgrade to QuestDB 10.1.0 or QuestDB Enterprise 4.1.0, a materialized
view that reads such a function through a regular view is invalidated at its
first refresh. One that calls it in its own query keeps refreshing.

## Permissions (Enterprise)

Creating and managing materialized views requires specific permissions.

### Required permissions

| Permission | Level | Required for |
| ---------- | ----- | ------------ |
| `CREATE MATERIALIZED VIEW` | Database (global) | Creating a materialized view |
| `SELECT` | Table/Column (base table) | All columns referenced in the view query |
| `DROP MATERIALIZED VIEW` | Materialized view | Dropping the view |
| `REFRESH MATERIALIZED VIEW` | Materialized view | Manually refreshing the view, and `REFRESH ... RESUME`, which also requires `SELECT` on what the view's query reads |
| `ALTER MATERIALIZED VIEW` | Materialized view | Replacing the view's query with [`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/) |
| `INSERT` and `INSERT INTO MATERIALIZED VIEW` | Materialized view | [Backfilling](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit) rows into the view |

A materialized view over an [audited view](/docs/security/audited-views/) is
not audited: its refreshes and its reads record nothing. A principal who can
read an audited view and create materialized views can copy its data out of the
audit trail's reach, so grant `CREATE MATERIALIZED VIEW` with that in mind.

### Owner permissions

When you create a materialized view, you automatically receive all permissions on
it (including `DROP MATERIALIZED VIEW`, `REFRESH MATERIALIZED VIEW`, and
`ALTER MATERIALIZED VIEW`) with the `GRANT` option.

### OWNED BY clause

The creator of a materialized view receives all permissions on it, with the
`GRANT` option. `OWNED BY` gives these permissions to a user, group, or service
account instead. QuestDB stores no owner for the view: afterwards they are
ordinary grants that can be revoked like any other.

```questdb-sql
CREATE GROUP analysts;
CREATE MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h
) OWNED BY analysts;
```

:::note
External users (authenticated via external identity providers) must specify the
`OWNED BY` clause when creating materialized views.
:::

### Permission examples

```questdb-sql title="Grant permission to create materialized views"
GRANT CREATE MATERIALIZED VIEW TO user1;
```

```questdb-sql title="Grant SELECT on base table (required to create view from it)"
GRANT SELECT ON trades TO user1;
```

```questdb-sql title="Grant permission to refresh a specific view"
GRANT REFRESH MATERIALIZED VIEW ON trades_hourly TO user1;
```

```questdb-sql title="Grant permission to drop a specific view"
GRANT DROP MATERIALIZED VIEW ON trades_hourly TO user1;
```

## Errors

| Error | Cause |
| ----- | ----- |
| `materialized view already exists` | View exists and `IF NOT EXISTS` not specified |
| `base table does not exist` | Referenced table doesn't exist |
| `query is not supported` | Query doesn't meet constraints (missing SAMPLE BY, uses FILL, etc.) |
| `column '<expr>' requires an explicit alias` | A computed column, constant, or repeated column name has no alias. See [Column names](#column-names) |
| `<name> is not a column; write <name>() to call the function` | A zero-argument function is written without parentheses |
| `aggregating materialized view timestamp must bucket the base table designated timestamp without transformation` | The query buckets another timestamp than the base table's designated timestamp |
| `column list must include the designated timestamp column` | The [column list](#column-list) lacks the query's designated timestamp |
| `timestamp type mismatch between materialized view and query` | The [column list](#column-list) gives the designated timestamp another type than the query's |
| `inconvertible types: <query type> -> <view type>` | A query column isn't convertible to the type of its column in the [column list](#column-list) |
| `catalogue function from view <view> cannot be used in materialized view: <function>` | A regular view the query reads calls a [catalogue function](#catalogue-functions). A `SHOW` statement reports `catalogue statement from view` |
| `catalogue function cannot be used in materialized view without SYSTEM ADMIN: <function>` | The query calls a catalogue function and the creator lacks `SYSTEM ADMIN` (Enterprise). A `SHOW` statement reports `catalogue statement` |
| `administrative function cannot be used in materialized view: <function>` | The query calls an Enterprise administrative function, such as `active_permissions()` or `backups()` |
| `administrative statement cannot be used in materialized view: SHOW CREATE DATABASE` | The query includes an ACL dump (Enterprise); use `INCLUDE (SCHEMA)` under the [catalogue rules](#catalogue-functions) |
| `permission denied` | Missing required permission (Enterprise) |

## See also

- [Materialized views concept](/docs/concepts/materialized-views/)
- [Row expiry concept](/docs/concepts/expire-rows/)
- [REFRESH MATERIALIZED VIEW](/docs/query/sql/refresh-mat-view/)
- [DROP MATERIALIZED VIEW](/docs/query/sql/drop-mat-view/)
- [ALTER MATERIALIZED VIEW AS](/docs/query/sql/alter-mat-view-as/)
- [ALTER MATERIALIZED VIEW ADD COLUMN](/docs/query/sql/alter-mat-view-add-column/)
- [ALTER MATERIALIZED VIEW SET REFRESH](/docs/query/sql/alter-mat-view-set-refresh/)
- [ALTER MATERIALIZED VIEW SET TTL](/docs/query/sql/alter-mat-view-set-ttl/)
- [ALTER MATERIALIZED VIEW SET EXPIRE](/docs/query/sql/alter-mat-view-set-expire/)

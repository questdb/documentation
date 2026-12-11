---
title: Time Partitions
sidebar_label: Partitions
description:
  Overview of QuestDB's partition system for time-series. This is an important
  feature that will help you craft more efficient queries.
---

QuestDB partitions tables by time intervals, storing each interval's data in a
separate directory. This physical separation is fundamental to time-series
performance - it allows the database to skip irrelevant time ranges entirely
during queries and enables efficient data lifecycle management.

## Why partition

Partitioning provides significant benefits for time-series workloads:

- **Query performance**: The SQL optimizer skips partitions outside your query's
  time range. A query for "last hour" on a table with years of data reads only
  one partition, not the entire table.
- **Data lifecycle**: Drop old data instantly with
  [DROP PARTITION](/docs/query/sql/alter-table-drop-partition/) - no expensive
  DELETE operations.
- **Write efficiency**: Out-of-order data only rewrites affected partitions, not
  the entire table. Smaller partitions mean less write amplification.
- **Concurrent access**: Different partitions can be written and read
  simultaneously without contention.

## How partitions work

Partitioning requires a [designated timestamp](/docs/concepts/designated-timestamp/)
column. QuestDB uses this timestamp to determine which partition stores each row.

import Screenshot from "@theme/Screenshot"

<Screenshot
  alt="Diagram showing how table data is organized into time-based partition directories, each containing column files"
  src="images/docs/concepts/partitionModel.svg"
  width={700}
  forceTheme="dark"
/>

Each partition is a directory on disk named by its time interval. Inside, each
column is stored as a separate file (`.d` for data, plus index files for
[SYMBOL](/docs/concepts/symbol/) columns).
[Merge-append partitions](/docs/concepts/merge-append-partitions/) also contain
`_geometry.<n>` files describing pieces that share these column files.

## Choosing a partition interval

Available intervals: `5 MINUTES`, `10 MINUTES`, `15 MINUTES`, `20 MINUTES`,
`30 MINUTES`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `YEAR`, or `NONE`. See
[Sub-hour partitions](#sub-hour-partitions) for the minute intervals.

**Target 30-80 million rows per partition** for tables with average-sized rows.
Tables with many columns should aim for the lower end; tables with few columns can
go higher.

Choose your interval based on how much data you ingest:

| Your data volume        | Recommended interval |
| ----------------------- | -------------------- |
| >2 billion rows/day     | `30 MINUTES` or less |
| 1-2 billion rows/day    | `HOUR`               |
| 30-500 million rows/day | `DAY`                |
| 5-30 million rows/day   | `WEEK`               |
| 1-5 million rows/day    | `MONTH`              |
| \<1 million rows/day    | `YEAR`               |

**Why this matters:**

- **Too many small partitions** increases syscall overhead. Each partition is a
  directory, and operations like queries and compaction must interact with many
  filesystem objects.
- **Too few large partitions** can hurt out-of-order write performance. When late
  data arrives, QuestDB may need to rewrite portions of the partition. Smaller
  partitions limit how much data gets rewritten in worst-case scenarios.

**Other considerations:**
- Match your most common query patterns (if you typically query by day, `DAY`
  partitions align well)
- You can change partitioning later, but it requires recreating the table

For ILP (InfluxDB Line Protocol) ingestion, the default is `DAY`. Change it via
`line.default.partition.by` in `server.conf`.

## Creating partitioned tables

Specify partitioning at table creation:

```questdb-sql
CREATE TABLE trades (
    ts TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE,
    amount DOUBLE
) TIMESTAMP(ts) PARTITION BY DAY;
```

### Sub-hour partitions

For very high ingestion rates, partition by `5`, `10`, `15`, `20` or
`30 MINUTES`. Only sizes that divide an hour are accepted. Available from
QuestDB 10.3.0 and QuestDB Enterprise 4.2.2.

```questdb-sql
CREATE TABLE trades (
    ts TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE
) TIMESTAMP(ts) PARTITION BY 15 MINUTES;
```

Partitions start at UTC multiples of the size within each hour. With
`15 MINUTES`, a row at `09:17:33` goes to the partition that starts at `09:15`:

```
09:00        09:15        09:30        09:45        10:00
  |  T0900     |  T0915     |  T0930     |  T0945     |
                   ^ 09:17:33
```

- `MINUTE` and `MINUTES` are both accepted, case-insensitive. The number and
  the unit are separate words: `15m` is rejected.
- The same syntax works in
  [`CREATE MATERIALIZED VIEW`](/docs/query/sql/create-mat-view/),
  [`CREATE LIVE VIEW`](/docs/query/sql/create-live-view/),
  [`COPY`](/docs/query/sql/copy/) import and Parquet export, and
  `CREATE TABLE AS SELECT`.
- [`line.default.partition.by`](/docs/configuration/ingestion/#linedefaultpartitionby)
  and the REST `/imp` `partitionBy` parameter accept the same values, for
  example `15 MINUTES` or `15MINUTES`.
- `SHOW CREATE TABLE`, `tables()` and `SHOW PARTITIONS` show the interval as
  `15 MINUTES`.
- [TTL](/docs/concepts/ttl/) is set in hours or larger units. Any whole number
  of hours is valid with sub-hour partitions, for example `TTL 2 HOURS`.
- In QuestDB Enterprise, backup, replication and
  [cold storage](/docs/concepts/cold-storage/) support sub-hour partitions.

:::warning

Releases before QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 cannot open a
table with sub-hour partitions. Before going back to an earlier release, drop
these tables or copy their data into tables with another interval.

:::

### Default behavior by creation method

| Creation method                          | Default partition |
| ---------------------------------------- | ----------------- |
| SQL `CREATE TABLE` (no `PARTITION BY`)   | `NONE`            |
| SQL `CREATE TABLE` (with `PARTITION BY`) | As specified      |
| ILP auto-created tables                  | `DAY`             |

### Partition directory naming

| Interval      | Directory format  | Example           |
| ------------- | ----------------- | ----------------- |
| `<n> MINUTES` | `YYYY-MM-DDTHHmm` | `2026-01-15T0915` |
| `HOUR`        | `YYYY-MM-DDTHH`   | `2026-01-15T09`   |
| `DAY`         | `YYYY-MM-DD`      | `2026-01-15`      |
| `WEEK`        | `YYYY-Www`        | `2026-W03`        |
| `MONTH`       | `YYYY-MM`         | `2026-01`         |
| `YEAR`        | `YYYY`            | `2026`            |

For sub-hour partitions, `DROP PARTITION LIST` and `CONVERT PARTITION LIST`
accept the directory name or any time within the partition: both
`'2026-01-15T0917'` and `'2026-01-15T09:17:33'` select `2026-01-15T0915` on a
`15 MINUTES` table.

## Inspecting partitions

Use `SHOW PARTITIONS` or the `table_partitions()` function:

```questdb-sql
SHOW PARTITIONS FROM trades;
```

| index | partitionBy | name       | minTimestamp         | maxTimestamp         | numRows | diskSizeHuman |
| ----- | ----------- | ---------- | -------------------- | -------------------- | ------- | ------------- |
| 0     | DAY         | 2026-01-15 | 2026-01-15T00:00:00Z | 2026-01-15T23:59:59Z | 1440000 | 68.0 MiB      |
| 1     | DAY         | 2026-01-16 | 2026-01-16T00:00:00Z | 2026-01-16T12:30:00Z | 750000  | 35.2 MiB      |

Both interfaces also expose `deadRows`, `lastWriteTimestamp` and `pieceCount`
for [monitoring merge-append partitions](/docs/concepts/merge-append-partitions/#monitor-partitions).

The `table_partitions()` function returns the same data and can be used in
queries with `WHERE`, `JOIN`, or `UNION`:

```questdb-sql
SELECT name, numRows, diskSizeHuman
FROM table_partitions('trades')
WHERE numRows > 1000000;
```

## Storage on disk

A partitioned table's directory structure:

```
db/trades/
├── 2026-01-15/           # Partition directory
│   ├── ts.d              # Timestamp column data
│   ├── symbol.d          # Symbol column data
│   ├── symbol.k          # Symbol column index
│   ├── symbol.v          # Symbol column values
│   ├── price.d           # Price column data
│   └── amount.d          # Amount column data
├── 2026-01-16/
│   ├── ts.d
│   ├── ...
└── _txn                  # Transaction metadata
```

## Partition storage format

By default, each partition is stored in QuestDB's native column format (the
`.d` files above). A partitioned WAL table can instead store its partitions as
[Parquet](/docs/concepts/parquet/), set with the `FORMAT` clause on
[`CREATE TABLE`](/docs/query/sql/create-table/#partition-format) or later with
[`ALTER TABLE SET FORMAT`](/docs/query/sql/alter-table-set-format/). Individual
existing partitions can also be converted in place; see
[in-place Parquet conversion](/docs/concepts/parquet/#in-place-conversion).
Parquet partitions remain fully queryable.

## Partition splitting and squashing

When out-of-order data arrives for an existing partition, QuestDB may split that
partition to avoid rewriting all its data. This is an optimization for write
performance. For the broader story on out-of-order ingestion, including
write amplification and tuning, see
[Out-of-order data](/docs/concepts/out-of-order-data/).

A split occurs when:
- The existing partition prefix is larger than the new data plus suffix
- The prefix exceeds `cairo.o3.partition.split.min.size` (default: 50MB)

Split partitions appear with timestamp suffixes in `SHOW PARTITIONS`:

| name                     | numRows |
| ------------------------ | ------- |
| 2026-01-15               | 1259999 |
| 2026-01-15T205959-880001 | 60002   |

For WAL tables, commit housekeeping folds cold adjacent folders toward
`cairo.o3.partition.max.splits` (default: 20) for every partition, including
older ones. This is a target, not a hard limit: hot folders can temporarily
keep a partition above it. Non-active split partitions become eligible for
background merging after every folder has been idle for
`cairo.partition.compaction.squash.idle.timeout` (default: 30 minutes), subject
to the [sweep's event-time and safety checks](/docs/concepts/merge-append-partitions/#compaction).

For non-WAL tables, commit housekeeping uses `cairo.o3.partition.max.splits`
for the latest partition and `cairo.o3.mid.partition.max.splits` (default: 1)
for older partitions. Non-WAL tables are outside the background sweep.
These policies apply even when
[merge-append partitions](/docs/concepts/merge-append-partitions/) are disabled.

To manually squash all splits:

```questdb-sql
ALTER TABLE trades SQUASH PARTITIONS;
```

`DROP PARTITION` removes all splits of the named partition.

## See also

- [Designated timestamp](/docs/concepts/designated-timestamp/) — Required for partitioning
- [DROP PARTITION](/docs/query/sql/alter-table-drop-partition/) — Remove old partitions
- [TTL](/docs/concepts/ttl/) — Automatic partition cleanup by age
- [Storage Policy](/docs/concepts/storage-policy/) — Graduated partition lifecycle (convert to Parquet, upload, then drop) in QuestDB Enterprise
- [Cold storage](/docs/concepts/cold-storage/) — Keep historical partitions queryable from object storage in QuestDB Enterprise

---
title: CREATE TABLE reference
sidebar_label: CREATE TABLE
description: CREATE TABLE SQL keywords reference documentation.
---

To create a new table in the database, the `CREATE TABLE` keywords followed by
column definitions are used.

`CREATE TABLE` has three creation modes:

1. **[Providing the table schema](#syntax)** -
   define each column and its type yourself.
2. **[CREATE TABLE AS SELECT](#create-table-as)** -
   derive both schema and data from a query.
3. **[CREATE TABLE LIKE](#create-table-like)** -
   clone the structure (but not the data) of an existing table.

The first two modes accept the same set of optional clauses:

- [`TIMESTAMP`](#designated-timestamp) - designated timestamp column
- [`PARTITION BY`](#partitioning) - partition unit and WAL mode
- [`FORMAT`](#partition-format) - partition storage format (`NATIVE` or `PARQUET`)
- [`TTL`](#time-to-live-ttl) - time-to-live for partitions
- [`STORAGE POLICY`](#storage-policy) - partition lifecycle automation (Enterprise)
- [`DEDUP`](#deduplication) - deduplication mode (`UPSERT` or `SKIP`) and keys
  (can also be set later with
  [`ALTER TABLE DEDUP ENABLE`](/docs/query/sql/alter-table-enable-deduplication/))
- [`WITH`](#with-table-parameter) - table parameters
- [`IN VOLUME`](#table-target-volume) - target volume for storage
- [`OWNED BY`](#owned-by) - who receives the creator's permissions (Enterprise)
- [`REPLICATE TO`](#replicate-to) - which object stores the table replicates to
  (Enterprise)

## Syntax

```questdb-sql title="Providing the table schema"
CREATE [ATOMIC | BATCH n [o3MaxLag value]]
TABLE [IF NOT EXISTS] tableName
    (columnName columnTypeDef [, columnName columnTypeDef ...])  -- see Type definition
    [, INDEX (columnRef [CAPACITY n | TYPE POSTING [DELTA | EF]]) ...]  -- see Column indexes
    [TIMESTAMP (columnName)
        [PARTITION BY { NONE | YEAR | MONTH | WEEK | DAY | HOUR
                      | { 5 | 10 | 15 | 20 | 30 } MINUTE[S] }
            [ TTL n { HOUR[S] | DAY[S] | WEEK[S] | MONTH[S] | YEAR[S] }
            | STORAGE POLICY ( policyStage [, policyStage ...] ) ]
            [FORMAT { NATIVE | PARQUET }]
            [BYPASS WAL | WAL]]]
    [DEDUP { UPSERT | SKIP } KEYS (columnName [, columnName ...])]
    [WITH tableParameter]
    [IN VOLUME 'alias']
    [OWNED BY ownerName]
    [REPLICATE TO { ( destination [, destination ...] ) [WITHOUT HA] | NONE }];
```

Inline indexes (including covering indexes with `INCLUDE`) are declared
on the column itself in `columnTypeDef` — see [Type definition](#type-definition)
and [Column indexes](#column-indexes).

```questdb-sql title="Create from a query (CREATE TABLE AS SELECT)"
CREATE [ATOMIC | BATCH n [o3MaxLag value]]
TABLE [IF NOT EXISTS] tableName
    AS (selectQuery)
    [, cast(columnRef AS columnTypeDef) ...]  -- see Type definition
    [, INDEX (columnRef [CAPACITY n | TYPE POSTING [DELTA | EF]]) ...]  -- see Column indexes
    [TIMESTAMP (columnName)
        [PARTITION BY { NONE | YEAR | MONTH | WEEK | DAY | HOUR
                      | { 5 | 10 | 15 | 20 | 30 } MINUTE[S] }
            [ TTL n { HOUR[S] | DAY[S] | WEEK[S] | MONTH[S] | YEAR[S] }
            | STORAGE POLICY ( policyStage [, policyStage ...] ) ]
            [FORMAT { NATIVE | PARQUET }]
            [BYPASS WAL | WAL]]]
    [DEDUP { UPSERT | SKIP } KEYS (columnName [, columnName ...])]
    [WITH tableParameter]
    [IN VOLUME 'alias']
    [OWNED BY ownerName]
    [REPLICATE TO { ( destination [, destination ...] ) [WITHOUT HA] | NONE }];
```

`OWNED BY` and `REPLICATE TO` may come in either order.

Where `policyStage` is one of:

```
TO PARQUET duration | TO REMOTE duration | DROP LOCAL duration | DROP REMOTE duration
```

Stages are Enterprise-only, all optional, and their durations must be positive.
A drop stage may not precede the write it depends on (`TO PARQUET` and
`TO REMOTE` before `DROP LOCAL`; `DROP LOCAL` before `DROP REMOTE`). `TTL` and
`STORAGE POLICY` are mutually exclusive — see [Storage Policy](#storage-policy).

```questdb-sql title="Create from another table's structure (CREATE TABLE LIKE)"
CREATE TABLE [IF NOT EXISTS] tableName (LIKE sourceTableName)
    [OWNED BY ownerName]
    [REPLICATE TO { ( destination [, destination ...] ) [WITHOUT HA] | NONE }];
```

:::note

Checking table metadata can be done via the `tables()` and `table_columns()`
functions which are described in the
[meta functions](/docs/query/functions/meta/) documentation page.

:::

## Examples

The following examples demonstrate creating tables from basic statements, and
introduces feature such as [partitioning](/glossary/database-partitioning/),
designated timestamps and data deduplication. For more information on the
concepts introduced to below, see

- [designated timestamp](/docs/concepts/designated-timestamp/) reference on
  electing a timestamp column
- [partition](/docs/concepts/partitions/) documentation which describes how
  partitions work in QuestDB
- [symbol](/docs/concepts/symbol/) reference for using the `symbol` data type
- [data deduplication](/docs/concepts/deduplication/) reference on discarding
  duplicates.

This first iteration of our example creates a table with a designated timestamp
and also applies a partitioning strategy, `BY DAY`:

```questdb-sql title="Basic example, partitioned by day"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY;
```

Now we can add a time-to-live (TTL) period. Once an entire data partition is
past its TTL, it becomes eligible for automatic removal.

```questdb-sql title="With TTL"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
TTL 1 WEEK;
```

Next, we enable deduplication on the timestamp and symbol columns. A new row
with the same timestamp and symbol as a stored row replaces it:

```questdb-sql title="With deduplication on timestamp and symbol"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
TTL 1 WEEK
DEDUP UPSERT KEYS (timestamp, symbol);
```

## Write-Ahead Log (WAL) Settings

By default, created tables are
[Write-Ahead Log enabled](/docs/concepts/write-ahead-log/). While we recommend
WAL-enabled tables, it is still possible to create non-WAL-enabled tables.

`CREATE TABLE`'s
[global configuration setting](/docs/configuration/cairo-engine/) allows you to
alter the default behaviour via `cairo.wal.enabled.default`:

- `true`: Creates a WAL table (default)
- `false`: Creates a non-WAL table

And on an individual basis, you can also use `BYPASS WAL`.

## Designated timestamp

The timestamp function allows for specifying which column (which must be of
`timestamp` type) should be a designated timestamp for the table. For more
information, see the [designated timestamp](/docs/concepts/designated-timestamp/)
reference.

The designated timestamp column **cannot be changed** after the table has been
created.

## Partitioning

`PARTITION BY` allows for specifying the
[partitioning strategy](/docs/concepts/partitions/) for the table. Tables created
via SQL are not partitioned by default (`NONE`) and tables can be partitioned by
one of the following:

- `NONE`: the default when partition is not defined.
- `YEAR`
- `MONTH`
- `WEEK`
- `DAY`
- `HOUR`
- `5 MINUTES`, `10 MINUTES`, `15 MINUTES`, `20 MINUTES` or `30 MINUTES`

```questdb-sql title="Partition by 15 minutes"
CREATE TABLE market_data (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    bids DOUBLE[][],
    asks DOUBLE[][]
) TIMESTAMP(timestamp) PARTITION BY 15 MINUTES;
```

The partitioning strategy **cannot be changed** after the table has been
created.

## Partition format

By default, table partitions are stored in QuestDB's `NATIVE` binary format. A
partitioned [WAL](/docs/concepts/write-ahead-log/) table can instead store its
partitions as [Parquet](/docs/concepts/parquet/) by adding a `FORMAT`
clause after `PARTITION BY` (and after `TTL` or `STORAGE POLICY`, if present):

```questdb-sql title="Store partitions as Parquet"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
FORMAT PARQUET;
```

`FORMAT` accepts one of:

- `NATIVE` (default): QuestDB's native column format.
- `PARQUET`: partitions are stored as Parquet.

Notes and constraints:

- `FORMAT PARQUET` is only supported on **partitioned WAL tables**. It is
  rejected on non-partitioned or `BYPASS WAL` tables.
- To change the format after creation, use
  [`ALTER TABLE SET FORMAT`](/docs/query/sql/alter-table-set-format/). Changing
  the format does not convert existing partitions; it applies to partitions
  written afterwards.
- Out-of-order writes into a Parquet partition are more expensive than into a
  native partition.

To convert individual existing partitions instead of setting a table-wide
format, see
[in-place Parquet conversion](/docs/concepts/parquet/#in-place-conversion).

## Time To Live (TTL)

To store and analyze only recent data, configure a time-to-live (TTL) period on
a table using the `TTL` clause, placing it right after `PARTITION BY <unit>`.
You can't set TTL on a non-partitioned table.

Follow the `TTL` keyword with a number and a time unit, one of:

- `HOURS`
- `DAYS`
- `WEEKS`
- `MONTHS`
- `YEARS`

TTL units fall into two categories:

1. Fixed time periods:
   - `HOURS`
   - `DAYS`
   - `WEEKS`
2. Calendar-based periods:
   - `MONTHS`
   - `YEARS`

Fixed-time periods are always exact durations: `1 WEEK` is always 7 days.

Calendar-based periods may vary in length: `1 MONTH` from January 15th goes to
February 15th and could be between 28 and 31 days.

QuestDB accepts both singular and plural forms:

- `HOUR` or `HOURS`
- `DAY` or `DAYS`
- `WEEK` or `WEEKS`
- `MONTH` or `MONTHS`
- `YEAR` or `YEARS`

It also supports shorthand notation: `3H` for 3 hours, `2M` for 2 months.

:::note

QuestDB drops data that exceeded its TTL only a whole partition at a time. For
this reason, the TTL period must be a whole number multiple of the table's
partition size.

For example:

- If a table is partitioned by `DAY`, the TTL must be a whole number of days
  (`24 HOURS`, `2 DAYS` and `3 MONTHS` are all accepted)
- If a table is partitioned by `MONTH`, the TTL must be in months or years.
  QuestDB won't accept the `HOUR`, `DAY`, or `WEEK` units
- If a table is partitioned by minutes, such as `15 MINUTES`, any TTL is
  accepted. TTL has no minute unit, so the shortest TTL is `1 HOUR`

Refer to the [section on TTL in Concepts](/docs/concepts/ttl/) for detailed
information on the behavior of this feature.

:::

:::note

In QuestDB Enterprise, use `STORAGE POLICY` instead of `TTL`.
`CREATE TABLE ... TTL` is still accepted for backward compatibility and is
translated into a `STORAGE POLICY(DROP LOCAL ...)`. On an existing table,
`ALTER TABLE SET TTL` with a non-zero value is rejected with `TTL is not
supported on Enterprise tables; use a storage policy instead`. A table can still
carry a TTL if it was created in QuestDB Open Source and later upgraded to
Enterprise; clear that legacy TTL with `ALTER TABLE SET TTL 0 HOURS` before
setting a storage policy.

:::

## Storage Policy

:::note

Storage policies are available in **QuestDB Enterprise** only.

:::

A [storage policy](/docs/concepts/storage-policy/) automates the partition
lifecycle by defining when partitions are converted to Parquet locally and
when local copies are dropped. Place the `STORAGE POLICY(...)` clause after
`PARTITION BY`:

```questdb-sql title="With storage policy (Enterprise)"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
STORAGE POLICY(TO PARQUET 3d, DROP LOCAL 1M);
```

A storage policy supports up to four settings: `TO PARQUET`, `TO REMOTE`,
`DROP LOCAL`, and `DROP REMOTE`. All are optional and all TTL values must be
positive. A drop stage may not precede the write it depends on (`TO PARQUET`
and `TO REMOTE` before `DROP LOCAL`; `DROP LOCAL` before `DROP REMOTE`), while
`TO PARQUET` and `TO REMOTE` are independent. Converting a partition to Parquet
removes its native files and serves reads from the Parquet file.

`TO REMOTE` and `DROP REMOTE` drive [cold storage](/docs/concepts/cold-storage/): they upload the partition to object storage, where it stays queryable, and later reclaim it. Both require cold storage to be enabled and a WAL table.

To modify a storage policy after table creation, see
[ALTER TABLE SET STORAGE POLICY](/docs/query/sql/alter-table-set-storage-policy/).

## Deduplication

[Deduplication](/docs/concepts/deduplication/) keeps one row for each
combination of the columns listed in `KEYS`. When a new row matches a stored
row, or an earlier row of the same commit, on every key column, the mode
decides which row is kept:

- `UPSERT` replaces every matching stored row with the new row. The latest
  write wins.
- `SKIP` keeps the stored row and discards the new row. The first write wins.

Deduplication only works on
[Write-Ahead Log (WAL)](/docs/concepts/write-ahead-log/) tables.

You can include multiple columns of different types in the `KEYS` list.

However, there are a few limitations to keep in mind:

- You must include the designated timestamp column
- You cannot use an [`ARRAY`](/docs/query/datatypes/overview) column

`CREATE TABLE AS SELECT` accepts the same clause, and
[`CREATE TABLE LIKE`](#create-table-like) copies the keys and the mode of the
source table.

You can change the deduplication configuration at any time using `ALTER TABLE`:

- Enable deduplication, change the keys, or switch between `UPSERT` and `SKIP`
  with
  [`ALTER TABLE DEDUP ENABLE`](/docs/query/sql/alter-table-enable-deduplication/)
- Disable deduplication with
  [`ALTER TABLE DEDUP DISABLE`](/docs/query/sql/alter-table-disable-deduplication/)

### Examples

```questdb-sql title="Creating a table for tracking ticker prices with daily partitions and upsert deduplication"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
DEDUP UPSERT KEYS (timestamp, symbol);
```

```questdb-sql title="Keeping the first row per timestamp and symbol, discarding later duplicates"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
DEDUP SKIP KEYS (timestamp, symbol);
```

```questdb-sql title="Enabling dedup on an existing table, for timestamp and ticker columns"
ALTER TABLE trades DEDUP ENABLE UPSERT KEYS (timestamp, symbol);
```

```questdb-sql title="Switching an existing table to SKIP deduplication"
ALTER TABLE trades DEDUP ENABLE SKIP KEYS (timestamp, symbol);
```

```questdb-sql title="Disabling dedup on the entire table"
ALTER TABLE trades DEDUP DISABLE;
```

```questdb-sql title="Checking whether a table has dedup enabled"
SELECT dedup FROM tables() WHERE table_name = '<the table name>';
```

```questdb-sql title="Checking the dedup mode and keys of a table"
SHOW CREATE TABLE trades;
```

The `dedup` column of `tables()` is `true` in both modes. The output of
`SHOW CREATE TABLE` includes the `DEDUP UPSERT KEYS(...)` or
`DEDUP SKIP KEYS(...)` clause.

```questdb-sql title="Checking whether a column has dedup enabled"
SELECT `column`, upsertKey FROM table_columns('<the table name>');
```

## IF NOT EXISTS

An optional `IF NOT EXISTS` clause may be added directly after the
`CREATE TABLE` keywords to indicate that a new table should be created if one
with the desired table name does not already exist.

```questdb-sql
CREATE TABLE IF NOT EXISTS trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY;
```

## Table name

Internally the table name is used as a directory name on the file system. It can
contain both ASCII and Unicode characters. The table name **must be unique** and
an error is returned if a table already exists with the requested name.

Validation rules:
- Length: subject to filesystem limits (typically ≤255).
- Spaces: **not** allowed at the start or end.
- Period `.`: only a **single** dot is allowed **not** at the start or end and **not** next to another dot.
- Disallowed characters: `?`, `,`, `'`, `"`, `\`, `/`, `:`, `)`, `(`, `+`, `*`, `%`, `~`, `\u0000`, `\u0001`,
`\u0002`, `\u0003`, `\u0004`, `\u0005`, `\u0006`, `\u0007`, `\u0008`, `\t`, `\u000B`, `\u000c`, `\r`, `\n`,
`\u000e`, `\u000f`, `\u007f`, `0xfeff` (UTF-8 BOM).

Some clients may have trouble parsing table names that contain unusual characters, even if those names are valid in
QuestDB. For best results, we recommend using only alphanumeric characters along with `-`, `_`, or `.`.

In addition, table names are case insensitive: `example`, `exAmPlE`, `EXAMplE`
and `EXAMPLE` are all treated the same. Table names containing spaces or period
`.` character must be enclosed in **double quotes**, for example:

```questdb-sql
CREATE TABLE "example out of.space" (a INT);
INSERT INTO "example out of.space" VALUES (1);
```

## Column name

As with table names, the column name is used for file names internally. Although
it does support both ASCII and Unicode characters, character restrictions
specific to the file system still apply.

Tables may have up to **2,147,483,647** columns. Column names are also case
insensitive. For example: `example`, `exAmPlE`, `EXAMplE` and `EXAMPLE` are all
treated the same. However, column names **must be** unique within each table and
**must not contain** a period `.` character.

Validation rules:
  - Length: subject to filesystem limits (typically ≤255).
	-	Period `.` : not allowed.
	-	Hyphen `-`: not allowed.
	-	Other disallowed characters: `?`, `.`, `,`, `'`, `"`, `\`, `/`, `:`, `)`, `(`, `+`, `-`, `*`, `%`, `~`,
  `\u0000`, `\u0001`, `\u0002`, `\u0003`, `\u0004`, `\u0005`, `\u0006`, `\u0007`, `\u0008`, `\t`, `\u000B`,
  `\u000c`, `\n`, `\r`, `\u000e`, `\u000f`, `\u007f`, `0xfeff` (UTF-8 BOM).

Some clients may have trouble parsing column names that contain unusual characters, even if those names are valid in
QuestDB. For best results, we recommend using only alphanumeric characters along with `-`, or `_`.

## Type definition

When specifying a column, a name and
[type definition](/docs/query/datatypes/overview/) must be provided.

```questdb-sql
columnTypeDef ::=
    -- Types with parameters
      DECIMAL(<precision>, <scale>)
    | DOUBLE[][]...  -- array: one [] pair per dimension
    | GEOHASH(<size>)
    | SYMBOL [CAPACITY distinctValueEstimate] [CACHE | NOCACHE]
             [INDEX [ CAPACITY valueBlockSize
                    | TYPE POSTING [DELTA | EF] [INCLUDE (col, ...)] ]]
    -- Simple types
    | BINARY | BOOLEAN | BYTE | CHAR | DATE | DOUBLE | FLOAT
    | INT | IPV4 | LONG | LONG256 | SHORT | STRING
    | TIMESTAMP | TIMESTAMP_NS | UUID | VARCHAR
```

### Symbols

Optional keywords and parameters may follow the `symbol` type which allow for
further optimization on the handling of this type. For more information on the
benefits of using this type, see the [symbol](/docs/concepts/symbol/) overview.

#### Symbol capacity

`CAPACITY` is optional and sets the starting capacity of the column's symbol
table, `cairo.default.symbol.capacity` (256) by default. Capacity grows
automatically: after each commit, a column holding more than 80% of its
capacity is resized, which is cheap. Set `CAPACITY` only when a large number
of distinct values arrives at once, as in a large
[`COPY`](/docs/query/sql/copy/), so the column starts at the right size:

```questdb-sql
CREATE TABLE trades (
  timestamp TIMESTAMP,
  account SYMBOL CAPACITY 100000,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY;
```

#### Symbol caching

`CACHE | NOCACHE` is used to specify whether a symbol should be cached. The
default value is `CACHE` unless otherwise specified.

```questdb-sql
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL NOCACHE,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp);
```

### Per-column Parquet encoding, compression, and bloom filters

```questdb-sql
PARQUET(encoding [, compression[(level)]])
```

Column definitions may include an optional
`PARQUET(encoding [, compression[(level)]] [, BLOOM_FILTER])` clause. These
settings only affect
[Parquet partitions](/docs/concepts/parquet/#in-place-conversion) and are
ignored for native partitions. Encoding, compression, and bloom filter are all
optional — use `default` for the encoding when specifying compression only.

```questdb-sql title="CREATE TABLE with per-column Parquet config"
CREATE TABLE sensors (
    ts TIMESTAMP,
    temperature DOUBLE PARQUET(rle_dictionary, zstd(3)),
    humidity FLOAT PARQUET(rle_dictionary),
    device_id VARCHAR PARQUET(default, lz4_raw, BLOOM_FILTER),
    status INT
) TIMESTAMP(ts) PARTITION BY DAY;
```

When omitted, columns use the global defaults: a type-appropriate encoding and
the server-wide compression codec
(`cairo.partition.encoder.parquet.compression.codec`). Bloom filters are not
generated unless explicitly enabled.

#### Supported encodings

| Encoding                | SQL keyword               | Valid column types                   |
| ----------------------- | ------------------------- | ------------------------------------ |
| Plain                   | `plain`                   | All                                  |
| RLE Dictionary          | `rle_dictionary`          | All except BOOLEAN, ARRAY AND STRING |
| Delta Length Byte Array | `delta_length_byte_array` | STRING, BINARY, VARCHAR              |
| Delta Binary Packed     | `delta_binary_packed`     | INT, LONG, DATE, TIMESTAMP           |

- **Plain** — stores values as-is with no transformation. Simplest encoding
  with no overhead. Use as a fallback when data has high cardinality and no
  exploitable patterns (e.g. random floats or UUIDs).
- **RLE Dictionary** — builds a dictionary of unique values and replaces each
  value with a short integer key. The keys are then encoded with a hybrid of
  run-length encoding (for repeated consecutive keys) and bit-packing (for
  non-repeating sequences). Best for low-to-medium cardinality columns (status
  codes, device IDs, symbols). The lower the cardinality, the greater the
  compression.
- **Delta Length Byte Array** — delta-encodes the lengths of consecutive
  string/binary values, then stores the raw bytes back-to-back. This is the
  Parquet-recommended encoding for byte array columns and is always preferred
  over `plain` for STRING, BINARY, and VARCHAR.
- **Delta Binary Packed** — delta-encodes integer values and packs the deltas
  into a compact binary representation. Effective for monotonically increasing
  or slowly changing integer/timestamp columns (e.g. sequential IDs, event
  timestamps).

For the full specification of each encoding, see the
[Apache Parquet encodings documentation](https://parquet.apache.org/docs/file-format/data-pages/encodings/).

When no encoding is specified, QuestDB picks a type-appropriate default:
`rle_dictionary` for SYMBOL and VARCHAR, `delta_length_byte_array` for STRING
and BINARY, and `plain` for everything else.

#### Supported compression codecs

| Codec        | SQL keyword    | Level range |
| ------------ | -------------- | ----------- |
| LZ4 Raw      | `lz4_raw`      | --          |
| Zstd         | `zstd`         | 1-22        |
| Snappy       | `snappy`       | --          |
| Gzip         | `gzip`         | 1-9         |
| Brotli       | `brotli`       | 0-11        |
| Uncompressed | `uncompressed` | --          |

- **LZ4 Raw** — extremely fast compression and decompression with a moderate
  ratio. No tunable level. This is the QuestDB default and a good choice for
  most workloads where query throughput matters.
- **Zstd** — excellent balance of compression ratio and speed across its level
  range. Lower levels (1-3) approach LZ4 speed with better ratios; higher
  levels (up to 22) rival Brotli ratios. A strong general-purpose choice when
  storage savings justify slightly slower decompression.
- **Snappy** — very fast compression and decompression with moderate ratio. No
  tunable level. Similar trade-offs to LZ4 Raw.
- **Gzip** — widely supported, higher compression ratio than Snappy or LZ4 at
  the cost of slower decompression, which reduces query throughput. Higher
  levels (up to 9) improve ratio but further increase CPU time.
- **Brotli** — achieves some of the highest compression ratios, especially at
  higher levels, but decompression is significantly slower. Best suited for
  cold/archival data where storage savings outweigh query throughput.
- **Uncompressed** — no compression. Fastest decompression (none needed) but
  largest file size. Useful when data is already incompressible.

For more details on Parquet compression, see the
[Apache Parquet compression documentation](https://parquet.apache.org/docs/file-format/data-pages/compression/).

To modify encoding or compression on existing tables, see
[ALTER TABLE ALTER COLUMN SET PARQUET](/docs/query/sql/alter-table-alter-column-set-parquet/).

#### Bloom filters

The optional `BLOOM_FILTER` keyword enables
bloom filter generation for a column
when partitions are converted to Parquet. Bloom filters allow QuestDB to skip
row groups that do not contain matching values, significantly speeding up
equality and `IN` queries on large Parquet partitions.

`BLOOM_FILTER` can appear in several positions:

```questdb-sql title="As the sole argument (default encoding/compression)"
CREATE TABLE t (
  a VARCHAR PARQUET(BLOOM_FILTER),
  ts TIMESTAMP
) TIMESTAMP(ts) PARTITION BY DAY;
```

```questdb-sql title="With encoding"
CREATE TABLE t (
  a INT PARQUET(delta_binary_packed, BLOOM_FILTER),
  ts TIMESTAMP
) TIMESTAMP(ts) PARTITION BY DAY;
```

```questdb-sql title="With encoding and compression"
CREATE TABLE t (
  a INT PARQUET(delta_binary_packed, zstd(3), BLOOM_FILTER),
  ts TIMESTAMP
) TIMESTAMP(ts) PARTITION BY DAY;
```

The false positive probability (FPP) for bloom filters is a global setting
(`cairo.partition.encoder.parquet.bloom.filter.fpp`, default `0.01`) and cannot
be configured per column. See
the [Configuration reference](/docs/configuration/overview/) for all
configuration options.

:::note

When converting partitions with an explicit `bloom_filter_columns` option in
[`CONVERT PARTITION`](/docs/concepts/parquet/#bloom-filters-for-in-place-conversion),
the explicit list overrides per-column `BLOOM_FILTER` metadata.

:::

### Casting types

`castDef` - casts the type of a specific column. `columnRef` must reference
existing column in the `selectSql`

```questdb-sql
cast(columnRef AS columnTypeDef)
```

```questdb-sql
CREATE TABLE test AS (
  SELECT x FROM long_sequence(10)
), CAST (x AS DOUBLE);
```

## Column indexes

Index definitions are used to create an
[index](/docs/concepts/deep-dive/indexes/) for a table column. The
referenced column must be of type [symbol](/docs/concepts/symbol/).

Each index can be declared either **inline** (on the column itself) or
**out-of-line** (in a trailing `INDEX(...)` clause):

```questdb-sql
-- Bitmap (default)
columnRef SYMBOL INDEX [CAPACITY n]
INDEX (columnRef [CAPACITY n])

-- Posting (with optional covering and encoding variant)
columnRef SYMBOL INDEX TYPE POSTING [DELTA | EF] [INCLUDE (col, ...)]
INDEX (columnRef TYPE POSTING [DELTA | EF])
```

`INCLUDE` is only valid with the inline form — see
[Posting index with covering columns (INCLUDE)](#posting-index-with-covering-columns-include)
below.

### Bitmap index (default)

Out-of-line syntax (one or more trailing `INDEX(...)` clauses after the
column list):

```questdb-sql
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
), INDEX(symbol) TIMESTAMP(timestamp);
```

Inline syntax (declared on the column):

```questdb-sql
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL INDEX,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp);
```

### Posting index

The [posting index](/docs/concepts/deep-dive/posting-index/) offers better
compression and read performance than the default bitmap index. Use
`INDEX TYPE POSTING` with either inline or out-of-line syntax:

```questdb-sql
-- Inline syntax
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL INDEX TYPE POSTING,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY;

-- Out-of-line syntax
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
), INDEX(symbol TYPE POSTING)
TIMESTAMP(timestamp) PARTITION BY DAY;
```

### Posting index with covering columns (INCLUDE)

The [`INCLUDE` clause](/docs/concepts/deep-dive/posting-index/#covering-index)
stores additional column values in the index sidecar files. Queries that
only need these columns plus the indexed symbol can be served entirely
from the index, bypassing column files:

```questdb-sql
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL INDEX TYPE POSTING INCLUDE (price, exchange),
  exchange SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp) PARTITION BY DAY;
```

The designated timestamp column is automatically included — you do not need
to list it in the `INCLUDE` clause. With this schema, the following query
reads only from the index sidecar:

```questdb-sql
SELECT timestamp, price FROM trades WHERE symbol = 'AAPL';
```

:::note

`INCLUDE` is only supported with inline column syntax (not out-of-line
`INDEX(col ...)`). Use `ALTER TABLE` to add covering columns to an existing
table.

:::

:::tip

Posting indexes (with or without `INCLUDE`) work on both WAL and `BYPASS WAL`
tables.

:::

See [Posting index and covering index](/docs/concepts/deep-dive/posting-index/)
for a comprehensive guide including supported column types, query patterns,
and performance characteristics.

:::warning

- The **index capacity** and
  [**symbol capacity**](/docs/concepts/symbol/) are different
  settings.
- The index capacity value should not be changed, unless a user is aware of all
  the implications.
- `CAPACITY` is only supported for bitmap indexes — it cannot be used with
  posting indexes.

:::

See the [Index concept](/docs/concepts/deep-dive/indexes/#how-indexes-work) for more
information about indexes.

## OWNED BY

_Enterprise only._

When a user creates a new table, they automatically get all table level
permissions with the `GRANT` option for that table. However, if the `OWNED BY`
clause is used, the permissions instead go to the user, group, or service
account named in that clause.

QuestDB stores no owner for the table. `OWNED BY` only decides who receives
these permissions when the table is created, and afterwards they are ordinary
grants that can be revoked like any other.

The `OWNED BY` clause cannot be omitted if the table is created by an external
user, because permissions cannot be granted to them.

```questdb-sql
CREATE GROUP analysts;
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
OWNED BY analysts;
```

## REPLICATE TO

_Enterprise only._

Chooses the object stores the table replicates to, its
[replication destinations](/docs/high-availability/replication-destinations/).
Each `destination` is `default`, the store set by `replication.object.store`,
or a location declared in
[`replication.locations`](/docs/configuration/database-replication/#replicationlocations).
`REPLICATE TO NONE` keeps the table out of replication.

```questdb-sql title="High availability, plus a copy in archive"
CREATE TABLE trades (
  ts TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE
) TIMESTAMP(ts) PARTITION BY DAY
REPLICATE TO (default, archive);
```

Only `default` gives the table high availability. On a node with
`replication.object.store`, a set that leaves out `default` must end in
`WITHOUT HA`: replicas then do not follow the table, and it becomes read-only
when another node is promoted. See
[Tables without high availability](/docs/high-availability/replication-destinations/#tables-without-high-availability).

```questdb-sql title="Archive only, without high availability"
CREATE TABLE audit_log (
  ts TIMESTAMP,
  principal SYMBOL,
  action VARCHAR
) TIMESTAMP(ts) PARTITION BY MONTH
REPLICATE TO (archive) WITHOUT HA;
```

Without the clause, the table takes the destinations in
[`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto),
which defaults to `default`. Only WAL tables replicate: the clause is refused on
non-WAL tables. A clause that names a set other than that default, including
`NONE`, needs the `REPLICATION` permission.

To change the destinations later, use
[`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/).
The clause also works with `CREATE TABLE AS` and `CREATE TABLE LIKE`.

## CREATE TABLE AS

Creates a table, using the results from the `SELECT` statement to determine the
column names and data types.

```questdb-sql title="Create table as select"
CREATE TABLE new_trades AS (
  SELECT *
  FROM
    trades
) TIMESTAMP(timestamp);
```

We can use keywords such as `IF NOT EXISTS`, `PARTITION BY`..., as needed for
the new table. The data type of a column can be changed:

```questdb-sql title="Clone an existing wide table and change type of cherry-picked columns"
CREATE TABLE new_trades AS (
  SELECT *
  FROM
    trades
), CAST(price AS LONG) TIMESTAMP(timestamp);
```

Here we changed type of `price` to `LONG`.

:::note

Since QuestDB v7.4.0, the default behaviour for `CREATE TABLE AS` has been
changed.

Previously, the table would be created atomically. For large tables, this
requires a significant amount of RAM, and can cause errors if the database runs
out of memory.

By default, this will be performed in batches. If the query fails, partial data
may be inserted.

If this is a problem, it is recommended to use the ATOMIC keyword
(`CREATE ATOMIC TABLE`). Alternatively, enabling deduplication on the table will
allow you to perform an idempotent insert to re-insert any missed data.

:::

### ATOMIC

Tables can be created atomically, which first loads all of the data and then
commits in a single transaction.

This requires the data to be available in memory all at once, so for large
inserts, this may have performance issues.

To force this behaviour, one can use the `ATOMIC` keyword:

```questdb-sql title="Create atomic table as select"
CREATE ATOMIC TABLE new_trades AS (
  SELECT *
  FROM
    trades
) TIMESTAMP(timestamp);
```

### BATCH

By default, tables will be created with data inserted in batches.

The size of the batches can be configured:

- globally, by setting the `cairo.sql.create.table.model.batch.size`
  configuration option in `server.conf`.
- locally, by using the `BATCH` keyword in the `CREATE TABLE` statement.

```questdb-sql title="Create batched table as select"
CREATE BATCH 4096 TABLE new_trades AS (
  SELECT *
  FROM
    trades
) TIMESTAMP(timestamp);
```

One can also specify the out-of-order commit lag for these batched writes, using
the o3MaxLag option:

```questdb-sql title="Create table as select with batching and O3 lag"
CREATE BATCH 4096 o3MaxLag 1s TABLE new_trades AS (
  SELECT * FROM trades
) TIMESTAMP(timestamp);
```

### Turning unordered data into ordered data

As an additional example, let's assume we imported a text file into the table
`trades_unordered` and now we want to turn this data into time series
through ordering trades by `timestamp`, assign dedicated timestamp and
partition by month:

```questdb-sql title="Create table as select with data manipulation"
CREATE TABLE trades AS (
  SELECT * FROM trades_unordered ORDER BY timestamp
) TIMESTAMP(timestamp)
PARTITION BY MONTH;
```

## CREATE TABLE LIKE

The `LIKE` keyword clones the table schema of an existing table, materialized
view, or live view without copying the data. Table settings and parameters such
as designated timestamp, symbol column indexes, and deduplication keys and mode
are cloned too. The hidden deduplication keys that QuestDB adds to some live
views are not copied.

```questdb-sql title="Create table like"
CREATE TABLE new_table (LIKE my_table);
```

In QuestDB Enterprise, `CREATE TABLE LIKE` also accepts `OWNED BY` and
`REPLICATE TO` (in either order). Without `REPLICATE TO`, the new table takes
the destinations in
[`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto)
rather than copying the source table's destinations.

## WITH table parameter

```questdb-sql
WITH maxUncommittedRows = rowCount
```

The parameter influences how often commits of out-of-order data occur. It may be
set during table creation using the `WITH` keyword.

`maxUncommittedRows` - defines the maximum number of uncommitted rows per-table
to keep in memory before triggering a commit for a specific table.

The purpose of specifying maximum uncommitted rows per table is to reduce the
occurrences of resource-intensive commits when ingesting out-of-order data.

The global setting for the same parameter is `cairo.max.uncommitted.rows`.

```questdb-sql title="Setting out-of-order table parameters via SQL"
CREATE TABLE trades (
  timestamp TIMESTAMP,
  symbol SYMBOL,
  price DOUBLE,
  amount DOUBLE
) TIMESTAMP(timestamp)
PARTITION BY DAY
WITH maxUncommittedRows=250000;
```

Checking the values per-table may be done using the `tables()` function:

```questdb-sql title="List all tables"
SELECT id, table_name, maxUncommittedRows FROM tables();
```

| id   | name         | maxUncommittedRows |
| :--- | :----------- | :----------------- |
| 1    | trades       | 250000             |
| 2    | sample_table | 50000              |

## Table target volume

The `IN VOLUME` clause is used to create a table in a different volume than the
standard. The table is created in the specified target volume, and a symbolic
link is created in the table's standard volume to point to it.

```questdb-sql
[,] IN VOLUME ['secondaryVolumeAlias']
```

The use of the comma (`,`) depends on the existence of the `WITH` clause:

- If the `WITH` clause is present, a comma is mandatory before `IN VOLUME`:

  ```questdb-sql
  CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE,
    amount DOUBLE
  ) TIMESTAMP(timestamp)
  PARTITION BY DAY
  WITH maxUncommittedRows=250000,
  IN VOLUME SECONDARY_VOLUME;
  ```

- If no `WITH` clause is used, the comma must not be added for the `IN VOLUME`
  segment:

  ```questdb-sql
  CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE,
    amount DOUBLE
  ) TIMESTAMP(timestamp)
  PARTITION BY DAY
  IN VOLUME SECONDARY_VOLUME;
  ```

The use of quotation marks (`'`) depends on the volume alias:

- If the alias contains spaces, the quotation marks are required:

  ```questdb-sql
  CREATE TABLE trades (
    timestamp TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE,
    amount DOUBLE
  ) TIMESTAMP(timestamp)
  PARTITION BY DAY
  IN VOLUME 'SECONDARY_VOLUME';
  ```

- If the alias does not contain spaces, no quotation mark is necessary.

### Description

The table behaves the same way as if it had been created in the standard
(default) volume, with the exception that
[`DROP TABLE`](/docs/query/sql/drop/) removes the symbolic link from the
standard volume but the content pointed to is left intact in its volume. A table
using the same name in the same volume cannot be created again as a result, it
requires manual intervention to either remove or rename the table's directory in
its volume.

### Configuration

The secondary table target volume is defined by `cairo.volumes` in
[`server.conf`](/docs/configuration/cairo-engine/). The default setting contains
an empty list, which means the feature is not enabled.

To enable the feature, define as many volume pairs as you need, with syntax
_alias -> volume-root-path_, and separate different pairs with a comma. For
example:

```
cairo.volumes=SECONDARY_VOLUME -> /Users/quest/mounts/secondary, BIN -> /var/bin
```

Additional notes about defining the alias and volume root paths:

- Aliases are case-insensitive.
- Volume root paths must be valid and exist at bootstrap time and at the time
  when the table is created.
- Aliases and/or volume root paths can be single quoted, it is not required.

---
title: Register QuestDB Parquet as Apache Iceberg tables
sidebar_label: QuestDB to Iceberg
description:
  Expose QuestDB's Parquet partitions as Apache Iceberg tables and query them in
  place from Spark, Trino, DuckDB, or PyIceberg, with no copy and no rewrite.
---

QuestDB can expose its time partitions as Parquet, and Apache Iceberg is a
metadata layer over existing Parquet files. Putting the two together lets the
whole Iceberg ecosystem (Spark, Trino, DuckDB, PyIceberg, and others) query
QuestDB's data in place, with no copy and no rewrite: registration only writes
Iceberg metadata that points at the files QuestDB already produced.

The workflow has three parts: getting QuestDB's Parquet into object storage,
registering it with Iceberg, and choosing between the Python and JVM paths. Two
data types, nanosecond timestamps and UUIDs, decide that last choice.

## How QuestDB exposes Parquet to object storage

Iceberg registers files that already live in an object store (S3, GCS, Azure
Blob, MinIO, and so on). How the Parquet gets there, and whether it arrives laid
out one folder per partition, depends on your edition:

- **QuestDB Enterprise** tiers partitions to object storage through [cold storage](/docs/concepts/cold-storage/), configured with the `TO REMOTE` stage of a [storage policy](/docs/concepts/storage-policy/). Cold storage lays out its objects for QuestDB, not for Iceberg: each version of a partition is a separate `data.parquet` under a key of its own, such as `fx_trades~3/1770706800000000000-5120-4/data.parquet`, and is not organized by partition folders. A partition can get a new object over time, for example when [late rows](/docs/concepts/cold-storage-late-rows/) are compacted, and the replaced object is deleted after a grace period. Late rows are not in any object until they are [compacted](/docs/query/sql/alter-table-compact/), so until then Iceberg queries miss them, and on a table with deduplication still return the rows they replaced. Objects uploaded before QuestDB Enterprise 5.0 keep their earlier folder paths.

  To register cold storage objects, take each partition's current object key from the `partition_path` column of [`table_cold_partitions()`](/docs/query/functions/meta/#table_cold_partitions), and [keep the registration current](#keep-cold-storage-objects-registered). Keep only the `active` rows: a `pending` object is not durable yet, and a `deleting` one is about to be reclaimed. QuestDB Enterprise 4.x reports `live` and `sealed` instead of `active`: keep only `sealed` there, because 4.x re-uploads a `live` partition to the same key, so a registration made before it is sealed would keep outdated statistics.

  ```questdb-sql title="Current object of each cold partition"
  SELECT timestamp, partition_path
  FROM table_cold_partitions('fx_trades')
  WHERE state = 'active';
  ```

  `table_cold_partitions()` takes the table name as a literal: a bind parameter is refused.

  `partition_path` is relative to the cold storage root: with `cold.storage.object.store=s3::bucket=my-bucket;root=cold;`, the object above is `s3://my-bucket/cold/fx_trades~3/1770706800000000000-5120-4/data.parquet`.

  :::warning

  QuestDB must remain the only writer to that root, and the registered objects are the only copy of the cold data. Registering them only writes Iceberg metadata, but Iceberg maintenance can then delete them:

  - Snapshot expiry (`expire_snapshots`, or a catalog's automatic snapshot cleanup) deletes every data file that no remaining snapshot references. Each sync removes replaced and dropped files from the table while QuestDB still holds them, during the garbage collection grace period or longer when a backup pins them, so expiry would delete QuestDB's objects.
  - `DROP TABLE ... PURGE` deletes every data file of the table, which is all of its cold data.

  Create the Iceberg table with the property `gc.enabled=false`, which makes Iceberg refuse to expire snapshots, never purge it, and give query engines and catalog services read-only credentials on the QuestDB root. Write Iceberg metadata to a separate prefix, and do not point object store lifecycle rules at the QuestDB root.

  :::

- **QuestDB open source** is manual end to end. First produce Parquet, by
  [converting partitions in place or exporting](/docs/concepts/parquet/)
  (`ALTER TABLE ... CONVERT PARTITION TO PARQUET`), or by creating the table in
  Parquet format with [`CREATE TABLE`](/docs/query/sql/create-table/). QuestDB
  writes those files locally in its own partition layout, so you then move them to
  your object store and arrange the partition folders yourself. A Hive-style
  layout, one folder per partition, works well:

  ```text
  fx_trades/year=2026/month=02/day=10/hour=08/data.parquet
  fx_trades/year=2026/month=02/day=10/hour=09/data.parquet
  ```

  Only after that do you register them with Iceberg.

## How Iceberg registration works

Iceberg keeps an explicit manifest of every data file. Registering a QuestDB
Parquet file writes that metadata and nothing else: the Parquet is never moved or
rewritten, so the operation is cheap and the data stays exactly where QuestDB put
it.

Two points shape the workflow:

- **Match the partition transform to QuestDB's partitioning.** Partition the
  Iceberg table by the transform that mirrors the table's
  [partition unit](/docs/concepts/partitions/), such as `hour(timestamp)` for
  hourly partitions, so partition pruning works.
- **There is no automatic partition discovery.** Unlike Hive-style partition
  projection, Iceberg only sees files that have been committed to its metadata.

:::note

Each time QuestDB writes a new partition, run the registration step again to add
it. A small scheduled job (cron, Airflow, a Lambda) keeps the Iceberg table
current. Registering only the new files is incremental and metadata-only. On
QuestDB Enterprise, it must also
[drop replaced files](#keep-cold-storage-objects-registered).

:::

## Register with Python (PyIceberg)

[PyIceberg](https://py.iceberg.apache.org/)'s `add_files` is the most direct path.
The catalog is pluggable, so the same code works against any Iceberg catalog
(REST, JDBC, Glue, Nessie) and any object store.

```python
import pyarrow.parquet as pq
from pyiceberg.catalog import load_catalog
from pyiceberg.transforms import HourTransform

catalog = load_catalog("my_catalog")  # REST, JDBC, Glue, Nessie, ...

# First run: create the table from a sample Parquet file's schema,
# partitioned by hour(timestamp) to match QuestDB. gc.enabled=false keeps
# Iceberg from ever deleting the registered files (see the warning above).
schema = pq.read_schema("data.parquet")
table = catalog.create_table(
    "analytics.market_data", schema, properties={"gc.enabled": "false"}
)
with table.update_spec() as spec:
    spec.add_field("timestamp", HourTransform())

# Register the partition files. Metadata-only, zero-copy.
table.add_files([
    "s3://my-bucket/cold/market_data~12/1770706800000000-5120-4/data.parquet",
])
```

On QuestDB Enterprise, run the [sync below](#keep-cold-storage-objects-registered)
after the first registration instead of calling `add_files` directly: it also
removes files QuestDB replaced or dropped.

PyIceberg writes Iceberg format-version 2, which has two consequences for QuestDB
data types (see [Type handling](#type-handling)): it cannot register nanosecond
timestamp columns at all, since `add_files` rejects them even with
`PYICEBERG_DOWNCAST_NS_TIMESTAMP_TO_US_ON_WRITE` set, and it registers UUIDs as a
16-byte fixed type rather than the Iceberg `uuid` type.

## Register with the JVM for nanoseconds or UUID

For tables with nanosecond timestamps, or if you want the native Iceberg `uuid`
type, use the JVM implementation, which can write Iceberg format-version 3 and
keeps nanoseconds lossless. Nanoseconds are only a concern if a table actually
uses them: QuestDB timestamps are microsecond by default, so many tables never
hit this and the Python path is enough.

No Spark or query engine is required. The
[Apache Iceberg Java library](https://iceberg.apache.org/docs/latest/java-api-quickstart/)
does the registration directly (the `iceberg-core` and `iceberg-parquet`
artifacts): read each Parquet file's footer metrics and append the data files to
the table in one commit. Create the table with
`TableProperties.GC_ENABLED` set to `"false"`, as in the Python example.

```java
import org.apache.iceberg.DataFile;
import org.apache.iceberg.DataFiles;
import org.apache.iceberg.FileFormat;
import org.apache.iceberg.Metrics;
import org.apache.iceberg.MetricsConfig;
import org.apache.iceberg.parquet.ParquetUtil;

// For each new partition file (zero-copy: only metadata is written):
Metrics metrics = ParquetUtil.fileMetrics(file, MetricsConfig.forTable(table), nameMapping);
DataFile dataFile = DataFiles.builder(table.spec())
    .withPath(path).withFormat(FileFormat.PARQUET)
    .withFileSizeInBytes(file.getLength())
    .withMetrics(metrics).withPartition(partition)  // e.g. the hour ordinal
    .build();
table.newAppend().appendFile(dataFile).commit();
```

If you already run Spark, its `add_files` stored procedure does the same in one
SQL call, against a table you created beforehand with a matching schema,
partition spec and `TBLPROPERTIES ('gc.enabled'='false')`:

```sql
CALL my_catalog.system.add_files(
  table        => 'analytics.fx_trades',
  source_table => '`parquet`.`s3a://warehouse/fx_trades/year=2026/...`'
);
```

## Keep cold storage objects registered

_QuestDB Enterprise only._

A re-upload or a
[compaction of late rows](/docs/concepts/cold-storage-late-rows/#compaction)
moves a partition to a new object, and garbage collection deletes the old one
after
[`cold.storage.gc.partition.grace.period`](/docs/configuration/cold-storage/#coldstoragegcpartitiongraceperiod),
30 minutes by default. A dropped partition is also reclaimed after that grace
period, and then disappears from `table_cold_partitions()` altogether. Sync more
often than the grace period, and make the Iceberg table reference exactly the
current objects: add the ones it lacks, and remove every file that is no longer a
current object, whether its partition shows as `deleting` or is gone entirely.
Removing files by name only edits metadata, so it also works after QuestDB has
deleted them.

The sync below queries QuestDB over [QWP](/docs/connect/clients/python/) with
the `questdb` Python client (`pip install "questdb[dataframe]"`, Python 3.10+),
and commits the removals and additions in one transaction:

```python title="Sync the Iceberg table with cold storage"
import questdb
from pyiceberg.catalog import load_catalog

ROOT = "s3://my-bucket/cold/"  # bucket and root of cold.storage.object.store
TABLE = "market_data"

table = load_catalog("my_catalog").load_table(f"analytics.{TABLE}")
with questdb.connect("wss::addr=questdb:9000;token=<token>;") as db:
    rows = db.query(
        f"SELECT state, partition_path FROM table_cold_partitions('{TABLE}')"
    ).to_pandas()

# The current object of every partition: `active` on QuestDB Enterprise
# 5.0+, `sealed` on 4.x. Dropped partitions are left out.
wanted = {ROOT + path for state, path in rows.itertuples(index=False)
          if state in ("active", "sealed")}
registered = {task.file.file_path: task.file
              for task in table.scan().plan_files()}
to_remove = [registered[path] for path in registered.keys() - wanted]
to_add = sorted(wanted - registered.keys())

with table.transaction() as tx:
    tx.set_properties(**{"gc.enabled": "false"})
    if to_remove:
        # Removes the files from the metadata by name, without reading or
        # rewriting any data.
        with tx.update_snapshot().overwrite() as overwrite:
            for data_file in to_remove:
                overwrite.delete_data_file(data_file)
    if to_add:
        tx.add_files(to_add)
```

With the Java library, do the same in one `table.newOverwrite()` commit:
`deleteFile()` for each data file to remove, as returned by
`table.newScan().planFiles()`, and `addFile()` for each new one.

## Type handling

QuestDB's Parquet is otherwise Iceberg-friendly out of the box (canonically named
list elements, no conflicting field IDs, and column statistics), so registration
needs no workarounds. Only two types differ by path:

| QuestDB type         | PyIceberg (format-version 2)    | JVM (format-version 3) |
| -------------------- | ------------------------------- | ---------------------- |
| nanosecond timestamp | not supported, use the JVM path | native `timestamp_ns`  |
| `uuid`               | stored as `fixed[16]`           | native `uuid`          |

The UUID difference is cosmetic, not a data loss: a UUID is 16 bytes either way,
so the values are identical and complete. With the native `uuid` type, query
engines return the column as a formatted UUID and accept UUID literals in filters
and joins. As `fixed[16]`, the same bytes come back as raw binary, so you format
them to the canonical `8-4-4-4-12` string yourself and compare on the raw value.
Layout, statistics, partitioning, and the zero-copy guarantee are unaffected, and
tables with no UUID columns are not affected at all.

:::tip

Pick the path by data, not by habit. Microsecond tables register cleanly either
way. Reach for the JVM when a table has nanosecond timestamps, or UUIDs you want
typed as `uuid`.

:::

## Query the table

Once registered, the table is a normal Iceberg table: query it from Spark, Trino,
DuckDB, PyIceberg, or any Iceberg-aware engine, while the data stays in object
storage. PyIceberg can read format-version 3 tables (including native nanosecond
timestamps) even though it cannot write them, so a common pattern is to register
with the JVM and query from anywhere.

:::tip Full example

A [full example of Apache Iceberg integration, by one of our developer advocates](https://github.com/javier/iceberg-questdb)
provides runnable Python and Java tools that register QuestDB Parquet as Iceberg
tables, including the nanosecond and UUID handling described above.

:::

:::info Related documentation

- [Storage policies](/docs/concepts/storage-policy/)
- [Parquet export](/docs/concepts/parquet/)
- [CREATE TABLE](/docs/query/sql/create-table/)
- [Partitions](/docs/concepts/partitions/)
- [Designated timestamp](/docs/concepts/designated-timestamp/)

:::

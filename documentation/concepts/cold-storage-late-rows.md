---
title: Late rows in cold storage
sidebar_label: Late rows
description:
  Keep late and out-of-order rows that arrive after DROP LOCAL in QuestDB
  Enterprise cold storage partitions, and compact them into new Parquet objects.
---

When [cold storage](/docs/concepts/cold-storage/) is enabled, `DROP LOCAL` switches a partition to a **Delta partition** by default so it keeps accepting late and out-of-order rows: queries return the late rows, and background compaction moves them into the object store. Tables that receive late or backfilled rows can then use cold storage without a `DROP LOCAL` sized for the longest delay. On a table with [deduplication](#deduplication), late rows are deduplicated against the rows the partition already holds.

Late rows are enabled by default when cold storage is enabled (`cold.storage.delta.enabled=true`), apply to every eligible table, and cannot be turned off for the partitions that already keep them. During a rolling upgrade from an earlier release, keep `cold.storage.delta.enabled=false` until every instance is upgraded; see [Before you enable late rows](#before-you-enable-late-rows).

:::note

Late rows are available in **QuestDB Enterprise** 5.0 and later.

:::

## Which tables keep late rows

With `cold.storage.delta.enabled=true` (the default when cold storage is enabled), every [WAL table](/docs/concepts/write-ahead-log/) whose [storage policy](/docs/concepts/storage-policy/) has a `TO REMOTE` stage keeps late rows, with or without [deduplication](#deduplication). There is no per-table setting. See [What happens to late rows](/docs/concepts/cold-storage/#what-happens-to-late-rows) for the behavior when late rows are disabled.

## How late rows work

### Delta partitions

At `DROP LOCAL`, the primary switches the partition to a **Delta partition** instead of sealing it, with an event in the table's WAL that every instance applies. A Delta partition is:

- its **[base](/docs/concepts/cold-storage/#object-store-layout)**, the Parquet object in the object store, read like any cold partition,
- its late rows, which each instance keeps on its own local disk, one sorted **run** per transaction that wrote into the partition.

Queries merge the base and the runs, so late rows are visible as soon as their transaction is applied. Error messages call Delta partitions `delta` or `delta-active`. A query fails when the base rows and late rows within the time range of one Parquet row group exceed 2,147,483,647.

### Compaction

Background maintenance, unrelated to the compaction of [merge-append partitions](/docs/concepts/merge-append-partitions/#compaction):

1. merges runs on every instance, in groups of 1,024,
2. on the [cold storage manager](/docs/concepts/cold-storage/#roles), writes the late rows into a new base and uploads it, once they reach, by default, 128 MiB and 25% of the base's size, at most once an hour per partition,
3. switches every instance to the new base once nothing reads the old one. Garbage collection then deletes the old base.

Late rows below these thresholds stay on local disk only. To move them to the object store now, use [`ALTER TABLE COMPACT`](/docs/query/sql/alter-table-compact/). Maintenance visits each table every 5 minutes by default, so a partition becomes remotely served a few minutes after `DROP LOCAL`. See the [Maintenance settings](/docs/configuration/cold-storage/#maintenance).

### Deduplication

On a table with [deduplication](/docs/concepts/deduplication/), late rows follow the table's mode, as they would on a local partition. In `UPSERT` mode, a late row replaces the rows with the same key. In `SKIP` mode, a late row is discarded if a row with the same key exists. Queries resolve these duplicates when they read the partition, and [compaction](#compaction) writes the deduplicated rows into the new base. Until then:

- Queries cost more on the parts of the partition that late rows reached, and more again as more transactions write into it. The first `count()` over these parts decodes them and saves the exact count for later queries. Indexed lookups also cost more when many rows share a timestamp, or when the deduplication keys are not the timestamp and the indexed column. Compacting the partition with [`ALTER TABLE COMPACT`](/docs/query/sql/alter-table-compact/) removes this cost.
- The row counts of [`tables()`](/docs/query/functions/meta/#tables), [`table_storage()`](/docs/query/functions/meta/#table_storage) and [`table_partitions()`](/docs/query/functions/meta/#table_partitions) still include the rows that deduplication replaced or discarded. `count()` is exact.
- A column that was a deduplication key when late rows were written keeps its files after `DROP COLUMN`, in the partition and in backups.

Each late row keeps the deduplication settings it was written with. A change made with [`DEDUP ENABLE`](/docs/query/sql/alter-table-enable-deduplication/) or [`DEDUP DISABLE`](/docs/query/sql/alter-table-disable-deduplication/) applies to later rows only: rows already replaced or discarded do not come back, and duplicates already kept remain. Runs written with different settings are never merged with each other, only into the next base, so change the settings rarely on a table that keeps late rows.

## Enable or disable

### Before you enable late rows

- **Upgrade every instance that uses the cold storage root.** See [Upgrading to 5.0](/docs/operations/upgrade/#upgrading-to-50). Because `cold.storage.delta.enabled` defaults to `true`, set `cold.storage.delta.enabled=false` on each upgraded instance during a rolling upgrade until every instance runs 5.0, then remove it. An older instance suspends the table with `Unsupported WAL event type: 65`: upgrade it, then run `ALTER TABLE ... RESUME WAL` on it.
- **Take a [`BACKUP DATABASE`](/docs/operations/backup/) backup on this release.** It is the only way to [roll back](#roll-back).
- **Expect the restrictions at once.** The next storage policy pass also switches the partitions already sealed, so every eligible table refuses `ADD COLUMN ... INDEX` until its Delta partitions are dropped. Every cold storage table also refuses [other operations](/docs/concepts/cold-storage/#restrictions-on-cold-storage-tables).
- **Expect slower queries on deduplicated tables** that receive late rows, until compaction. See [Deduplication](#deduplication).

### Enable late rows

`cold.storage.delta.enabled` defaults to `true` when `cold.storage.enabled=true`, so new QuestDB Enterprise 5.0 installations keep late rows without extra configuration. If you disabled it earlier or during a rolling upgrade, remove `cold.storage.delta.enabled=false` (or set it to `true`) on every instance, then restart them in any order:

```ini title="server.conf on every instance"
cold.storage.enabled=true
cold.storage.delta.enabled=true
```

Only the primary acts on the setting, but a replica needs it in case it is promoted.

### Disable late rows

Setting `cold.storage.delta.enabled=false` stops new switches. Existing Delta partitions keep accepting late rows, and keep their restrictions, until they are dropped. Do not disable cold storage itself instead: `DROP LOCAL` would then delete the Delta partitions still on local disk, with their late rows. See [Disabling cold storage](/docs/operations/cold-storage/#disabling-cold-storage).

### Partitions sealed before late rows were enabled

When you enable late rows, the next storage policy pass switches the partitions already sealed, except:

- the table's last partition, until a newer partition exists,
- a cold partition with a split part, listed by [`SHOW PARTITIONS`](/docs/query/sql/show/#show-partitions) as the partition name with a timestamp suffix. Only a local `FORCE DROP PARTITION`, `SET FORMAT PARQUET` and a new row, together, create one.

These partitions stay read-only: late rows for them are dropped and logged with `o3 ignoring write on read-only partition`, or suspend a table with deduplication. See [Rows for read-only partitions](/docs/concepts/deduplication/#rows-for-read-only-partitions). To switch a day with a split part, copy it out and back in on the primary, while no rows arrive for that day:

```questdb-sql title="Switch a sealed day with a split part"
CREATE TABLE trades_2026_02_10 AS (
  SELECT * FROM trades WHERE timestamp IN '2026-02-10'
);
ALTER TABLE trades DROP PARTITION LIST '2026-02-10';
INSERT INTO trades SELECT * FROM trades_2026_02_10;
DROP TABLE trades_2026_02_10;
```

Check that the copy holds all of the day's rows before the `DROP PARTITION`. The day reads empty until the `INSERT` completes.

## Batch your writes

Each WAL apply that writes into a Delta partition adds a run (a backlog of transactions of up to 500 rows each is applied together as one run), so send more rows per transaction rather than more transactions. When one partition holds 16,384 runs not yet reclaimed, WAL apply pauses for its table, without suspending it, until merging brings the partition back to 8,192 runs. Meanwhile new rows are not visible, and a queued `DROP PARTITION` or `TRUNCATE` waits. Long queries and checkpoints hold the runs they read, so they can extend a pause. The instance logs `Delta WAL apply stopped on Run pressure` and `Delta WAL apply resumed`. See [Detect cold storage maintenance problems](/docs/operations/monitoring-alerting/#detect-cold-storage-maintenance-problems).

Clients that flush automatically batch well: QWP over WebSocket at 1,000 rows or 100 ms, ILP over HTTP at 75,000 rows or 1 s. The C, C++ and Rust clients send rows only when your code calls `flush`, so add many rows before each call. A `wal_tx_size_p90` below 100 rows in `tables()` shows a client that does not batch. See [Detect small transactions](/docs/operations/monitoring-alerting/#detect-small-transactions).

## Monitor late rows

Compactions appear in [`cold_storage_compactions()`](/docs/query/functions/meta/#cold_storage_compactions) on the instance that runs them, and Delta partitions report `readOnly` as `false` in `table_partitions()`. No metric reports the late rows waiting for compaction.

```questdb-sql title="Compactions queued, running or failed on this instance"
SELECT * FROM cold_storage_compactions();
```

```questdb-sql title="Remotely served partitions that keep late rows"
SELECT name, readOnly, isRemotelyServed
FROM table_partitions('trades')
WHERE isRemotelyServed AND readOnly = false;
```

A Delta partition whose base is still local looks like any writable local partition.

## Roll back

Turning the setting off does not convert Delta partitions back, and earlier releases refuse tables that hold them, or, with `cairo.commit.mode=adaptive`, refuse to start. The only way back is [the backup](/docs/operations/backup/#restoring-an-older-backup) you took before enabling late rows, and every write since then is lost:

1. Set `cold.storage.delta.enabled=false` on every instance.
2. Restore onto an empty database directory, a [new cold storage root](/docs/operations/cold-storage/#backup-and-restore), and a new replication store or none. An existing store would replay the switches to Delta partitions.
3. [Rebuild the replicas](/docs/operations/backup/#create-a-replica-from-a-backup) from the restored instance.

## See also

- [Cold storage](/docs/concepts/cold-storage/) for the partition lifecycle and the object store layout
- [Operating cold storage](/docs/operations/cold-storage/) for maintenance and troubleshooting
- [`ALTER TABLE COMPACT`](/docs/query/sql/alter-table-compact/) for on-demand compaction
- [Cold storage configuration](/docs/configuration/cold-storage/#late-rows) for the late-row and maintenance settings

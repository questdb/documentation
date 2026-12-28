---
title: Backup and restore
sidebar_label: Backup and restore
description:
  Instructions and advice on performing backup/restore operations on QuestDB
---

You should back up QuestDB to be prepared for the case where your original
database or data is lost, or if your database or table is corrupted. Backups are
also required to create [replica instances](/docs/high-availability/setup/) in
QuestDB Enterprise.

## Overview

QuestDB supports two backup methods:

- **Built-in incremental backup** (Enterprise only): Fully automated—configure
  once, set a schedule, and backups run automatically. Restore from any
  retained backup. To recover to an arbitrary instant rather than a backup
  snapshot, see
  [point-in-time recovery](/docs/operations/point-in-time-recovery/).

- **[Manual checkpoint backup](#questdb-oss-manual-backups-with-checkpoints)**
  (OSS and Enterprise): Relies on external tools to copy data. Requires manual
  coordination: `CHECKPOINT CREATE` → copy data with external tools →
  `CHECKPOINT RELEASE`. Works well with cloud disk snapshots (AWS EBS, Azure
  disks, etc.) where you simply trigger a snapshot. For on-premises environments
  without snapshot capabilities, you'll need external tools or custom scripts
  (e.g., rsync), which restore only to the moment the copy was taken.

## QuestDB Enterprise: built-in backup and restore

QuestDB Enterprise provides an incremental backup system that stores your data
in object storage. Backups are incremental—only changed data is uploaded—making
them fast and bandwidth-efficient. You can monitor progress and check for errors
while backups run.

### Prerequisites

#### License

Built-in backup requires QuestDB Enterprise. This feature is not available in
the open source version. See
[QuestDB Enterprise](/enterprise/) for licensing information.

#### Supported storage backends

Backup supports the following storage backends:

- **Amazon S3** and S3-compatible storage (MinIO, etc.)
- **Azure Blob Storage**
- **Google Cloud Storage (GCS)**
- **Filesystem** - Local or network-attached storage (NFS, etc.). Backup is not
  sensitive to the underlying filesystem type.

:::warning S3-compatible storage

From QuestDB Enterprise 4.2.1, an S3-compatible store must support or ignore
`If-Match` and `If-None-Match` on `PutObject`, or every backup to it fails.
Backups send these conditional requests when they write their index,
`backup/<backup_instance_name>/index.msgpack`: `If-None-Match` to create it,
`If-Match` to replace it. AWS S3, Azure Blob Storage, and Google Cloud Storage
support conditional writes, and backups to a filesystem backend write the index
without them. To check a store, see
[S3-compatible stores](/docs/high-availability/setup/#s3-compatible-stores).

:::

See [Configure object storage](/docs/high-availability/setup/#1-configure-object-storage)
for connection string formats. For a private, on-prem, or self-signed store,
see [TLS with a private or self-signed CA](/docs/high-availability/setup/#tls-with-a-private-or-self-signed-ca).
For post-quantum TLS key exchange and the `tls_post_quantum=false` opt-out, see
[TLS post-quantum key exchange](/docs/high-availability/setup/#tls-post-quantum-key-exchange).

#### Permissions

The backup process requires write access to the target storage. Authentication
is optional—you can use instance credentials (IAM roles, managed identities) or
provide explicit credentials in the connection string.

On a database that uses [cold storage](/docs/concepts/cold-storage/), instances that take backups also need [access to the cold storage root](/docs/operations/cold-storage/#1-prepare-the-object-store-root).

#### Network

Network requirements depend on your chosen storage backend. Ensure QuestDB can
reach the storage endpoint on the appropriate port (typically HTTPS/443 for
cloud storage).

#### Storage capacity

Plan your backup storage before starting. A safe estimate is **2× your
uncompressed database size**. See
[Estimate backup storage](#estimate-backup-storage) for detailed calculations.

### Quick start

Minimal configuration to enable backups:

```conf
backup.enabled=true
backup.object.store=s3::bucket=my-bucket;region=eu-west-1;access_key_id=...;secret_access_key=...;
```

Then run `BACKUP DATABASE;` in SQL. See [Run a backup](#run-a-backup) for details.

### Configure

#### Backup retention

Control how many backups to keep before automatic cleanup removes older ones:

```conf
backup.cleanup.keep.latest.n=7
```

#### Object store versioning

Enable object versioning on the backup bucket or container: versioning on AWS
S3, blob versioning on Azure Blob Storage, and Object Versioning or soft delete
on Google Cloud Storage. Apart from a small index that each backup replaces,
backup data is written once and only deleted by
[retention cleanup](#backup-retention), so versioning costs little, and it lets
you recover a backup that was deleted by mistake, by a misconfigured retention
setting, or by a compromised credential.

Pair it with a lifecycle rule that expires **noncurrent** versions after the
recovery window you want, for example 30 days. Without one, every backup that
cleanup removes is kept as a noncurrent version and billed indefinitely. Do not
add a rule that expires or archives current versions: QuestDB manages backup
retention itself through `backup.cleanup.keep.latest.n`.

Versioning applies to the whole S3 or GCS bucket and to the whole Azure storage
account, so keep backups apart from
[replication](/docs/high-availability/setup/#1-configure-object-storage)
storage, which should not be versioned.

#### Filesystem backups

For local testing or air-gapped environments, you can back up to a local
filesystem path instead of cloud object storage:

```conf
backup.object.store=fs::root=/mnt/backups;atomic_write_dir=/mnt/backups/atomic;
```

The `atomic_write_dir` parameter is required for filesystem backends and
specifies a directory for atomic write operations during backup.

#### Configuration reference

| Property                         | Description                                                                                                                                      | Default            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| `backup.enabled`                 | Enable backup functionality                                                                                                                      | `false`            |
| `backup.object.store`            | Object store connection string. Required, except on a node that writes only [named replication locations](/docs/high-availability/replication-destinations/#backups), whose backups go to those locations | None               |
| `backup.schedule.cron`           | Cron expression for [scheduled backups](#scheduled-backups)                                                                                      | None (manual only) |
| `backup.schedule.tz`             | <a href="https://en.wikipedia.org/wiki/List_of_tz_database_time_zones" target="_blank">IANA timezone</a> for cron [schedule](#scheduled-backups) | `UTC`              |
| `backup.cleanup.keep.latest.n`   | Number of backups to retain                                                                                                                      | `5`                |
| `backup.compression.level`       | Compression level (1-22)                                                                                                                         | `5`                |
| `backup.compression.threads`     | Threads for compression                                                                                                                          | CPU count          |
| `backup.enable.partition.hashes` | Compute BLAKE3 hashes during backup                                                                                                              | `false`            |
| `backup.verify.partition.hashes` | Verify hashes during restore                                                                                                                     | `false`            |
| `backup.activity.log.interval`   | Interval in milliseconds for logging slow backup operations, see [Monitor and abort](#monitor-and-abort)                                         | `60000`            |

### Run a backup

Once configured, you can run a backup at any time using the following command:

```questdb-sql title="Backup database"
BACKUP DATABASE;
```

Example output:

| backup_timestamp            |
| --------------------------- |
| 2024-08-24T12:34:56.789123Z |

The backup captures the committed database state at the moment the command
executes. In-flight transactions are not included.

### Monitor and abort

You can monitor backup progress and history using the `backups()` table function:

```questdb-sql title="Backup history"
SELECT * FROM backups();
```

Example output:

| status              | progress_percent | start_ts                    | end_ts                      | backup_error     | cleanup_error | location | tables | instance_name   |
| ------------------- | ---------------- | --------------------------- | --------------------------- | ---------------- | ------------- | -------- | ------ | --------------- |
| backup complete     | 100              | 2025-07-30T12:49:30.554262Z | 2025-07-30T16:19:48.554262Z |                  |               | default  |        | door-echo-yoyo  |
| backup complete     | 100              | 2025-08-06T14:15:22.882130Z | 2025-08-06T17:09:57.882130Z |                  |               | default  |        | door-echo-yoyo  |
| backup failed       | 35               | 2025-08-20T11:58:03.675219Z | 2025-08-20T12:14:07.675219Z | connection error |               | default  |        | door-echo-yoyo  |
| backup in progress  | 10               | 2025-08-27T15:42:18.281907Z |                             |                  |               | default  |        | door-echo-yoyo  |
| cleanup in progress | 100              | 2025-08-13T13:37:41.103729Z | 2025-08-13T16:44:25.103729Z |                  |               | default  |        | door-echo-yoyo  |

Status values:

| Status                | Meaning                          | Action                       |
| --------------------- | -------------------------------- | ---------------------------- |
| `backup in progress`  | Backup is currently running      | Wait or run `BACKUP ABORT`   |
| `backup complete`     | Backup finished successfully     | None required                |
| `backup failed`       | Backup encountered an error      | Check `backup_error` column  |
| `cleanup in progress` | Old backup data is being removed | Wait for completion          |
| `cleanup complete`    | Cleanup finished successfully    | None required                |
| `cleanup failed`      | Cleanup encountered an error     | Check `cleanup_error` column |
| `backup skipped`      | The backup left out the tables in the `tables` column, because this node has no backup store at `location`, or their destinations could not be read and `location` is `NULL` | Check `backup_error` column |

With [replication destinations](/docs/high-availability/replication-destinations/#backups),
each table is backed up to the backup location of each of its destinations.
The `location` column names the location of each row, and a backup written to
several locations has one row per location. The `tables` column lists the
tables of a [`BACKUP TABLE`](/docs/query/sql/backup/#backup-table), and is
`NULL` for a database backup. `instance_name` is the backup instance that took
the backup.

`progress_percent` weights each partition by its row count times its column
count, so a large partition moves the percentage more than a small one. The
percentage advances as partition data is uploaded, so it can move slowly while
one large partition compresses. The log shows progress within that partition.

Backup steps that run longer than `backup.activity.log.interval` (default 60
seconds) log an `INFO` line once per interval until they finish. This covers
object store uploads, downloads and listings, cleanup, and partition
compression. Faster steps log nothing. A slow partition compression also logs
how far it has read through the partition files:

```text
compressing partition [table=..., partition=..., read_bytes=..., total_bytes=..., percent=..., elapsed=...]
```

To abort a running backup:

```questdb-sql title="Abort backup"
BACKUP ABORT;
```

### Scheduled backups

You can configure automatic scheduled backups using cron syntax. The example
below runs a backup every day at midnight UTC.

```conf
backup.schedule.cron=0 0 * * *
backup.schedule.tz=UTC
```

#### Cron format

QuestDB uses the standard **5-field cron format**:

```text
              FIELD            VALUES             SPECIAL CHARS
┌──────────── minute ───────── 0-59 ───────────── * , - /
│ ┌────────── hour ─────────── 0-23 ───────────── * , - /
│ │ ┌──────── day of month ─── 1-31 ───────────── * , - / L W
│ │ │ ┌────── month ────────── 1-12 or JAN-DEC ── * , - /
│ │ │ │ ┌──── day of week ──── 0-7 or SUN-SAT ─── * , - / L #
│ │ │ │ │
* * * * *
```

Special character meanings:

- `*` — matches any value
- `,` — separates multiple values (e.g., `1,15` for 1st and 15th)
- `-` — defines a range (e.g., `1-5` for Monday through Friday)
- `/` — specifies intervals (e.g., `*/15` for every 15 units)
- `L` — last day of the month, or last specific weekday (e.g., `5L` = last Friday)
- `W` — nearest weekday to the given day (e.g., `15W` = nearest weekday to the 15th)
- `#` — nth weekday of the month (e.g., `5#3` = third Friday)

For day-of-week, 0 and 7 both represent Sunday; 1-6 represent Monday through Saturday.

:::tip
Use [crontab.guru](https://crontab.guru/) to build and validate your cron expressions.
:::

#### Timezone

The `backup.schedule.tz` property accepts any valid
<a href="https://en.wikipedia.org/wiki/List_of_tz_database_time_zones" target="_blank">IANA timezone name</a>
(e.g., `America/New_York`, `Europe/London`) or `UTC`.

If `backup.schedule.tz` not specified, the default is `UTC`.

#### Resetting schedule without restart

The `backup.schedule.cron` and `backup.schedule.tz` settings can be modified in `server.conf` and hot-reloaded without
restarting the server:

```questdb-sql
SELECT reload_config();
```

You can also use this to enable and disable the schedule by adding or commenting out the `backup.schedule.cron` config setting.

#### Schedules on a replica

Scheduled backups run on the primary only. When a node is demoted with
[`SWITCH ROLE`](/docs/query/sql/switch-role/) its schedule pauses, and it
resumes when the node is promoted again. A backup that was still running at the
moment of a demote is reported by the `questdb_backup_active_at_last_demote`
metric, see [Replication metrics](/docs/operations/logging-metrics/#replication-metrics).


### Backup instance name

Each QuestDB instance has a backup instance name (three random words like
`gentle-forest-orchid`). This name is generated on the first backup and
organizes backups in the object store under `backup/<backup_instance_name>/`.

To find your instance name, run:

```questdb-sql
SELECT backup_instance_name;
```

Returns `null` if no backup has been run yet.

### Replication WAL cleanup integration

When replication is enabled, the
[WAL cleaner](/docs/high-availability/wal-cleanup/) uses backup manifests to
determine which replicated WAL data in object storage can be safely deleted.
By default, the cleaner retains replication data for as many backups as your
[`backup.cleanup.keep.latest.n`](#backup-retention) setting (default 5) and
deletes everything older. No additional configuration is required — enabling
backups on a replicated instance is sufficient.

### Performance characteristics

Backup is designed to prioritize database availability over backup speed. Key
characteristics:

- **Pressure-sensitive**: Backup automatically throttles itself to avoid
  overwhelming the database instance during normal operations
- **Batch uploads**: Data uploads in batches rather than continuously - you may
  see surges of activity followed by quieter periods in logs
- **Compressed**: Data is compressed before upload to reduce transfer time and
  storage costs
- **Multi-threaded**: Backup uses multiple threads but is deliberately
  throttled to maintain instance reliability

Backup duration depends on data size. Large databases (1TB+) may take several
hours for a full initial backup. Subsequent incremental backups are faster as
only changed data is uploaded.

### Estimate backup storage

A safe estimate for total backup storage is **2× your uncompressed database
size on disk**. This provides headroom for the full backup plus incremental
history and edge cases.

#### How storage accumulates

| Backup type    | What's uploaded         | Estimated size                    |
| -------------- | ----------------------- | --------------------------------- |
| Initial (full) | Entire database         | DB size ÷ 4 (default compression) |
| Incremental    | Changed partitions only | Changed data ÷ 4                  |

Total storage = full backup + (average incremental × retention count)

The default compression level (5) achieves approximately 4× reduction. Higher
`backup.compression.level` values (up to 22) improve compression at the cost
of CPU time.

#### Partition-level granularity

Partitions are the smallest backup unit. Any modification to a partition—even
a single row or column update—causes the entire partition to be re-uploaded in
the next incremental backup.

This means:

- **Append-only workloads** (typical time-series): Very efficient. Only the
  latest partition changes between backups.
- **Cross-partition updates**: Less efficient. An `UPDATE` without a
  constraining `WHERE` clause touches all partitions, causing them all to be
  re-uploaded.
- **Schema changes**: Column type changes cause affected partitions to be
  re-uploaded.

#### Example calculation

A 500 GB database with daily backups, 7-day retention, and ~5% daily change:

| Component         | Calculation | Size        |
| ----------------- | ----------- | ----------- |
| Full backup       | 500 GB ÷ 4  | 125 GB      |
| Daily incremental | 25 GB ÷ 4   | ~6 GB       |
| 7 incrementals    | 6 GB × 7    | ~42 GB      |
| **Total**         |             | **~170 GB** |

In this example, actual usage (~170 GB) is well under the 2× planning estimate
(1 TB). The 2× rule is intentionally conservative—use it for initial capacity
planning before you know your actual change patterns, then refine based on
observed usage.

#### Check actual usage

To verify your estimates against actual storage, browse your backup data in
the object store. Backups are stored under `backup/<backup_instance_name>/`.

To find your instance name, see [Backup instance name](#backup-instance-name).

### Interaction with storage policies

[Storage policies](/docs/concepts/storage-policy/) move partitions through a
lifecycle as they age. Backups capture whatever is on local disk at the time the
backup runs:

- Partitions still in native format are backed up as native files.
- Partitions converted to Parquet by the `TO PARQUET` stage are backed up as
  Parquet files.
- Partitions moved to object storage by the `TO REMOTE` stage are covered by [Cold storage partitions](#cold-storage-partitions) below.
- Once `DROP LOCAL` fires on a policy without `TO REMOTE`, the partition is gone
  from local disk and subsequent backups no longer contain it. Restoring an
  earlier backup is the only way to recover it.

Plan retention (`backup.cleanup.keep.latest.n`) with your storage policy's
`DROP LOCAL` TTL in mind: a partition is only recoverable from a backup that
was taken **before** `DROP LOCAL` removed it from disk. If you need to keep
historical partitions available for restore, make sure your oldest retained
backup predates the earliest `DROP LOCAL` fire.

Local storage policy stages run per-instance, so primaries and replicas may
disagree on which partitions are native vs. Parquet at any given moment.
Typically, backing up the primary is sufficient (see the bullet on
primary/replica backups below).

### Cold storage partitions

:::danger

A backup of a database using [cold storage](/docs/concepts/cold-storage/) is **not** a complete copy of the data. The backup contains the local transaction state, Parquet metadata, and symbol indexes needed to reopen a cold partition, but not the `data.parquet` bytes, which live only in the object store.

If a cold object is lost after `DROP LOCAL` evicted the local copy, QuestDB has no local source from which to regenerate it, and no backup will contain it. Never delete or rewrite objects in the cold storage root yourself.

:::

Instead of copying the objects, a backup **pins** the bases it needs in the cold storage root, so garbage collection keeps them while the backup exists, even after their partition or table is dropped. A backup that cannot pin a base fails, and backups taken before the upgrade to QuestDB Enterprise 5.0 pin nothing. The backup format is 1.5.

For Delta partitions, backups omit residual index files that restore can rebuild. Restore rebuilds those indexes before opening tables (so restores take slightly longer), sized by [`delta.index.sort.restore.max.bytes`](/docs/configuration/cold-storage/#deltaindexsortrestoremaxbytes) and [`delta.index.sort.total.max.bytes`](/docs/configuration/cold-storage/#deltaindexsorttotalmaxbytes).

A restore onto another host or backend can change an object's version even when its bytes are unchanged. The first read of an affected partition fails, QuestDB re-checks the object in the background, and the retry succeeds.

A standalone (non-replicating) restore onto a cold storage root that holds data past the backup fails with [`ER011`](/docs/troubleshooting/error-codes/#er011), even for backups without cold partitions, and fails while the root is unreachable. Which root to restore onto, how to discard post-backup root data with `_cold_storage_discard_newer` when the prior instance is gone, and the restore paths worth testing are under [Backup and restore](/docs/operations/cold-storage/#backup-and-restore) in Operating cold storage.

### Limitations

- **Database-wide by default**: `BACKUP DATABASE` and scheduled backups
  capture every user table, materialized view, live view, and the metadata.
  [`BACKUP TABLE`](/docs/query/sql/backup/#backup-table) backs up selected
  tables, but only a database backup can start a full-node restore.
- **Cold storage data is not included**: partitions served from object storage
  contribute their metadata and symbol indexes to the backup, but not their
  `data.parquet` bytes. The backup pins those objects in the cold storage root
  instead. See [Cold storage partitions](#cold-storage-partitions).
- **One backup at a time**: Only one backup can run at any given time. Starting
  a new backup while one is running will return an error.
- **Primary and replica backups are separate**: Each QuestDB instance has its
  own [`backup_instance_name`](#backup-instance-name), so backing up both
  a primary and its replica creates two separate backup sets in the object
  store. Typically, backing up the primary is sufficient since replicas sync
  from the same data. The exception is the audit trail of audited views, which
  is per node (next bullet).
- **The view audit table is per node** (Enterprise): each node records the
  reads of [audited views](/docs/security/audited-views/) it serves in its own
  `sys.view_audit`, and replication does not copy those rows. A backup of the
  primary holds only the primary's trail, so back up each replica whose trail
  you need to keep. Scheduled backups run on the primary only, so a replica
  needs a manual `BACKUP DATABASE`.
- **Same backup object store for all nodes**: When using replication, all
  nodes in the cluster should use the same `backup.object.store` connection
  string. The [WAL cleaner](/docs/high-availability/wal-cleanup/) reads
  backup manifests from every node to determine what replication data can be
  safely deleted. If nodes back up to different object stores, the cleaner
  cannot see all manifests and will not trigger correctly.

### Backup validation

Backup integrity is verified during restore, not as a standalone operation.

#### Verification during restore

QuestDB performs the following checks when restoring:

- **Transaction log verification**: Header, hash, and size validation of
  transaction log entries (always enabled)
- **Partition hash verification**: Optional BLAKE3 hash comparison for each
  file in every partition
- **Manifest validation**: Version compatibility and path safety checks

To enable partition hash verification, set these properties in `server.conf`:

```conf
backup.enable.partition.hashes=true    # Compute hashes during backup
backup.verify.partition.hashes=true    # Verify hashes during restore
```

If verification fails, restore stops immediately with an error such as:
`hash mismatch [path=col1.d, expected=..., actual=...]`

#### What's not available

- No standalone `VALIDATE BACKUP` command
- No dry-run restore option
- Object store integrity relies on the storage provider (e.g., S3's built-in
  checksums)

### Restore

Restore is fast—approximately 1.8 TiB can be restored in under 20 minutes,
depending on network bandwidth and storage performance.

:::caution

Enterprise backup restore uses a different trigger file (`_backup_restore`) than
OSS checkpoint restore (`_restore`). Do not confuse these two mechanisms.

:::

To restore from an object store backup, create a `_backup_restore` file in the
QuestDB install root. This is a properties file with the object store
configuration and optional selector fields. On startup, QuestDB reads this file,
selects the requested backup timestamp (or the latest available), downloads the
backup data, and reconstructs the local database state.

```conf
backup.object.store=s3::bucket=my-bucket;region=eu-west-1;access_key_id=...;secret_access_key=...;
backup.instance.name=gentle-forest-orchid
backup.restore.timestamp=2024-08-24T12:34:56.789123Z
```

Parameters:

| Parameter                  | Required  | Description                                                                                                  |
| -------------------------- | --------- | ------------------------------------------------------------------------------------------------------------ |
| `backup.object.store`      | Sometimes | Object store connection string; needed unless `server.conf` gives it, or the node keeps its backups only in named locations |
| `backup.instance.name`     | Sometimes | Required when the backups in `backup.object.store` belong to more than one database. The primary and replicas of one cluster are one database. Selects the instance whose database backup starts the restore; see [Backup instance name](#backup-instance-name) |
| `backup.restore.timestamp` | No        | Restores from backups taken at or before this timestamp; omit for the latest backups                         |
| `backup.restore.locations` | Sometimes | Comma-separated named locations that hold this database's data. See [Restoring with replication destinations](#restoring-with-replication-destinations) |
| `replication.location.<name>.object.store` | No | Reads a location that `server.conf` declares from another place, for this restore only |

The file also accepts the restore tuning keys
`backup.max.concurrent.network.requests`, `backup.async.io.threads`,
`backup.max.blocking.threads`, `backup.requests.min.throughput`,
`backup.download.requests.min.throughput` and `backup.requests.max.backoff`.
Any other key aborts startup with the error:
`The _backup_restore file contains unexpected settings: ...`.

#### Restoring an older backup

Use `backup.restore.timestamp` to restore a specific backup snapshot. QuestDB
starts from the most recent successful database backup at or before the
specified timestamp, and uses no backup taken after it. The restore itself
brings back nothing past that timestamp; to recover to an arbitrary instant
between backups, use
[point-in-time recovery](/docs/operations/point-in-time-recovery/) instead.

:::warning Restoring in order to stay at the snapshot

A restore does not stop what happens afterwards. If the restored node has a
replication object store configured and that store is not empty, the node
applies **every transaction in it** once the restore completes, advancing the
restored snapshot to the current state of the cluster. That behaviour is what
[creating a replica from a backup](#create-a-replica-from-a-backup) relies on,
but it silently undoes a restore whose purpose was to return to an older
state.

When the intent is to **stay** at the restored snapshot, configure a new,
empty replication object store, or none at all.

:::

:::warning

A restored backup does not bring cold data back on its own. The backup
carries the local metadata for
[cold storage partitions](#cold-storage-partitions), but not their
`data.parquet` bytes, which exist only in the object store. A backup taken
on QuestDB Enterprise 5.0 or later keeps them in the object
store while the backup exists. For older backups, dropping a table or
partition hands its remote objects to garbage collection after a grace period
measured in minutes, so **for those backups the grace period, not your backup
retention, is the deadline for recovering cold data after a drop**. See
[cold storage in point-in-time recovery](/docs/operations/point-in-time-recovery/#cold-storage)
for the grace periods and how to halt reclamation.

:::

To find available backup timestamps, query the source instance:

```questdb-sql
SELECT start_ts FROM backups() WHERE status = 'backup complete' AND tables IS NULL;
```

If no database backup exists at or before the specified timestamp, QuestDB
fails to start with the error:
`backup restore error: could not restore backup: no BACKUP DATABASE in the database's locations at or before <timestamp>; a BACKUP TABLE backup cannot start a full-node restore`.

#### Restoring with replication destinations

When tables replicate to
[named locations](/docs/high-availability/replication-destinations/#backups),
their backups are spread over several locations: `backup.object.store`, and
the `backup/` folder of each named location. A full-node restore reads every
location that holds this database's data:

1. It finds the locations. A named location that holds another database's data,
   such as the source of a remote table, is left out.
2. It picks the starting backup: the newest database backup in
   `backup.object.store`, taken by the primary or by a replica, or on a node
   without `backup.object.store`, the newest database backup in each named
   location. Its table list decides which tables to restore, with their table
   ids. A table backup cannot start a full-node restore. When a replica took
   the starting backup, the tables that never replicated come from the
   primary's newest database backup.
3. Tables created after the starting backup are added, from any later backup,
   database or table backup, that holds them. A table that was dropped since
   stays dropped.
4. Each table comes from the backup, in any of these locations, that holds it
   at the highest transaction whose following WAL is still kept, followed by
   that WAL. Remote tables come back with their data. A table without WAL to
   follow, such as a non-WAL table, a table that replicates nowhere, or any
   table of a node that replicates nowhere, comes from the newest backup the
   primary took of it, so a rebuilt table restores its newer data rather than
   an older backup at a higher transaction.

A table that no backup can start, and whose WAL from its creation is no longer
kept, is skipped: the restore goes on, and logs
`the full-node restore cannot restore the table`. When two restored tables
have the same name, the one from the newer backup keeps it. The other takes a
temporary name until the restored node replays the rename or drop that freed
the name, or, for a table without WAL, is renamed `<name>_frozen_<txn>`.

The restore reads only the named locations that `server.conf` declares, so
declare every named location of this database, with credentials that can read
it. To read a location from another place for this restore only, for example a
copy of the bucket, add its `replication.location.<name>.object.store` to
`_backup_restore`.

The restore needs `backup.restore.locations` when it cannot tell the
database's locations by itself:

- On a node with `backup.object.store`, when a declared named location cannot
  be read. List the database's named locations: the restore reads only those,
  and each must be readable.
- On a node without `backup.object.store`, such as an edge node, when its
  named locations hold more than one database, or one of them cannot be read.

```conf title="_backup_restore on an edge node"
backup.restore.locations=central
```

:::warning Restored node starts as a replica

When `replication.role` is set, a restored node starts as a replica, whatever
the role says, on every start until it is promoted with
[`SWITCH ROLE TO PRIMARY`](/docs/query/sql/switch-role/) or, on a cluster with
`replication.object.store`, a
[primary migration with `_migrate_primary`](/docs/high-availability/disaster-recovery/#emergency-primary-migration).
It follows `default` meanwhile, or on a node without `replication.object.store`
the named locations it restored from, so it never writes before it has caught
up.

:::

:::warning Restore target

Use an empty database directory for an initial restore. An existing directory
can be reused for a retry or forward update from the same backup lineage, as
described in [Retrying or updating a restore](#retrying-or-updating-a-restore).
The presence of `db/.data_id` alone does not prevent these operations: the local
data ID must match the backup's data ID. To restore a different lineage, use a
fresh installation directory.

:::

The QuestDB version performing the restore must have the same major version as
the version that created the backup (e.g., 8.1.0 and 8.1.1 are compatible).

Restart QuestDB. If restore succeeds, `_backup_restore` is removed automatically.

#### Retrying or updating a restore

QuestDB Enterprise 4.1.0 and later can reuse a restored database directory for
an interrupted-restore retry or a forward update to a newer backup from the
same lineage. This does not merge independent databases or roll a database back.

Before reusing the directory, check these restrictions:

- If a local data ID exists, it must match the backup's data ID. Keep the
  original `db/.data_id` and restore commit markers; do not remove them to
  bypass this check.
- The selected backup must not be behind the target's committed table state.
  A backward restore is refused. Keep the target free of ingestion, ACL changes,
  and other writes to restored tables while it must accept further updates;
  changes absent from the selected backup can make the update fail.
- Forward updates cannot remove a whole table. If a user table exists locally
  but is absent from the selected backup, for example because it was dropped on
  the source, the update is refused. Target-only tables also prevent an update.
  The server preserves its node-local metrics and its own view audit trail as
  exceptions.

To retry or update:

1. Stop the target QuestDB process. For a failed restore, first resolve the
   reported error and follow [Restore failure recovery](#restore-failure-recovery)
   if failure artifacts are present.
2. Keep the database directory in place. Leave or recreate `_backup_restore`
   in the install root with the same `backup.object.store` and
   `backup.instance.name` as the original restore. For a retry, set
   `backup.restore.timestamp` to the same snapshot. For a forward update, set
   it to a newer backup timestamp, or omit it to select the latest backup.
3. Start QuestDB. A successful restore removes `_backup_restore`. The
   [replication catch-up warning](#restoring-an-older-backup) still applies:
   a non-empty replication store can advance the node beyond that backup.

If the target has diverged, or you need an older snapshot or an update that
removes a table, restore into a fresh installation directory instead of deleting
the existing recovery copy.

#### Restoring access control tables

The [ACL audit log](/docs/security/acl-audit-log/), `sys.acl_audit_log`, is
available in QuestDB Enterprise 4.2.1 and later. A backup includes it if it
exists on the source. Its rows replicate, unlike those of `sys.view_audit`, so
a primary backup includes the replicated ACL change history.

The following internal ACL and credential tables use a `change_id TIMESTAMP`
column to link their rows to audit entries:

- `sys.acl_entities`
- `sys.acl_external_groups`
- `sys.acl_jwk_tokens`
- `sys.acl_links`
- `sys.acl_passwords`
- `sys.acl_permissions`
- `sys.acl_permissions_history`
- `sys.acl_rest_tokens`

Only these system tables need this column; do not add it to user-created tables.

When QuestDB Enterprise 4.2.1 or later restores a backup taken on a release
before 4.2.1, startup leaves these restored system tables unchanged: it neither
adds their `change_id` columns nor creates the missing audit log.
This allows [forward restore updates](#retrying-or-updating-a-restore) while the
source still runs the older version. The log and columns arrive with the first
restored backup taken after the source is upgraded to 4.2.1 or later.

Do not run ACL-changing statements on a node that must keep accepting restore
updates. Such a statement changes the restored tables, and the next update
refuses those local changes. The first ACL change also creates the audit log
if it is missing, but without its configured storage policy, to avoid changing
the restored storage policy tables.

For a standalone recovery that will receive no further restore updates, such
as recovery into a new cluster:

1. As the built-in admin, run the `ALTER TABLE` statements in the startup log
   to add `change_id TIMESTAMP` to the system tables listed above that lack
   it. The log identifies each affected table and the exact statement to run.
   For example, if it identifies `sys.acl_permissions`:

   ```questdb-sql
   ALTER TABLE 'sys.acl_permissions' ADD COLUMN change_id TIMESTAMP;
   ```

   Restarting alone does not add these columns, because restore markers stay
   on the tables.
2. Once the audit log exists, check its policy with
   `SHOW CREATE TABLE 'sys.acl_audit_log'`. If needed, apply the desired
   [retention policy](/docs/security/acl-audit-log/#retention) as the built-in
   admin. Changing `acl.audit.storage.policy` does not update an existing
   table.

Existing rows retain a `NULL` `change_id`; adding the column does not
reconstruct historical audit entries.

#### Restore failure recovery

If restore fails, QuestDB creates artifacts to help diagnose and recover:

| Artifact           | Purpose                                            |
| ------------------ | -------------------------------------------------- |
| `.restore_failed/` | Directory containing tables that failed to restore |
| `_restore_failed`  | File listing the names of failed tables            |

To recover from a failed restore:

1. Check the `.restore_failed/` directory and `_restore_failed` file for details
2. Investigate and fix the underlying issue (connectivity, permissions, etc.)
3. Remove both `.restore_failed/` directory and `_restore_failed` file
4. Restart QuestDB to retry the restore

If you see the error "Failed restore directory found", a previous restore
attempt failed. Remove the artifacts listed above before restarting.

### Create a replica from a backup

You can use a backup to bootstrap a new replica instance instead of relying
solely on WAL replay from the object store. This is faster when the backup is
more recent than the oldest available WAL data.

1. **Ensure the primary is running and has replication configured**

   The primary must have `replication.role=primary` and a configured
   `replication.object.store`.

2. **Create a `_backup_restore` file on the new replica machine**

   Point it to the same backup location used by the primary:

   ```conf
   backup.object.store=s3::bucket=my-bucket;region=eu-west-1;access_key_id=...;secret_access_key=...;
   backup.instance.name=gentle-forest-orchid
   ```

3. **Configure the replica**

   Set `replication.role=replica` and ensure `replication.object.store` points
   to the same object store as the primary.

4. **Start the replica**

   QuestDB restores from the backup first, then switches to WAL replay to catch
   up with the primary.

:::note

Catching up from the replication store is the purpose of this flow, so a
`backup.restore.timestamp` in the `_backup_restore` file has no lasting effect
here: whichever backup the replica starts from, it ends at the cluster's
current state. To stop at an earlier instant instead, see
[point-in-time recovery](/docs/operations/point-in-time-recovery/).

:::

For more details on replication setup, see the
[replication guide](/docs/high-availability/setup/).

### Troubleshooting

If you encounter errors during backup or restore:

- **ER007 - Data ID mismatch**: The local database and object store have
  different Data IDs. See [error code ER007](/docs/troubleshooting/error-codes/#er007)
  for resolution steps.
- **Backup stuck at 0%**: Check network connectivity to the object store and
  verify credentials are correct.
- **"Failed restore directory found"**: A previous restore attempt failed.
  Remove the `.restore_failed/` directory and `_restore_failed` file, then
  restart. See [Restore failure recovery](#restore-failure-recovery).
- **"The local database belongs to a different lineage"**: The target's data ID
  differs from the backup's. Restore into a fresh installation directory; do not
  remove `db/.data_id` from an existing database to bypass the check. For a retry
  or forward update, verify that the backup source and lineage are unchanged;
  see [Retrying or updating a restore](#retrying-or-updating-a-restore).

## QuestDB OSS: manual backups with checkpoints

The OSS workflow relies on the `CHECKPOINT` mode and external snapshot or file
copy tools. When in `CHECKPOINT` mode, QuestDB remains available for reads and
writes, but some housekeeping tasks are paused. This is safe in principle, but
database writes may consume more space than normal. When the database exits
`CHECKPOINT` mode, it resumes the housekeeping tasks and reclaims disk space.

You must create a copy of the database using a tool of your choice. These are
some suggestions:

- Cloud snapshot, e.g. EBS volume snapshot on AWS, Premium SSD Disk snapshot on
  Azure etc
- On-prem backup tools and software you typically use
- Basic command line tools, such as `cp` or `rsync`

:::note

On QuestDB Enterprise with [cold storage](/docs/concepts/cold-storage/), a
checkpoint snapshot does not pin the cold objects it refers to. After restoring
it, cold partitions whose objects were dropped or replaced since the snapshot,
and reclaimed after their grace period, cannot be read. Use
[`BACKUP DATABASE`](#questdb-enterprise-built-in-backup-and-restore) for tables
with cold partitions.

:::

### Data backup checklist

Before backing up QuestDB, consider these items:

#### Pick a good time

We recommend that teams take a database backup when the database write load is
at its lowest. If the database is under constant write load, a helpful
workaround is to ensure that the disk has at least 50% free space. The more free
space, the safer it is to enter the checkpoint mode.

#### Determine backup frequency

We recommend daily backups for disaster recovery purposes.

#### Choose your data copy method

When choosing the right copy method, consider the following goals:

- Minimize the time QuestDB spends in checkpoint mode
- Ensure that the copy time remains sustainable as the database grows

QuestDB backup lends itself relatively well to all types of differential data
copying. Due to time partitioning, older data is often unmodified, at both block
and file levels.

##### Cloud snapshots

If you're using cloud disks, such as EBS on AWS, SSD on Azure, or similar, we
strongly recommend using their existing cloud _snapshot_ infrastructure. The
advantages of this approach are that:

- Cloud snapshots minimize the time QuestDB spends in checkpoint mode
- Cloud snapshots are differential and can be restored cleanly

See the following guides for volume snapshot creation on the following cloud
platforms:

- [AWS](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ebs-creating-snapshot.html) -
  creating EBS snapshots
- [Azure](https://docs.microsoft.com/en-us/azure/virtual-machines/snapshot-copy-managed-disk?tabs=portal) -
  creating snapshots of a virtual hard disk
- [GCP](https://cloud.google.com/compute/docs/disks/create-snapshots) - working
  with persistent disk snapshots

Cloud snapshot-based systems usually break down their backup process into two
steps:

1. Take a snapshot
2. Back up the snapshot

**Exit the `CHECKPOINT` mode as soon as the snapshotting stage is complete.**

Specifically, exit checkpoint mode at the following snapshot stage:

| Cloud Provider                | State               | Exit checkpoint mode                                     |
| ----------------------------- | ------------------- | -------------------------------------------------------- |
| **Google Cloud** (GCP)        | RUNNING (UPLOADING) | When RUNNING substate changes from CREATING to UPLOADING |
| **Amazon Web Services** (AWS) | PENDING             | When status is PENDING                                   |
| **Microsoft Azure**           | PENDING             | Before the longer running "CREATING" stage               |

##### Volume snapshots

When the database is on-prem, we recommend using existing file system backup
tools. For example, volume snapshots can be taken via
[LVM](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/7/html/logical_volume_manager_administration/lvm_overview).

##### File copy

If filesystem or volume snapshots are not available, consider using a file copy
method to back up the QuestDB server root directory. We recommend using a copy
tool that can skip copying files based on the modification date. One such
popular tool to accomplish this is [rsync](https://linux.die.net/man/1/rsync).

### Steps in the backup procedure

While explaining the steps, we'll assume the database root directory is
`/var/lib/questdb`.

#### Enter checkpoint mode

To enter the checkpoint mode:

```questdb-sql title="Creating a Checkpoint"
CHECKPOINT CREATE
```

You can create only one checkpoint. Attempting to create a second checkpoint
will fail.

#### Check checkpoint status

You can double-check at any time that the database is in the checkpoint mode:

```questdb-sql title="Checking Checkpoint Status"
SELECT * FROM checkpoint_status();
```

Having confirmed that QuestDB has entered the checkpoint mode, we now create the
backup.

#### Take a snapshot or begin file copy

After a checkpoint is created and before it is released, you may safely access
the file system using tools external to the database instance. In other words,
you're now OK to begin your backup.

If your data copy method is a volume snapshot, you can exit the checkpoint mode
as soon as the snapshot is taken (which takes a minute or two).

**Make sure to back up the entire server root directory, including the `db`,
`snapshot`, and all other directories.**

File copy may take longer to back up files compared to snapshot. You will have
to wait until the data transfer is fully complete before exiting checkpoint
mode.

**It is very important to exit the checkpoint mode regardless of whether the
copy operation succeeded or failed!**

#### Exit checkpoint mode

With your backup complete, exit checkpoint mode:

```questdb-sql title="Releasing a Checkpoint"
CHECKPOINT RELEASE
```

This concludes the backup process.

Now, with our additional copy, we're ready to restore QuestDB.

### Restore to a saved checkpoint

Restoring from a local checkpoint will restore the entire database.

:::caution

OSS checkpoint restore uses the `_restore` trigger file. This is different from
Enterprise backup restore which uses `_backup_restore`.

:::

Follow these steps:

- Ensure your QuestDB version matches the one that did the backup
- Restore QuestDB root directory contents (`/var/lib/questdb/`) from the backup
- Touch the `_restore` file
- Start the database using the restored root directory

#### Database versions

Restoring data is only possible if the backup and restore QuestDB versions have
the same major version number, for example: `8.1.0` and `8.1.1` are compatible.
`8.1.0` and `7.5.1` are not compatible.

#### Restore the root directory

When using cloud tools, create a new disk from the snapshot. The entire disk
contents of the original database will be available when the compute instance
starts.

:::warning

**AWS EBS lazy loading**: By default, EBS volumes created from snapshots load
data lazily (on first access), which can cause slow reads after restore. To
mitigate this:

- **Option 1**: Enable [Fast Snapshot Restore (FSR)](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-fast-snapshot-restore.html)
  on the snapshot before creating the volume
- **Option 2**: Pre-warm the volume by reading all blocks after restore:
  ```bash
  sudo fio --filename=/dev/nvme1n1 --rw=read --bs=1M --iodepth=32 \
    --ioengine=libaio --direct=1 --name=volume-initialize
  ```

This issue may also affect other cloud providers with similar snapshot behavior.

:::

If you are not using cloud tools, you have to make sure that you restore the
root from the backup using your own tools of choice!

#### The trigger file

When you are starting the database from the backup for the first time, the
database must perform a restore procedure. This ensures the data is consistent
and can be read and written. It only takes place on startup, and requires a
specific blank file to exist as the indication of user intent.

Touch the `_restore` file in the root directory. The following command will do
the trick:

```bash
touch /var/lib/questdb/_restore
```

#### Start the database

Start the database using the root directory as usual. When the `_restore` file
is present, the database will perform the restore procedure. There are two
possible outcomes:

- Restore is successful: the database continues to run normally and is ready to
  use; the `_restore` file is removed to prevent the same procedure running
  twice
- Restore fails: the database exits and the `_restore` file remains in place. An
  error message appears in `stderr`. If it can be resolved, starting the
  database again will retry the restore procedure

## Further reading

- [`BACKUP` SQL reference](/docs/query/sql/backup/) - Enterprise backup command syntax
- [`CHECKPOINT` SQL reference](/docs/query/sql/checkpoint/) - OSS checkpoint command syntax

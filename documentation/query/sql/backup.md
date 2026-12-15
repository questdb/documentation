---
title: BACKUP keyword
sidebar_label: BACKUP
description: "BACKUP SQL keyword reference documentation. Applies to QuestDB Enterprise."
---

import { EnterpriseNote } from "@site/src/components/EnterpriseNote"

<EnterpriseNote>
  Incremental backups to object storage, with restore from any retained
  backup.
</EnterpriseNote>

`BACKUP` - start and abort incremental backups to object storage.

_Looking for a detailed guide on backup creation and restoration? Check out our
[Backup and Restore](/docs/operations/backup/) guide!_

## Syntax

```questdb-sql
BACKUP DATABASE [TO default];

BACKUP TABLE tableName [, tableName ...] [TO location];

BACKUP FORGET INSTANCE 'instanceName' [FROM location];

BACKUP ABORT;
```

### BACKUP DATABASE

Starts a new incremental backup of every table. Returns immediately with the
backup timestamp. The backup runs asynchronously in the background.

Each table is backed up to the backup location of every
[replication destination](/docs/high-availability/replication-destinations/#backups)
in its set: `backup.object.store` for `default`, and the `backup/` folder of a
named location. Tables that do not replicate, system tables and
[remote tables](/docs/query/sql/create-remote-table/) go to
`backup.object.store`. Each location is incremental on its own, and a failure
in one does not affect the others.

`BACKUP DATABASE TO default` writes every table with its data to
`backup.object.store`, including tables that replicate only to named
locations, tables that do not replicate, and remote tables. The result is a
backup that an older version can restore in full, for a
[downgrade](/docs/high-availability/replication-destinations/#upgrade-and-downgrade).
It is refused on a replica, and needs `backup.object.store`. It first waits
until every table has applied its committed transactions, fails if writes
arrive meanwhile, and reports an error that lists the tables it cannot
include. It also fails while a table reads cold storage data that another
table holds, as a table that `RESTORE TABLE` made from a table in cold storage
does: copy such a table with `CREATE TABLE AS (SELECT ...)` and drop it.

### BACKUP TABLE

Backs up only the named tables, with one checkpoint, to the same locations as
`BACKUP DATABASE` would. `TO location` writes only to that location, which must
be one the table is backed up to anyway: a named destination in its set, or
`default` when its set includes `default` or is empty. A remote table is backed
up with its data, to `backup.object.store` only.

A table backup gives its tables a newer restore point for
[`RESTORE TABLE`](/docs/query/sql/restore-table/), but it cannot be the
starting point of a full-node restore, which needs a database backup.

`BACKUP TABLE` needs the `BACKUP TABLE` permission on each table it names.
`BACKUP DATABASE` and `BACKUP ABORT` need `BACKUP DATABASE`.
`BACKUP FORGET INSTANCE` needs `DATABASE ADMIN`.

### BACKUP FORGET INSTANCE

Tells the WAL cleaner and backup cleanup to stop waiting for a backup
instance that no longer takes backups, such as a replica that was scaled down.
Without it, the
[WAL cleaner](/docs/high-availability/wal-cleanup/) keeps the WAL that
instance's backups need, until
[`replication.primary.cleaner.backup.instance.stale.ttl`](/docs/configuration/database-replication/#replicationprimarycleanerbackupinstancestalettl)
has passed and another instance has newer backups of the table.

```questdb-sql
BACKUP FORGET INSTANCE 'replica-3';
```

`instanceName` is the instance's
[`backup.instance.name`](/docs/operations/backup/#configure). `FROM location`
names the location whose backups to forget: `default`, which is the default
and means `backup.object.store`, or a named location. The statement records
the instance as forgotten, as of now, in that location:

- The WAL cleaner no longer waits for the instance's backups taken before
  that time.
- Backup cleanup deletes those backups, and releases their hold on
  [cold storage](/docs/concepts/cold-storage/) objects, which cold storage can
  then remove once nothing else refers to them.
- A full-node restore no longer starts from them, or restores a table from
  them, even before cleanup deletes them. Neither does a
  [remote table](/docs/query/sql/create-remote-table/) that follows the
  location.
- If the instance takes a backup again later, it takes part again from that
  backup on.

The statement needs `DATABASE ADMIN` and is refused on a replica and on a
read-only instance.

### BACKUP ABORT

Aborts a running backup. Returns a single row:

| Column | Type | Description |
|--------|------|-------------|
| `status` | `VARCHAR` | `aborted` or `not running` |
| `backup_id` | `TIMESTAMP` | Timestamp of aborted backup, or `NULL` |

Example when backup was running:

| status  | backup_id                   |
|---------|-----------------------------|
| aborted | 2024-01-15T10:30:00.000000Z |

Example when no backup was running:

| status      | backup_id |
|-------------|-----------|
| not running | NULL      |

## Monitoring backups

Use the `backups()` table function to monitor backup progress and history:

```questdb-sql
SELECT * FROM backups();
```

Returns:

| Column | Type | Description |
|--------|------|-------------|
| `status` | `VARCHAR` | Current status (see below) |
| `progress_percent` | `INT` | Completion percentage (0-100) |
| `start_ts` | `TIMESTAMP` | When the backup started |
| `end_ts` | `TIMESTAMP` | When the backup completed (NULL if running) |
| `backup_error` | `VARCHAR` | Error message if backup failed |
| `cleanup_error` | `VARCHAR` | Error message if cleanup failed |
| `location` | `VARCHAR` | `default`, or the named location whose `backup/` holds the backup |
| `tables` | `VARCHAR` | Directory names of the tables in a `BACKUP TABLE`, or `NULL` for a database backup |
| `instance_name` | `VARCHAR` | The backup instance that took the backup |

A backup written to several locations has one row per location, each with its
own status.

### Status values

`backup in progress`, `backup complete`, `backup failed`, `backup skipped`,
`cleanup in progress`, `cleanup complete`, `cleanup failed`

A `backup skipped` row lists in `tables` the tables a backup left out of
`location`, because this node has no backup store there, with the reason in
`backup_error`. Its `location` is `NULL` for tables whose destinations could
not be read, which no backup takes until they can be read. These rows exist on
this node only.

See [status values](/docs/operations/backup/#monitor-and-abort) in the Backup
guide for descriptions and recommended actions.

## Examples

Start a backup:

```questdb-sql
BACKUP DATABASE;
```

Result:

| backup_timestamp            |
|-----------------------------|
| 2024-08-24T12:34:56.789123Z |

Back up two tables to the `archive` location only:

```questdb-sql
BACKUP TABLE trades, audit_log TO archive;
```

Check current backup status:

```questdb-sql
SELECT status, progress_percent, location
FROM backups()
ORDER BY start_ts DESC
LIMIT 1;
```

## Configuration

Backups must be configured before use. At minimum:

```conf
backup.enabled=true
backup.object.store=s3::bucket=my-bucket;region=eu-west-1;...
```

A node that writes only named replication locations, such as an edge node, can
leave out `backup.object.store`: its backups go to the `backup/` folder of
those locations, and its system tables, which hold its users and permissions,
are not backed up.

See the [Backup and Restore guide](/docs/operations/backup/#configure) for full
configuration options.

## Limitations

- Only one backup can run at a time
- Primary and replica backups are separate (each has its own `backup_instance_name`)

## See also

- [Backup and Restore guide](/docs/operations/backup/) - Complete backup
  configuration and restore procedures
- [RESTORE TABLE](/docs/query/sql/restore-table/) - Restore one table online
- [CHECKPOINT](/docs/query/sql/checkpoint/) - Manual checkpoint mode for
  QuestDB OSS backups

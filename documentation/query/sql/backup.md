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

BACKUP ABORT;
```

### BACKUP DATABASE

Starts a new incremental backup of every table. Returns immediately with the
backup timestamp. The backup runs asynchronously in the background.

Each table is backed up to the backup location of every
[replication destination](/docs/high-availability/replication-destinations/#backups)
in its set: `backup.object.store` for `default`, and the `backup/` folder of a
named location. Tables that do not replicate, and system tables, go to
`backup.object.store`.

`BACKUP DATABASE TO default` writes the data of every table to
`backup.object.store`, including tables that replicate only to named locations,
tables that do not replicate, and remote tables. The result is a backup that an
older version can restore in full, for a
[downgrade](/docs/high-availability/replication-destinations/#upgrade-and-downgrade).
It runs only on the primary. It first waits until every table has applied its
committed transactions, and reports an error that lists the tables it cannot
include.

### BACKUP TABLE

Backs up only the named tables, with one checkpoint, to the same locations as
`BACKUP DATABASE` would. `TO location` writes only to that location, which must
be one the table is backed up to anyway: a named destination in its set, or
`default` when its set includes `default` or is empty. A
[remote table](/docs/query/sql/create-remote-table/) backs up only its
definition.

A table backup gives its tables a newer restore point, but it cannot be the
starting point of a full-node restore, which needs a database backup.

`BACKUP TABLE` needs the `BACKUP TABLE` permission on each table it names.
Every other `BACKUP` statement needs `BACKUP DATABASE`.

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

A backup written to several locations has one row per location, each with its
own status.

### Status values

`backup in progress`, `backup complete`, `backup failed`, `backup skipped`,
`cleanup in progress`, `cleanup complete`, `cleanup failed`

`backup skipped` lists in `tables` the tables a backup could not write to
`location`, because this node has no backup store there, with the reason in
`backup_error`. `location` is `NULL` when the tables' destinations could not be
read. These rows exist on this node only.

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

A node that writes only named replication locations can leave out
`backup.object.store`: its backups go to the `backup/` folder of those
locations, and its system tables are not backed up.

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

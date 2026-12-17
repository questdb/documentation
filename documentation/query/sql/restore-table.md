---
title: RESTORE TABLE
sidebar_label: RESTORE TABLE
description:
  RESTORE TABLE SQL keyword reference documentation. Restores one QuestDB
  Enterprise table online from a replication destination, to its latest
  position, a transaction, or a point in time.
---

Restores one table from a
[replication destination](/docs/high-availability/replication-destinations/)
into a new table, online, without a restart and without touching other tables.
Use it to bring back a table that was dropped by mistake, to look at a table as
it was before a bad write, or to copy a table that another QuestDB writes. The
restore starts from the backup of the table in that destination that is
closest to the position you ask for, at or before it, and replays the WAL
after it, up to that position.

:::note

`RESTORE TABLE` is available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
RESTORE TABLE { tableName | 'tableDirectory' }
    FROM location
    [AT { TXN n | 'timestamp' }]
    AS newTableName
    [REPLICATE TO { ( destination [, destination ...] ) [WITHOUT HA] | NONE }]
    [OWNED BY ownerName];
```

- `tableName` is the table's name in `location`. In this cluster's own
  locations, a dropped table is found by name too. `'tableDirectory'` names
  the table's directory instead, see
  [Restore a dropped table](#restore-a-dropped-table).
- `location` is `default`, or a named location declared in
  [`replication.locations`](/docs/configuration/database-replication/#replicationlocations):
  a destination of this cluster, or a source that another QuestDB writes. When
  restoring from another QuestDB's `default` store, also configure
  [`replication.location.<name>.backup.object.store`](/docs/configuration/database-replication/#replicationlocationnamebackupobjectstore)
  so `RESTORE TABLE` can read its backups.
- `newTableName` is the name of the new table. It must not exist.
- `REPLICATE TO` sets the new table's destinations, with the same rules as in
  [`CREATE TABLE`](/docs/query/sql/create-table/#replicate-to). See
  [Destinations of the new table](#destinations-of-the-new-table).
- [`OWNED BY`](/docs/query/sql/create-table/#owned-by) works as for
  `CREATE TABLE`.

### Position

| Clause           | Restores the table as it was                                                       |
| ---------------- | ---------------------------------------------------------------------------------- |
| none             | at its last transaction in `location`                                              |
| `AT TXN n`       | after transaction `n`                                                              |
| `AT 'timestamp'` | after the last transaction committed at or before this time. This is the commit time, not a timestamp in the rows |

The earliest position you can reach is that of the oldest backup of the table
that `location` still keeps. A later position also needs the WAL from that
backup up to the position, which the
[WAL cleaner](/docs/high-availability/replication-destinations/#wal-cleanup)
keeps for the backups it retains. When `location` holds no backup of the table
but its complete WAL since creation, the restore replays the WAL from the start.

## Description

The statement returns once the table is restored and published under
`newTableName`. The new table has a new table id and no link to the original:
writes to one do not reach the other.

The statement runs on a primary, or on a node without a replication role. A
replica or a read-only instance refuses it.

### Destinations of the new table

Without `REPLICATE TO`, a table restored from this cluster's own data takes
the destination set the original table had at the restored position. The new
table then joins each destination of that set, which seeds it there: the
primary uploads a backup of the new table as its starting point, a full copy
of its data. The statement fails, and asks you to name the destinations with
`REPLICATE TO`, when:

- that set names a location this node does not declare
- that set leaves out `default` on a node with `replication.object.store`.
  Choose `REPLICATE TO (...) WITHOUT HA`, `REPLICATE TO (default, ...)` or
  `REPLICATE TO NONE`
- the backup the restore starts from records a later change of destinations
  than the restored position

It also fails when that set names a read-only source (a location configuring
`backup.object.store`) or a location that remote tables of this node follow:
`replication location is the source of a remote table, it cannot also be a destination`.

To restore a table only to look at it, use `REPLICATE TO NONE`, and give it
destinations with
[`SET REPLICATION`](/docs/query/sql/alter-table-set-replication/) once you
decide to keep it.

A table restored from another QuestDB's data does not take the writer's
destinations. It gets those of a new table on this node, from
[`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto),
unless `REPLICATE TO` says otherwise. The result is an ordinary local table
that does not follow the source, unlike a
[remote table](/docs/query/sql/create-remote-table/).

### Restore a dropped table

After a drop, the table's WAL and backups in a destination are kept for a
retention period that depends on how often backups run: about five days with
the default settings and daily backups. See
[WAL cleanup](/docs/high-availability/replication-destinations/#wal-cleanup).

In this cluster's own locations, a name finds the table of that name that
exists now, when it replicates to `location`. When no table of that name
exists, it finds a table of that name that was dropped or left `location`. The
statement fails when:

- a table of that name exists now but does not replicate to `location`:
  `table '<name>' does not replicate to '<location>'`, followed by the
  directories of the tables of that name that were dropped or left it, if
  any
- several dropped tables had that name, or the table left the location and
  joined it again. The error lists their directories

Each listed directory comes with `(dropped at ...)` or
`(left this location at ...)`.

To restore an earlier table while a table of the same name exists, name its
directory.

Run it again with the directory, in quotes:

```questdb-sql
RESTORE TABLE 'trades~3' FROM default AT TXN 12345 AS trades_old;
```

### Cold storage

When the original table of this cluster has
[cold storage](/docs/concepts/cold-storage/) partitions, the new table refers
to the same objects in cold storage without copying them, and pins them until
it no longer refers to them. Dropping the original does not affect the new
table. Run the restore on the node that manages cold storage.

A backup whose cold partitions the new table cannot refer to, such as Delta
partitions or partitions in another QuestDB's cold storage, is skipped, and
the restore replays the table's WAL from its creation instead. When
`location` no longer holds that WAL, the statement fails.

### Limits

- `RESTORE TABLE` restores tables only. It refuses views, live views,
  materialized views and remote tables: create them again, and fully refresh
  materialized views after their base tables are restored.
- Tables restored one by one are not at one consistent moment.

### Permissions

`RESTORE TABLE` needs the database-level `RESTORE TABLE` and `CREATE TABLE`
permissions. When the new table's destination set differs from the set in
`replication.new.tables.replicate.to`, it also needs `REPLICATION`. The set is
checked against the current permissions of the user who runs the restore,
since the original table may have replicated to a destination this user may
not choose.

## Examples

Restore `trades` as it was at 13:59 UTC on 1 December 2026:

```questdb-sql
RESTORE TABLE trades FROM archive AT '2026-12-01T13:59:00Z' AS trades_1359;
```

Restore a transaction for inspection, without replicating the result:

```questdb-sql
RESTORE TABLE trades FROM archive AT TXN 12345 AS trades_check
    REPLICATE TO NONE;
```

Replace the original with a checked restore. The restored table took the
original's destinations, so replication goes to the same places after the
swap:

```questdb-sql
DROP TABLE trades;
RENAME TABLE trades_1359 TO trades;
```

Copy a table that an edge node writes to the location `edge1`, keeping it on
this node only:

```questdb-sql
RESTORE TABLE sensor FROM edge1 AS edge1_sensor_copy REPLICATE TO NONE;
```

## See also

- [Replication destinations](/docs/high-availability/replication-destinations/)
- [Backup and restore](/docs/operations/backup/): full-node restore
- [Point-in-time recovery](/docs/operations/point-in-time-recovery/): the
  whole database to a point in time

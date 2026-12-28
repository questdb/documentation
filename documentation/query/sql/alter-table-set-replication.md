---
title: ALTER TABLE SET REPLICATION
sidebar_label: SET REPLICATION
description:
  ALTER TABLE SET REPLICATION SQL keyword reference documentation. Changes the
  object stores a QuestDB Enterprise table replicates to.
---

Changes the [replication destinations](/docs/high-availability/replication-destinations/)
of a table: the object stores the table replicates to. Use it to add an archive
copy of a table, to move a table to another object store, or to stop
replicating it, while writes continue.

:::note

Replication destinations are available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
ALTER TABLE tableName SET REPLICATION TO
    { ( destination [, destination ...] ) [WITHOUT HA] | NONE };
```

- `destination` is `default`, the store set by `replication.object.store`, or a
  location declared in
  [`replication.locations`](/docs/configuration/database-replication/#replicationlocations).
  Names are case-insensitive and may be quoted.
- `WITHOUT HA` is required when the set leaves out `default` on a node with
  `replication.object.store`. The table then has no high availability, see
  [Tables without high availability](/docs/high-availability/replication-destinations/#tables-without-high-availability).
  It cannot be combined with `default` or `NONE`.
- `NONE` empties the set: the table stops replicating.

The statement gives the new **complete** set, not a change to the current one.
Destinations not in the current set are joined, and destinations missing from
the new set are left.

## Description

The change commits as a transaction of the table, so every node applies it at
the same point in the table's history. The statement returns once that
transaction is committed, and the table stays writable. Joining and leaving
then run in the background:

- A destination the table joins first receives a backup of the table as its
  starting point, then the WAL after it. This uploads a full copy of the
  table, and needs `backup.enabled=true` on the primary, plus
  `backup.object.store` to join `default`. A named location takes a
  transaction only after `default` holds it, when the table also replicates to
  `default`.
- A destination the table leaves receives the transactions up to the change,
  then stops. When the table leaves `default` for a named location, `default`
  keeps receiving until that location has caught up, so the location has no
  gap.

When the table leaves `default`, replicas keep it as a read-only
[frozen table](/docs/high-availability/replication-destinations/#tables-without-high-availability).
The WAL cleaner later reclaims what the table left in a destination.

The statement fails, and the table keeps its set, when:

- a name is not `default` or a declared location, or appears twice
- a name is a read-only source (configures
  [`backup.object.store`](/docs/configuration/database-replication/#replicationlocationnamebackupobjectstore))
  or the source of a [remote table](/docs/query/sql/create-remote-table/)
- the set leaves out `default` without `WITHOUT HA` on a node with
  `replication.object.store`: `cluster has HA replication (default); include
  'default' in SET REPLICATION TO or specify WITHOUT HA explicitly`
- the primary is not uploading to the location yet, and it cannot be reached,
  does not support conditional writes, or holds another database's data
- the location is `CONFIG_MISMATCH` (this node does not declare it, or declares
  it at another place) or `FENCED` (another writer took it over) in
  [`replication_locations()`](/docs/query/functions/meta/#replication_locations)
- the table is a frozen table on a node that took over the primary role
- the node is a replica

Only WAL tables replicate. `SET REPLICATION` is refused on non-WAL tables,
system tables and remote tables. For a materialized view, use
[`ALTER MATERIALIZED VIEW SET REPLICATION`](/docs/query/sql/alter-mat-view-set-replication/).

When a table stops replicating to `default` while a materialized view over it
still does, the view cannot refresh after a failover. QuestDB runs the
statement, and logs an advisory only when the table then replicates nowhere.

### Permissions

`SET REPLICATION` needs the database-level `REPLICATION` permission and
visibility of the table (any permission on the table, `SYSTEM ADMIN`, or
`DATABASE ADMIN`), see
[Permissions](/docs/high-availability/replication-destinations/#permissions).

## Examples

Add an archive copy of a table that replicates to `default`:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO (default, archive);
```

Stop archiving it:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO (default);
```

Move the table to the archive only, giving up high availability. `default`
keeps receiving until the archive has caught up:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO (archive) WITHOUT HA;
```

Stop replicating the table:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO NONE;
```

Check the result:

```questdb-sql
SELECT table_name, replicate_to, replication_state
FROM tables()
WHERE table_name = 'trades';
```

## See also

- [Replication destinations](/docs/high-availability/replication-destinations/)
- [`CREATE TABLE ... REPLICATE TO`](/docs/query/sql/create-table/#replicate-to)
- [`ALTER MATERIALIZED VIEW SET REPLICATION`](/docs/query/sql/alter-mat-view-set-replication/)

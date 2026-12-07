---
title: ALTER TABLE SET REPLICATION
sidebar_label: SET REPLICATION
description:
  ALTER TABLE SET REPLICATION SQL keyword reference documentation. Changes the
  object stores a QuestDB Enterprise table replicates to.
---

Changes the [replication destinations](/docs/high-availability/replication-destinations/)
of a table: the object stores the table replicates to. Use it to move a table
to another object store, to add an archive copy, or to stop replicating a
table, without interrupting writes or the replicas that follow it.

:::note

Replication destinations are available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
ALTER TABLE tableName SET REPLICATION TO
    { ( destination [, destination ...] ) | NONE };
```

- `destination` is `default`, the store set by `replication.object.store`, or a
  location declared in
  [`replication.locations`](/docs/configuration/database-replication/#replicationlocations).
  Names are case-insensitive and may be quoted.
- `NONE` empties the set: the table stops replicating.

The statement gives the new **complete** set, not a change to the current one.
Destinations not in the current set are joined, and destinations missing from
the new set are left.

## Description

The change commits as a transaction of the table, so every node applies it at
the same point in the table's history. The statement returns once that
transaction is committed. Joining and leaving then run in the background:

- A destination the table joins receives a backup of the table as its starting
  point, followed by the WAL after it. This uploads a full copy of the table.
- A destination the table leaves keeps receiving until every destination of
  the new set has its starting point and has caught up, then stops. The WAL
  cleaner later reclaims what the table left there.

The table stays writable, and replicas switch to the new destinations on their
own. With `NONE`, the primary keeps the table writable and replicas keep a
read-only [frozen table](/docs/high-availability/replication-destinations/#tables-that-stop-replicating).

The statement fails, and the table keeps its set, when:

- a name is not `default` or a declared location, or appears twice
- a name is the source of a [remote table](/docs/query/sql/create-remote-table/)
- the destination is used by no table yet and the primary cannot take over its
  write token, because it is unreachable or holds another database's data
- the node is a replica

Only WAL tables replicate. `SET REPLICATION` is refused on non-WAL tables,
system tables and remote tables. For a materialized view, use
[`ALTER MATERIALIZED VIEW SET REPLICATION`](/docs/query/sql/alter-mat-view-set-replication/).

When a table stops replicating while a materialized view over it still
replicates, the view cannot refresh after a failover. QuestDB logs an advisory
but runs the statement.

### Permissions

`SET REPLICATION` needs the database-level `REPLICATION` permission, see
[Permissions](/docs/high-availability/replication-destinations/#permissions).

## Examples

Add an archive copy of a table that replicates to `default`:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO (default, archive);
```

Move the table to the archive only. `default` keeps receiving until the archive
has caught up:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO (archive);
```

Stop replicating the table:

```questdb-sql
ALTER TABLE trades SET REPLICATION TO NONE;
```

Check the result:

```questdb-sql
SELECT table_name, replicate_to FROM tables() WHERE table_name = 'trades';
```

## See also

- [Replication destinations](/docs/high-availability/replication-destinations/)
- [`CREATE TABLE ... REPLICATE TO`](/docs/query/sql/create-table/#replicate-to)
- [`ALTER MATERIALIZED VIEW SET REPLICATION`](/docs/query/sql/alter-mat-view-set-replication/)

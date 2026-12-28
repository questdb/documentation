---
title: ALTER MATERIALIZED VIEW SET REPLICATION
sidebar_label: SET REPLICATION
description:
  ALTER MATERIALIZED VIEW SET REPLICATION SQL keyword reference documentation.
  Changes the object stores a QuestDB Enterprise materialized view replicates
  to.
---

Changes the [replication destinations](/docs/high-availability/replication-destinations/)
of a materialized view. A materialized view has its own destination set,
independent of its base table's, and changes it the same way a table does with
[`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/).

:::note

Replication destinations are available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
ALTER MATERIALIZED VIEW viewName SET REPLICATION TO
    { ( destination [, destination ...] ) [WITHOUT HA] | NONE };
```

`destination` is `default` or a location declared in
[`replication.locations`](/docs/configuration/database-replication/#replicationlocations).
The statement gives the new complete set. `WITHOUT HA` is required when the
set leaves out `default` on a node with `replication.object.store`, and `NONE`
stops replicating the view.

## Description

Joining, leaving and the conditions under which the statement fails are the
same as for
[`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/#description).
The statement needs the `REPLICATION` permission and visibility of the view
(any permission on it, `SYSTEM ADMIN`, or `DATABASE ADMIN`).

A view that replicates to `default` over a base table that does not cannot
refresh on the node that takes over after a failover. QuestDB runs the
statement, and logs an advisory when the view replicates while its base table
replicates nowhere.

## Example

```questdb-sql
ALTER MATERIALIZED VIEW trades_ohlc_1h SET REPLICATION TO (default, archive);
```

## See also

- [Replication destinations](/docs/high-availability/replication-destinations/)
- [`CREATE MATERIALIZED VIEW`](/docs/query/sql/create-mat-view/)

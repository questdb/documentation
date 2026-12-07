---
title: CREATE REMOTE TABLE
sidebar_label: CREATE REMOTE TABLE
description:
  CREATE REMOTE TABLE SQL keyword reference documentation. Creates a read-only
  QuestDB Enterprise table that keeps following a table another QuestDB
  writes to an object store.
---

Creates a remote table: a local, read-only table that keeps following one table
that another QuestDB writes to an object store. Use it to query, on a central
cluster, the tables that edge nodes replicate to a shared bucket, without
copying them by hand. The remote table takes its schema from the source table
and applies its transactions as a replica would, and this cluster decides on
its own how long to keep the data.

:::note

Remote tables are available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
CREATE REMOTE TABLE [IF NOT EXISTS] tableName
    FROM source TABLE 'sourceTable'
    [STORAGE POLICY ( policyStage [, policyStage ...] )];
```

- `tableName` is the local name. It can differ from the source table's name.
- `source` is a location declared in
  [`replication.locations`](/docs/configuration/database-replication/#replicationlocations)
  that another QuestDB writes. Declaring it is all the configuration a source
  needs.
- `sourceTable` is the name of the table in the source, as a string. When the
  name matches more than one table directory, for example because a table was
  dropped and created again, the statement fails and lists the directories.
  Name the directory instead, as `'sensor~12'`.
- `policyStage` is `TO PARQUET duration` or `DROP LOCAL duration`, see
  [Storage policy](#storage-policy).

A remote table cannot list columns: the columns, designated timestamp,
partitioning and deduplication keys come from the source table.

## Description

The statement reads the source table's definition, creates the table, and
returns. Seeding then runs in the background: the table is restored from the
source's latest backup and the WAL after it, and from then on it follows the
source's new transactions. Until seeding completes, a query on the table fails
with an error that says it is being seeded.

The statement fails when:

- `source` is `default`, is not a declared location, or is listed in
  [`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto).
  A location is a destination or a source on a node, never both
- the source holds this database's own data
- the source table cannot be read, does not exist, or is a view or a
  materialized view
- the node is a replica

### Read-only

Only the follow process writes to a remote table. `INSERT`, `UPDATE`,
`TRUNCATE`, schema changes and writes over ILP, QWP and PostgreSQL wire are
refused. `RENAME TABLE` is refused as well, because a remote table's
transaction numbers match its source's one to one. To change the local name,
drop the table and create it again.

Allowed are queries, `DROP TABLE`, a storage policy of this cluster's own, and
use as the base table of a materialized view. To get a writable copy, use
`CREATE TABLE copy AS (SELECT * FROM remoteTable)`.

### Storage policy

The source's retention does not carry over: a storage policy lives in the
writer's own system tables, and `DROP LOCAL` deletes partitions only on the
writer. Without a storage policy, a remote table keeps all the data it
receives, so it can keep data longer than its source does.

Set a policy in the statement, or later with
[`ALTER TABLE SET STORAGE POLICY`](/docs/query/sql/alter-table-set-storage-policy/).
Each node converts and drops partitions locally, which keeps the transaction
numbers aligned with the source. Only `TO PARQUET` and `DROP LOCAL` are
accepted: `TO REMOTE` and `DROP REMOTE` are refused.

### In a replicated cluster

The primary replicates only the remote table's definition, through `default`,
never its data. Each node seeds from the source and follows it on its own, so
**every node of the cluster must configure the source location**. A node that
does not, or that cannot read the source, fails queries on the table with an
error that says why instead of returning an empty result. A remote table's data
never enters this cluster's own destinations, and a problem with a source does
not affect failover.

A backup holds only the remote table's definition, in `backup.object.store`.
After a full-node restore the table is created again and seeds from its source.
To keep a snapshot of its data, copy it into an ordinary table and back that
table up.

### Changes on the source side

| Source side                                            | Remote table                                                                                                           |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Schema change                                          | Applied                                                                                                                |
| Table renamed                                          | Not affected. It follows the table, not the name                                                                      |
| Table dropped, or left the source location             | Applies what the source holds, then is suspended. It keeps its data and stays queryable                                |
| Table rebased with `REBASE WAL`                        | Suspended                                                                                                              |
| Source now holds another database                      | Suspended                                                                                                              |
| Source temporarily unreachable                         | Keeps serving its data, and catches up when the source is back                                                         |
| Source cleaned up WAL the table had not reached yet    | Seeds again from the source's latest backup. Suspended instead when the table holds partitions older than that backup, which a new seed would lose |
| Source table starts using cold storage                 | Suspended                                                                                                              |
| Writer runs a newer version with a WAL event this one does not know | Suspended until this cluster is upgraded and restarted                                                   |

The reason for a suspension is in [`wal_tables()`](/docs/query/functions/meta/#wal_tables).
[`ALTER TABLE RESUME WAL`](/docs/query/sql/alter-table-resume-wal/) checks the
source again and continues when the table is still there in its original
directory and the source still holds the same database. Otherwise, drop the
remote table and create it again, after copying any data you want to keep with
`CREATE TABLE ... AS (SELECT ...)`.

A new seed replaces the table's data as a whole, so materialized views and live
views over the table are invalidated, as after `REBASE WAL`.

### Limits

- The source table must be an ordinary WAL table without cold storage.
- The source must be a named location of the writer. A writer's `default`
  cannot be a source, because its backups are elsewhere and its WAL cleanup
  depends on the writer's local checkpoints.
- New tables in a source do not appear locally on their own. Create each
  remote table explicitly.

### Permissions

`CREATE REMOTE TABLE` needs `CREATE TABLE` and the database-level
`REPLICATION` permission, because it decides where this cluster takes data
from.

## Examples

Follow the `sensor` table that an edge node writes to the location `edge1`,
and keep 90 days of it locally:

```questdb-sql
CREATE REMOTE TABLE edge1_sensor FROM edge1 TABLE 'sensor'
    STORAGE POLICY(TO PARQUET 7d, DROP LOCAL 90d);
```

Check where each remote table comes from:

```questdb-sql
SELECT table_name, remote_source, remote_table
FROM tables()
WHERE remote_source IS NOT NULL;
```

`SHOW CREATE TABLE` prints the statement that creates the table again, without
columns, followed by the table's storage policy:

```questdb-sql
SHOW CREATE TABLE edge1_sensor;
```

```text
CREATE REMOTE TABLE 'edge1_sensor' FROM edge1 TABLE 'sensor'
STORAGE POLICY(TO PARQUET 1 WEEK, DROP LOCAL 90 DAYS);
```

## See also

- [Replication destinations](/docs/high-availability/replication-destinations/#follow-a-table-another-database-writes)
- [`RESTORE TABLE`](/docs/query/sql/restore-table/): a one-time copy of a source table
- [Storage policy](/docs/concepts/storage-policy/)

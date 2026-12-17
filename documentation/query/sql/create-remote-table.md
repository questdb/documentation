---
title: CREATE REMOTE TABLE
sidebar_label: CREATE REMOTE TABLE
description:
  CREATE REMOTE TABLE SQL keyword reference documentation. Creates a read-only
  QuestDB Enterprise table that follows a table another QuestDB writes to an
  object store, and keeps its own history of it.
---

Creates a remote table: a local, read-only table that follows one table that
another QuestDB writes to an object store. Use it on a central cluster to
query the tables that edge nodes send to a shared bucket, without copying
them by hand. The remote table takes its schema from the source table, applies
the source's new transactions as they arrive, and keeps the data for as long
as this cluster decides, independent of how long the source keeps it.

:::note

Remote tables are available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
CREATE REMOTE TABLE [IF NOT EXISTS] tableName
    FROM source TABLE 'sourceTable'
    [STORAGE POLICY ( policyStage [, policyStage ...] )]
    [OWNED BY ownerName];
```

- `tableName` is the local name. It can differ from the source table's name.
- `source` is a named location declared in
  [`replication.locations`](/docs/configuration/database-replication/#replicationlocations)
  that another QuestDB writes, see
  [Follow a table another database writes](/docs/high-availability/replication-destinations/#follow-a-table-another-database-writes).
  Declaring it is all a self-contained named location needs; to follow another
  QuestDB's `default` store, also set
  [`replication.location.<name>.backup.object.store`](/docs/configuration/database-replication/#replicationlocationnamebackupobjectstore).
- `sourceTable` is the name of the table in the source, as a string. If the
  source holds two tables with that name, the statement fails and lists their
  directories: name the directory instead, such as `'sensor~12'`.
- `policyStage` is a [storage policy](/docs/concepts/storage-policy/) stage:
  `TO PARQUET`, `TO REMOTE`, `DROP LOCAL` or `DROP REMOTE`, each with a
  duration.
- [`OWNED BY`](/docs/query/sql/create-table/#owned-by) works as for
  `CREATE TABLE`. `STORAGE POLICY` and `OWNED BY` may come in either order.

A remote table cannot list columns: its columns, designated timestamp,
partitioning and deduplication keys come from the source table.

## Description

The statement reads the source table's definition, creates the table, and
returns. The primary then seeds the table in the background. When the source
still holds the table's WAL from its creation, the primary replays it from the
start. Otherwise it copies the source's latest backup of the table and
continues with the WAL after it. From then on, it applies the source's new
transactions as they arrive.

Until this first seed is complete, a query on the primary fails with an error
that says the table is being seeded, rather than returning partial or empty
results. On a replica, queries during the primary's first seed do not fail and
may return empty or partial results until the seed replicates. During a later
seed, queries keep running while the seed replaces the data.

The statement fails when:

- `source` is `default`, is not a declared location, or is listed in
  [`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto)
- `source` is a destination this primary uploads to:
  `replication location is a destination, it cannot also be a source`. A
  location is either a destination or a source on a node, never both
- the source holds this database's own data
- the source table does not exist, cannot be read, is a view or a
  materialized view, or is itself a remote table. Follow the table it follows
  instead
- the source no longer holds the table's WAL from its creation and has no
  backup of it to start from, or the backup holds cold storage partitions
- `IF NOT EXISTS` is given, and a table of that name exists that is not a
  remote table
- the node is a replica

### What the table follows

The primary applies the source's transactions to the remote table in order,
and merges consecutive inserts into fewer local transactions:

- **Replayed**: inserted rows, schema changes such as adding, dropping,
  renaming or retyping a column, index and symbol capacity changes,
  deduplication changes, `SQUASH PARTITIONS`, `TRUNCATE`, and `UPDATE`
  statements that read no other table, do not update `SYMBOL` columns, and do
  not call metadata or node-local functions.
- **Ignored**: renaming the source table, other partition operations such as
  `DROP PARTITION`, storage policies, TTL, cold storage moves, and
  `SET REPLICATION`. The remote table keeps its own name and partitions.
- **Suspends the table**: statements it cannot replay, see
  [Changes on the source side](#changes-on-the-source-side).

### Read-only

Only the primary's follow process writes to a remote table. `INSERT`,
`UPDATE`, `TRUNCATE`, `REBASE WAL` and writes over ILP, QWP and PostgreSQL
wire fail with `remote table is read-only, it follows its source`. Schema
changes and partition operations fail with
`cannot alter a remote table, it follows its source`.

Allowed are queries, `DROP TABLE`, `RENAME TABLE`, a storage policy of this
cluster's own, `RESUME WAL`, [`RESUME REMOTE`](/docs/query/sql/alter-table-resume-remote/),
and use as the base table of a materialized view. To get a writable copy, use
`CREATE TABLE copy AS (SELECT * FROM remoteTable)`.

### Storage policy

The source's retention does not carry over: a storage policy belongs to the
writer, and partitions the writer drops stay in the remote table. Without a
storage policy, a remote table keeps all the data it receives, so it can keep
data longer than its source does.

Set a policy in the statement, or later with
[`ALTER TABLE SET STORAGE POLICY`](/docs/query/sql/alter-table-set-storage-policy/).
Every stage is accepted, [cold storage](/docs/concepts/cold-storage/) included,
with the same rules as for any table partitioned like the source table.

### In a replicated cluster

Only the primary reads the source. It writes what it reads into the remote
table, an ordinary WAL table of this cluster, which replicates to the replicas
through `default`, whatever `replication.new.tables.replicate.to` says (on a
node without `replication.object.store`, the remote table stays local to that
node and does not replicate to named locations). A remote table takes no
`REPLICATE TO` clause, and its destinations cannot be changed. The source is
read once, whatever the number of replicas, and the replicas need neither the
source's address nor its credentials. Declare the source on the nodes that may
be promoted: a new primary continues following from the last source
transaction the old one applied. On a new primary that does not declare the
source, the table keeps its data and stays queryable, and
[`remote_tables()`](/docs/query/functions/meta/#remote_tables) shows it as
`UNCONFIGURED` until a [`reload_config()`](/docs/query/functions/meta/#reload_config)
adds the location.

A remote table is backed up with its data to `backup.object.store`, so a
full-node restore brings back everything the table held, also data its source
no longer has, and the table then continues following. `BACKUP TABLE` of a
remote table needs `backup.object.store`.

### Changes on the source side

| Source side                                            | Remote table                                                                                       | To continue                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Schema change                                          | Applied                                                                                            | Nothing to do                                                       |
| Table renamed                                          | Not affected. It follows the table, not the name. `remote_table` in `remote_tables()` and `SHOW CREATE TABLE` keep the name the table was created or last resumed with | Nothing to do                                                       |
| Source unreachable for a while, or its files cannot be read | Keeps serving its data, retries, and catches up once the source is back. `remote_tables()` shows it as `UNREACHABLE` | Restore access before the source cleans up WAL the table still needs |
| Source cleaned up WAL the table had not reached yet    | Seeds again from the source's latest backup. Suspended instead when the table holds older partitions than that backup, which a new seed would lose, or when the backup holds cold storage partitions. Without a backup, it retries, and `error_message` in `remote_tables()` says why | [`RESUME REMOTE ... FROM BACKUP`](/docs/query/sql/alter-table-resume-remote/) keeps the older partitions. Without a backup, take one on the source |
| Table dropped, or left the source location             | Applies what the source still holds, then is suspended. It keeps its data and stays queryable      | `RESUME REMOTE` to the table's successor with `AT`, `FROM LATEST` or `FROM BACKUP`, or drop the remote table |
| Table rebased with `REBASE WAL`                        | Suspended                                                                                          | `RESUME REMOTE` with `AT`, `FROM LATEST` or `FROM BACKUP`           |
| Source now holds another database                      | Suspended. Data from another database never mixes in                                               | `RESUME REMOTE` with `AT`, `FROM LATEST` or `FROM BACKUP`           |
| Source holds fewer transactions than the table has     | Suspended                                                                                          | Find out why the source went back, then `RESUME REMOTE` with `AT`, `FROM LATEST` or `FROM BACKUP` |
| A source WAL segment is malformed                      | Suspended: `a source WAL segment is malformed or corrupt`. Other tables are not affected            | Repair the source, then `RESUME WAL`. Or skip the segment with `RESUME REMOTE ... AT` a later time, or `FROM LATEST` |
| An `UPDATE` that reads another table or view (through `FROM`, a join, or a subquery), updates a `SYMBOL` column, or calls metadata, cursor, or node-local functions; `ATTACH PARTITION` | Suspended: `the source table executed a SQL statement that cannot be replayed on a remote table` | Skip the statement with `RESUME REMOTE ... AT` a later time, or `FROM LATEST` |
| `ALTER COLUMN ... TYPE SYMBOL`                         | Suspended, with the same reason                                                                    | Create the remote table again: `RESUME REMOTE` refuses a column whose type differs from the source's |
| Writer runs a newer version with a WAL event this one does not know | Suspended                                                                             | Upgrade this cluster                                                |

The reason for a suspension is in
[`remote_tables()`](/docs/query/functions/meta/#remote_tables) and
[`wal_tables()`](/docs/query/functions/meta/#wal_tables).
[`ALTER TABLE RESUME WAL`](/docs/query/sql/alter-table-resume-wal/) continues
from where the table stopped, when its source still holds the table in the
same directory and the same database. `RESUME WAL FROM TXN` is refused on a
remote table, because it would skip source transactions.
[`ALTER TABLE RESUME REMOTE`](/docs/query/sql/alter-table-resume-remote/)
binds the table to the source table again, keeping the data the remote table
already holds.

A new seed replaces the table's data, so materialized views and live views
over the table are invalidated, as after `REBASE WAL`.

### Limits

- To follow another QuestDB's `default` replication store instead of a
  self-contained named location, also configure
  [`replication.location.<name>.backup.object.store`](/docs/configuration/database-replication/#replicationlocationnamebackupobjectstore)
  (and mirrors `.1`–`.9`, if any) pointing to that cluster's
  `backup.object.store`. That marks the location as a read-only source so
  seeding, reseeding, `RESUME REMOTE`, and `RESTORE TABLE` can read the
  writer's backups. The writer must still run object-store backups: if it
  cleans up WAL using checkpoints only, there is no backup to seed from.
- A source table whose backups hold cold storage partitions cannot be seeded
  from them.
- New tables in a source do not appear locally on their own. Create each
  remote table explicitly. To query several of them together, combine them
  with `UNION ALL`.

### Permissions

`CREATE REMOTE TABLE` needs `CREATE TABLE` and the database-level
`REPLICATION` permission, because it decides where this cluster takes data
from.

## Examples

Follow the `sensor` table that an edge node writes to the location `edge1`,
move data older than a week to Parquet and older than 30 days to cold storage,
and keep 90 days locally:

```questdb-sql
CREATE REMOTE TABLE edge1_sensor FROM edge1 TABLE 'sensor'
    STORAGE POLICY(TO PARQUET 7d, TO REMOTE 30d, DROP LOCAL 90d);
```

Check how far each remote table lags behind its source:

```questdb-sql
SELECT table_name, source, state, source_lag_txn, error_message
FROM remote_tables();
```

`SHOW CREATE TABLE` prints the statement that creates the table again, without
columns, followed by the table's storage policy:

```questdb-sql
SHOW CREATE TABLE edge1_sensor;
```

```text
CREATE REMOTE TABLE 'edge1_sensor' FROM edge1 TABLE 'sensor'
STORAGE POLICY(TO PARQUET 1 WEEK, TO REMOTE 30 DAYS, DROP LOCAL 90 DAYS);
```

## See also

- [Replication destinations](/docs/high-availability/replication-destinations/#follow-a-table-another-database-writes)
- [`ALTER TABLE RESUME REMOTE`](/docs/query/sql/alter-table-resume-remote/)
- [`RESTORE TABLE`](/docs/query/sql/restore-table/): a one-time copy of a source table
- [Storage policy](/docs/concepts/storage-policy/)

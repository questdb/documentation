---
title: Replication destinations
sidebar_label: Replication destinations
description:
  Choose per table which object stores QuestDB Enterprise replicates to,
  archive tables to separate buckets without affecting failover, and follow a
  table that another QuestDB writes.
---

import { EnterpriseNote } from "@site/src/components/EnterpriseNote"

<EnterpriseNote>
  Replication destinations, remote tables and `RESTORE TABLE` are QuestDB
  Enterprise features.
</EnterpriseNote>

A replicated cluster uploads the WAL of every table to one object store, the
replication store, and its replicas follow the primary from there. Replication
destinations let each table choose where its data goes: to the replication
store for high availability, to additional object stores for archiving or for
another QuestDB to read, or nowhere. Use them to keep a long-term copy of a few
tables in a separate bucket without copying the whole database there, to keep
scratch tables out of replication, or to have edge nodes hand their tables to
a central cluster that queries them directly.

Without configuration changes, nothing changes: every WAL table replicates to
the store set in `replication.object.store`, as before.

## How it works

The replication store keeps its role. In SQL and configuration it is called
`default`, and it is the only store that high availability depends on:
replicas read only `default`, a promotion checks only `default`, and a write
counts as replicated once it is in `default`.

Every other object store is a **named location**, declared in
`replication.locations`. A table can replicate to named locations in addition
to `default`, or instead of it. The primary uploads to named locations in the
background, and they never take part in failover: a named location that is
slow, unreachable or misconfigured delays only its own uploads.

```mermaid
graph LR
    primary[Primary]
    default[(default)]
    archive[(archive)]
    replica1[Replica 1]
    replica2[Replica 2]

    primary -->|tables with default| default
    primary -.->|selected tables, in the background| archive
    default --> replica1
    default --> replica2
```

A named location keeps everything of its tables under one root: a manifest,
the WAL of each table, and the backups of those tables in `backup/`. Anyone
with that one address can restore any table in it, which makes a named
location suitable as an archive, and as a hand-off point to another QuestDB.
`default` keeps its existing layout, with its backups in
`backup.object.store`.

| Term            | Meaning                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `default`       | The replication store set by [`replication.object.store`](/docs/configuration/database-replication/#replicationobjectstore). The only store that provides high availability |
| Named location  | An object store declared in [`replication.locations`](/docs/configuration/database-replication/#replicationlocations). It keeps WAL and backups under one root |
| Destination     | A location a table replicates to                                                                                                              |
| Destination set | The destinations of one table. It is stored with the table, and may be empty                                                                  |
| Source          | A named location that another QuestDB writes, and this one only reads through [remote tables](#follow-a-table-another-database-writes)        |

## Configure named locations

Declare the names in `replication.locations`, and give each one a connection
string, including its root, in `replication.location.<name>.object.store`.
The connection string takes the same parameters as `replication.object.store`,
see [Configure object storage](/docs/high-availability/setup/#1-configure-object-storage).

```conf title="server.conf: a primary that archives some tables"
replication.role=primary
replication.object.store=s3::bucket=prod;root=repl/;
replication.locations=archive
replication.location.archive.object.store=s3::bucket=archive;root=prod/;
backup.enabled=true
backup.object.store=s3::bucket=prod-backup;root=/;
```

A name holds lowercase letters, digits and underscores, at most 63 characters,
and cannot be `default` or `none`. `default` and every named location must
point to different places. As environment variables, the keys are
`QDB_REPLICATION_LOCATIONS` and, for example,
`QDB_REPLICATION_LOCATION_ARCHIVE_OBJECT_STORE`.

Which nodes need the configuration:

- **Replicas** need only `replication.object.store`. They never read a named
  location, so they need neither its address nor its credentials.
- **Nodes that may be promoted** should declare the same named locations as
  the primary, at the same place: the same store type, bucket or container,
  root, region, endpoint and `account_name`. Credentials and other parameters
  may differ. A promoted node that lacks a location, or has it at another
  place, still becomes primary, but does not upload to that location until its
  configuration is fixed, see [Failover](#failover). Replicas do not check
  named locations before promotion, and `replication_locations()` on a replica
  does not flag missing or mismatched locations, so verify
  `replication.locations`, their addresses, and
  `replication.new.tables.replicate.to` on promotion candidates in advance.

The settings are reloadable with
[`reload_config()`](/docs/query/functions/meta/#reload_config). A reload can
add a location, remove one that no table uses, and fix the address of a
location that a promoted node reports as `CONFIG_MISMATCH`. A reload that would
remove or move a location that tables still replicate to or follow is refused
as a whole, and the node keeps its previous configuration.

A cluster that uses named locations needs object stores with conditional
writes, such as Amazon S3, Azure Blob Storage and Google Cloud Storage. The
primary checks `default` when it starts uploading to it, and each named
location the first time a table uses it. A primary whose `default` store
ignores conditional writes replicates to `default` only, and refuses named
locations. `fs::` locations suit a single node, an edge node, and testing.

## Choose where a table replicates

Name the destinations when you create a table or a materialized view:

```questdb-sql title="Destinations at creation"
-- default only, as before
CREATE TABLE quotes (ts TIMESTAMP, symbol SYMBOL, bid DOUBLE, ask DOUBLE)
    TIMESTAMP(ts) PARTITION BY DAY;

-- high availability, plus a copy in archive
CREATE TABLE trades (ts TIMESTAMP, symbol SYMBOL, price DOUBLE)
    TIMESTAMP(ts) PARTITION BY DAY
    REPLICATE TO (default, archive);

-- archive only, without high availability
CREATE TABLE audit_log (ts TIMESTAMP, principal SYMBOL, action VARCHAR)
    TIMESTAMP(ts) PARTITION BY MONTH
    REPLICATE TO (archive) WITHOUT HA;

-- stays on the primary
CREATE TABLE scratch (ts TIMESTAMP, value DOUBLE)
    TIMESTAMP(ts) PARTITION BY DAY
    REPLICATE TO NONE;
```

On a node with `replication.object.store`, a set that names locations but
leaves out `default` must end in `WITHOUT HA`. Such a table has no high
availability: replicas do not follow it, and it becomes read-only when another
node is promoted, see
[Tables without high availability](#tables-without-high-availability).
Requiring `WITHOUT HA` makes that a deliberate choice rather than the result of
a forgotten `default`. On a node without `replication.object.store`, such as
an edge node, `WITHOUT HA` is optional.

A table created without `REPLICATE TO` takes the destinations in
[`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto),
which defaults to `default`. This includes the tables that QWP and ILP create
on first write, and tables converted to WAL with
[`SET TYPE WAL`](/docs/query/sql/alter-table-set-type/). The property applies
when a table is created: changing it later does not move existing tables.

What has a destination set:

- WAL tables and materialized views. Each materialized view has its own set,
  independent of its base table's. A view in `default` over a base table
  without `default` cannot refresh after a failover, because the base table is
  then frozen or missing. QuestDB logs an advisory when a view replicates while
  its base table replicates nowhere, but checks no other combination.
- Not non-WAL tables, which never replicate. `REPLICATE TO` on one is an
  error.
- WAL system tables, views and live views always replicate to `default`, and
  their destinations cannot be changed. The rows of `sys.view_audit` never
  replicate.

The [`replicate_to`](/docs/query/functions/meta/#replication-destinations)
column of `tables()` shows each table's set, and
[`SHOW CREATE TABLE`](/docs/query/sql/show/#replication-clause) prints it as a
`REPLICATE TO` clause.

## Change a table's destinations

[`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/)
gives a table a new, complete destination set:

```questdb-sql title="Add an archive copy"
ALTER TABLE trades SET REPLICATION TO (default, archive);
```

The change commits as a transaction of the table, so every node applies it at
the same point in the table's history. Writes continue while the table joins
and leaves destinations in the background.

**Joining.** A destination needs a starting point before it can take WAL,
otherwise a reader would find only the tail of the table. The primary backs
the table up into the destination, to its `backup/` folder or to
`backup.object.store` for `default`, and then uploads the WAL that follows that
backup. Joining therefore uploads one full copy of the table. A table that
leaves a destination and joins it again starts over in a new directory there.

Joining needs `backup.enabled=true` on the primary, and for `default` also
`backup.object.store`. Without them the statement still commits, but the
starting point cannot be written: the primary retries, and
`questdb_replication_seeding_failed_tables` counts the table.

**Leaving.** What happens depends on the destination the table leaves:

| Change                                     | What happens                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `(default, archive)` to `(default)`        | `archive` receives the transactions up to the change, then stops                                              |
| `(default)` to `(archive) WITHOUT HA`      | `default` keeps receiving until `archive` has its starting point and has caught up, so `archive` has no gap. Then `default` stops, and replicas keep the table as a [frozen table](#tables-without-high-availability) |
| `(default)` to `NONE`                      | `default` receives the transactions up to the change, then stops. Replicas keep a frozen table                |

The WAL cleaner later removes what the table left in the destination, after a
retention period during which [`RESTORE TABLE`](/docs/query/sql/restore-table/)
can still bring it back, see [WAL cleanup](#wal-cleanup).

When a table joins a named location that the primary is not uploading to yet,
such as one no table used before, the primary first checks that the location
can be reached, supports conditional writes, and holds no other database's
data. If it does not, the statement fails and the table keeps its set.

## Named destinations follow default

For a table that replicates to both `default` and a named location, the named
location never gets ahead of `default`: the primary uploads a transaction to
it only after `default` holds it. Whatever a named location holds is
therefore also in `default`, and an old primary cut off from `default` cannot
write anything to the named location that the new primary does not have.

When a named location cannot be reached, its uploads pause and retry, and the
primary keeps its local WAL for it. Writes, `default` and failover are not
affected. To keep a long outage from filling the primary's disk, the primary
caps the local WAL it keeps for one named location on behalf of the tables
that also replicate to `default`, at
[`replication.destination.max.local.wal.bytes`](/docs/configuration/database-replication/#replicationdestinationmaxlocalwalbytes),
10 GiB by default:

1. Past the cap, the primary stops keeping those tables' local WAL for the
   location, because `default` already holds it. A location that went down
   while the primary was uploading to it turns `LAGGING_RELEASED`. One the
   primary never started uploading to stays `UNREACHABLE`.
2. Once the location can be reached again, it turns `CATCHING_UP`. The primary
   copies each table's missing WAL from `default` into it. If `default` has
   already cleaned that WAL up, the table joins the location again with a new
   starting point.
3. When every table has caught up, the location is `ACTIVE` again.

Tables without `default`, created `WITHOUT HA` or on an edge node, have no
other copy to fall back on. The cap does not count them: the primary keeps
their local WAL for as long as the location stays unreachable, and the
location stays `ACTIVE` meanwhile. Watch the disk, the location's
`pending_wal_bytes` in
[`replication_locations()`](/docs/query/functions/meta/#replication_locations),
and `questdb_replication_up_failing_tables`, see [Monitoring](#monitoring).

If another writer takes over a named location, the primary stops uploading to
that location only, reports it as `FENCED`, logs a critical error, and keeps
serving. The location stays `FENCED` until this node restarts or changes role,
and the tables without `default` keep their local WAL meanwhile. Stop the
other writer, then restart the node or switch roles. Losing `default` still
stops the primary, as before.

## Failover

High availability works as before, with `default` as its only store:

- **Replicas** follow `default` only. A table that does not replicate to
  `default` is not on the replicas.
- **Promotion** with [`SWITCH ROLE TO PRIMARY`](/docs/query/sql/switch-role/)
  checks and takes over `default` only, so an unreachable named location never
  delays it. After the promotion, the new primary takes over each named
  location in the background and fills any gap from `default`. A named
  location that the promoted node does not declare, or declares at another
  place, shows `CONFIG_MISMATCH` in `replication_locations()` and receives
  nothing until a `reload_config()` fixes its address. Meanwhile the primary
  keeps no local WAL for it, for the tables that also replicate to `default`,
  and a statement that would add a table to it fails.
- **Demotion** with `SWITCH ROLE TO REPLICA` uploads what tables owe
  `default`, and does not wait for named locations. It also waits for every
  `SET REPLICATION` the tables have committed but not applied yet. A demotion
  left waiting only on suspended tables is refused at once, and names the
  remedies: `RESUME WAL`, `replication.disabled.tables`, or dropping the
  tables.
- **Durable ACK.** The
  [`replicated`](/docs/connect/clients/connect-string/#durable-ack) tier is
  reached once a transaction is in `default` (or, on a primary without
  `replication.object.store`, in a named destination). On a cluster with
  `default`, a QWP connection granted that tier cannot write to a table
  without `default`, and the client halts. The server refuses rows with
  `cannot acknowledge a write as replicated to a table that does not replicate
  to default` for a `WITHOUT HA` table, or `cannot acknowledge a write as
  replicated to a table that replicates nowhere` for a `REPLICATE TO NONE`
  table.
- **Cold storage** uploads a partition once `default` holds it, and does not
  wait for named locations.

[`replication.disabled.tables`](/docs/configuration/database-replication/#replicationdisabledtables)
keeps its meaning: listed tables are not uploaded or downloaded on that node,
and promotion and demotion do not wait for them.

## Tables without high availability

A table created with `REPLICATE TO NONE` or `REPLICATE TO (...) WITHOUT HA`,
or moved there with `SET REPLICATION`, has no high availability. Its data
lives on the primary, and for `WITHOUT HA` also in its named locations.

- **On the primary** the table stays writable, also across restarts of the
  same node.
- **On replicas** a table that never replicated to `default` does not exist. A
  table that leaves `default` is kept as a **frozen table**: a read-only
  snapshot of the table as it was when it left. It does not follow later
  writes, schema changes, renames or drops.
- **After a failover, or after the primary is demoted and promoted again**,
  such tables are frozen on the new primary as well, including the old
  primary's own tables. This keeps two nodes from writing different histories
  of one table. Writes, schema changes, storage policy changes,
  `SET REPLICATION` and `REFRESH MATERIALIZED VIEW` fail with
  `table is frozen read-only after leaving replication; drop it or copy via CREATE TABLE ... AS (SELECT ...)`.

A frozen table can be queried and dropped, and on a primary also renamed.
Dropping or renaming it changes only that node's copy. Its storage policy no
longer runs, and a frozen materialized view no longer refreshes. To write to
its data again, copy it into a new table:

```questdb-sql title="Make a writable copy of a frozen table"
CREATE TABLE scratch_copy AS (SELECT * FROM scratch);
```

:::warning

A frozen table does not hold on to partitions that exist only in
[cold storage](/docs/concepts/cold-storage/). When the primary later drops the
table, or drops or rewrites such a partition, the partition is deleted from cold
storage, and queries that read it on the frozen table fail. If you need the
snapshot, take a full backup before the table leaves `default`, and keep it.

:::

A table can return to `default` with `SET REPLICATION` only while its original
primary still holds the primary role. Replicas then replace their frozen copy
with the table's new starting point and follow it again.

When the primary creates a replicated table with the name of a frozen table on
a replica, the replicated table wins: the replica renames its frozen table to
`<name>_frozen_<txn>`, and the `questdb_replication_renamed_frozen_tables`
metric counts it until you drop or rename it.

After a failover, the new primary uploads nothing for the old primary's
`WITHOUT HA` tables. In their named locations, the directory of a table that
the new primary holds as a frozen table stays as it is. The directory of a
table it does not have is marked as left by the WAL cleaner, and kept for the
[retention period](#wal-cleanup). Either way, `RESTORE TABLE` can still copy
the table from there.

## Backups

Each table is backed up to every location in its destination set: to
`backup.object.store` for `default`, and to the `backup/` folder of a named
location. Tables that do not replicate, system tables, and remote tables with
their data are backed up to `backup.object.store`.

| Table          | Destination set          | `backup.object.store` | `backup/` of archive |
| -------------- | ------------------------ | --------------------- | -------------------- |
| `trades`       | `default, archive`       | data                  | data                 |
| `audit_log`    | `archive` `WITHOUT HA`   |                       | data                 |
| `quotes`       | `default`                | data                  |                      |
| `scratch`      | empty                    | data                  |                      |
| `edge1_sensor` | remote table             | data                  |                      |

`BACKUP DATABASE` takes one checkpoint and writes each table to its locations.
Each location is incremental on its own, and a failure in one does not affect
the others. [`BACKUP TABLE`](/docs/query/sql/backup/#backup-table) backs up only
the tables it names, which gives them a newer restore point.
[`backups()`](/docs/query/sql/backup/#monitoring-backups) has one row per
backup and location.

A node without `backup.object.store`, such as an edge node, keeps its backups
in its named locations. The tables that belong in `backup.object.store` are
skipped, and `backups()` lists them in a `backup skipped` row. Each table's
storage policy is recorded in its backup, so a full-node restore of such a
node brings the policies back.

Retention is counted per location and per table: each table keeps at least
its latest [`backup.cleanup.keep.latest.n`](/docs/operations/backup/#backup-retention)
backups in each location. The latest database backup, and the latest one
taken by the primary, are always kept, so a full-node restore always has a
starting point.

## WAL cleanup

The primary runs one [WAL cleaner](/docs/high-availability/wal-cleanup/) per
destination, with the `replication.primary.cleaner.*` settings applied to
each. The cleaner of `default` uses the backups in `backup.object.store` and
the checkpoint history, as before. The cleaner of a named location uses only
the backups in its own `backup/`, so the location stays self-contained. Both
compute a cleanup boundary per table.

:::warning

A destination without backups is never cleaned up, and its WAL grows forever.
Schedule backups on every node that writes a named location.

:::

The cleaner keeps the WAL that each backup instance, normally one per node,
needs to restore from its latest backups. A node that stopped taking backups,
for example a replica that was scaled down, would hold that WAL forever:

- After [`replication.primary.cleaner.backup.instance.stale.ttl`](/docs/configuration/database-replication/#replicationprimarycleanerbackupinstancestalettl),
  14 days by default, the cleaner ignores that instance for a table, as long
  as another instance has a full window of newer backups of the table. Its
  backups stay where they are.
- [`BACKUP FORGET INSTANCE`](/docs/query/sql/backup/#backup-forget-instance)
  ignores the instance at once, and lets backup cleanup delete its backups.

The `cleaner_blocking_instance` column of `replication_locations()` names an
instance that has taken no backup for half that TTL and still holds the
cleanup back.

After a table is dropped or leaves a destination, its WAL there is kept until
every backup instance of that destination has taken
[`replication.primary.cleaner.backup.window.count`](/docs/configuration/database-replication/#replicationprimarycleanerbackupwindowcount)
backups after the drop or leave plus the
[cooloff](/docs/configuration/database-replication/#replicationprimarycleanerdroppedtablecooloff),
and a newer full database backup has been taken past that threshold. A dropped
table also waits until every other directory of the table in that destination
and every other destination holding the table have recorded the drop.

The backups of such a table do not wait for that: each instance deletes them
once it has taken
[`backup.cleanup.keep.latest.n`](/docs/operations/backup/#backup-retention)
newer full backups. `RESTORE TABLE` can bring the table back while one of its
backups is kept.

## Restore

- [`RESTORE TABLE`](/docs/query/sql/restore-table/) restores one table, online,
  from any destination into a new table, at its latest position, a
  transaction or a point in time. This also brings back a table dropped by
  mistake. Views, materialized views and remote tables are not restored:
  create them again.
- A [full-node restore](/docs/operations/backup/#restoring-with-replication-destinations)
  reads the backups of every location that holds this database's data.
- A [point-in-time recovery](/docs/operations/point-in-time-recovery/#named-replication-destinations)
  replays `default` and every named destination of the original database.

## Follow a table another database writes

A [remote table](/docs/query/sql/create-remote-table/) is a local, read-only
table that follows one table of another QuestDB. A typical use: edge nodes
each write their tables to a bucket, and a central cluster follows them,
keeps a longer history than the edges do, and queries them together.

The edge node has no replicas and no `default`. It declares the central bucket
as a named location and sends its tables there:

```conf title="Edge node"
replication.role=primary
replication.locations=central
replication.location.central.object.store=s3::bucket=central;root=edges/edge1/;
replication.new.tables.replicate.to=central
backup.enabled=true
```

Its tables go to `central` from their first transaction, and its scheduled
backups go to `central`'s `backup/`, where the central cluster can seed from
them. Setting `replication.new.tables.replicate.to` is important here: without
it, the setting stays at `default`, and tables created without `REPLICATE TO`
replicate nowhere on a node without `replication.object.store`. Without
`backup.object.store`, the edge's system tables, such as its users and
permissions, are in no backup.

The central cluster declares the same place as a location, on its primary and
on the nodes that may be promoted, and follows the edge's table:

```conf title="Central cluster"
replication.locations=edge1
replication.location.edge1.object.store=s3::bucket=central;root=edges/edge1/;
```

```questdb-sql title="Central cluster"
CREATE REMOTE TABLE edge1_sensor FROM edge1 TABLE 'sensor'
    STORAGE POLICY(TO PARQUET 7d, TO REMOTE 30d, DROP LOCAL 90d);
```

Only the central primary reads `edge1`. It writes what it reads into
`edge1_sensor`, an ordinary WAL table of the central cluster, which replicates
to the central replicas through `default` and is backed up with its data. The
central cluster therefore keeps the edge's data under its own storage policy,
even when the edge keeps only 7 days, and its replicas need no access to the
edge's bucket. One place is a destination
for the writer and a source for the reader, never both on one node.

To follow another QuestDB cluster's `default` replication store directly —
without duplicating WAL into a separate named location on the writer — pair
the source location with the upstream cluster's backup store in
[`replication.location.<name>.backup.object.store`](/docs/configuration/database-replication/#replicationlocationnamebackupobjectstore)
(and mirrors `.1`–`.9` if used). That marks the location as a read-only source
for remote tables and `RESTORE TABLE`:

```conf title="Follow another cluster's default store (read-only source)"
replication.locations=upstream
replication.location.upstream.object.store=s3::bucket=upstream-repl;root=/;
replication.location.upstream.backup.object.store=s3::bucket=upstream-backup;root=/;
```

## Monitoring

[`replication_locations()`](/docs/query/functions/meta/#replication_locations)
shows each location with its role, its status, and the local WAL the primary
keeps for it:

| Status             | Meaning                                                                                                 | Action                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `ACTIVE`           | The primary uploads to the location. Uploads may still be failing and retrying, see below              | None, unless the metrics below say otherwise                               |
| `UNREACHABLE`      | The primary could not start uploading to the location, at start, promotion or reload. It retries. Past the local WAL cap, it keeps no local WAL for the location's tables that also replicate to `default` | Restore access. Watch `pending_wal_bytes`                                 |
| `LAGGING_RELEASED` | The local WAL cap was reached. The location lags until it can be reached again                          | Restore access. The location then catches up from `default`               |
| `CATCHING_UP`      | The location is filling its gap from `default`                                                          | None                                                                       |
| `FENCED`           | Another writer took the location over. Uploads to it stopped                                            | Stop the other writer, for example a second cluster configured with the same place, then restart this node or switch roles |
| `CONFIG_MISMATCH`  | The cluster uses the location, but this node does not declare it, or declares it at another place      | Fix the address in `server.conf` and run `reload_config()`                |

A location whose uploads start failing while the primary runs stays `ACTIVE`
until the local WAL cap trips, and for tables without `default` it stays
`ACTIVE` for the whole outage. Alert on
`questdb_replication_up_failing_tables`, which carries a `destination` label,
and on a growing `pending_wal_bytes`, as well as on a status other than
`ACTIVE`.

[`remote_tables()`](/docs/query/functions/meta/#remote_tables) shows each
remote table's state, how far it lags behind its source, and why it is
suspended. The `replicate_to`, `replication_state`, `remote_source` and
`remote_table` columns of [`tables()`](/docs/query/functions/meta/#replication-destinations)
describe each table. Alert on these metrics when they stay above zero, see
[Replication metrics](/docs/operations/logging-metrics/#replication-metrics):

| Metric                                                 | What it means                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `questdb_replication_up_failing_tables`                | Tables whose uploads to the destination keep failing. The destination cannot be reached           |
| `questdb_replication_seeding_failed_tables`            | Failed `(table, destination)` seed requests that cannot write a starting point in a joined destination |
| `questdb_replication_leaving_directories`              | Destinations still receiving a table that left them, because its new destinations have not caught up. While it stays above zero, the table is uploaded twice |
| `questdb_replication_unreadable_destinations_tables`   | Tables whose destination set cannot be read. They accept no writes and upload nothing             |
| `questdb_replication_renamed_frozen_tables`            | Frozen tables renamed to `<name>_frozen_<txn>` to free their name                                 |
| `questdb_replication_tables_waiting_for_table_id`      | Tables a replica cannot register because a local table has their table id. The replica cannot be promoted meanwhile |
| `questdb_replication_seeding_remote_tables`            | Remote tables whose seed is pending or retrying                                                   |
| `questdb_replication_suspended_remote_tables`          | Remote tables that stopped following their source                                                 |
| `questdb_replication_remote_tables_lag_txn_max`        | The most source transactions any remote table has not taken yet                                   |
| `questdb_replication_unreachable_remote_sources`       | Sources that cannot be read. Their remote tables are not updated                                  |
| `questdb_replication_cleaner_participating_instances`  | Backup instances that take part in a destination's WAL cleanup. `0` while no instance has taken `replication.primary.cleaner.backup.window.count` backups there, and its WAL is not cleaned meanwhile |

## Permissions

| Operation                                                                                   | Permission                                                     |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `REPLICATE TO` with a set other than the one in `replication.new.tables.replicate.to`, including `NONE` | `REPLICATION`                                       |
| `SET REPLICATION`                                                                           | `REPLICATION` (plus visibility of the table or view: any permission on it, `SYSTEM ADMIN`, or `DATABASE ADMIN`) |
| `CREATE REMOTE TABLE`                                                                       | `CREATE TABLE` and `REPLICATION`                               |
| `ALTER TABLE RESUME REMOTE`                                                                 | `RESUME WAL` on the table, and `REPLICATION`                   |
| `RESTORE TABLE`                                                                             | `RESTORE TABLE` and `CREATE TABLE`, plus `REPLICATION` when the restored table's set differs from the one in `replication.new.tables.replicate.to` |
| `BACKUP TABLE`                                                                              | `BACKUP TABLE` on each table                                   |
| `BACKUP FORGET INSTANCE`                                                                    | `DATABASE ADMIN`                                               |
| `replication_locations()`                                                                   | `REPLICATION` or `SYSTEM ADMIN`                                |

`REPLICATION` decides where data goes and where it comes from, so it is a data
egress control. `REPLICATION` and `RESTORE TABLE` are database permissions
that the table-level `ALL` a table's creator receives does not include. An
upgrade grants them to no one: grant them explicitly to anyone who is not the
built-in admin or a `DATABASE ADMIN`. A `REPLICATE TO` clause that names
exactly the set in `replication.new.tables.replicate.to` needs no
`REPLICATION`, so a user without it can still run what `SHOW CREATE TABLE`
prints for a table with that set.

## Upgrade and downgrade

An upgraded cluster whose configuration is unchanged behaves as before, writes
nothing new to the replication store, and can run side by side with older
versions during a rolling upgrade.

- **Upgrade every node before you use the new features**: named locations,
  `replication.new.tables.replicate.to` set to anything but `default`,
  `REPLICATE TO` with any set but `(default)`, `SET REPLICATION`,
  `CREATE REMOTE TABLE` and `RESTORE TABLE`. The first use marks `default` so
  that older versions refuse it: an older replica stops following with an
  error saying the versions are not compatible, and resumes once it is
  upgraded.
- **Do not run `BACKUP TABLE` while older nodes remain.** An older primary's
  WAL cleaner takes it for a database backup.
- **`SHOW CREATE TABLE` prints `REPLICATE TO (default)`** for a table that
  replicates to `default` on a node with replication configured. Older
  versions cannot run that output.
- **Node-local tables get new table ids once the node uses destinations**: on
  the first start with named locations, with
  `replication.new.tables.replicate.to` set to anything but `default`, or with
  a table that has a destination set or is remote. The node's own non-WAL
  tables, which never replicate, such as `sys.metrics`,
  `sys.text_import_log`, `_query_trace` and the telemetry tables, move to ids
  of their own. Those tables' `pg_class.oid` changes once, and they can no
  longer be converted to WAL. Regular user non-WAL tables keep cluster ids and
  can still be converted to WAL. On a node that uses `default` only, all
  tables keep their ids.
- **Every node creates a `.node_id` file** in its database directory on the
  first start after upgrading.

A cluster that never used the new features downgrades in place. If it ran
`BACKUP TABLE`, first take
[`replication.primary.cleaner.backup.window.count`](/docs/configuration/database-replication/#replicationprimarycleanerbackupwindowcount)
database backups on each node that ran it, so the older WAL cleaner finds
enough of them.

A cluster that used the new features cannot be downgraded in place. Downgrade
it by restoring a downgrade backup into a cluster that runs the older version:

1. Configure `backup.object.store` on the primary if it has none.
2. Stop writes, then run `BACKUP DATABASE TO default` on the primary. It waits
   until every table has applied its committed transactions, and writes every
   table with its data to `backup.object.store`, including tables without
   `default` and remote tables. It fails if writes continue meanwhile, and
   lists the tables it cannot include. It also fails while a table reads cold
   storage data that another table holds, as a table that `RESTORE TABLE` made
   from a table in cold storage does: copy such a table with
   `CREATE TABLE AS (SELECT ...)` and drop it. Fix the cause and run it again.
3. With the older version, restore that backup into an empty directory and
   check the data. In `_backup_restore`, select it with
   `backup.restore.timestamp` and the primary's `backup.instance.name`.
4. Run a full-node restore of the same backup with the older version on a new
   node, configured with an empty replication store. Add replicas, then move
   writes to the new cluster.

After the restore, former remote tables are ordinary writable tables, and
named locations are no longer used.

## Limitations

- A cluster has one primary, which writes every destination.
- Only `default` provides high availability. A table that needs it and also a
  copy in a named location is uploaded to both, which doubles its upload
  traffic and storage.
- After a long outage of a named location, a table whose WAL `default` has
  already cleaned up joins the location again with a new starting point, a
  full copy of the table.
- Tables restored separately with `RESTORE TABLE` are not at one consistent
  moment.
- A node without `replication.object.store` has no replicas and no high
  availability. It cannot be demoted with `SWITCH ROLE TO REPLICA`, and cannot
  run point-in-time recovery. It can restore tables with `RESTORE TABLE` and
  run a full-node restore.
- For tables in [cold storage](/docs/concepts/cold-storage/), a destination is
  not self-contained: restoring from its backups also needs the cold storage
  root. A replica does not restore a starting point that holds Delta
  partitions: the table stays where it is, logs why, and retries.
- A node's database directory holds a node id that tells a restart of the
  same node from a failover. A copy of the volume made at the disk level keeps
  that id: never start it next to the original node. Restore from a backup
  instead, which does not carry the id.

## See also

- [`CREATE TABLE`](/docs/query/sql/create-table/#replicate-to) and
  [`CREATE MATERIALIZED VIEW`](/docs/query/sql/create-mat-view/): the
  `REPLICATE TO` clause
- [`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/)
  and
  [`ALTER MATERIALIZED VIEW SET REPLICATION`](/docs/query/sql/alter-mat-view-set-replication/)
- [`CREATE REMOTE TABLE`](/docs/query/sql/create-remote-table/) and
  [`ALTER TABLE RESUME REMOTE`](/docs/query/sql/alter-table-resume-remote/)
- [`RESTORE TABLE`](/docs/query/sql/restore-table/)
- [`BACKUP`](/docs/query/sql/backup/)
- [Replication configuration](/docs/configuration/database-replication/)

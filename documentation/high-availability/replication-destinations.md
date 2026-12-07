---
title: Replication destinations
sidebar_label: Replication destinations
description:
  Choose per table which object stores QuestDB Enterprise replicates to,
  write to several object stores from one cluster, and follow a table that
  another QuestDB writes.
---

import { EnterpriseNote } from "@site/src/components/EnterpriseNote"

<EnterpriseNote>
  Replication destinations, remote tables and `RESTORE TABLE` are QuestDB
  Enterprise features.
</EnterpriseNote>

Each table chooses which object stores it replicates to: none, one, or several.
A cluster can write to several object stores at once, each with its own WAL,
backups and cleanup, and one QuestDB can keep a read-only copy of a table that
another QuestDB writes. Use this to archive a few tables in a separate bucket
without copying the whole database there, to keep scratch tables out of
replication, or to have edge nodes hand one table each to a central cluster
that queries them directly.

Without configuration changes, replication works as before: every WAL table
replicates to the object store set in `replication.object.store`.

## Locations and destinations

| Term                | Meaning                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Location            | `default` or a named location configured on this node                                                                                                                                                  |
| `default`           | The replication store set by [`replication.object.store`](/docs/configuration/database-replication/#replicationobjectstore). Its backups stay in `backup.object.store`, as before                      |
| Named location      | Another object store, declared in [`replication.locations`](/docs/configuration/database-replication/#replicationlocations). It keeps WAL and backups under one root, so it is self-contained          |
| Destination         | A location a table replicates to                                                                                                                                                                       |
| Destination set     | The destinations of one table. It is stored with the table, replicates with it, and may be empty                                                                                                       |
| Source              | A location that another QuestDB writes and this one only reads, through a [remote table](#follow-a-table-another-database-writes)                                                                     |

A named location holds a manifest, the WAL of each table in it, and the
backups of those tables under `backup/`. Because everything sits under one
root, a reader that knows only that address can restore any table in it,
except data held in [cold storage](/docs/concepts/cold-storage/). This is why
a table that another cluster reads must be written to a named location rather
than to `default`.

Each destination is independent: it has its own write token, its own WAL
cleanup and its own backups, so a problem in one does not stop uploads to the
others.

## Configure named locations

Declare the names in `replication.locations`, and give each one a connection
string, including its root, in `replication.location.<name>.object.store`. The
connection string takes the same parameters as `replication.object.store`, see
[Configure object storage](/docs/high-availability/setup/#1-configure-object-storage).

```conf title="server.conf: a cluster that archives some tables"
replication.role=primary
replication.object.store=s3::bucket=prod;root=repl/
replication.locations=archive
replication.location.archive.object.store=s3::bucket=archive;root=prod/
backup.enabled=true
backup.object.store=s3::bucket=prod-backup;root=/
```

Replicas use the same configuration with `replication.role=replica`.

The node refuses to start when:

- a name contains anything but lowercase letters, digits and underscores, is
  longer than 63 characters, or is `default` or `none`
- a declared name has no connection string, or a connection string belongs to
  no declared name
- `default` and the named locations do not all point to different places. Two
  destinations in one place would overwrite each other's manifest

As environment variables, the keys follow the usual convention, for example
`QDB_REPLICATION_LOCATIONS` and
`QDB_REPLICATION_LOCATION_ARCHIVE_OBJECT_STORE`.

Every node of a cluster must configure the same locations, at the same place:
the same store type, bucket or container, root, region, endpoint and
`account_name`. Only the credentials may differ. A replica whose configuration
does not match what the primary uses keeps following, but cannot be promoted.

To add a destination, configure it on every node first, then point tables at
it. To remove one, move every table out of it with
[`SET REPLICATION`](/docs/query/sql/alter-table-set-replication/), and remove
it from the configuration only after the WAL cleaner has reclaimed what those
tables left there, see [WAL cleanup](#wal-cleanup). Until then the cluster
still uses the location, and a replica that does not configure it cannot be
promoted.

## Choose where a table replicates

Name the destinations when you create a table or a materialized view:

```questdb-sql title="Choose destinations at creation"
CREATE TABLE quotes (ts TIMESTAMP, symbol SYMBOL, bid DOUBLE, ask DOUBLE)
    TIMESTAMP(ts) PARTITION BY DAY;                -- goes to default

CREATE TABLE trades (ts TIMESTAMP, symbol SYMBOL, price DOUBLE)
    TIMESTAMP(ts) PARTITION BY DAY
    REPLICATE TO (default, archive);

CREATE TABLE audit_log (ts TIMESTAMP, principal SYMBOL, action VARCHAR)
    TIMESTAMP(ts) PARTITION BY MONTH
    REPLICATE TO (archive);

CREATE TABLE scratch (ts TIMESTAMP, value DOUBLE)
    TIMESTAMP(ts) PARTITION BY DAY
    REPLICATE TO NONE;                             -- does not replicate
```

A table created without `REPLICATE TO` takes the destinations in
[`replication.new.tables.replicate.to`](/docs/configuration/database-replication/#replicationnewtablesreplicateto),
which defaults to `default`. This includes the tables that QWP and ILP create
automatically, which have nowhere to say `REPLICATE TO`. The destination set is
fixed when the table is created: changing the property affects only tables
created afterwards.

What can replicate:

- Only WAL tables and materialized views have a destination set.
  `REPLICATE TO` on a non-WAL table is an error. A table converted to WAL with
  [`SET TYPE WAL`](/docs/query/sql/alter-table-set-type/) takes its set from
  `replication.new.tables.replicate.to`, as a new table does.
- A materialized view has its own set, independent of its base table's. A view
  that replicates over a base table that does not cannot refresh after a
  failover, and QuestDB logs an advisory when you create such a combination.
- System tables, views and live views always replicate to `default`, and their
  destinations cannot be changed. The rows of `sys.view_audit` never replicate.
- On a node without `replication.object.store`, `default` in a set has no
  effect. Tables replicate only to the named locations their set lists.

The [`replicate_to`](/docs/query/functions/meta/#replication-destinations)
column of `tables()` shows each table's set, and
[`SHOW CREATE TABLE`](/docs/query/sql/show/#show-create-table) prints it as a
`REPLICATE TO` clause.

## Change a table's destinations

[`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/)
gives a table its new, complete destination set:

```questdb-sql title="Move trades from default to archive"
ALTER TABLE trades SET REPLICATION TO (archive);
```

The change commits as a transaction of the table, so every node applies it at
the same point in the table's history. Data keeps arriving during the change,
and readers follow the table without a gap:

- **Joining.** A destination the table joins first receives a starting point:
  the primary takes a backup of the table and writes it to the destination's
  `backup/`, or to `backup.object.store` for `default`. Then it uploads the
  WAL after that backup. This uploads a full copy of the table's data.
- **Leaving.** A destination the table leaves keeps receiving until every
  destination in the new set has its starting point and has caught up. Then it
  stops, and the WAL cleaner later reclaims the table's WAL and backups there.

The table keeps uploading to its existing destinations during both, so
replicas switch to the new destinations without interruption. A table that
leaves a destination and joins it again is seeded again, into a new directory.

The first time any table uses a destination, the primary takes over that
destination's write token. If it cannot, because the location is unreachable
or holds another database's data, the statement fails and the table keeps its
set.

Joining and leaving run in the background. Their progress is in the server log
and in the `questdb_replication_seeding_failed_tables` and
`questdb_replication_leaving_directories` metrics, see
[Monitoring](#monitoring).

## Tables that stop replicating

A table with an empty destination set, created with `REPLICATE TO NONE` or
changed with `SET REPLICATION TO NONE`, does not replicate. It has no high
availability.

On the primary, the table stays writable. On replicas, a table that used to
replicate becomes a **frozen table**: it keeps the data it had when it left
its last destination, read-only and no longer updated. A frozen table still
follows the primary's renames and drops, but not its schema changes. In
`tables()` on a replica, a frozen table has a `NULL` `replicate_to`. A table
that never replicated does not exist on replicas at all.

- To free space on one replica, drop its frozen copy with `DROP TABLE`, or
  `DROP MATERIALIZED VIEW` for a frozen materialized view. This drops only that
  node's copy and needs the same permission as on a primary.
- When a frozen table's node is promoted, the table becomes writable again and
  continues from its own copy. Whatever the old primary wrote after the table
  left its destinations is not on the new primary, including transactions that
  were acknowledged as replicated before it left.
- A demoted primary keeps its tables that never replicated as frozen tables.
  If the new primary creates a table of the same name, the replicated table
  wins: the frozen table is renamed to `<name>_frozen_<txn>`, and the
  `questdb_replication_renamed_frozen_tables` metric counts it until you drop
  or rename it.
- When the table later joins a destination again, it is seeded again, and
  replicas replace their frozen copy with the new starting point.

## Failover with several destinations

A cluster still has one primary, which writes every destination in use. The
cluster's destinations in use are recorded in `default`. A promotion with
[`SWITCH ROLE TO PRIMARY`](/docs/query/sql/switch-role/) checks each of them
before it changes anything, and is refused, with the node staying a replica,
when one of them:

- is not configured on this node, or is configured at another place
- cannot be reached
- holds transactions this node has not applied yet

Then the node takes over every destination's write token, applies what the old
primary uploaded last, and opens for writes. There is no option to skip a
destination: a write counts as replicated as soon as any one destination of its
table has it, so a destination that is skipped could hold acknowledged writes
that would be lost.

:::warning

While any destination in use is unreachable, the cluster cannot fail over. A
destination that holds tables that need high availability must be as reliable
as `default`.

:::

A primary accepts writes only while it holds the write token of every
destination in use. A primary that finds another node took over any of them
stops uploading to all of them and exits with status `0`, so a supervisor that
restarts only on failure leaves it stopped.

Demotion with `SWITCH ROLE TO REPLICA` uploads what each table owes its
destinations before the node becomes a replica. A destination that is still
receiving its starting point is not waited for when the table's data is in its
other destinations: the new primary continues the seeding.

The [Durable ACK](/docs/connect/clients/connect-string/#durable-ack) `replicated`
tier is reached when a transaction is uploaded to any one destination of its
table. A QWP connection granted that tier cannot write to a table that does not
replicate: the server refuses the rows with
`cannot acknowledge a write as replicated to a table that replicates nowhere`,
and the client halts.

[`replication.disabled.tables`](/docs/configuration/database-replication/#replicationdisabledtables)
keeps its meaning: listed tables are not uploaded or downloaded on that node,
and promotion and demotion do not wait for them.

## Backups

Each table is backed up to every location in its destination set: to
`backup.object.store` for `default`, and to the `backup/` folder of a named
location. System tables and tables that do not replicate are backed up to
`backup.object.store`. A [remote table](#follow-a-table-another-database-writes)
backs up only its definition, to `backup.object.store`.

| Table     | Destination set     | `backup.object.store` | `backup/` of archive |
| --------- | ------------------- | --------------------- | -------------------- |
| trades    | `default, archive`  | data                  | data                 |
| audit_log | `archive`           |                       | data                 |
| quotes    | `default`           | data                  |                      |
| scratch   | empty               | data                  |                      |

`BACKUP DATABASE` takes one checkpoint and writes each table to its locations.
Each location is incremental on its own, and a failure in one does not affect
the others. [`BACKUP TABLE`](/docs/query/sql/backup/#backup-table) backs up only
the tables it names. On a node without `backup.object.store`, the tables that
belong there are skipped, and [`backups()`](/docs/query/sql/backup/#monitoring-backups)
reports them in a `backup skipped` row. With `backup.enabled=true`, the node
needs either `backup.object.store` or a named location to keep backups.

Retention is counted per location and per table: each table keeps at least its
latest [`backup.cleanup.keep.latest.n`](/docs/operations/backup/#backup-retention)
backups in each location. The latest database backup is always kept, so a
full-node restore always has a starting point.

## WAL cleanup

The primary runs one [WAL cleaner](/docs/high-availability/wal-cleanup/) per
destination, with the `replication.primary.cleaner.*` settings applied to each.
The cleaner of `default` uses the backups in `backup.object.store` and the
checkpoint history, as before. The cleaner of a named destination uses only the
backups in its own `backup/`, so the destination stays self-contained.

:::warning

A destination without backups is never cleaned up, and its WAL grows forever.
Schedule backups on every node that writes a named destination.

:::

After a table is dropped or leaves a destination, its WAL and backups there
are kept until each backup instance that takes part in that destination's
cleanup has taken
[`replication.primary.cleaner.backup.window.count`](/docs/configuration/database-replication/#replicationprimarycleanerbackupwindowcount)
more backups and the
[cooloff](/docs/configuration/database-replication/#replicationprimarycleanerdroppedtablecooloff)
has passed. Until then, `RESTORE TABLE` can bring the table back.

## Restore

- [`RESTORE TABLE`](/docs/query/sql/restore-table/) restores one table, online,
  from any destination into a new table, to its latest position, a transaction
  or a point in time. This also brings back a table dropped by mistake.
- A [full-node restore](/docs/operations/backup/#restore) reads the backups of
  every location that holds this database's data. On a node with a
  replication store, the restored node starts as a replica, after restarts
  too, until `SWITCH ROLE TO PRIMARY` promotes it.
- A [point-in-time recovery](/docs/operations/point-in-time-recovery/) must
  name every named destination of the original database in its recovery file.

## Follow a table another database writes

A [remote table](/docs/query/sql/create-remote-table/) is a local, read-only
table that keeps following one table in a source: a location another QuestDB
writes. For example, an edge node writes its `sensor` table to a bucket of the
central cluster, and the central cluster queries it as `edge1_sensor`.

```conf title="Edge node: no replicas, every new table goes to central"
replication.role=primary
replication.locations=central
replication.location.central.object.store=s3::bucket=central;root=edges/edge1/
replication.new.tables.replicate.to=central
backup.enabled=true
```

The edge has no `replication.object.store`. Its tables go to `central` from
their first transaction, scheduled backups go to `central`'s `backup/`, and a
table that must stay local is created with `REPLICATE TO NONE`. Without
`backup.object.store`, the edge's system tables, such as its users and
permissions, are in no backup.

```conf title="Central cluster: the same place, declared as a location"
replication.locations=edge1
replication.location.edge1.object.store=s3::bucket=central;root=edges/edge1/
```

```questdb-sql title="Central cluster: follow the edge's table"
CREATE REMOTE TABLE edge1_sensor FROM edge1 TABLE 'sensor'
    STORAGE POLICY(TO PARQUET 7d, DROP LOCAL 90d);
```

The same place is a destination for the edge and a source for the central
cluster. A location is never both on one node. Every node of the central
cluster must configure the source, because each node reads it itself.

## Monitoring

`tables()` has three columns for this feature, see
[Replication destinations](/docs/query/functions/meta/#replication-destinations):
`replicate_to`, `remote_source` and `remote_table`.
[`backups()`](/docs/query/sql/backup/#monitoring-backups) has a row per
backup and location.

Alert on these metrics when they stay above zero. See
[Replication metrics](/docs/operations/logging-metrics/#replication-metrics)
for the full list.

| Metric                                                 | What it means                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `questdb_replication_up_failing_tables`                | Uploads to a destination are failing. Local WAL piles up until it can be reached again            |
| `questdb_replication_down_unfollowable_destinations`   | Destinations in use that this replica does not configure, or configures at another place. It cannot be promoted |
| `questdb_replication_seeding_failed_tables`            | Tables that cannot get their starting point in a destination they joined                          |
| `questdb_replication_leaving_directories`              | Destinations still receiving a table that left them, because its new destinations have not caught up. While it stays above zero, the table is uploaded twice |
| `questdb_replication_unreadable_destinations_tables`   | Tables whose destination set cannot be read. They accept no writes and upload nothing             |
| `questdb_replication_renamed_frozen_tables`            | Frozen tables renamed to `<name>_frozen_<txn>` to free their name                                 |
| `questdb_replication_unreachable_remote_sources`       | Sources that cannot be read. Their remote tables are not updated                                  |
| `questdb_replication_cleaner_participating_instances`  | Backup instances that take part in a destination's WAL cleanup. `0` means it has no backups and its WAL is never cleaned |

## Permissions

| Operation                                                         | Permission                                                     |
| ----------------------------------------------------------------- | -------------------------------------------------------------- |
| `REPLICATE TO` naming another set than the node's default for new tables, including `NONE` | `REPLICATION`                                                  |
| `SET REPLICATION`                                                 | `REPLICATION`                                                  |
| `CREATE REMOTE TABLE`                                             | `CREATE TABLE` and `REPLICATION`                               |
| `RESTORE TABLE`                                                   | `RESTORE TABLE` and `CREATE TABLE`, plus `REPLICATION` when the restored table's set differs from the node's default for new tables |
| `BACKUP TABLE`                                                    | `BACKUP TABLE` on each table                                   |

`REPLICATION` decides where data goes, so it is a data egress control.
`REPLICATION` and `RESTORE TABLE` are database permissions that the table-level
`ALL` a table's creator receives does not include. An upgrade grants them to
no one, so grant them explicitly to anyone who is not the built-in admin or a
`DATABASE ADMIN`. A `REPLICATE TO` clause that names exactly the
set the node gives new tables needs no `REPLICATION`, so a user without it can
run what `SHOW CREATE TABLE` prints.

## Upgrade and downgrade

An upgraded cluster whose configuration is unchanged behaves as before, and
old and new versions can run side by side during a rolling upgrade.

- **Upgrade every node before you use the new features**: named locations,
  `replication.new.tables.replicate.to` set to anything but `default`,
  `REPLICATE TO` with any set but `(default)`, `SET REPLICATION`,
  `CREATE REMOTE TABLE` and `RESTORE TABLE`. The first use marks the
  replication store so that older versions refuse it: an older replica stops
  following with an error saying the versions are not compatible, and resumes
  once it is upgraded.
- **Do not run `BACKUP TABLE` while older nodes remain.** An older primary's
  WAL cleaner takes it for a database backup.
- **`SHOW CREATE TABLE` prints `REPLICATE TO (default)`** for a table that
  replicates to `default` on a node with replication configured. Older versions
  cannot run that output.
- **Node-local tables get new table ids.** On first start, the node's own
  non-WAL tables, which never replicate, such as `sys.metrics`,
  `sys.text_import_log`, `_query_trace` and the telemetry tables, take new
  table ids. Their `pg_class.oid` changes once, they can no longer be converted
  to WAL, and a storage policy set on one stops applying: the server log names
  each such table, and `ALTER TABLE SET STORAGE POLICY` sets it again.

A cluster that used the new features cannot be downgraded in place. Downgrade
it by restoring a downgrade backup into a cluster that runs the older version:

1. Configure `backup.object.store` on the primary if it has none.
2. Stop writes, then run `BACKUP DATABASE TO default` on the primary. It waits
   until every table has applied its committed transactions and writes the data
   of every table, remote tables included, to `backup.object.store`. It reports
   an error that lists the tables it cannot include. Fix the cause and run it
   again.
3. With the older version, restore that backup into an empty directory and
   check the data. In `_backup_restore`, select it with
   `backup.restore.timestamp` and the primary's `backup.instance.name`.
4. Run a full-node restore of the same backup with the older version on a new
   node, configured with an empty replication store. Add replicas, then move
   writes to the new cluster.

After the restore, former remote tables are ordinary writable tables, and
named locations are no longer used.

## Limitations

- A cluster has one writable node. Different nodes cannot write different
  destinations.
- A table in several destinations multiplies upload bandwidth, request count
  and backup storage.
- Tables restored separately are not at one consistent moment.
- A table with an empty destination set has no high availability, and a
  full-node restore brings it back only to its latest backup.
- A node without `replication.object.store` cannot run point-in-time
  recovery, and cannot be demoted with `SWITCH ROLE TO REPLICA`. It can restore
  tables with `RESTORE TABLE` and run a full-node restore.
- For tables in [cold storage](/docs/concepts/cold-storage/), a destination is
  not self-contained: restoring from its backups also needs the cold storage
  root. Such tables cannot be the source of a remote table.
- A replica does not restore a starting-point backup that holds Delta cold
  partitions. The table stays where it is, logs why, and retries.
- An `fs::` location is compared between nodes by path only. Two machines that
  mount different file systems at the same path look like the same location.
- On an S3-compatible store that ignores `If-Match`, the list of destinations
  in use is written without the condition that keeps two primaries from
  changing it at once.

## See also

- [`CREATE TABLE`](/docs/query/sql/create-table/#replicate-to) and
  [`CREATE MATERIALIZED VIEW`](/docs/query/sql/create-mat-view/): the
  `REPLICATE TO` clause
- [`ALTER TABLE SET REPLICATION`](/docs/query/sql/alter-table-set-replication/)
  and
  [`ALTER MATERIALIZED VIEW SET REPLICATION`](/docs/query/sql/alter-mat-view-set-replication/)
- [`CREATE REMOTE TABLE`](/docs/query/sql/create-remote-table/)
- [`RESTORE TABLE`](/docs/query/sql/restore-table/)
- [`BACKUP`](/docs/query/sql/backup/)
- [Replication configuration](/docs/configuration/database-replication/)

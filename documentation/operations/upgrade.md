---
title: Upgrade QuestDB
sidebar_label: Upgrade QuestDB
toc_max_heading_level: 4
description:
  How to upgrade QuestDB to a newer version using Docker or binaries, for both
  open source and enterprise editions.
---

Upgrading QuestDB to a newer version requires replacing the server binary (or
pulling a new Docker image) and restarting the process. Your existing data
directory stays in place. This applies to both QuestDB Open Source and QuestDB
Enterprise.

:::info Looking for a fresh install?
If this is your first time setting up QuestDB, see the
[Quick start](/docs/getting-started/quick-start/) guide instead.
:::

## Before you upgrade

1. **Read the [release notes](https://questdb.com/release-notes/).** QuestDB is
   generally backwards compatible, but breaking changes do occur and are
   documented in the release notes. The sections below for each release, such
   as [Upgrading to 10.3.0](#upgrading-to-1030), list what to
   prepare before you start the new version.

2. **Back up your data.** On first startup, the new version may automatically
   migrate internal metadata. Once this happens, rolling back to the previous
   version may produce errors. Create a backup or snapshot before upgrading,
   especially for production instances. See
   [Backup and restore](/docs/operations/backup/) for details.

3. **Plan the way back.** QuestDB 10.3.0 and QuestDB Enterprise 4.2.1 lock
   every table they write against earlier releases, so going back takes an
   extra restart. See [Downgrade QuestDB](#downgrade-questdb). With cold
   storage, an upgrade to QuestDB Enterprise 5.0 cannot be undone this way.
   See [Upgrading to 5.0](#upgrading-to-50).

## Upgrade steps

### Docker

Change the image tag to your target release in the existing deployment
definition. Keep the same data volume, configuration and secret mounts,
environment variables, network, and published port bindings (including host
IP addresses). Apply any required allowlist changes before recreating the
container. The data volume alone does not preserve settings passed to Docker.

For a Compose service named `questdb`, update its `image:` tag, then run
these commands from the same Compose project with the same environment files:

```shell
docker compose pull questdb
docker compose up -d --no-deps questdb
```

If you use `docker run` directly, pull the target image and make sure you can
reproduce the original run options before removing the old container. Stop
and remove the container without deleting the volume, then recreate it using
your original command with the new image tag and any required settings.

### Binaries

1. Create a backup or snapshot and stop the running QuestDB process.
2. Download the target release from the
   [GitHub releases page](https://github.com/questdb/questdb/releases) or build
   from source.
3. Replace the old `questdb` or `questdb.exe` installation with the downloaded
   release.
4. Start the new release with the same root directory used by the old release.
   Keep the same data directory, configuration and secret files.
5. Check the server logs and status, then verify that the data and applications
   are available before removing the old installation.

For Linux and macOS binaries:

```shell
./questdb.sh stop
# Replace the installation files with the target release.
./questdb.sh start -d /path/to/questdb-root
./questdb.sh status -d /path/to/questdb-root
```

For Windows:

```text
questdb.exe stop -d C:\path\to\questdb-root
# Replace questdb.exe with the target release.
questdb.exe start -d C:\path\to\questdb-root
questdb.exe status -d C:\path\to\questdb-root
```

If the upgrade fails, stop the new release, restore the backup or snapshot,
and start the previous release with the same root directory. Do not discard
the data directory or configuration while troubleshooting. See
[Downgrade QuestDB](#downgrade-questdb) before going back to an older release.

## QuestDB Open Source

### Upgrading to 10.4.0

QuestDB 10.4.0 changes how materialized views handle base table changes. QuestDB Enterprise 5.0.0 has the same changes, see
[Upgrading to 5.0](#upgrading-to-50).

#### Materialized views {#materialized-view-changes}

These releases keep materialized views valid through most base table changes,
let you change a view in place, and let you
[backfill](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit)
views that have a `REFRESH LIMIT`. Check the following before upgrading:

- **Stricter view queries.** `CREATE MATERIALIZED VIEW` and
  `ALTER MATERIALIZED VIEW ... AS` now also require aliases on constants and
  repeated column names, and a `SAMPLE BY` over the base table's designated
  timestamp. Aliases on computed columns and parentheses on zero-argument
  functions such as `count()` were already required. Existing views keep
  refreshing. Scripts that create views need the
  new rules, see [Column names](/docs/query/sql/create-mat-view/#column-names).
- **Fewer invalidations.** Base `ALTER COLUMN TYPE`, `UPDATE`,
  `ATTACH PARTITION`, `DETACH PARTITION`, `DROP PARTITION`, `TRUNCATE`, TTL, and
  adding, dropping, or renaming columns that a view does not read keep the view
  valid. The view keeps the rows it computed from removed base rows. See
  [Base table changes](/docs/concepts/materialized-views/#base-table-changes).
- **Later invalidation.** A view whose query reads a base column that is
  dropped or renamed becomes invalid at its next refresh, not at the `ALTER`.
- **Bare function names.** A view created on an earlier version that calls a
  zero-argument function without parentheses, such as `count`, becomes invalid
  if its base table gains a column of that name. Rewrite such queries with
  `ALTER MATERIALIZED VIEW ... AS`, using `count()`.
- **Failing refresh statements.** `REFRESH ... INCREMENTAL` and
  `REFRESH ... RANGE` fail on an invalid view instead of doing nothing. Use
  [`REFRESH ... RESUME`](/docs/query/sql/refresh-mat-view/#resume) or
  `REFRESH ... FULL`.
- **`REFRESH LIMIT`.** The limit counts back from the base table's newest row
  instead of the current time, and `REFRESH ... FULL` keeps the rows older than
  the limit. Period views refuse a limit shorter than their `PERIOD`, see
  [Limits on period views](/docs/query/sql/alter-mat-view-set-refresh-limit/#limits-on-period-views).
  Set
  [`cairo.mat.view.refresh.limit.wall.clock.enabled=true`](/docs/configuration/materialized-views/#cairomatviewrefreshlimitwallclockenabled)
  to keep the earlier behavior.
- **More columns in `materialized_views()`.** It returns four new columns
  after the existing ones: `backfill_max_ts`, `last_refresh_error`,
  `unmapped_view_columns`, and `ignored_query_columns`.
- **No downgrade after view column changes.** Do not go back to an earlier
  version once a view has gone through `ADD COLUMN`, `DROP COLUMN`, or an
  `ALTER ... AS` that changes the query's columns, or was created with a
  [column list](/docs/query/sql/create-mat-view/#column-list) that differs from
  its query's columns. Earlier versions copy each query column into the view
  column at the same position, and such a view's columns no longer line up with
  its query's columns. After a downgrade, the view's refreshes either fail,
  which leaves the view invalid until you drop and recreate it or upgrade
  again, or write values into the wrong columns while the view still reports
  itself valid. Earlier versions also reject the column list that
  `SHOW CREATE MATERIALIZED VIEW` prints for such a view.

### Upgrading to 10.3.0

QuestDB 10.3.0 upgrades a 10.2.0 database in place, with no migration step.
Two changes can stop the server or its clients after the upgrade: stricter
validation of boolean settings, and the HTTP host and browser checks. Some
effects of the first start are permanent, and
[going back to 10.2.0](#downgrading-from-1030) requires an extra restart, so
take a [backup](/docs/operations/backup/) first.

#### Before starting 10.3.0

- **Boolean settings.** With strict
  [config validation](/docs/configuration/overview/#configvalidationstrict),
  which the shipped `server.conf` enables, QuestDB refuses to start when a
  boolean setting holds anything other than `true` or `false`, in
  `server.conf` or in a `QDB_*` environment variable:

  ```text
  invalid configuration value [key=pg.enabled, value=yes, expected true or false]
  ```

  A Docker container exits with code `55`. Check for values such as `1`,
  `yes`, or `on`, which are common in container deployments. QuestDB 10.2.0
  read them as `false`, so the feature was off: changing such a value to
  `true` turns it on.
- **HTTP host and browser checks.** Put the required allowlists in place, see
  [HTTP host and browser checks](#http-host-and-browser-checks).

#### What changes at first start

- **Tables are locked against earlier releases.** QuestDB 10.3.0 locks every
  table it writes, including the system tables it writes at every start. After
  a single start, even with no writes of your own, 10.2.0 refuses to start
  with `metadata version does not match runtime version` until you unlock the
  database. See [Downgrading from 10.3.0](#downgrading-from-1030).
- **Live views are rebuilt.** Existing live views rebuild once, and can lose
  rows. See [Live views](#live-views-10-3). The server logs
  `live view upgrade rebuild restates rows the view retained` for each view
  that loses rows. If you need those rows, export the view or back up before
  upgrading.
- **Some views become invalid.** After the upgrade, a view that uses a
  `FILL` constant or `CASE` keys that this release rejects, see
  [Behavior changes](#behavior-changes), is marked invalid. Find such views
  with:

  ```questdb-sql title="Find views invalidated by the upgrade"
  SELECT view_name, invalidation_reason
  FROM views()
  WHERE view_status = 'invalid';
  ```

  Fix the definition with
  [`CREATE OR REPLACE VIEW`](/docs/concepts/views/#create-or-replace).

#### Behavior changes

These changes can change query results or make existing SQL fail:

- **`SAMPLE BY` FILL constants must fit the column type.** A constant out of
  range, such as `FILL(300)` on a `BYTE` aggregate or `FILL(1e300)` on a
  `FLOAT` one, fails with `inconvertible value`. Earlier releases wrapped it,
  filling `44` for `300`, or filled `NULL`. `FILL(1.5)` on an `INT` aggregate,
  which failed before, now fills `1`.
- **Nanosecond `SAMPLE BY` strides on microsecond tables.** On a `TIMESTAMP`
  column, a stride that is not a whole number of microseconds, such as
  `1500n`, is rejected together with `FILL` or `ALIGN TO FIRST OBSERVATION`,
  and in `CREATE MATERIALIZED VIEW`. Plain `SAMPLE BY 1500n` still works,
  with or without `FROM ... TO`. An existing materialized view with such a
  stride keeps refreshing, but you cannot create it again from its SQL. See
  [Sample units](/docs/query/sql/sample-by/#sample-units).
- **`CASE` on `FLOAT` and `DOUBLE` values.** `CASE f WHEN 0.1` no longer
  matches a `FLOAT` value of `0.1`, consistent with `f = 0.1`. `WHEN 0.0`
  together with `WHEN -0.0` now fails with `duplicate branch`.
- **A single date in `IN (...)` matches the whole day.** With the JIT filter
  compiler, which is on by default, a filter such as
  `tm IN ('2024-01-02')` on a `TIMESTAMP` or `DATE` column other than the
  designated timestamp matched only midnight, and now matches the whole day,
  like `tm IN '2024-01-02'`. Queries and dashboards using this form return
  more rows. A list of two or more dates still matches those exact instants.
- **Row order of keyed `SAMPLE BY`.** Without `ORDER BY`, the rows within a
  time bucket can come back in a different order. The values are the same. Add
  `ORDER BY` when the order matters.
- **`cairo.sql.sort.value.max.bytes` is enforced exactly.** If you lowered
  this setting, sorts that fit before can fail with
  `Maximum number of pages (32) breached in VirtualMemory`. Raise it.
- **Merge-append partitions are on by default.**
  [Merge-append partitions](/docs/concepts/merge-append-partitions/) reduce the
  data copied by out-of-order writes, at the cost of extra disk space until
  compaction reclaims superseded rows. To keep the previous layout, set
  `cairo.o3.partition.merge.append.enabled=false`. QuestDB 10.2.0 reads these
  partitions after a downgrade.
- **ILP over UDP.** For users of the
  [deprecated UDP receiver](/docs/configuration/ingestion/#udp-deprecated):
  - A line with a duplicate field, or with a field named `timestamp`, no
    longer creates a corrupt table. Tables already corrupted this way stay
    unreadable: drop and recreate them.
  - A value such as `+1.5` creates a `DOUBLE` column in a new table, instead
    of a `SYMBOL` one. Existing columns keep their type.
  - Quoted values are stored in `DECIMAL`, `SYMBOL`, and `UUID` columns,
    instead of dropping the line.
  - A quoted string sent to an array column drops the line, instead of storing
    `NULL`.

#### HTTP host and browser checks

QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 introduced the
[HTTP host and browser checks](/docs/configuration/http-server/#security).
They apply on both the main HTTP port and the minimal HTTP port used for
health checks, metrics, and lifecycle operations. When upgrading from an
earlier release, have any required settings in place before starting each
upgraded server:

- **Web applications on another origin.** Requests now get `403 Forbidden`,
  even with valid credentials, unless the application's origin is listed in
  [`http.browser.allowed.origins`](/docs/configuration/http-server/#httpbrowserallowedorigins)
  (`QDB_HTTP_BROWSER_ALLOWED_ORIGINS`). List only trusted applications. QWP
  WebSockets keep using `qwp.browser.allowed.origins` instead.
- **Clients using custom host names without authentication.** Names such as
  `questdb.example.com` and the Kubernetes short name `questdb.monitoring`
  must be listed in
  [`http.allowed.hosts`](/docs/configuration/http-server/#httpallowedhosts)
  (`QDB_HTTP_ALLOWED_HOSTS`). This affects ILP-over-HTTP and QWP clients, REST
  scripts, Prometheus scrapes, probes, and callers of
  `POST /lifecycle/switch`. IP addresses, single-label names, and special-use
  domains such as `.local` and `.internal` remain accepted. With HTTP
  authentication enabled, including Enterprise's default `acl.enabled=true`,
  this host-name check does not apply.
- **Links to API URLs from other websites.** When following a link to an API
  URL such as `/exp`, the browser normally sends no `Origin`. Without an
  `Origin` to match, QuestDB rejects the link if `Sec-Fetch-Site` reaches it
  with the value `same-site` or `cross-site`, even if the referring origin is
  listed. Modern browsers send this header to HTTPS and localhost URLs;
  preserve it at the proxy. For a known, trusted read-only export, use your
  own bookmark. Do not open unverified API URLs directly, since SQL requests
  can change data. Links to Web Console static pages still work.
- **Web Console behind a reverse proxy.** Preserve the browser's `Host`,
  including its port, so same-origin CSV imports and settings saves keep
  working. Without HTTP authentication, list forwarded names not accepted by
  default in `http.allowed.hosts`. If the proxy rewrites `Host`, it must
  reject unexpected client-facing names itself. Listing the console's origin
  can fix an origin mismatch but cannot replace that host check. See
  [Reverse proxies](/docs/connect/compatibility/rest-api/#reverse-proxies).
- **TLS termination.** `qwp.browser.tls.termination.enabled` is now a
  deprecated alias for [`browser.tls.termination.enabled`](/docs/configuration/http-server/#browsertlsterminationenabled).
  Unless overridden by the new key, an existing `true` value now affects REST
  requests without `Sec-Fetch-Site`, not just QWP upgrades. Keep it enabled
  only when every enabled HTTP listener, including the minimal listener, is
  reachable exclusively through a trusted TLS terminator.

:::warning Configure host names before upgrading

For QWP store-and-forward without HTTP authentication, list the host names
used by your senders before upgrading the server. A rejected host can prevent
the initial connection or leave a running sender buffering and retrying.
Some clients report the `403` as an authentication failure. If the server
reports `host name rejected`, correct `http.allowed.hosts` on the affected
server rather than changing the sender's credentials.

An orphan drainer that receives this `403` can report data loss and write a
`.failed` marker in the sender directory. Fixing the host list alone does
not make that directory eligible for replay. Preserve the directory and
read `.failed` to confirm the reason. Once the host rejection is fixed,
[clear the marker](/docs/high-availability/store-and-forward/operating-and-tuning/#failed)
so the next orphan scan can retry the directory. For Node.js, use
[`retryQwpNodeOrphanSlot(directory)`](/docs/connect/clients/nodejs/#store-and-forward).
Verify the drainer completes and the buffered rows arrive before continuing
the rollout.

:::

File-backed allowlists can be reloaded without a restart. If an environment
variable overrides a list, restart QuestDB with the updated environment.
[Verify the active allowlists](/docs/configuration/http-server/#security) after
the change. See
[HTTP request rejections](/docs/connect/compatibility/rest-api/#http-request-rejections)
for the error messages and corrective actions, and
[Browser requests and reverse proxies](/docs/connect/compatibility/rest-api/#browser-requests-and-reverse-proxies)
for the protection limits over plain HTTP.

#### Live views {#live-views-10-3}

QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 change the format of
[live view](/docs/concepts/live-views/) checkpoints. Existing live views
rebuild once after the upgrade, and some live views created after the upgrade
must be dropped before you can roll back.

:::warning Upgrading and rolling back can drop live view rows

- **The upgrade rebuild can delete view rows.** Each live view created before
  the upgrade rebuilds from its base table on its first refresh. View rows whose
  base rows were already removed by TTL, `DROP PARTITION`, `DETACH PARTITION`,
  or `TRUNCATE` are deleted, and running values, such as cumulative sums,
  restart from the base rows that remain.
- **Some new views block a rollback.** Before rolling back to an earlier 10.x
  or 4.x release, drop every live view created after the upgrade whose window
  functions partition by a single `SYMBOL` column that the view selects. These
  views have hidden deduplication keys. QuestDB 10.2.0 reads them as ordinary
  deduplication keys and silently merges view rows that share a timestamp and
  symbol. Save their definitions first, as described in
  [Downgrade QuestDB](#downgrade-questdb).

:::

After the upgrade:

- **Existing views rebuild once.** Live views created before the upgrade
  rebuild automatically on their first refresh. Until the rebuild finishes, a
  view stays `active`, serves its old rows, and shows
  `checkpoint_recovery_phase = 'upgrade_rebuild_pending'` in
  [`live_views()`](/docs/query/functions/meta/#live_views). The rebuild takes
  longer for larger base tables and more complex queries. If the server
  restarts before the rebuild finishes, it starts over. If the rebuild keeps
  failing, the view is invalidated.
- **Later rebuilds don't delete view rows.** After the one-time rebuild, if a
  rebuild would delete view rows because their base rows are gone, QuestDB
  stops the view instead (`checkpoint_recovery_phase = 'rebuild_blocked'`).
  Live views over materialized views are exempt. See
  [Stopped vs invalidated views](/docs/concepts/live-views/#stopped-vs-invalidated-views)
  and
  [`cairo.live.view.rebuild.restatement.guard.enabled`](/docs/configuration/live-views/#cairoliveviewrebuildrestatementguardenabled).
- **Late-row repairs get cheaper.** Upgraded anchored views can repair one
  anchor period at a time, and in closed periods, only the affected symbols.
  Because they don't have the hidden deduplication keys, a repair still
  rewrites the whole recomputed time range, and symbol-limited repairs in the
  open anchor period aren't available. To get these, drop and recreate the
  view. See
  [`cairo.live.view.checkpoint.repair.sparse.publication.enabled`](/docs/configuration/live-views/#cairoliveviewcheckpointrepairsparsepublicationenabled).
- **On Enterprise, upgrade replicas first.** Each node rebuilds its own live
  views and checkpoints. Upgrade all replicas before the primary, so that the
  replicas can handle the hidden deduplication keys on live views created on
  the upgraded primary. See [Upgrading to 4.2.2](#upgrading-to-422).
- **`live_views()` and `CREATE LIVE VIEW` change.**
  [`live_views()`](/docs/query/functions/meta/#live_views) has 13 new columns
  at the end, so `SELECT *` returns a different shape. The hidden deduplication
  keys don't appear in `tables()`, `SHOW COLUMNS`, or `table_columns()`, and
  `CREATE TABLE ... (LIKE ...)` doesn't copy them.
  [`CREATE LIVE VIEW`](/docs/query/sql/create-live-view/) now rejects bind
  variables and output columns of types a table can't store, such as an untyped
  `NULL` or an `INTERVAL`.

To roll back to an earlier release, follow
[Downgrade QuestDB](#downgrade-questdb).

From 10.3.0 and 4.2.2 on, a version that finds checkpoints written by a newer
version stops the view (`checkpoint_recovery_phase = 'blocked'`) and leaves the
checkpoint files untouched. See
[Stopped vs invalidated views](/docs/concepts/live-views/#stopped-vs-invalidated-views).

## QuestDB Enterprise

:::tip QuestDB Enterprise BYOC
If you are a QuestDB Enterprise BYOC customer, upgrades are managed for you. See
[QuestDB Enterprise BYOC](#questdb-enterprise-byoc) below.
:::

The upgrade process for Enterprise is identical: replace the binary or pull the
new image, then restart.

The difference is how you obtain the new version:

- **Binaries**: download from the SFTP or distribution channel provided by
  QuestDB during onboarding.
- **Docker**: pull from the Enterprise ECR registry that was whitelisted for your
  AWS account.

If you are unsure where to get the latest Enterprise version, contact
[support@questdb.com](mailto:support@questdb.com).

### Replication: upgrade order

When running QuestDB Enterprise with replication, **upgrade all replicas before
upgrading the primary**.

The primary may write WAL segments containing new metadata formats to the object
store. If a replica running an older version encounters metadata it does not
recognize, it will error. Upgrading replicas first ensures they can handle any
new metadata the primary produces after its upgrade.

When upgrading [cold storage](/docs/concepts/cold-storage/) to QuestDB
Enterprise 5.0, also upgrade the instance that runs the cold storage manager
last: run the manager on the primary during the upgrade, so that both orders
agree. See
[Upgrading to 5.0](#upgrading-to-50).

When upgrading to 4.0.0 or later, grant the `SWITCH ROLE` permission only after
every node runs the new version. The permission is stored in a form older
versions cannot read. A principal that holds `DATABASE ADMIN`, including
through a database-level `GRANT ALL` issued on 2.3.1 or later, already has it.
Others, such as accounts that triggered role switches through `SYSTEM ADMIN` on
3.3.x, need an explicit `GRANT SWITCH ROLE`. See
[Failover operator](/docs/security/rbac/#failover-operator) and
[Database administrator](/docs/security/rbac/#database-administrator).

### Upgrading to 5.0 {#upgrading-to-50}

Most deployments need no extra steps: upgrade every replica, then the primary, as in [Replication: upgrade order](#replication-upgrade-order). Only deployments that use [cold storage](/docs/concepts/cold-storage/) may need more.

Each section below starts with who it affects and how to check. Skip the sections that do not apply to you.

#### Cold storage

**Who is affected:** deployments with `cold.storage.enabled=true`, upgrading from any earlier release.

A 5.0 cold storage manager writes the cold storage root in a format that earlier releases cannot read, and there is no downgrade. So the instance that runs the manager must be upgraded last. The primary is upgraded last anyway, so **extra steps are needed only when the manager runs on a replica**.

**How to check:** run this on the primary:

```questdb-sql
SWITCH COLD STORAGE STATUS;
```

- `state` is `MANAGER`: no extra steps. Upgrade the replicas, then the primary.
- `state` is `REFRESHER`: the manager runs on a replica. Follow the steps below.

<details>
<summary>Steps when the manager runs on a replica</summary>

After these steps, the primary and the manager are on the same instances as before. No `server.conf` changes are needed.

1. **Move the manager to the primary**, while every instance still runs the old version. On the replica, run `SWITCH COLD STORAGE ROLE TO REFRESHER;` and wait until `SWITCH COLD STORAGE STATUS;` shows `REFRESHER`. Then run `SWITCH COLD STORAGE ROLE TO MANAGER;` on the primary.
2. **Upgrade every replica.** The primary holds the manager lock, so the replica starts as a refresher, even though its `server.conf` says `cold.storage.role=manager`. Confirm with `SWITCH COLD STORAGE STATUS;`.
3. **Upgrade the primary.** Right before you stop it, run `SWITCH COLD STORAGE ROLE TO REFRESHER;` on it to release the manager lock. Uploads and garbage collection pause until step 4. Queries continue.
4. **Move the manager back.** Once the primary runs 5.0 and the replica has caught up, run `SWITCH COLD STORAGE ROLE TO MANAGER;` on the replica. From this point, earlier releases cannot use the root.

:::warning

Do not restart the replica between the demotion in step 3 and the primary coming back on 5.0. It would start as a 5.0 manager while the primary still runs the old version.

:::

These statements need `SYSTEM ADMIN` on an instance that runs the old version, and `SWITCH ROLE` on 5.0. See [Manager handoff](/docs/operations/cold-storage/#manager-handoff).

Writes pause while the primary restarts in step 3, as in any upgrade. To keep them available, replace the restart with a [planned switchover](/docs/high-availability/failover/#planned-switchover) to an upgraded replica, stop the old primary right away, upgrade it, start it as a replica, then switch back. In that case, start every upgraded instance with `cold.storage.delta.enabled=false` until all instances run 5.0.

With the Kubernetes operator, do not run these statements directly. See [Upgrade QuestDB with cold storage](/docs/enterprise-kubernetes-operator/configuration/#upgrade-questdb-with-cold-storage).

</details>

<details>
<summary>Before and after the upgrade: permissions, backups, monitoring, object store</summary>

**Before you start**

- **`SWITCH ROLE` permission.** Affected: accounts that run [`SWITCH COLD STORAGE ROLE`](/docs/query/sql/switch-cold-storage-role/#permissions) or `SWITCH COLD STORAGE STATUS` and hold `SYSTEM ADMIN` without `DATABASE ADMIN`. On 5.0, these statements require `SWITCH ROLE` instead of `SYSTEM ADMIN`. To find the users, groups and service accounts that hold `SYSTEM ADMIN` but cannot switch roles on 5.0:

  ```questdb-sql
  SELECT entity_name, entity_type
  FROM (
    SELECT entity_name, entity_type,
      sum(CASE WHEN permission = 'SYSTEM ADMIN' THEN 0 ELSE 1 END) AS can_switch
    FROM active_permissions()
    WHERE permission IN ('SYSTEM ADMIN', 'SWITCH ROLE', 'DATABASE ADMIN')
  )
  WHERE can_switch = 0;
  ```

  For each listed account that moves the cold storage manager, run `GRANT SWITCH ROLE TO <account>;` on the primary before you upgrade. Instances on earlier releases still require `SYSTEM ADMIN`, so keep it until every instance runs 5.0.
- **Backups.** If you back up cold partitions, give the backup process permission to read, write and delete objects under `_retention/*`, and to read each table's `<table>/_manifest.msgpack` in the cold storage root. Backups fail if QuestDB cannot record which files to protect from cleanup. See [Prepare the object store root](/docs/operations/cold-storage/#1-prepare-the-object-store-root).
- **S3-compatible stores and `fs` roots.** The manager now uses conditional requests, including `If-Match` on `DeleteObject`. An `fs` root needs hard links, and every instance that uses it must run on the same host. AWS S3, Azure Blob Storage and Google Cloud Storage need no change.

**After the upgrade**

- **Take a fresh backup** on each instance that takes backups, once every instance runs 5.0. This lets QuestDB protect the cold files the backup needs from cleanup. [Point-in-time recovery](/docs/operations/point-in-time-recovery/#cold-storage) also needs a backup taken after the upgrade, and a new root.
- **Monitoring.** If your queries filter `table_cold_partitions()` by `live` or `sealed`, change them to `active`.
- **Tools that read the root by path.** New uploads use one key per version of a partition, not Hive-style paths. Take keys from `table_cold_partitions()`, or enable [`cold.storage.hive.symlinks.enabled`](/docs/configuration/cold-storage/#coldstoragehivesymlinksenabled) for Athena, Trino, Presto, and Redshift Spectrum. See [Object store layout](/docs/concepts/cold-storage/#object-store-layout).

</details>

<details>
<summary>Behavior changes</summary>

- **Late rows are on by default.** Cold partitions keep [late rows](/docs/concepts/cold-storage-late-rows/) (`cold.storage.delta.enabled=true`), with [new restrictions](/docs/concepts/cold-storage-late-rows/#before-you-enable-late-rows) on these tables. Set it to `false` on every instance to opt out. Only the primary acts on this setting, so with replicas upgraded first, nothing changes until every instance runs 5.0. If a 5.0 instance can become primary while a replica still runs an earlier release, set it to `false` on upgraded instances until all run 5.0: earlier releases suspend such a table with `Unsupported WAL event type: 65`.
- **`DROP LOCAL`** no longer removes a partition that only cold storage holds. While cold storage is disabled, a query that reads one fails instead of skipping it.
- **New refusals.** Cold storage tables refuse operations such as `REBASE WAL` and `SET TYPE`, listed under [Restrictions on cold storage tables](/docs/concepts/cold-storage/#restrictions-on-cold-storage-tables). `CONVERT PARTITION TO NATIVE` also refuses read-only partitions on every table.
- **Standalone restores onto a root past the backup** fail with [`ER011`](/docs/troubleshooting/error-codes/#er011), even for backups without cold partitions, and fail while the root is unreachable. Restore onto a new root, or use `_cold_storage_discard_newer` when the old instance is gone for good. See [Backup and restore](/docs/operations/cold-storage/#backup-and-restore).
- **One root per database.** An instance of another database refuses the root with [`ER010`](/docs/troubleshooting/error-codes/#er010). A replica behind the root cannot be promoted, with [`ER011`](/docs/troubleshooting/error-codes/#er011). Neither can one with a table that went through `REBASE WAL` or a `SET TYPE` round trip on an earlier release, until the table's `sequencerTxn` reaches the `coldStorageSeqTxn` that the `ER011` message names.

</details>

#### Queries and materialized views

**Who is affected:** deployments whose SQL or materialized views match one of the changes that QuestDB Enterprise 5.0.0 takes from QuestDB Open Source.

**How to check:** review the [behavior changes](#behavior-changes) of QuestDB 10.3.0, which can change query results or make existing SQL fail, and the [materialized view changes](#materialized-view-changes) of QuestDB 10.4.0.

In a replicated cluster, do not run `ALTER MATERIALIZED VIEW ... AS` or `ALTER MATERIALIZED VIEW DROP PARTITION` until every replica runs 5.0: replicas on earlier releases cannot replicate these statements.

#### New materialized view permissions {#materialized-view-permissions}

**Who is affected:** deployments with access control where principals other than administrators change or backfill materialized views.

QuestDB Enterprise 5.0.0 adds two permissions, [`ALTER MATERIALIZED VIEW` and `INSERT INTO MATERIALIZED VIEW`](/docs/security/rbac/#permissions). The first time an instance runs as primary on 5.0.0, it grants `ALTER MATERIALIZED VIEW` to every principal that holds `DROP MATERIALIZED VIEW`, at the same level and with the same `GRANT` option. Replicas receive these grants from the primary.

**How to check:** after the upgrade, the principals this query lists should also hold `ALTER MATERIALIZED VIEW`:

```questdb-sql
SELECT entity_name, table_name, grant_option
FROM active_grants()
WHERE permission = 'DROP MATERIALIZED VIEW';
```

<details>
<summary>Grants to review after the upgrade</summary>

- **Missing `ALTER MATERIALIZED VIEW`.** Some setups skip the automatic grant, such as a replica started on an empty directory or an instance restored from a backup taken before 5.0.0. Grant the permission where it is missing.
- **Unwanted `ALTER MATERIALIZED VIEW`.** Revoke it from principals that should not replace view queries. The automatic grant happens only once, so a later revoke stays revoked.
- **`INSERT INTO MATERIALIZED VIEW`.** Nothing grants it on upgrade: grant it to principals that backfill views.

</details>

#### Post-quantum TLS key exchange {#post-quantum-tls-key-exchange}

**Who is affected:** deployments that reach an `s3`, `azblob`, or `gcs` object store through a TLS-inspecting proxy or an older load balancer. QuestDB Enterprise 5.0.0 offers the hybrid key exchange `X25519MLKEM768` on these connections, and a few such devices drop the larger TLS handshake.

Incoming TLS endpoints need no change: they use the new key exchange only with clients that prefer it. See [Post-quantum key exchange](/docs/security/tls/#post-quantum-key-exchange).

**How to check:** before upgrading, run this with OpenSSL 3.5 or later. If the handshake completes, there is nothing to do.

```shell
openssl s_client -connect <endpoint>:443 -tls1_3 -groups X25519MLKEM768 </dev/null
```

<details>
<summary>If the handshake fails or hangs</summary>

Add `tls_post_quantum=false;` to the connection string of each affected store:

- in `server.conf`: `replication.object.store`, `backup.object.store`, the numbered backup destinations `backup.object.store.1` through `.9`, and `cold.storage.object.store`
- in `_backup_restore` and `_recover_point_in_time` trigger files, when they override `server.conf`

Earlier 4.x releases ignore the parameter, so you can add it before a rolling upgrade. Changing a connection string in `server.conf` requires a restart.

The parameter also covers the store's credential and token requests: S3 STS, Google OAuth, and Microsoft Entra ID.

A cold storage root opened from its recorded location always offers the hybrid key exchange. To turn it off there, add an entry for that root in [`cold.storage.linked.object.stores`](/docs/configuration/cold-storage/#coldstoragelinkedobjectstores) with `tls_post_quantum=false;`. See [TLS post-quantum key exchange](/docs/high-availability/setup/#tls-post-quantum-key-exchange).

</details>

#### Arrays in Parquet

**Who is affected:** tables with array columns whose partitions are converted to Parquet or moved to cold storage.

[`cairo.partition.encoder.parquet.raw.array.encoding.enabled`](/docs/configuration/cairo-engine/#cairopartitionencoderparquetrawarrayencodingenabled) now defaults to `false` (previously `true`), and cold storage honors it too. New Parquet partitions and cold storage bases store arrays as standard Parquet `LIST` columns, which external engines such as Apache Iceberg, DuckDB, and Spark can read. Array reads and conversions inside QuestDB get slower. Existing Parquet partitions keep their encoding until they are rewritten.

<details>
<summary>Keep the earlier encoding</summary>

Set `cairo.partition.encoder.parquet.raw.array.encoding.enabled=true` in `server.conf`, or `QDB_CAIRO_PARTITION_ENCODER_PARQUET_RAW_ARRAY_ENCODING_ENABLED=true`, before the first start on 5.0. See [Parquet array encoding](/docs/concepts/parquet/#array-encoding) for the differences, including how empty multi-dimensional arrays are stored.

</details>

#### Deduplicated tables

**Who is affected:** WAL tables with deduplication that receive rows for a read-only partition, such as one sealed by cold storage.

Such a transaction now suspends the table, instead of dropping those rows. See [Rows for read-only partitions](/docs/concepts/deduplication/#rows-for-read-only-partitions). With late rows enabled, cold partitions keep these rows and deduplicate them instead.

#### Strict configuration validation

**Who is affected:** instances with `config.validation.strict=true`, which the `server.conf` of a new installation sets, and a boolean setting whose value is not `true` or `false`, such as `1`, `yes`, or `on`.

**How to check:** look through `server.conf` and the `QDB_*` environment variables for such values. They now fail startup. Earlier releases read them as `false`, so set them to `false` to keep the same behavior. See [Config validation](/docs/configuration/overview/#configvalidationstrict).

#### Downgrading from 5.0

**Who is affected:** only deployments that plan to go back to an earlier release, or to switch a table to `BYPASS WAL`. Everyone else can skip this section.

**What to do:** check the two limits below, then follow [Downgrade QuestDB](#downgrade-questdb).

<details>
<summary>Materialized views changed on 5.0</summary>

You cannot downgrade after adding or dropping a column on a materialized view, or after an `ALTER MATERIALIZED VIEW ... AS` that changes the view's columns. See "No downgrade after view column changes" under [Materialized views](#materialized-view-changes).

</details>

<details>
<summary>Merge-append partitions: going back to 4.0.x or earlier, or to a non-WAL table</summary>

[Merge-append partitions](/docs/concepts/merge-append-partitions/) are on by default in 5.0 for partitioned WAL tables. QuestDB Enterprise 4.0.x and earlier cannot open tables that contain them, and non-WAL tables do not support them. Convert the partitions on 5.0 first:

- **Before a downgrade to 4.0.x or earlier:** follow [Downgrade safely](/docs/concepts/merge-append-partitions/#downgrade-safely). Materialized and live views need a different procedure, described there.
- **Before `SET TYPE BYPASS WAL`:** follow [Enable or disable](/docs/concepts/merge-append-partitions/#enable-or-disable).

Tables tracked by cold storage and tables with Delta partitions cannot switch to `BYPASS WAL` even after conversion. See [Restrictions on cold storage tables](/docs/concepts/cold-storage/#restrictions-on-cold-storage-tables).

</details>

### Upgrading to 4.2.2

QuestDB Enterprise 4.2.2 includes two changes from QuestDB 10.3.0: the
[HTTP host and browser checks](#http-host-and-browser-checks) and the
[live view checkpoint changes](#live-views-10-3). Review both before upgrading.
With access control enabled, the default, the HTTP host-name check does not
apply, but the browser check does. In a replicated cluster, upgrade replicas
before the primary, so that they can handle live views created on the upgraded
primary.

QuestDB Enterprise 4.2.2 also changes table and column auto-creation for
**all QWP clients**, regardless of language or version, when they authenticate
as [external (OIDC) users](/docs/security/oidc/#user-permissions). When QWP
creates a table or adds a column, the creator normally receives
[owner grants](/docs/security/rbac/#owner-grants) on it, but an external user
cannot receive grants directly. Before 4.2.2, QWP could add a column for an
external user without issuing those grants. From 4.2.2, to create a table or
add a column, the sender must name one of the user's mapped QuestDB groups
with [`owned_by`](/docs/connect/clients/connect-string/#owned-by), and that
group receives the grants.

After the upgrade, such a sender can still connect and write to existing
columns without `owned_by`, but the first batch that needs a new table or
column fails with `SECURITY_ERROR`. By default, this stops the Java sender,
not just the batch.

- **Before upgrading.** Create the tables and columns these senders need, and
  grant `INSERT` on new tables to the users' mapped groups.
- **To auto-create after the upgrade.** Use the Java client 1.3.13 or later,
  the only client that supports `owned_by`. Once every node in the sender's
  `addr` runs Enterprise 4.2.2 or later, set `owned_by` to one of the user's
  mapped groups. Do not set it before then: earlier versions ignore
  `owned_by`, and the Java sender does not send data to a node that does not
  confirm the name. The user also needs `CREATE TABLE` for new tables, or
  `ADD COLUMN` on each table that gains columns, through any of its groups.
  Senders that cannot set `owned_by` must keep using pre-created tables and
  columns.

### Upgrading to 4.2.1 {#upgrading-to-420}

QuestDB Enterprise 4.2.1 adds
[adaptive durability mode](/docs/concepts/durability/). The default stays
`nosync`. Check the following before upgrading:

- A replicating primary in `nosync` or `async` mode now refuses to start when,
  after a power loss or an operating system crash, its log of a table ends
  before the last transaction in the object store. Earlier releases started
  and diverged from the replicas. See
  [A primary refuses to start after a power loss](/docs/high-availability/disaster-recovery/#a-primary-refuses-to-start-after-a-power-loss).
- 4.1.0 and earlier refuse to open tables that 4.2.1 has written. See
  [Downgrading from QuestDB Enterprise 4.2.1 or later](#downgrading-from-questdb-enterprise-421-or-later).

QuestDB Enterprise 4.2.1 also changes `SHOW CREATE` output and restricts
administrative operations in views. Check schema-export scripts and stored
views for the following before upgrading:

- With access control enabled, plain `SHOW CREATE DATABASE` now requires both
  `LIST USERS` and `USER DETAILS`. Schema-only scripts should use
  `INCLUDE (SCHEMA)` instead of acquiring more permissions. See
  [database dumps](/docs/query/sql/show/#enterprise-access-control).
- Per-object `SHOW CREATE` and database dumps no longer append `OWNED BY`.
  Schema-only output does not restore grants. Use the ACL dump for permissions,
  and review
  [creator permissions on replay](/docs/query/sql/show/#enterprise-variant).
- With access control enabled, materialized and live views reject
  `SHOW CREATE DATABASE` with any ACL category, including the default. Change
  schema-metadata queries to `INCLUDE (SCHEMA)` under the
  [catalogue rules](/docs/query/sql/create-mat-view/#catalogue-functions).
- A regular view's `PIVOT IN` subquery rejects administrative functions and
  administrative `SHOW` statements. Existing definitions become invalid at
  their next compilation, including startup. See
  [view migration guidance](/docs/concepts/views/#administrative-operations-in-view-metadata).

QuestDB Enterprise 4.2.1 reserves to the
[built-in admin](/docs/security/rbac/#built-in-admin) the statements that remove
rows from `sys.view_audit`, the audit trail of
[audited views](/docs/security/audited-views/), or set it up to remove them. In
4.1.0, a principal granted the permission a statement needs, on the table or
`ON ALL TABLES`, could run it. After the upgrade, every other principal is
refused them, whatever it holds, with
`only the built-in admin can manage the retention, partitions and parameters of the view audit table`:

- `TRUNCATE TABLE`
- `ALTER TABLE DROP PARTITION` and `SQUASH PARTITIONS`
- `ALTER TABLE SET TTL` and `SET PARAM`
- `ALTER TABLE SET STORAGE POLICY`, with any policy, and
  `ENABLE STORAGE POLICY`

A storage policy already set on the trail keeps running, and `SELECT`,
`DISABLE STORAGE POLICY`, and `DROP STORAGE POLICY` stay grantable. Before you
upgrade, find the principals that can run these statements on the trail, and
move the scripts and jobs that run them to the built-in admin, or replace them
with a storage policy:

```questdb-sql title="On 4.1.0: who can remove rows from the trail"
SELECT entity_name, entity_type, permission, table_name
FROM active_permissions()
WHERE permission IN ('TRUNCATE TABLE', 'DROP PARTITION', 'SET TABLE PARAM',
    'SET STORAGE POLICY', 'ENABLE STORAGE POLICY')
  AND (table_name IS NULL OR table_name = 'sys.view_audit');
```

If the built-in admin is disabled,
[`acl.admin.user.enabled=false`](/docs/configuration/iam/#acladminuserenabled),
no principal can run these statements after the upgrade, not even the
administrators that replace the admin. A storage policy with a `DROP LOCAL`
stage keeps pruning the trail without any principal, so set one before you
upgrade, on the primary, as a principal that holds `SET STORAGE POLICY` on the
trail. The policy replicates, and keeps pruning the trail of every node:

```questdb-sql title="On 4.1.0: keep 90 days of trail on every node"
ALTER TABLE 'sys.view_audit'
    SET STORAGE POLICY(TO PARQUET 1d, DROP LOCAL 90d);
```

A TTL on the trail blocks the policy: clear it first with
`ALTER TABLE 'sys.view_audit' SET TTL 0 HOURS`. When upgrading from a release
before 4.1.0, which has no trail yet, set
[`view.audit.storage.policy`](/docs/configuration/audited-views/#viewauditstoragepolicy)
on every node instead, for example to `TO PARQUET 1d, DROP LOCAL 90d`: the
server creates the trail with it on the first start. Its default,
`TO PARQUET 1d`, never deletes a row.

After the upgrade, a principal that holds `DISABLE STORAGE POLICY` or
`REMOVE STORAGE POLICY` can still pause or remove the policy, but only the
built-in admin can enable it again or set another. To do that, to remove rows
by hand, or to repair the trail with `FORCE DROP PARTITION`, enable the admin:
set `acl.admin.user.enabled=true`, with a strong `acl.admin.password`, and
restart, since the setting is not reloadable. See
[Tamper protection](/docs/security/audited-views/#protection).

#### ACL audit log

QuestDB Enterprise 4.2.1 introduces the
[ACL audit log](/docs/security/acl-audit-log/). When upgrading from an earlier
release, the server creates `sys.acl_audit_log` and adds `change_id` columns to
ACL and credential tables.
Existing rows keep a `NULL` `change_id`; past changes are not reconstructed.
Review the following before upgrading:

- **Configure retention before the first start.** Set
  [`acl.audit.storage.policy`](/docs/configuration/iam/#aclauditstoragepolicy)
  on every node. Its default, `TO PARQUET 1d`, never deletes rows. Once the
  log exists, only the built-in admin can change its policy, so set retention
  before disabling that account. Verify it with
  `SHOW CREATE TABLE 'sys.acl_audit_log'` after startup and promotion.
- **Grant auditors the required permissions.** Reading the log takes
  `LIST USERS`, `USER DETAILS`, and `SELECT` on the table. A principal with
  only `SELECT ON ALL TABLES` cannot read it. Other table grants do not let a
  principal modify the log.
- **Check for a name collision.** An existing `sys.acl_audit_log` is reused,
  with its rows, only if it is a WAL table with the expected columns and types
  and `change_id` as its designated timestamp. Any other object with that
  name fails startup before the ACL migrations. Rename or drop the conflicting
  object using the previous release, then retry the upgrade. Do not disable
  ACL to get past this check: doing so can mark migrations as complete without
  applying them.
- **Check deferred migrations.** Tables with suspended WAL apply do not get
  `change_id` until a later startup after they are resumed. Databases restored
  from older backups have separate compatibility rules; see
  [Restoring access control tables](/docs/operations/backup/#restoring-access-control-tables).

A replica promoted before receiving the log creates it with its own retention
setting. If an older primary replicated a conflicting object with the log's
name, promotion itself does not fail, but ACL changes do. The built-in admin
must drop or rename that conflicting object; the next ACL statement or
startup creates the log. This exception applies to the conflicting object,
not to a valid audit log.

##### Embedded Enterprise Java integrations

Applications that directly implement Enterprise Java APIs must update and
rebuild:

- ACL write methods on `AccessListWriter`, and credential write methods on
  `PasswordStore`, `JwkStore`, and `PersistentRestTokenStore`, now take an
  `AclChange` as their first argument. Production callers use these methods,
  not the older overloads retained for tests.
- `EntSecurityContext` implementations must implement
  `isSessionPrincipalExternal()`. It describes the authenticated identity
  and must not change when the session assumes a service account. Forwarding
  contexts must forward this method too.

#### Service account creation

In QuestDB Enterprise 4.2.1 and later,
[`CREATE SERVICE ACCOUNT IF NOT EXISTS`](/docs/query/sql/acl/create-service-account/)
leaves an existing account unchanged. Before 4.2.1, the statement could assign
an existing account to the statement's owner with grant option. Ownership is
now assigned only when the statement creates the account. An invalid owner is
rejected before any changes, even when the account already exists.

Update provisioning scripts that relied on `IF NOT EXISTS ... OWNED BY` to
assign an existing account. Use
[`GRANT ASSUME SERVICE ACCOUNT ... WITH GRANT OPTION`](/docs/query/sql/acl/grant-assume-service-account/)
explicitly, from a principal authorized to grant it. Review existing
assignments with `SHOW SERVICE ACCOUNTS` for each user or group.

### Upgrading to 4.1.0

QuestDB Enterprise 4.1.0 hides tables and views from principals that hold no
permission on them, see
[object visibility](/docs/security/rbac/#object-visibility). The behavior
applies whenever access control is enabled and cannot be turned off. Check the
following before upgrading:

- Catalogue queries such as `tables()` and `SHOW TABLES` list only the objects
  a principal holds a permission on. Statements that name any other object fail
  with the missing-object error, such as `table does not exist [table=trades]`,
  instead of `Access denied`. Update clients and tests that match the old
  message.
- `reader_pool()`, `writer_pool()`, `files()`, and `glob()` with a pattern
  outside `cairo.sql.copy.root` require `SYSTEM ADMIN`. Monitoring accounts
  that call them need it, which also makes every unprotected object
  [visible](/docs/security/rbac/#visibility-rules) to them.
- Monitoring accounts that poll `tables()` or `wal_tables()`, for example to
  [detect suspended tables](/docs/operations/monitoring-alerting/#detect-suspended-tables),
  see only the tables they hold a permission on, so a suspended table hidden
  from them raises no alert. Grant such an account `SYSTEM ADMIN`, or a
  permission on every table it watches, see
  [monitoring account](/docs/security/rbac/#monitoring-account). Only
  `SYSTEM ADMIN` and `DATABASE ADMIN` holders also see the protected access
  control tables in `wal_tables()`.
- Creating a materialized or live view that calls a
  [catalogue function](/docs/query/sql/create-mat-view/#catalogue-functions),
  such as `tables()`, requires `SYSTEM ADMIN`. An existing materialized view
  that reads one through a regular view is invalidated at its first refresh.
- Existing materialized and live views that call a catalogue function in their
  own query keep refreshing, even when their creator does not hold
  `SYSTEM ADMIN`. Their refresh sees every object, so every principal with
  `SELECT` on such a view reads what the function lists, including objects
  hidden from it. Review who can read these views, and drop or rewrite the ones
  whose readers should not see every object.
- A view created on an earlier version that calls a table-name function, such
  as `table_columns('trades')`, resolves that table with the permissions of
  each reader. A reader that holds no permission on the table gets
  `table does not exist` from the view until you redefine the view after the
  upgrade, see
  [metadata functions in views](/docs/concepts/views/#metadata-functions-in-views).
- Compiled statements in the query caches are no longer shared between
  principals, so cache hit rates can drop when many principals run the same
  SQL.

#### Authentication changes in 4.1.0

QuestDB Enterprise 4.1.0 checks credentials more strictly. Before you upgrade,
check how these changes affect your users and clients:

- **HTTP sessions end with their credential.** A request that carries a
  session cookie and a credential that QuestDB rejects fails with
  `401 Unauthorized`, and ends the session, instead of being served from the
  session. A session also ends when its password changes, its REST token is
  dropped or expires, or its user is disabled or dropped. This applies to
  passwords and REST tokens, not only to OIDC. See
  [HTTP sessions](/docs/security/rbac/#http-sessions).
- **Expired OIDC tokens are rejected.** With
  `acl.oidc.groups.encoded.in.token=true`, QuestDB rejects a token that has no
  `exp` claim, or whose `exp` has passed, with 60 seconds of allowed clock
  skew. Earlier versions never checked the expiry, so a token kept working
  after it expired. A client that sends a fixed token, such as
  `token=<ID token>` in a connect string, stops working once that token
  expires, and an orphan drainer that presents an expired token sets the
  orphan's store-and-forward sender directory aside, and reports data loss, instead of draining
  it. Such a client must switch to a new token before the old one expires,
  or use a
  [rotating token provider](/docs/security/oidc/#rotating-bearer-tokens),
  available in the Java client 1.3.11 or later, the C, C++, and Rust clients
  7.3.0 or later, and the Python client 6.1.0 or later. See
  [Token validation](/docs/security/oidc/#token-validation).
- **OIDC tokens must come from the expected issuer.** With
  `acl.oidc.groups.encoded.in.token=true`, QuestDB rejects a token whose `iss`
  claim is missing or is not the expected issuer, and refuses to start without
  an expected issuer, such as with `acl.oidc.host` and no `acl.oidc.issuer`.
  With Microsoft Entra ID, v1.0 access tokens fail the check. See
  [Token validation](/docs/security/oidc/#token-validation).
- **Web Console users need a refresh token.** The session no longer keeps a
  Web Console logged in after its token expires. Without a refresh token, the
  user is logged out at that point. With Microsoft Entra ID, include
  `offline_access` in `acl.oidc.scope`. See
  [Web Console token renewal](/docs/security/oidc/#web-console-token-renewal).
- **Claim lists need every node on 4.1.0.** `acl.oidc.sub.claim` and
  `acl.oidc.groups.claim` accept comma-separated lists of claim names. Earlier
  versions read a list as one claim name, and reject every OIDC login, so in a
  replicated cluster, upgrade every node before you set a list. See
  [Fallback claim lists](/docs/security/oidc/#fallback-claim-lists).
- **Stricter claims.** A `null` or empty claim counts as missing, so a login
  that earlier versions accepted with the principal `null`, or with a group
  named `null`, is rejected. QuestDB also refuses to start with an empty
  `acl.oidc.sub.claim`, or with a claim listed in both settings: earlier
  versions started with them, then rejected every OIDC login. See
  [Startup validation](/docs/security/oidc/#startup-validation).

### QuestDB Enterprise BYOC

For QuestDB Enterprise BYOC customers, QuestDB manages the upgrade process. The
QuestDB team will reach out to coordinate when a new version is available. If
you would like to upgrade sooner, contact
[support@questdb.com](mailto:support@questdb.com).

## Downgrade QuestDB

### Downgrading from 10.3.0

1. **Drop or convert sub-hour partitioned tables.** QuestDB 10.2.0 does not
   support sub-hour partitions. Before downgrading, drop every table and
   materialized view partitioned by 5, 10, 15, 20, or 30 `MINUTES`, or copy
   its data into a table partitioned by `HOUR` or coarser. Save their DDL on
   10.3.0 first: 10.2.0 prints `PARTITION BY UNKNOWN`. If you downgrade
   without this step, 10.2.0 starts and reads these tables, but writes fail
   or suspend the table until you upgrade again.
2. **Drop live views that block a rollback.** QuestDB 10.2.0 keeps refreshing
   live views created on 10.3.0 whose window functions partition by a single
   `SYMBOL` column that the view selects, but merges view rows that share a
   timestamp and symbol, so they silently lose rows. On 10.3.0:
   1. Find these views. Their hidden deduplication keys don't show up in the
      schema. When 10.3.0 creates such a view, it logs
      `live view carries sparse publication dedup keys [view=...]`, so search
      the server log, or check `view_sql` in
      [`live_views()`](/docs/query/functions/meta/#live_views) or your
      deployment records.
   2. For each view, save its definition with `SHOW CREATE LIVE VIEW` and
      note its `view_lower_bound_timestamp` from `live_views()`.
   3. Drop the views.
3. **Unlock the database.** Restart 10.3.0 once to unlock it, following the
   [unlock steps](/docs/concepts/durability/#downgrade) on the Durability and
   commit modes page. Without the unlock, 10.2.0 does not start.
4. **Start 10.2.0.** The remaining live views rebuild from their base tables.
   Rows dropped on upgrade do not come back. Views invalidated by the upgrade
   become valid again.
5. **Recreate the dropped live views** from the saved definitions, as
   described in
   [Stopped vs invalidated views](/docs/concepts/live-views/#stopped-vs-invalidated-views).

### Downgrading from QuestDB Enterprise 4.2.1 or later

QuestDB Enterprise 4.2.1 and later lock every table they write against
earlier releases. To go back to 4.1.0 or earlier, unlock the database first,
following the [unlock steps](/docs/concepts/durability/#downgrade) on the
Durability and commit modes page.

To go back from QuestDB Enterprise 4.2.2 or later, first drop the live views
that block a rollback, as in step 2 of
[Downgrading from 10.3.0](#downgrading-from-1030). Before dropping them, also
save their grants with `SHOW CREATE DATABASE INCLUDE (PERMISSIONS)`, and
restore the grants when you recreate the views.

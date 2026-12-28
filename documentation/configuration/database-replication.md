---
title: Replication
description: Configuration settings for database replication in QuestDB Enterprise.
---

:::note

Replication is [Enterprise](/enterprise/) only.

:::

Replication enables high availability clusters by streaming WAL segments to an
object store, where replica instances pick them up. These settings control
the primary's upload behavior, replica polling, object store request handling,
and WAL cleanup.

For setup instructions, see the
[replication operations](/docs/high-availability/setup/) guide.

For an overview of the concept, see the
[replication concept](/docs/high-availability/overview/) page.

For a tuning guide, see the
[replication tuning guide](/docs/high-availability/tuning/).

## General

### replication.destination.max.local.wal.bytes

- **Default**: `10G` (10 GiB)
- **Reloadable**: yes

The most local WAL the primary keeps for one named location that has not
received it yet, for example while the location cannot be reached, counting
only the tables that also replicate to `default`. Past the cap, the primary
stops keeping that WAL for the location, which turns `LAGGING_RELEASED`, or
stays `UNREACHABLE` if the primary never started uploading to it. Once the
location can be reached again, it catches up from `default`. Tables
without `default` keep their local WAL whatever the cap, and a node without
`replication.object.store` applies no cap. `0` disables the cap. See
[Named destinations follow default](/docs/high-availability/replication-destinations/#named-destinations-follow-default).

### replication.disabled.tables

- **Default**: none
- **Reloadable**: yes

Comma-separated list of table names to exclude from replication. Listed tables
stay local to the node: the primary does not upload their WAL, and replicas do
not download it. Everything else replicates as usual.

Because the setting is reloadable, a table can be taken out of replication, or
put back, without restarting the instance.

The setting applies to one node only. To choose where a table replicates for
the whole cluster, use
[replication destinations](/docs/high-availability/replication-destinations/).

### replication.location.&lt;name&gt;.backup.object.store {#replicationlocationnamebackupobjectstore}

- **Default**: none
- **Reloadable**: yes

Optional backup object store for a named location `<name>` declared in
[`replication.locations`](#replicationlocations), used when following another
QuestDB's `default` replication store (whose backups live in its
`backup.object.store` rather than under `<location>/backup/`). Mirrors can be
added as `replication.location.<name>.backup.object.store.1` through `.9`. The
value is sensitive and supports `.file` secret files and environment variables
`QDB_REPLICATION_LOCATION_<NAME>_BACKUP_OBJECT_STORE` (with optional `_1`–`_9`
and `_FILE` suffixes).

Each backup store must point to a place distinct from every WAL replication
location and from the location's other backup mirrors. Setting this property
marks `<name>` as a **read-only source** for
[`CREATE REMOTE TABLE`](/docs/query/sql/create-remote-table/),
[`ALTER TABLE RESUME REMOTE`](/docs/query/sql/alter-table-resume-remote/), and
[`RESTORE TABLE`](/docs/query/sql/restore-table/): it cannot be used as a write
destination (`REPLICATE TO`, `SET REPLICATION`,
`replication.new.tables.replicate.to`, `BACKUP TABLE`, `BACKUP FORGET INSTANCE`,
`_backup_restore`, or `_recover_point_in_time`). `reload_config()` can add,
change, or remove these backup stores on unused locations and remote sources,
and refuses adding them to a location in use as a destination.

### replication.location.&lt;name&gt;.object.store {#replicationlocationnameobjectstore}

- **Default**: none
- **Reloadable**: yes

The connection string of the named location `<name>` declared in
[`replication.locations`](#replicationlocations), including its root. It takes
the same parameters as [`replication.object.store`](#replicationobjectstore).
The value is sensitive, like `replication.object.store`. As an environment
variable, use `QDB_REPLICATION_LOCATION_<NAME>_OBJECT_STORE`, for example
`QDB_REPLICATION_LOCATION_ARCHIVE_OBJECT_STORE`. To read the value from a
secret file, add `.file` to the key, or `_FILE` to the environment variable.

Every declared name needs a connection string, and every connection string
needs a declared name, or the node refuses to start. `replication.object.store`
and the named locations must all point to different places.

A location is identified by its store type, bucket or container, root, region,
endpoint and `account_name`. The nodes that may be promoted must give a
location the same identity as the primary; credentials and other parameters
may differ. A reload may change the identity of a location only when no table
replicates to it or follows it, or when this node shows it as
`CONFIG_MISMATCH`. Changing credentials or options without changing the
identity is accepted by `reload_config()` for remote-table sources, unused
locations, and destinations with no running uploader (`UNREACHABLE` or
`CONFIG_MISMATCH`); while a destination uploader is active or starting,
`reload_config()` refuses options changes — restart the node or switch roles
instead.

### replication.locations

- **Default**: none
- **Reloadable**: yes

Comma-separated names of the named replication locations, the object stores
besides `default` that tables can
[replicate to](/docs/high-availability/replication-destinations/), or that
[remote tables](/docs/query/sql/create-remote-table/) read from. For example,
`archive,edge1`. A name holds lowercase letters, digits and underscores, at
most 63 characters. `default` and `none` are reserved. A reload can add a
location, and remove one that no table replicates to or follows.

Replicas need no named locations: they read only `default`. Declare them on
the primary and on the nodes that may be promoted.

A node with named locations and no `replication.object.store` can run as a
primary without replicas, writing only to its named locations, such as an edge
node.

### replication.new.tables.replicate.to

- **Default**: `default`
- **Reloadable**: yes

The destinations of a table or materialized view created without a
`REPLICATE TO` clause, including the tables that QWP and ILP create on first
write, and tables converted to WAL. Written like the `REPLICATE TO` clause but
without parentheses: `default`, `none`, or a comma-separated list such as
`default,archive`. On a node with `replication.object.store`, a list without
`default` must end in `without ha`, such as `archive without ha`; without
`replication.object.store`, `without ha` is optional. Names and keywords are
case-insensitive. Each name must be `default` or a declared location, and
`none` must stand alone, or the node refuses to start. A location listed here
cannot be the source of a remote table.

On a node without `replication.object.store` (such as an edge node), leaving
this property unset keeps the default `default`, which means tables created
without `REPLICATE TO` replicate nowhere; set it explicitly to the named
location(s) you want new tables to use.

The value applies when a table is created; changing it does not affect
existing tables. Set it the same way on every node that may be promoted, or new
tables go elsewhere after a failover.

### replication.object.store

- **Default**: none
- **Reloadable**: no

A configuration string for connecting to an object store. The format is
`scheme::key1=value;key2=value2;…`. Ignored if replication is disabled.

For a store fronted by a private, internal, or self-signed CA, the string also
accepts the `ca_cert_file` and `ca_builtin_roots` TLS parameters. See
[TLS with a private or self-signed CA](/docs/high-availability/setup/#tls-with-a-private-or-self-signed-ca).

From QuestDB Enterprise 5.0.0, HTTPS object store connections offer the
`X25519MLKEM768` post-quantum hybrid key exchange by default. To disable it for
stores behind proxies or load balancers that mishandle larger ClientHello
messages, add `tls_post_quantum=false;`. See
[TLS post-quantum key exchange](/docs/high-availability/setup/#tls-post-quantum-key-exchange).

From QuestDB Enterprise 4.2.1, an S3-compatible store must support or ignore
the `If-Match` and `If-None-Match` headers on `PutObject`, or a primary cannot
start or be promoted. See
[S3-compatible stores](/docs/high-availability/setup/#s3-compatible-stores).

### replication.role

- **Default**: `none`
- **Reloadable**: no

Defaults to `none` for stand-alone instances. To enable replication, set to
one of: `primary`, `replica`. Values are case-insensitive.

This is the role the instance boots into. Since QuestDB Enterprise 3.3.3 the
role can also be switched at runtime with
[`SWITCH ROLE`](/docs/query/sql/switch-role/), which does not update this
setting.

:::danger

After a runtime switch, set `replication.role` to the new role on both nodes
before either of them restarts. A demoted node that restarts with
`replication.role=primary` can come back as a second primary on the same object
store, and a promoted node that restarts with `replication.role=replica`
silently demotes itself. See
[Restarts](/docs/high-availability/failover/#restarts).

:::

`primary-catchup-uploads` is a one-shot maintenance value: the instance starts
as a primary, uploads every pending transaction, and exits. It is used by the
restart-based
[planned primary migration](/docs/high-availability/disaster-recovery/#planned-primary-migration).

### replication.summary.interval

- **Default**: `1m`
- **Reloadable**: no

Frequency for printing replication progress summary in the logs.

## Primary settings

### cairo.wal.segment.rollover.size

- **Default**: `2097152`
- **Reloadable**: no

The size of the WAL segment before it is rolled over. Default is 2 MiB.
Defaults to `0` unless `replication.role=primary` is set.

### cairo.writer.command.queue.capacity

- **Default**: `32`
- **Reloadable**: no

Maximum writer ALTER TABLE and replication command capacity. Shared between
all tables.

### replication.primary.checksum

- **Default**: service-dependent
- **Reloadable**: no

Whether a checksum should be calculated for each uploaded artifact. Required
for some object stores. Options: `never`, `always`.

### replication.primary.compression.level

- **Default**: `1`
- **Reloadable**: no

Zstd compression level. Valid values are from 1 to 22.

### replication.primary.compression.threads

- **Default**: calculated (half the number of CPU cores)
- **Reloadable**: no

Maximum number of threads used to perform file compression operations before
uploading to the object store.

### replication.primary.sequencer.part.txn.count

- **Default**: `5000`
- **Reloadable**: no

Sets the transaction chunking size for each compressed batch. Smaller is
better for constrained networks but more costly.

### replication.primary.throttle.window.duration

- **Default**: `10000`
- **Reloadable**: no

The millisecond duration of the sliding window used to process replication
batches.

### replication.primary.upload.truncated

- **Default**: `true`
- **Reloadable**: no

Skip trailing, empty column data inside a WAL column file.

## Replica settings

### replication.replica.poll.interval

- **Default**: `1000`
- **Reloadable**: no

Millisecond polling rate for a replica instance to check for new changes.

## Request settings

### replication.requests.base.timeout

- **Default**: `10s`
- **Reloadable**: no

Replication upload/download request timeout.

### replication.requests.buffer.size

- **Default**: `32768`
- **Reloadable**: no

Buffer size used for object-storage downloads.

### replication.requests.max.batch.size.fast

- **Default**: `64`
- **Reloadable**: no

Number of parallel requests allowed during the fast process (non-resource
constrained).

### replication.requests.max.batch.size.slow

- **Default**: `2`
- **Reloadable**: no

Number of parallel requests allowed during the slow process (error/resource
constrained path).

### replication.requests.max.concurrent

- **Default**: `0`
- **Reloadable**: no

Limit on the number of concurrent object store requests. `0` means unlimited.

### replication.requests.min.throughput

- **Default**: `262144`
- **Reloadable**: no

Expected minimum network speed for replication transfers. Used to expand the
timeout and account for network delays.

### replication.requests.retry.attempts

- **Default**: `3`
- **Reloadable**: no

Maximum number of times to retry a failed object store request before logging
an error and reattempting later after a delay.

### replication.requests.retry.interval

- **Default**: `200`
- **Reloadable**: no

How long to wait in milliseconds before retrying a failed operation.

## Metrics

### replication.metrics.dropped.table.poll.count

- **Default**: `10`
- **Reloadable**: no

How many scrapes of the Prometheus metrics endpoint before dropped tables
will no longer appear.

### replication.metrics.per.table

- **Default**: `true`
- **Reloadable**: no

Enable per-table replication metrics on the Prometheus metrics endpoint.

## WAL cleaner

The WAL cleaner removes obsolete WAL data from object storage after it has
been consumed by all replicas and retained for the configured backup window.
The `replication.primary.cleaner.*` settings apply to each
[replication destination](/docs/high-availability/replication-destinations/#wal-cleanup)
separately.

### replication.primary.cleaner.backup.instance.stale.ttl

- **Default**: `336h` (14 days)
- **Reloadable**: no

How long a backup instance may go without a backup before the WAL cleaner
stops waiting for it. After this time since the instance's newest backup, the
cleaner ignores it for a table, as long as another instance that is not stale
has a full window of newer backups of the table. Its backups stay where they
are. `0` disables the TTL. To ignore an instance at once, use
[`BACKUP FORGET INSTANCE`](/docs/query/sql/backup/#backup-forget-instance). See
[Instances that stop taking backups](/docs/high-availability/wal-cleanup/#instances-that-stop-taking-backups).

### replication.primary.cleaner.backup.window.count

- **Default**: `backup.cleanup.keep.latest.n` or `5`
- **Reloadable**: no

Minimum complete backups/checkpoints per instance before cleanup starts.
Defaults to `backup.cleanup.keep.latest.n` if backups are enabled, otherwise
`5`.

### replication.primary.cleaner.checkpoint.source

- **Default**: `true`
- **Reloadable**: no

Use checkpoint history as a cleanup trigger source.

### replication.primary.cleaner.delete.concurrency

- **Default**: 4 to 12 (auto)
- **Reloadable**: no

Concurrent deletion tasks. Derived from `replication.requests.max.concurrent`.
Range: 4 to 32.

### replication.primary.cleaner.dropped.table.cooloff

- **Default**: `1h`
- **Reloadable**: no

Wait time after `DROP TABLE` before removing the table's data from object
storage. Guards against clock skew.

### replication.primary.cleaner.enabled

- **Default**: `true`
- **Reloadable**: no

Master switch for the WAL cleaner.

### replication.primary.cleaner.interval

- **Default**: `10m`
- **Reloadable**: no

Time between cleanup cycles. Range: 1s to 24h.

### replication.primary.cleaner.max.requests.per.second

- **Default**: service-dependent
- **Reloadable**: no

Rate limit for object store delete requests. Set to `0` for unlimited.
Range: 0 to 10000.

### replication.primary.cleaner.progress.write.interval

- **Default**: `5s`
- **Reloadable**: no

How often progress is persisted during a cleanup cycle. Lower values mean
less re-work after a crash but more writes. Range: 100ms to 60s.

### replication.primary.cleaner.retry.attempts

- **Default**: `20`
- **Reloadable**: no

Retries for transient object store failures during cleanup. Range: 0 to 100.

### replication.primary.cleaner.retry.interval

- **Default**: `2s`
- **Reloadable**: no

Delay between cleanup retries. Range: 0 to 5m.

## Checkpoint history

### checkpoint.history.enabled

- **Default**: `true` (when replication is enabled)
- **Reloadable**: no

Enable the checkpoint history tracker. Requires replication.

### checkpoint.history.keep.count

- **Default**: `100`
- **Reloadable**: no

Maximum checkpoint records retained per instance.

### checkpoint.history.long.retry.interval

- **Default**: `1m`
- **Reloadable**: no

Retry interval for syncing checkpoint history to the object store after burst
retries fail.

## Native I/O threads

### native.async.io.threads

- **Default**: half the CPU cores, at least `1`
- **Reloadable**: no

The number of async (network) I/O threads used for replication. The default
should be appropriate for most use cases.

### native.max.blocking.threads

- **Default**: twice the CPU cores, at least `4`
- **Reloadable**: no

Maximum number of threads for parallel blocking disk I/O read/write
operations for replication. These threads are ephemeral: spawned as needed
and shut down after a short idle period. They are not CPU-bound, hence the
relatively large count. The default should be appropriate for most use cases.

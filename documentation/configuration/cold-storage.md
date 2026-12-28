---
title: Cold storage
description:
  Configuration settings for QuestDB Enterprise cold storage, covering the
  object store connection, roles, upload, read path, garbage collection, and
  late rows with their compaction.
---

:::note

Cold storage is [Enterprise](/enterprise/) only.

:::

[Cold storage](/docs/concepts/cold-storage/) moves historical partitions to an object store as Parquet and serves them with range reads. These settings control the store connection, which instance owns write access, how partitions are uploaded, how cold reads fetch and cache bytes, when remote objects are reclaimed, whether partitions keep late rows, and how maintenance compacts them.

Cold storage runs on its own dedicated async runtime, isolated from WAL, backup, and replication I/O.

None of these settings are reloadable: changing any of them requires a restart.

While `cold.storage.enabled` is `false`, `cold.storage.*` keys are skipped entirely during configuration parsing, so a malformed value cannot prevent startup with the feature off. The `delta.*` keys are always parsed: an invalid value stops startup even with cold storage disabled.

The partition lifecycle itself is driven by the shared storage policy worker pool. See [Storage policy configuration](/docs/configuration/storage-policy/) for `storage.policy.*`.

## General

### cold.storage.enabled

- **Default**: `false`
- **Reloadable**: no

Master switch. When `false`, cold storage is inert and all other `cold.storage.*` keys are ignored.

Turning it off keeps cold partitions in their tables, but queries that read them fail, and `DROP LOCAL` deletes the partitions with [late rows](/docs/concepts/cold-storage-late-rows/) whose base is still local, with those rows. See [Disabling cold storage](/docs/operations/cold-storage/#disabling-cold-storage).

### cold.storage.linked.object.stores

- **Default**: empty
- **Reloadable**: no

Connection strings of the roots that a database restored onto a new root, for example by [point-in-time recovery](/docs/operations/point-in-time-recovery/#cold-storage), reads its inherited cold partitions from. Entries are comma-separated `<root_id>=<connection string>` pairs, so a connection string here cannot contain a comma:

```ini
cold.storage.linked.object.stores=<root_id>=s3::bucket=old-bucket;root=cold;region=eu-west-1;
```

`<root_id>` is the UUID that instances of the source database log as `rootId` in `loaded the cold storage root's identity [...]`, and that a restore missing an entry names in its error. Without an entry, an instance opens the root at its recorded location with its ambient credentials and default TLS settings (including hybrid post-quantum key exchange), which works only on S3 or GCS without a custom `endpoint`, `ca_cert_file`, `role_arn`, or [`tls_post_quantum=false`](/docs/high-availability/setup/#tls-post-quantum-key-exchange). Set the same entries on every instance of the database.

The value is sensitive, and can be loaded from a file with `QDB_COLD_STORAGE_LINKED_OBJECT_STORES_FILE`.

### cold.storage.object.store

- **Default**: none, required when cold storage is enabled
- **Reloadable**: no

Object store connection string, using the same syntax as `replication.object.store` and `backup.object.store`:

```ini
cold.storage.object.store=s3::bucket=my-bucket;root=cold;region=eu-west-1;
cold.storage.object.store=azblob::endpoint=https://acct.blob.core.windows.net;container=data;root=cold;account_name=acct;
cold.storage.object.store=gcs::bucket=my-bucket;root=cold;
cold.storage.object.store=fs::root=/mnt/cold/final;atomic_write_dir=/mnt/cold/scratch;
```

Use a root dedicated to one database: an instance of another database refuses it with [`ER010`](/docs/troubleshooting/error-codes/#er010). Prefer instance roles or workload identities over embedded credentials. The value can be loaded from a file with `QDB_COLD_STORAGE_OBJECT_STORE_FILE`.

The format is `scheme::key1=value1;key2=value2;` and is shared by every QuestDB object store setting, so provider setup is documented once. For the store's requirements, such as conditional requests, see [Prepare the object store root](/docs/operations/cold-storage/#1-prepare-the-object-store-root). For bucket creation and credentials, see [Configure object storage](/docs/high-availability/setup/#1-configure-object-storage); the connection strings shown there apply unchanged here.

For a store fronted by a private, internal, or self-signed CA, the string also accepts the `ca_cert_file` and `ca_builtin_roots` TLS parameters. See [TLS with a private or self-signed CA](/docs/high-availability/setup/#tls-with-a-private-or-self-signed-ca).

From QuestDB Enterprise 5.0.0, HTTPS object store connections offer the `X25519MLKEM768` post-quantum hybrid key exchange by default. To disable it for stores behind proxies or load balancers that mishandle larger ClientHello messages, add `tls_post_quantum=false;`. See [TLS post-quantum key exchange](/docs/high-availability/setup/#tls-post-quantum-key-exchange).

### cold.storage.role

- **Default**: `refresher`
- **Reloadable**: no

The role this instance boots into, either `manager` or `refresher`. Designate exactly **one** instance in the cluster as `manager`; it owns uploads, catalog and manifest writes, and remote garbage collection.

The role is independent of the replication primary and replica roles, and is enforced at runtime by a lock at the object store root. A second instance configured as `manager` finds the foreign lock and starts as a refresher rather than competing.

The live role can be moved at runtime with [`SWITCH COLD STORAGE ROLE`](/docs/query/sql/switch-cold-storage-role/), but a hot-switched role reverts to this value on restart.

## Runtime

### cold.storage.async.io.threads

- **Default**: half the CPU cores, at least `1`
- **Reloadable**: no

Threads of the cold storage runtime that run object store requests and other asynchronous I/O.

### cold.storage.max.blocking.threads

- **Default**: twice the CPU cores, at least `4`
- **Reloadable**: no

Maximum number of threads the cold storage runtime starts for blocking work, such as local disk I/O. They start on demand and stop when idle.

## Garbage collection

### cold.storage.gc.enabled

- **Default**: `true`
- **Reloadable**: no

Whether the manager reclaims remote objects for partitions the table no longer references. This is the only path that physically deletes remote data, and it should stay enabled during normal operation. Disable it temporarily when promoting a replica to manager and replica catch-up cannot be verified.

### cold.storage.gc.partition.grace.period

- **Default**: `30m`
- **Reloadable**: no

How long a partition stays marked for deletion before its objects are removed. The window lets in-flight readers drain, and lets WAL apply restore a partition that a lagging replica-turned-manager has not caught up on. Must be at most 24 hours: a larger value stops startup.

The same grace applies to a base replaced by a newer upload or a compaction, and a [pinned](/docs/operations/cold-storage/#pins) base outlives it. Set both grace periods above the longest time an instance may stay stopped or behind on replication: until it catches up, such an instance fails reads of the partitions dropped or replaced meanwhile.

### cold.storage.gc.table.grace.period

- **Default**: `60m`
- **Reloadable**: no

How long a dropped table's objects are retained before removal. The table's local files go once the catalog records the drop. A [pinned](/docs/operations/cold-storage/#pins) base, and the table's manifest, outlive this period. Must be at most 7 days: a larger value stops startup. Size it as advised under [`cold.storage.gc.partition.grace.period`](#coldstoragegcpartitiongraceperiod).

## Catalog and manifests {#catalog}

### cold.storage.catalog.refresh.interval

- **Default**: `10s`
- **Reloadable**: no

How often a refresher polls the cold table catalog for a generation change. This bounds how quickly a refresher notices new remote partitions.

### cold.storage.hive.symlinks.enabled

- **Default**: `false`
- **Reloadable**: no

Whether the manager maintains Hive `SymlinkTextInputFormat` manifests (`<table dir>/_symlink_format_manifest/<Hive partition path>/manifest`) and per-table indexes (`<table dir>/_symlinks.msgpack`) over cold partitions, so Athena, Trino, Presto, and Redshift Spectrum can query the cold tier as a Hive-partitioned table. See [Object store layout](/docs/concepts/cold-storage/#object-store-layout).

Set the same value on every instance that can become the manager: garbage collection keeps a base while a symlink file may name it and for `cold.storage.gc.partition.grace.period` after, whereas a manager with this setting off lets garbage collection delete those bases. Disabling it leaves existing symlink files and indexes in place. With this setting enabled, an object store without a URI external engines can use (such as an in-memory store, or an Azure store whose endpoint is not `<account>.blob.<suffix>`) stops startup.

### cold.storage.manifest.flush.interval

- **Default**: `1s`
- **Reloadable**: no

How often the manager writes pending partition state changes to the table manifests in the object store. Changes within one interval are written together, so this bounds how long a change waits before it is durable. Must be greater than `0`.

## Upload

### cold.storage.max.concurrent.uploads

- **Default**: `10`
- **Reloadable**: no

How many cold storage transfers run at once across the whole instance. Rehydrates, which download a sealed cold partition back after its `DROP LOCAL` was lengthened, may use up to half of it, at least one.

The upload bandwidth must exceed this value multiplied by `cold.storage.object.store.upload.requests.min.throughput`, 256 KiB/s by default. Otherwise large uploads can repeatedly time out and stop cold offload from progressing; lower the concurrency on slower links.

### cold.storage.multipart.part.size

- **Default**: `67108864` (64 MiB)
- **Reloadable**: no

Multipart upload part size, in bytes. Must be between 5 MiB and 5 GiB.

### cold.storage.policy.cold.switch.lease.interval

- **Default**: `1m`
- **Reloadable**: no

How long the storage policy waits for a step it started on a partition, such as a cold switch, to apply before it starts that step again. Set it above the time such a step normally takes; a step started twice applies once. Must be greater than `0` and at most 76 hours.

### cold.storage.policy.max.partitions.in.flight.per.table

- **Default**: `8`
- **Reloadable**: no

Per table, how many partitions upload at once, and separately how many rehydrate at once, so one table cannot take every transfer. `0` removes the cap.

### cold.storage.policy.rehydrate.retry.interval

- **Default**: `5m`
- **Reloadable**: no

How long a failed rehydrate waits before it is retried. `0` retries without waiting. Must be at most 76 hours.

### cold.storage.upload.settle.interval

- **Default**: `5m`
- **Reloadable**: no

Debounce between re-uploads of a partition that a later out-of-order write re-dirtied. The initial upload is immediate; only re-uploads are debounced, which rate-limits a churning historical partition to one upload per window. `0` disables the debounce.

## Late rows

### cold.storage.delta.enabled

- **Default**: `true` (when `cold.storage.enabled=true`)
- **Reloadable**: no

Whether the cold partitions of WAL tables keep [late rows](/docs/concepts/cold-storage-late-rows/) after `DROP LOCAL`, instead of being sealed. On a table with deduplication, late rows are [deduplicated](/docs/concepts/cold-storage-late-rows/#deduplication). Read only with `cold.storage.enabled=true`; without cold storage it stays off. Set the same value on every instance. During a rolling upgrade from an earlier release, set this to `false` on each upgraded instance until every instance runs QuestDB Enterprise 5.0. Turning it off stops new switches, but existing [Delta partitions](/docs/concepts/cold-storage-late-rows/#delta-partitions) stay. See [Before you enable late rows](/docs/concepts/cold-storage-late-rows/#before-you-enable-late-rows).

## Maintenance

These settings control the background [compaction](/docs/concepts/cold-storage-late-rows/#compaction) that merges late rows and moves them into new Parquet bases. To compact on demand, use [`ALTER TABLE COMPACT`](/docs/query/sql/alter-table-compact/).

### delta.maintenance.base.abort.on.memory.pressure

- **Default**: `true`
- **Reloadable**: yes

Whether a base compaction fails when the RSS memory limit, set by [`ram.usage.limit.bytes`](/docs/configuration/cairo-engine/#ramusagelimitbytes) or [`ram.usage.limit.percent`](/docs/configuration/cairo-engine/#ramusagelimitpercent), refuses its reads. With `false`, the compaction merges the rows of such a timestamp one row group at a time instead, which is slower.

### delta.maintenance.base.delta.ratio

- **Default**: `0.25`
- **Reloadable**: no

The manager writes a new base for a partition once its late rows reach this fraction of the size of its base, and at least `delta.maintenance.base.min.delta.bytes`. Must be finite and `0` or greater.

### delta.maintenance.base.memory.percent

- **Default**: `50`
- **Reloadable**: yes

The most memory that the reads of one base compaction may hold, as a percentage of the RSS memory limit. `0` sets no cap. Rows that share a timestamp across row groups and do not fit are merged one row group at a time, and a compaction that does not fit otherwise fails and is retried. Each compaction reads the value when it starts. Must be from `0` to `100`.

### delta.maintenance.base.min.delta.bytes

- **Default**: `128M`
- **Reloadable**: no

The least amount of late rows, in bytes as stored on local disk, for which the manager writes a new base in the background. Must be `0` or greater.

### delta.maintenance.base.retry.delay

- **Default**: `30s`
- **Reloadable**: no

How long a refused or failed base compaction waits before its retry. Must be greater than `0`.

### delta.maintenance.base.worker.count

- **Default**: half the CPU cores, at least `1`
- **Reloadable**: no

Threads of the pool that writes and installs new bases. Must be greater than `0`.

### delta.maintenance.hint.delay

- **Default**: `2s`
- **Reloadable**: no

How long maintenance waits after a write before it visits the table, so that several writes are handled together. Must be `0` or greater.

### delta.maintenance.sweep.interval

- **Default**: `5m`
- **Reloadable**: no

How often maintenance visits every table with late rows. It bounds how soon a partition that keeps late rows becomes remotely served after `DROP LOCAL`. Must be greater than `0`.

### delta.maintenance.worker.count

- **Default**: half the CPU cores, at least `1`
- **Reloadable**: no

Threads of the pool that merges runs of late rows on local disk. Must be greater than `0`.

## Read path

### cold.storage.read.coalesce.max.gap

- **Default**: `0`
- **Reloadable**: no

Largest byte gap that may be bridged when merging two chunk reads into one range request. `0` merges only adjacent chunks, so no unselected bytes are ever fetched. Raising it trades wasted bytes for fewer requests. Must be `0` or greater.

### cold.storage.read.coalesce.max.span

- **Default**: `67108864` (64 MiB)
- **Reloadable**: no

Upper bound, in bytes, on the span of a single coalesced range request. A lone chunk larger than this is never split. `0` disables coalescing, producing one request per chunk.

### cold.storage.read.max.in.flight

- **Default**: `64`
- **Reloadable**: no

Cap on concurrent cold read chunk downloads.

### cold.storage.read.max.pending.batches

- **Default**: `10000`
- **Reloadable**: no

Cap on the cold read batches waiting for downloads at once on this instance. When it is reached, a query that needs chunks not yet downloaded fails at once with `cold-storage backpressure exceeded: too many pending batches` rather than waiting.

## Object store requests

A transfer times out once it runs longer than its base timeout plus the time its bytes take at its minimum throughput, so a large transfer gets more time.

### cold.storage.object.store.download.requests.base.timeout

- **Default**: `30000` (milliseconds)
- **Reloadable**: no

Base timeout of a download from the object store, cold reads and rehydrates included. Must be greater than `0`.

### cold.storage.object.store.download.requests.min.throughput

- **Default**: `262144` (bytes per second)
- **Reloadable**: no

Minimum average throughput a download must keep. `0` leaves only the base timeout.

### cold.storage.object.store.requests.per.second

- **Default**: `0`
- **Reloadable**: no

Client-side request rate limit against the object store. `0` disables the limit.

### cold.storage.object.store.requests.retry.attempts

- **Default**: `3`
- **Reloadable**: no

Retries beyond the initial attempt on transient transport errors.

### cold.storage.object.store.requests.retry.interval

- **Default**: `5s`
- **Reloadable**: no

Base interval between retries, jittered by plus or minus 20 percent.

### cold.storage.object.store.upload.requests.base.timeout

- **Default**: `30000` (milliseconds)
- **Reloadable**: no

Base timeout of an upload to the object store. Must be greater than `0`.

### cold.storage.object.store.upload.requests.min.throughput

- **Default**: `262144` (bytes per second)
- **Reloadable**: no

Minimum average throughput an upload must keep. `0` leaves only the base timeout. See [`cold.storage.max.concurrent.uploads`](#coldstoragemaxconcurrentuploads) for sizing it against the link.

## Advanced late-row storage

These settings tune how late rows are stored on local disk. The defaults suit most deployments.

### delta.catalog.validation

- **Default**: `crc`
- **Reloadable**: no

Optional checks when QuestDB writes and opens the local catalog and data files of a partition's late rows: `crc` to write and verify CRC32C checksums, or `none` to skip them. Existing catalogs written without checksums stay readable, and switching the setting either way is safe for existing data. Structural checks always run.

### delta.index.sort.max.bytes

- **Default**: `64M`
- **Reloadable**: no

Requested working-set memory allowance for online residual index builds of late rows before the writer spills sorted parts to disk. Draws from the engine-wide pool (`delta.index.sort.total.max.bytes`), which can grant less under contention. Must be `8` or greater.

### delta.index.sort.restore.max.bytes

- **Default**: `2G`
- **Reloadable**: no

Requested working-set memory allowance for rebuilding residual indexes of late rows during backup restore. Shares the engine-wide pool (`delta.index.sort.total.max.bytes`). Must be `8` or greater.

### delta.index.sort.total.max.bytes

- **Default**: `4G`
- **Reloadable**: no

Aggregate extra working-set memory allowance for residual index builds of late rows across the engine. Each active build retains up to 64 KiB outside this pool so exhaustion never blocks a partition lock. `0` disables extra allowance. Must be `0` or greater.

### delta.placement.roots

- **Default**: empty
- **Reloadable**: no

Local directories that hold the late-row files, as comma-separated `<class>=<absolute directory>` entries. QuestDB writes late rows in class `0`, so `0=/mnt/fast/delta` places new late-row files under `/mnt/fast/delta` instead of the partition directory. Empty keeps them in the partition directory. Each directory must exist; an invalid entry or a missing directory stops startup. Files never move once written, so keep a directory configured while it holds files.

### delta.run.page.target.rows

- **Default**: `65536`
- **Reloadable**: no

Target number of rows per independently decodable page in a run of late rows. Must be a multiple of `1024`, from `1024` to `2147482624`.

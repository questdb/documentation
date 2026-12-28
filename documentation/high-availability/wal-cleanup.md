---
title: WAL cleanup
sidebar_label: WAL Cleanup
description:
  Configure automatic cleanup of replicated WAL data in object storage to
  control storage costs.
---

import { EnterpriseNote } from "@site/src/components/EnterpriseNote"

<EnterpriseNote>
  Automatic cleanup of replicated WAL data in object storage.
</EnterpriseNote>

QuestDB's [replication feature](/docs/high-availability/setup/) streams
write-ahead log (WAL) data from a primary node to object storage, where replica
nodes consume it. Without cleanup, this replicated WAL data accumulates
indefinitely. The **WAL cleaner** runs on the primary node and automatically
deletes data that is no longer needed, keeping storage usage under control.

Requires: QuestDB Enterprise with replication enabled.

:::warning
The WAL cleaner is enabled by default, **but it will not delete anything until
at least 5 completed backups or checkpoints exist.** Without configuring backups
or checkpoint history, and executing regular backups, WAL data accumulates
indefinitely regardless of this setting.
:::

With [replication destinations](/docs/high-availability/replication-destinations/#wal-cleanup),
the primary runs one cleaner per destination, each with the settings on this
page. This page describes the cleaner of `default`. The cleaner of a named
location works the same way, but uses only the backups in that location's
`backup/` folder and ignores checkpoint history, so the location stays
self-contained.

## Quick start

The WAL cleaner is _enabled by default_. With either backups or checkpoint
history active, no additional configuration is needed:

```ini
# server.conf (these are defaults — no action needed)
replication.primary.cleaner.enabled=true
replication.primary.cleaner.backup.window.count=5
```

It runs every 10 minutes (`replication.primary.cleaner.interval`).

The cleaner requires at least one **trigger source** with sufficient history
before it will delete anything. The two supported sources are:

- **[Enterprise backups](/docs/operations/backup/)** — the cleaner reads backup
  manifests to determine what can be safely deleted.
- **[Checkpoint integration](#checkpoint-integration)** — the cleaner reads
  `CHECKPOINT RELEASE` records synced to the replication object store.

Both sources are enabled by default when replication is active. If you only use
one backup method, the cleaner simply ignores the source that has no history.

## Verifying cleanup is running

Search the QuestDB logs for `wal::uploader::cleaner`. Each cleanup cycle logs,
for each destination, the history it read and the start of the cleanup:

```
backup history read [destination=default, participating_instances=2, stalest_instance=door-echo-yoyo, stalest_newest_backup=1771597937483926]
prune requested [c=1, destination=default, instances=2]
```

Key fields:

| Field | Meaning |
|---|---|
| `destination` | The destination this cleaner works on: `default`, or a named location. |
| `participating_instances` | Instances with at least N entries in the destination, which take part in the cleanup. |
| `stalest_instance` | The participating instance whose newest entry is the oldest. |
| `stalest_newest_backup` | That entry's timestamp, in epoch microseconds. While it stays the same across cycles, that instance holds the boundary back. |
| `instances` | Instances in the history the cleanup uses. |

If the cleaner does not have enough history to act, it logs:

```
insufficient backup history, skipping WAL cleanup [destination=default, backup_window_count=5, history={door-echo-yoyo:3, park-sugar-system:2}]
```

This means no instance has reached the N-entry threshold yet. Check that
backups or checkpoints are running successfully. The first time this happens
for a destination, the cleaner also logs a critical
`replication destination has no backups to clean its WAL by` message.

You can find a node's backup instance name by running:

```questdb-sql
SELECT backup_instance_name;
```

## Backup integration

The cleaner automatically reads your backup manifests to determine what can be
safely deleted. The backup feature must be enabled and configured on the
primary, even if you only run backups from a replica.

```ini
# server.conf (primary)
replication.role=primary
replication.object.store=...
backup.enabled=true
backup.object.store=s3::bucket=my-backup-bucket;...  # same on all cluster nodes
```

The cleaner waits until at least N complete backups exist before it starts
deleting anything. N defaults to your
[`backup.cleanup.keep.latest.n`](/docs/operations/backup/#backup-retention)
setting (itself default 5) and can be overridden with
`replication.primary.cleaner.backup.window.count`. For example, with the default
of 5 the cleaner deletes data up to and including the 5th-newest complete backup, which becomes the oldest backup from which a node can be restored into the replication cluster.

:::warning
All nodes in a replication cluster should use the **same `backup.object.store`**
connection string. The cleaner on the primary reads backup manifests from every
node to compute the cleanup boundary. If nodes back up to different object
stores, the cleaner cannot see all manifests and will not trigger correctly.
:::

## Checkpoint integration

If you take filesystem snapshots, AWS EBS volume snapshots, or use custom backup
scripts that issue `CHECKPOINT` / `CHECKPOINT RELEASE`, checkpoint history
tracking is all you need.

Both `checkpoint.history.enabled` and
`replication.primary.cleaner.checkpoint.source` default to `true` when
replication is enabled, so no extra configuration is required:

```ini
# server.conf — checkpoint history works out of the box
replication.role=primary  # or replica
replication.object.store=...
```

Checkpoint history does not need to be configured on the primary. It only needs
to be enabled on the node(s) where you actually run checkpoints. For example,
you might run a primary and two replicas, and back up both replicas but not the
primary. As long as each node that issues checkpoints is part of the same
replication cluster and has checkpoint history enabled, the cleaner on the
primary will see their checkpoint records.

Each time `CHECKPOINT RELEASE` runs on any node with checkpoint history enabled,
QuestDB records the per-table transaction state to the shared replication object
store. The cleaner uses these records the same way it uses backup manifests.

As with backups, the cleaner waits until at least N complete checkpoints exist
before deleting anything. N is controlled by
`replication.primary.cleaner.backup.window.count` (default 5).

Checkpoint records are synced to the replication object store at
`checkpoint_history/{instance_name}/history.msgpack`. If the sync fails
transiently, QuestDB retries in the background (controlled by
`checkpoint.history.long.retry.interval`).

:::note
`CHECKPOINT` itself is available in both OSS and Enterprise, but checkpoint
history tracking — the mechanism that syncs checkpoint records to the
replication object store for WAL cleanup — requires QuestDB Enterprise with
replication enabled.
:::

## How the cleanup boundary works

The cleanup boundary determines how far back you can restore. WAL data up to
and including the boundary is deleted; data after the boundary is retained. Any
[point-in-time recovery](/docs/operations/point-in-time-recovery/)
target must be **after** this boundary.

Backup manifests and checkpoint history records are stored per backup instance
name. The cleaner computes the boundary as follows:

1. For each backup instance name, collect the most recent N backups that hold
   the table, and the most recent N entries that hold it when backups and
   checkpoints are counted together. N is
   `replication.primary.cleaner.backup.window.count` (default 5).
2. Skip any instance that has fewer than N such entries. If an instance has
   taken backups of the table and none has reached N of them, the table's WAL
   is kept: checkpoints alone do not start the cleanup then.
3. From each eligible instance, take the collected entry with the lowest
   transaction of the table. The lowest across all eligible instances is the
   table's cleanup boundary: the table's WAL up to and including that
   transaction is deleted.

Each table gets its own boundary, and entries are compared by transaction, not
by time: a lagging replica's later backup can hold an earlier transaction of
the table. When only the primary takes backups, and only database backups, the
boundary is the one of the primary's Nth-newest entry.

### Example

Consider three nodes with N=5: **door-echo-yoyo** has 7 entries (Jan 1–7),
**park-sugar-system** has 6 entries (Jan 6–11), and **apple-parrot-baby** has 3
entries (Jan 10–12).

Skipped and not considered:
- **apple-parrot-baby** has only 3 entries, fewer than N=5, so it is skipped.

The following entries are considered by the algorithm:
- **door-echo-yoyo** has 7 entries. Its 5th newest entry is **Jan 3**.
- **park-sugar-system** has 6 entries. Its 5th newest entry is **Jan 7**.

Every node is caught up here, so a later entry holds a later transaction of
the table. Comparing Jan 3 (door-echo-yoyo) with Jan 7 (park-sugar-system),
Jan 3 holds the lower transaction, so the cleanup boundary falls there. All replication WAL data up to and including Jan 3 is deleted.
After cleanup, restoring from a backup older than Jan 3 (such as
door-echo-yoyo's Jan 1 or Jan 2 backups) is only possible as a standalone
instance, not as part of the replication cluster.
Any point-in-time recovery target must be **after** Jan 3.

```mermaid
---
displayMode: compact
config:
  gantt:
    useWidth: 1000
    barHeight: 30
    barGap: 6
    topPadding: 50
    bottomPadding: 40
    sidePadding: 40
    leftPadding: 200
    gridLineStartPadding: 30
    fontSize: 14
    sectionFontSize: 16
  themeVariables:
    fontFamily: sans-serif
    fontSize: 14px
---
gantt
  tickInterval 1day
  axisFormat %b %d

  section door-echo-yoyo
    B :done, milestone, d1, 2026-01-01, 0d
    B :done, milestone, d2, 2026-01-02, 0d
    B :crit, milestone, d3, 2026-01-03, 0d
    B :milestone, d4, 2026-01-04, 0d
    B :milestone, d5, 2026-01-05, 0d
    B :milestone, d6, 2026-01-06, 0d
    B :milestone, d7, 2026-01-07, 0d

  section park-sugar-system
    B :done, milestone, p1, 2026-01-06, 0d
    B :milestone, p2, 2026-01-07, 0d
    B :milestone, p3, 2026-01-08, 0d
    B :milestone, p4, 2026-01-09, 0d
    B :milestone, p5, 2026-01-10, 0d
    B :milestone, p6, 2026-01-11, 0d

  section apple-parrot-baby
    B :done, milestone, a1, 2026-01-10, 0d
    B :done, milestone, a2, 2026-01-11, 0d
    B :done, milestone, a3, 2026-01-12, 0d

    B :crit, vert, cb, 2026-01-03, 0d
```

Greyed-out entries in the diagram are not considered by the algorithm.

### Instances that stop taking backups

An instance that took N backups and then stopped, such as a replica that was
scaled down, keeps the boundary at its oldest window for good. Two settings
release it:

- After
  [`replication.primary.cleaner.backup.instance.stale.ttl`](/docs/configuration/database-replication/#replicationprimarycleanerbackupinstancestalettl),
  14 days by default since its newest entry, the cleaner ignores the instance
  for a table, as long as another instance that is not stale has N entries of
  the table newer than it. The stale instance's backups stay where they are.
  A cleaner log warning names an instance once it has taken no backup for half
  the TTL and still holds the boundary back.
- [`BACKUP FORGET INSTANCE`](/docs/query/sql/backup/#backup-forget-instance)
  ignores the instance at once, and lets backup cleanup delete its backups.

## Using both backups and checkpoints

By default, both trigger sources are active:

```ini
backup.enabled=true
checkpoint.history.enabled=true
replication.primary.cleaner.checkpoint.source=true
```

A checkpoint never pushes a backup out of the window, however often checkpoints
run: the WAL after each instance's Nth-newest backup is always kept.

Newer backups do push an older checkpoint out. A single manual checkpoint, or a
checkpoint schedule that stopped, therefore does not hold the boundary back once
the same instance has N newer entries. To restore from a checkpoint and continue
with the replicated WAL, use one of the N newest entries.

To restrict the cleaner to a single source, set
`replication.primary.cleaner.checkpoint.source=false` to ignore checkpoint
history, or disable `backup.enabled` to ignore backup manifests.

## Troubleshooting

### Storage growing despite cleaner being enabled

1. **Check that trigger sources have enough history.** The cleaner needs at
   least N entries (default 5) from at least one backup instance name. If you
   recently set up replication and have fewer than 5 backups or checkpoints, the
   cleaner has not started yet. Run `SELECT * FROM backups();` or check your
   checkpoint schedule.

2. **Check the logs.** Search for `wal::uploader::cleaner`. If you see
   `insufficient backup history, skipping WAL cleanup`, the cleaner is not
   finding enough history to act.

3. **Check for abandoned backup instance names.** A decommissioned node whose
   history remains in the object store holds the cleanup boundary back until
   its stale TTL expires. See
   [Abandoned backup instance names](#abandoned-backup-instance-names).

4. **Check for backups that stopped before they reached N.** Once an instance
   has taken a backup, checkpoints alone do not start the cleanup: it waits
   until an instance has N backups. If you took a few backups and then switched
   to checkpoints, take backups until there are N, or run
   [`BACKUP FORGET INSTANCE`](/docs/query/sql/backup/#backup-forget-instance)
   for that instance.

### Abandoned backup instance names

A decommissioned node whose history is still in the object store holds back the
cleanup boundary for the entire cluster. In the [example above](#example),
door-echo-yoyo has no entries after Jan 7. If it is decommissioned, its old
history pins the boundary to Jan 3. Without it, the boundary would advance to
Jan 7 (park-sugar-system's 5th newest entry).

The cleaner releases such an instance on its own once
[`replication.primary.cleaner.backup.instance.stale.ttl`](/docs/configuration/database-replication/#replicationprimarycleanerbackupinstancestalettl)
has passed since its newest entry, 14 days by default, see
[Instances that stop taking backups](#instances-that-stop-taking-backups).
Halfway there, the cleaner logs a warning that names it:

```
backup instance is approaching stale TTL and holding back WAL cleanup [destination=default, instance=door-echo-yoyo, stale_ttl=1209600s]
```

The `cleaner_blocking_instance` column of
[`replication_locations()`](/docs/query/functions/meta/#replication_locations)
shows the same instance. To release it at once, forget it:

```questdb-sql
BACKUP FORGET INSTANCE 'door-echo-yoyo';
```

The cleaner then ignores the instance's entries up to that moment, and backup
cleanup deletes its backups. See
[`BACKUP FORGET INSTANCE`](/docs/query/sql/backup/#backup-forget-instance).

### Cleanup boundary not advancing

If `stalest_newest_backup` in the cleaner log stays the same across cycles:

- An instance may have stopped producing new backups or checkpoints. Check that
  all active nodes are backing up on schedule.
- The N-entry threshold may be too high. Lowering
  `replication.primary.cleaner.backup.window.count` reduces how many entries
  are required before cleanup starts, but also reduces your recovery window.

### Disabling the cleaner

```ini
replication.primary.cleaner.enabled=false
```

With the cleaner disabled, WAL data accumulates indefinitely. Useful for
debugging, not recommended for production.

## Configuration reference

All settings go in `server.conf`. Defaults are tuned for typical production
use — most deployments only need the quick-start settings above.

### Core settings

| Property | Default | Description |
|---|---|---|
| `replication.primary.cleaner.enabled` | `true` | Master switch for the cleaner. |
| `replication.primary.cleaner.interval` | `10m` | Time between cleanup cycles. Range: 1s – 24h. |
| `replication.primary.cleaner.checkpoint.source` | `true` | Use checkpoint history as a cleanup trigger source. |
| `replication.primary.cleaner.backup.window.count` | `backup.cleanup.keep.latest.n` (if backups enabled) or 5 | Minimum complete backups/checkpoints per instance before cleanup starts. |
| `replication.primary.cleaner.backup.instance.stale.ttl` | `336h` (14 days) | Time without a backup after which the cleaner stops waiting for an instance. `0` disables it. |

### Performance tuning

| Property | Default | Description |
|---|---|---|
| `replication.primary.cleaner.delete.concurrency` | 4 – 12 (auto) | Concurrent deletion tasks. Derived from `replication.requests.max.concurrent`. Range: 4 – 32. |
| `replication.primary.cleaner.max.requests.per.second` | Service-dependent | Rate limit for object store requests. Set to 0 for unlimited. Range: 0 – 10000. |
| `replication.primary.cleaner.progress.write.interval` | `5s` | How often progress is persisted during a cycle. Lower = less re-work after crash, more writes. Range: 100ms – 60s. |

Default rate limits per object store:

| Service | Default | Basis |
|---|---|---|
| GCS | 500 req/s | 50% of ~1,000 write ops/s per bucket |
| Azure Blob | 10,000 req/s | 50% of ~20,000 requests/s per account |
| S3 / R2 / DO Spaces | 1,750 req/s | 50% of ~3,500 DELETE/s per prefix |
| Filesystem | 100 req/s | Conservative default for potential NFS |

### Safety settings

| Property | Default | Description |
|---|---|---|
| `replication.primary.cleaner.dropped.table.cooloff` | `1h` | Wait time after `DROP TABLE` before removing the table's data from object storage. Guards against clock skew. |
| `replication.primary.cleaner.retry.attempts` | `20` | Retries for transient object store failures. Range: 0 – 100. |
| `replication.primary.cleaner.retry.interval` | `2s` | Delay between retries. Range: 0 – 5m. |

### Checkpoint history settings

Only relevant when `checkpoint.history.enabled=true`.

| Property | Default | Description |
|---|---|---|
| `checkpoint.history.enabled` | `true` (when replication is enabled) | Enable the checkpoint history tracker. Requires replication. |
| `checkpoint.history.keep.count` | `100` | Maximum checkpoint records retained per instance. |
| `checkpoint.history.long.retry.interval` | `1m` | Retry interval for syncing to object store after burst retries fail. |

The remaining checkpoint history settings (`requests.retry.attempts`,
`requests.retry.interval`, `requests.max.concurrent`, timeouts, throughput)
default to the corresponding `replication.requests.*` values and rarely need
to be overridden.

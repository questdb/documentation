---
title: Live views
description:
  "Live view server settings: refresh workers, memory limits, in-memory tier,
  adaptive checkpoints, keyed and sparse out-of-order repairs, partition
  compaction, and the restatement guard."
---

These settings control live view SQL support, the in-memory tier, checkpoints,
out-of-order repair, partition compaction, recovery guards, and the refresh
worker pool. For a conceptual overview, see
[Live views](/docs/concepts/live-views/).

Live view refresh runs on its own worker pool, separate from the
[materialized view](/docs/configuration/materialized-views/) refresh pool. Size
it with [`live.view.refresh.worker.count`](#liveviewrefreshworkercount).

## General

### cairo.live.view.enabled

- **Default**: `true`
- **Reloadable**: no

Enables or disables SQL support and the refresh job for live views. When
disabled, `CREATE LIVE VIEW` fails with `live views are disabled`, and existing
live views are neither refreshed nor listed in
[`live_views()`](/docs/query/functions/meta/#live_views). They stay queryable as
plain tables without their in-memory tier, and the base table's WAL is no longer
retained on their behalf. Re-enabling live views rebuilds each existing view
from the applied base table, subject to
[`cairo.live.view.rebuild.restatement.guard.enabled`](#cairoliveviewrebuildrestatementguardenabled).

## In-memory tier

### cairo.live.view.in.memory.buffer.growth.bytes

- **Default**: `16777216` (16 MiB)
- **Reloadable**: no

Bytes of aged rows that the in-memory tier may hold before a refresh compacts
it. Aged rows are rows already flushed to disk and older than the view's
`IN MEMORY` window. Until this many bytes of aged rows accumulate, refresh keeps
appending in place; once they do, it swaps to a compacted buffer that evicts
them. The value therefore bounds how much RAM the tier holds beyond the
`IN MEMORY` window. A value of `0` or less compacts on every publish. Accepts a
size suffix such as `16M`.

### cairo.live.view.in.memory.buffer.initial.bytes

- **Default**: `65536` (64 KiB)
- **Reloadable**: no

Initial size of each column buffer in the in-memory tier. The tier keeps two
buffer slots, and each slot holds one buffer per output column. Accepts a size
suffix such as `64K`.

### cairo.live.view.in.memory.max

- **Default**: `3600000000` (60 minutes)
- **Reloadable**: no

Upper bound on the `IN MEMORY` retention window. A `CREATE LIVE VIEW` whose
`IN MEMORY` (or defaulted `FLUSH EVERY`) exceeds this value is rejected.

## Checkpoints

### cairo.live.view.checkpoint.adaptive.cadence.enabled

- **Default**: `true`
- **Reloadable**: no

Shortens a live view's checkpoint interval automatically based on observed
late-row depth. Applies to anchored views whose stateful window functions all
checkpoint incrementally; views using full-snapshot functions (`lag`, `rank`,
`dense_rank`, `corr`, `covar_pop`, `covar_samp`, or `EXCLUDE CURRENT ROW`
frames) keep the fixed interval.

Targets half the latest correction depth, clamped between the longer of
`FLUSH EVERY` and 1 minute and
[`cairo.live.view.checkpoint.max.duration.micros`](#cairoliveviewcheckpointmaxdurationmicros).
Set to `false` to use a fixed interval.

### cairo.live.view.checkpoint.compaction.interval

- **Default**: `0` (disabled)
- **Reloadable**: no

Number of checkpoint seals between physical compaction attempts. Compaction
repacks live state pages from sparse data segments so obsolete segments can be
reclaimed. A value of `0` disables compaction. Without compaction, a superseded
page is reclaimed only once its whole segment becomes unreferenced, so dead
bytes left behind by out-of-order repairs can accumulate. Enable it for views
that receive frequent out-of-order corrections.

### cairo.live.view.checkpoint.max.duration.micros

- **Default**: `300000000` (5 minutes)
- **Reloadable**: no

Maximum wall-clock interval, in microseconds, between head-checkpoint writes.
This caps restart and out-of-order replay work for low-rate views that do not
reach the row-count trigger, and serves as the ceiling when
[`cairo.live.view.checkpoint.adaptive.cadence.enabled`](#cairoliveviewcheckpointadaptivecadenceenabled)
is enabled.

### cairo.live.view.checkpoint.purge.interval

- **Default**: `1`
- **Reloadable**: no

Number of checkpoint seals between sweeps that delete checkpoint segments no
longer referenced by any checkpoint generation. A value of `0` disables the
periodic sweep. Unreferenced segments are then reclaimed only by the sweep that
runs once per server start, so their disk space is not released until a
restart.

### cairo.live.view.checkpoint.rows

- **Default**: `1000000`
- **Reloadable**: no

Number of live view output rows applied since the previous head checkpoint after
which the refresh worker writes a new one. Smaller values shorten restart and
out-of-order replay at the cost of more checkpoint writes. The value is also the
per-turn row budget of the initial seed sweep, so lowering it also shortens each
seed turn.

## Out-of-order repair

### cairo.live.view.checkpoint.repair.isolated.runtime.enabled

- **Default**: `true`
- **Reloadable**: no

Runs converging out-of-order repairs in a separate secondary runtime so the live
view's primary window state stays untouched. Costs one extra compiled query plan
per view that runs a converging repair. Set to `false` to reuse the primary
runtime instead.

### cairo.live.view.checkpoint.repair.keyed.replay.enabled

- **Default**: `true`
- **Reloadable**: no

Allows per-segment out-of-order repairs of closed anchor segments to scan only
the keys touched by the late rows through the base table's symbol index. On
views created with
[`cairo.live.view.checkpoint.repair.sparse.publication.enabled`](#cairoliveviewcheckpointrepairsparsepublicationenabled)
whose repaired output has unique `(timestamp, symbol)` pairs, QuestDB publishes
sparse upserts without copying untouched keys; otherwise it copies untouched
keys' rows forward from the stored segment.

Applies only when `checkpoint_keyed_scan_gate` in
[`live_views()`](/docs/query/functions/meta/#live_views) is `available`, the
affected key count fits within
[`cairo.live.view.checkpoint.repair.scan.max.keys`](#cairoliveviewcheckpointrepairscanmaxkeys),
and the cost model prices a keyed scan cheaper than a full-segment scan. Set to
`false` to always recompute the full segment from the base table.

### cairo.live.view.checkpoint.repair.keyed.scan.index.open.rows

- **Default**: `256`
- **Reloadable**: no

Cost-model weight, in base rows, for opening a symbol index during a
closed-segment keyed repair scan (each per-page-frame seek costs one sixth of
this value). Raise this value to favor full-segment scans on marginal closed
segments. Open-segment keyed resumes cap both weights at `4` rows unless this
setting implies less.

### cairo.live.view.checkpoint.repair.max.chained.boundaries

- **Default**: `256`
- **Reloadable**: no

Maximum number of existing checkpoints an out-of-order repair updates in place
before truncating the timeline above the repair point and writing a single fresh
checkpoint. Updating in place keeps nearby checkpoints available for future late
rows. Repairs also fall back to truncation when total state across the updated
checkpoints exceeds both the rows read and
[`cairo.live.view.checkpoint.repair.scan.max.keys`](#cairoliveviewcheckpointrepairscanmaxkeys).
Set to `0` or less to always truncate.

### cairo.live.view.checkpoint.repair.open.segment.keyed.replay.enabled

- **Default**: `true`
- **Reloadable**: no

Allows out-of-order repairs in the open (current) anchor segment to replay only
the keys touched by the late rows and publish sparse upserts, instead of
replaying every base row since the anchor. Applies only to unfiltered views over
non-deduplicated base tables created with
[`cairo.live.view.checkpoint.repair.sparse.publication.enabled`](#cairoliveviewcheckpointrepairsparsepublicationenabled)
enabled. Set to `false` to replay the full open segment.

### cairo.live.view.checkpoint.repair.per.segment.enabled

- **Default**: `true`
- **Reloadable**: no

Repairs each affected anchor segment individually instead of rewriting the full
time span from the oldest late row to the current frontier. Applies only to
anchored views whose stateful functions all reset at the anchor boundary
(`checkpoint_segment_repair_gate = 'available'` in
[`live_views()`](/docs/query/functions/meta/#live_views)). Set to `false` to
rewrite the combined span.

### cairo.live.view.checkpoint.repair.replay.max.rows

- **Default**: `1000000`
- **Reloadable**: no

Maximum base rows a localized out-of-order repair replays in one refresh turn. A
larger repair pauses at a timestamp-group boundary and continues in a later turn
without publishing partial output.
[`cairo.live.view.refresh.turn.max.duration.micros`](#cairoliveviewrefreshturnmaxdurationmicros)
also applies. Set to `0` or less to disable this row budget.

### cairo.live.view.checkpoint.repair.scan.max.keys

- **Default**: `100000`
- **Reloadable**: no

Maximum distinct partition keys inspected when planning a localized `ROWS`
repair or a keyed segment replay, and the minimum key cap for chained checkpoint
repairs (see
[`cairo.live.view.checkpoint.repair.max.chained.boundaries`](#cairoliveviewcheckpointrepairmaxchainedboundaries)).
Crossing the limit falls back to an unlocalized or full-segment repair. Set to
`0` or less for unlimited keys.

### cairo.live.view.checkpoint.repair.scan.max.rows

- **Default**: `1000000`
- **Reloadable**: no

Maximum base rows scanned while planning a localized `ROWS` repair or walking
late-row changes in an open-segment keyed repair (including rows discarded by
`WHERE`). Crossing the limit falls back to an unlocalized bound or a full
open-segment scan. Set to `0` or less to disable this scan budget.

### cairo.live.view.checkpoint.repair.segment.yield.enabled

- **Default**: `true`
- **Reloadable**: no

Allows a per-segment out-of-order repair to yield when it hits
[`cairo.live.view.checkpoint.repair.replay.max.rows`](#cairoliveviewcheckpointrepairreplaymaxrows)
or
[`cairo.live.view.refresh.turn.max.duration.micros`](#cairoliveviewrefreshturnmaxdurationmicros)
and resume on a later refresh turn, holding one pinned base snapshot until it
commits. Readers see the pre-repair view until publication. Set to `false` to
finish each segment repair in one turn.

### cairo.live.view.checkpoint.repair.sparse.publication.enabled

- **Default**: `true`
- **Reloadable**: no

Attaches hidden internal deduplication keys (designated timestamp and projected
partition key) to newly created single-`SYMBOL` partitioned live views so keyed
late-row repairs can publish sparse upserts instead of rewriting the full range.
Other partition key shapes never get these keys.

This is a server-wide, non-reloadable creation-time decision: existing views are
unaffected by later changes. Views with these keys apply forward commits
individually instead of coalescing them into WAL lag blocks; disable this before
creating a view if forward-commit throughput matters more than sparse late-row
repairs. See [Upgrading live views](/docs/operations/upgrade/#live-views-10-3)
for rollback rules.

## Partition compaction

### cairo.live.view.partition.compact.stale.percent

- **Default**: `50`
- **Reloadable**: no

Minimum percentage of an anchored window's partition map that must be stale
(behind the previous anchor boundary) before compaction sweeps the map. Works
together with
[`cairo.live.view.partition.compact.threshold`](#cairoliveviewpartitioncompactthreshold).
Lowering this value sweeps more often with smaller batches, reducing peak
checkpoint overhead. Set to `0` to let the count threshold decide alone.

### cairo.live.view.partition.compact.threshold

- **Default**: `100000`
- **Reloadable**: no

Minimum partition count for the sweep that drops anchored-window state behind
the previous anchor boundary. The sweep runs when the map has more than this
many partitions, at least this many are reclaimable, and the reclaimable share
meets
[`cairo.live.view.partition.compact.stale.percent`](#cairoliveviewpartitioncompactstalepercent).
Only monotonic `TIMESTAMP` anchors compact; non-monotonic or `NULL` anchors, and
`ANCHOR EXPRESSION` clauses returning `LONG` or `INT`, never compact.

## Refresh, recovery, and retries

### cairo.live.view.flush.retry.max

- **Default**: `5`
- **Reloadable**: no

Maximum number of consecutive failed refresh cycles, such as a failed flush to
the view's disk tier, before the view is marked invalid. The view is invalidated
as soon as either this count or
[`cairo.live.view.flush.retry.max.duration.micros`](#cairoliveviewflushretrymaxdurationmicros)
is exhausted. Failures caused by a transiently missing base table count only
against the duration budget. A breach of
[`cairo.live.view.refresh.memory.limit.bytes`](#cairoliveviewrefreshmemorylimitbytes)
invalidates the view without any retry.

### cairo.live.view.flush.retry.max.duration.micros

- **Default**: `60000000` (60 seconds)
- **Reloadable**: no

Maximum time, in microseconds, that a view may keep failing refresh cycles
before it is marked invalid. The duration runs from the first fault in a
streak, so a value of `0` or less invalidates the view on the second
consecutive fault rather than the first.

This setting also caps how long a restart restore, seed sweep, or rebuild waits
in `rebuild_deferred` for base-table WAL apply to catch up; if the wait exceeds
this timeout (or the setting is `0` or less), the turn fails and counts toward
the retry budget. See
[`cairo.live.view.flush.retry.max`](#cairoliveviewflushretrymax) for how the
two budgets interact.

### cairo.live.view.rebuild.restatement.guard.enabled

- **Default**: `true`
- **Reloadable**: no

Stops a full rebuild from the base table when it would drop rows the live view
still serves (for example after base TTL eviction, `DROP PARTITION`,
`DETACH PARTITION`, or `TRUNCATE`). The view keeps its existing rows and
checkpoints, reports `view_status = 'invalid'` and
`checkpoint_recovery_phase = 'rebuild_blocked'` in
[`live_views()`](/docs/query/functions/meta/#live_views), and releases its base
WAL floor.

See [Stopped vs invalidated views](/docs/concepts/live-views/#stopped-vs-invalidated-views)
for recovery options. This guard does not apply to live views over materialized
views, or to the one-off rebuild when
[upgrading from pre-10.3.0 / pre-4.2.2 checkpoints](/docs/operations/upgrade/#live-views-10-3).

### cairo.live.view.refresh.memory.limit.bytes

- **Default**: `0` (unlimited)
- **Reloadable**: yes

Per-live-view limit on tracked native memory. It covers persistent window state,
the `IN MEMORY` recent-row tier, checkpoint root builds (which can exceed 2
GiB), staging memory, and transient buffers such as Parquet row-group decode
buffers. Exceeding the limit invalidates the view immediately; recovery
requires dropping and recreating it. Process-wide out-of-memory errors are not
limit breaches and are retried instead.

This is one of the four workload
[memory limits](/docs/configuration/cairo-engine/#memory-limits) and counts
tracked native allocations only. A view acquires the limit when it is first
compiled and keeps it until it is dropped or invalidated, so the limit applies
to the view's running footprint across refreshes rather than to a single cycle.
Except for monotonic `TIMESTAMP`-anchored views that drop stale keys during
[partition compaction](#partition-compaction), persistent state grows with the
number of distinct partition keys the view has seen and does not shrink when
keys go quiet, and the in-memory tier does not shrink after a burst. A limit
sized from an early measurement can therefore be breached later without any
change in workload. A reloaded value reaches an existing view only after it is
recreated or the server restarts.

Size the limit above the refresh workload's allocation floor. In particular, a
`RANGE` frame, or a `ROWS` frame or `lag()` with `PARTITION BY`, allocates at
least one `cairo.sql.window.store.page.size` page (1 MiB by default) on its
first partition, and a Parquet-backed refresh may decode a complete row group.

### cairo.live.view.refresh.turn.max.commits

- **Default**: `64`
- **Reloadable**: no

Maximum number of base-table commits a refresh worker processes in a single turn
before yielding to other views.

### cairo.live.view.refresh.turn.max.duration.micros

- **Default**: `50000` (50 milliseconds)
- **Reloadable**: no

Maximum wall-clock time, in microseconds, a refresh worker spends on one view
per turn before yielding.

## Refresh workers

### live.view.refresh.worker.affinity

- **Default**: none
- **Reloadable**: no

Comma-separated list of CPU core indexes, one per refresh worker.

### live.view.refresh.worker.count

- **Default**: `2` on hosts with up to 8 CPU cores, `3` on up to 32 cores, `4`
  on larger hosts
- **Reloadable**: no

Number of worker threads that refresh live views. A single view is refreshed by
one worker at a time, so more workers help when several views are busy at once,
not when one view is slow.

A value of `0` turns live view refresh off. `CREATE LIVE VIEW` then fails, and
existing views behave as described for
[`cairo.live.view.enabled`](#cairoliveviewenabled) set to `false`.

### live.view.refresh.worker.haltOnError

- **Default**: `false`
- **Reloadable**: no

Flag that indicates if a refresh worker thread must stop when an unexpected
error occurs.

### live.view.refresh.worker.nap.threshold

- **Default**: `7000`
- **Reloadable**: no

Number of idle worker-loop iterations before a refresh worker naps.

### live.view.refresh.worker.sleep.threshold

- **Default**: `10000`
- **Reloadable**: no

Number of idle worker-loop iterations before a refresh worker sleeps.

### live.view.refresh.worker.sleep.timeout

- **Default**: `10ms`
- **Reloadable**: no

Sleep duration when a refresh worker has no views to refresh.

### live.view.refresh.worker.yield.threshold

- **Default**: `1000`
- **Reloadable**: no

Number of idle worker-loop iterations before a refresh worker yields.

---
title: Live views
description:
  "Live view server settings: refresh worker pool size, per-view memory limit,
  in-memory tier buffers, checkpoints, and out-of-order repair budgets."
---

These settings control live view SQL support, the refresh worker pool, and the
background refresh job that maintains live views incrementally. For a conceptual
overview, see [Live views](/docs/concepts/live-views/).

Live view refresh runs on its own worker pool, separate from the
[materialized view](/docs/configuration/materialized-views/) refresh pool. Size
it with [`live.view.refresh.worker.count`](#liveviewrefreshworkercount).

## cairo.live.view.checkpoint.adaptive.cadence.enabled

- **Default**: `true`
- **Reloadable**: no

Allows a live view to shorten its checkpoint duration cadence from observed
out-of-order correction depth. Only anchored views whose stateful window
functions all seal incrementally shorten their cadence (functions that image
their whole map, such as `lag`, `rank`, `dense_rank`, `corr`, `covar`,
`EXCLUDE CURRENT ROW` frames, and `row_number` past the window leaf budget,
keep the configured cadence). The effective duration targets half the latest
correction depth, never drops below the longer of `FLUSH EVERY` and 1 minute,
and never exceeds
[`cairo.live.view.checkpoint.max.duration.micros`](#cairoliveviewcheckpointmaxdurationmicros).
Set to `false` to keep the fixed duration cadence.

## cairo.live.view.checkpoint.compaction.interval

- **Default**: `0` (disabled)
- **Reloadable**: no

Number of checkpoint seals between physical compaction attempts. Compaction
repacks live state pages from sparse data segments so obsolete segments can be
reclaimed. A value of `0` disables compaction. Without compaction, a superseded
page is reclaimed only once its whole segment becomes unreferenced, so dead
bytes left behind by out-of-order repairs can accumulate. Enable it for views
that receive frequent out-of-order corrections.

## cairo.live.view.checkpoint.max.duration.micros

- **Default**: `300000000` (5 minutes)
- **Reloadable**: no

Maximum wall-clock interval, in microseconds, between head-checkpoint writes.
This caps restart and out-of-order replay work for low-rate views that do not
reach the row-count trigger, and serves as the ceiling when
[`cairo.live.view.checkpoint.adaptive.cadence.enabled`](#cairoliveviewcheckpointadaptivecadenceenabled)
is enabled.

## cairo.live.view.checkpoint.purge.interval

- **Default**: `1`
- **Reloadable**: no

Number of checkpoint seals between sweeps that delete checkpoint segments no
longer referenced by any checkpoint generation. A value of `0` disables the
periodic sweep. Unreferenced segments are then reclaimed only by the sweep that
runs once per server start, so their disk space is not released until a
restart.

## cairo.live.view.checkpoint.repair.isolated.runtime.enabled

- **Default**: `true`
- **Reloadable**: no

Runs converging out-of-order repairs in an isolated secondary window runtime
that holds only the keys of the repaired range, leaving the primary runtime's
state, dirty sets, and checkpoint baseline untouched. Costs one extra compiled
factory per view that runs a converging repair. Set to `false` to use the
copy-aside exchange path instead.

## cairo.live.view.checkpoint.repair.keyed.replay.enabled

- **Default**: `true`
- **Reloadable**: no

Allows a per-segment out-of-order repair of a closed anchor segment to follow
only the keys touched by the late rows through the base table's symbol index,
recomputing those keys and copying untouched keys' rows forward from the view's
stored segment. Applies only when `checkpoint_keyed_scan_gate` in
[`live_views()`](/docs/query/functions/meta/#live_views) is `available`, the
correction's key domain fits within the scan key budget, and the cost model
prices a keyed scan cheaper than a full-segment scan. Set to `false` to always
recompute the whole segment from the base table.

## cairo.live.view.checkpoint.repair.keyed.scan.index.open.rows

- **Default**: `256`
- **Reloadable**: no

Cost-model price, in base rows, charged for opening a symbol index during a
closed-segment keyed repair scan (each per-key, per-frame index seek is charged
one sixth of this value). Raising this value biases marginal closed segments
toward a full-segment scan. Only governs closed anchor segments; open-segment
keyed resumes cap both terms at 4 rows unless this setting is lowered below 24.

## cairo.live.view.checkpoint.repair.max.chained.boundaries

- **Default**: `256`
- **Reloadable**: no

Maximum number of logical checkpoint boundaries an out-of-order repair may
re-version as a chain instead of truncating the checkpoint timeline above the
repair floor and sealing a single fresh head. Keeping the chain leaves a
nearby checkpoint below subsequent late rows. A repair also falls back to
truncation if the chain's whole-image key count exceeds the larger of the base
rows it reads and
[`cairo.live.view.checkpoint.repair.scan.max.keys`](#cairoliveviewcheckpointrepairscanmaxkeys).
A value of `0` or less disables chaining.

## cairo.live.view.checkpoint.repair.open.segment.keyed.replay.enabled

- **Default**: `true`
- **Reloadable**: no

Allows an out-of-order repair landing in the open (current) anchor segment to
replay only the keys touched by the late rows and publish them as sparse
upserts, rather than replaying every base row above the anchor. Reaches only
unfiltered views over non-deduplicated base tables that were created with
[`cairo.live.view.checkpoint.repair.sparse.publication.enabled`](#cairoliveviewcheckpointrepairsparsepublicationenabled)
enabled. Set to `false` to replay every row above the anchor in the open
segment.

## cairo.live.view.checkpoint.repair.per.segment.enabled

- **Default**: `true`
- **Reloadable**: no

Decomposes an out-of-order repair's change set into the anchor segments it
touches and repairs each segment over its own range instead of rewriting the
entire union range from the oldest late row to the frontier. Applies only to
anchored views whose stateful functions all reset at the anchor boundary
(`checkpoint_segment_repair_gate = 'available'` in
[`live_views()`](/docs/query/functions/meta/#live_views)). Set to `false` to
use the union range.

## cairo.live.view.checkpoint.repair.replay.max.rows

- **Default**: `1000000`
- **Reloadable**: no

Maximum base rows a localized out-of-order repair replays in one refresh turn. A
larger repair pauses at a timestamp-group boundary and continues in a later turn
without publishing partial output. The refresh-turn duration limit also applies.
A value of `0` or less disables this row budget.

## cairo.live.view.checkpoint.repair.scan.max.keys

- **Default**: `100000`
- **Reloadable**: no

Maximum partition keys inspected while planning a localized `ROWS` repair, and
also the floor on whole-image keys allowed in a chained checkpoint repair (see
[`cairo.live.view.checkpoint.repair.max.chained.boundaries`](#cairoliveviewcheckpointrepairmaxchainedboundaries)).
If planning crosses the limit, QuestDB uses an unlocalized repair instead. A
value of `0` or less disables this key budget (unlimited).

## cairo.live.view.checkpoint.repair.scan.max.rows

- **Default**: `1000000`
- **Reloadable**: no

Maximum base rows scanned while discovering the bounds of a localized `ROWS`
repair, and also the cap on open-segment rows recorded by a keyed repair's
change-set walk. This includes rows later discarded by the view's `WHERE`
filter. If the limit is crossed, QuestDB uses the conservative unlocalized
bound (or rescans the whole open segment). A value of `0` or less disables this
scan budget.

## cairo.live.view.checkpoint.repair.segment.yield.enabled

- **Default**: `true`
- **Reloadable**: no

Allows an anchor segment's out-of-order repair to yield when it reaches the
per-turn row or duration budget and resume on a later refresh turn, holding a
single pinned base snapshot until the repair commits. Readers continue seeing
the pre-repair view until publication. Set to `false` to run each segment
repair to completion in a single turn.

## cairo.live.view.checkpoint.repair.sparse.publication.enabled

- **Default**: `true`
- **Reloadable**: no

Marks a newly created single-`SYMBOL` partitioned live view's designated
timestamp and projected partition key as internal deduplication keys so later
keyed repairs can publish only recomputed rows as sparse upserts instead of
rewriting the full range. This is a `CREATE LIVE VIEW`-time schema decision:
views created with it keep the keys for their lifetime, and disabling the
setting later does not remove them. Views with internal deduplication keys
apply forward commits singly without coalescing into WAL lag blocks; disable
this setting before creating a view if forward-commit throughput matters more
than sparse late-row repairs. Compound, expression, non-`SYMBOL`, or
unprojected partition keys never get deduplication keys regardless of this
setting.

## cairo.live.view.checkpoint.rows

- **Default**: `1000000`
- **Reloadable**: no

Number of live view output rows applied since the previous head checkpoint after
which the refresh worker writes a new one. Smaller values shorten restart and
out-of-order replay at the cost of more checkpoint writes. The value is also the
per-turn row budget of the initial seed sweep, so lowering it also shortens each
seed turn.

## cairo.live.view.enabled

- **Default**: `true`
- **Reloadable**: no

Enables or disables SQL support and the refresh job for live views. When
disabled, `CREATE LIVE VIEW` fails with `live views are disabled`, and existing
live views are neither refreshed nor listed in
[`live_views()`](/docs/query/functions/meta/#live_views). They stay queryable as
plain tables without their in-memory tier, and the base table's WAL is no longer
retained on their behalf. Re-enabling live views rebuilds each existing view
from the applied base table without invalidating it.

## cairo.live.view.flush.retry.max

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

## cairo.live.view.flush.retry.max.duration.micros

- **Default**: `60000000` (60 seconds)
- **Reloadable**: no

Maximum time, in microseconds, that a view may keep failing refresh cycles
before it is marked invalid. The duration runs from the first fault in a
streak, so a value of `0` or less invalidates the view on the second
consecutive fault rather than the first. This setting also caps how long a
restart restore, seed sweep, or rebuild waits for the base table's WAL apply to
catch up; a value of `0` or less disables waiting so apply lag fails the turn.
See [`cairo.live.view.flush.retry.max`](#cairoliveviewflushretrymax) for how
the two budgets interact.

## cairo.live.view.in.memory.buffer.growth.bytes

- **Default**: `16777216` (16 MiB)
- **Reloadable**: no

Bytes of aged rows that the in-memory tier may hold before a refresh compacts
it. Aged rows are rows already flushed to disk and older than the view's
`IN MEMORY` window. Until this many bytes of aged rows accumulate, refresh keeps
appending in place; once they do, it swaps to a compacted buffer that evicts
them. The value therefore bounds how much RAM the tier holds beyond the
`IN MEMORY` window. A value of `0` or less compacts on every publish. Accepts a
size suffix such as `16M`.

## cairo.live.view.in.memory.buffer.initial.bytes

- **Default**: `65536` (64 KiB)
- **Reloadable**: no

Initial size of each column buffer in the in-memory tier. The tier keeps two
buffer slots, and each slot holds one buffer per output column. Accepts a size
suffix such as `64K`.

## cairo.live.view.in.memory.max

- **Default**: `3600000000` (60 minutes)
- **Reloadable**: no

Upper bound on the `IN MEMORY` retention window. A `CREATE LIVE VIEW` whose
`IN MEMORY` (or defaulted `FLUSH EVERY`) exceeds this value is rejected.

## cairo.live.view.partition.compact.stale.percent

- **Default**: `50`
- **Reloadable**: no

Minimum percentage of an anchored window's partition map that must be stale
(behind the previous anchor boundary) before the frontier sweep compacts the
map. Works together with
[`cairo.live.view.partition.compact.threshold`](#cairoliveviewpartitioncompactthreshold).
Lowering this value sweeps more often and reclaims fewer keys per seal,
reducing peak checkpoint seal overhead at the cost of more frequent sweeps. A
value of `0` lets the threshold decide alone.

## cairo.live.view.partition.compact.threshold

- **Default**: `100000`
- **Reloadable**: no

Threshold for the sweep that drops anchored-window partition state left behind
the previous anchor boundary. The sweep runs only when all of the following
hold: the anchor map has more partitions than this value, at least this many of
them are reclaimable, and the reclaimable partitions make up at least
[`cairo.live.view.partition.compact.stale.percent`](#cairoliveviewpartitioncompactstalepercent)
of the map. Only anchors that return `TIMESTAMP` and advance with the
designated timestamp compact. An anchor value that is not monotonic or is
`NULL`, and any `ANCHOR EXPRESSION` that returns `LONG` or `INT`, never
compacts.

## cairo.live.view.rebuild.restatement.guard.enabled

- **Default**: `true`
- **Reloadable**: no

Refuses a full rebuild from the base table when QuestDB detects that it would
drop rows the live view already serves (for example after base-table TTL
eviction, `DROP PARTITION`, `DETACH PARTITION`, or `TRUNCATE`). Instead of
dropping rows, QuestDB stops refreshing the view, keeps its existing rows and
checkpoints, reports `view_status = 'invalid'` and
`checkpoint_recovery_phase = 'rebuild_blocked'` in
[`live_views()`](/docs/query/functions/meta/#live_views), and releases the base
WAL floor. A restart re-evaluates recovery; drop and recreate the view, or set
this property to `false` and restart, to rebuild from the surviving base rows.
This guard does not apply to live views over materialized views, or to the
one-off rebuild when upgrading from pre-10.3.0 / pre-4.2.2 checkpoints.

## cairo.live.view.refresh.memory.limit.bytes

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
Persistent state grows with the number of distinct partition keys the view has
seen and does not shrink when keys go quiet, and the in-memory tier does not
shrink after a burst. A limit sized from an early measurement can therefore be
breached later without any change in workload. A reloaded value reaches an
existing view only after it is recreated or the server restarts.

Size the limit above the refresh workload's allocation floor. In particular, a
`RANGE` frame, or a `ROWS` frame or `lag()` with `PARTITION BY`, allocates at
least one `cairo.sql.window.store.page.size` page (1 MiB by default) on its
first partition, and a Parquet-backed refresh may decode a complete row group.

## cairo.live.view.refresh.turn.max.commits

- **Default**: `64`
- **Reloadable**: no

Maximum number of base-table commits a refresh worker processes in a single turn
before yielding to other views.

## cairo.live.view.refresh.turn.max.duration.micros

- **Default**: `50000` (50 milliseconds)
- **Reloadable**: no

Maximum wall-clock time, in microseconds, a refresh worker spends on one view
per turn before yielding.

## live.view.refresh.worker.affinity

- **Default**: none
- **Reloadable**: no

Comma-separated list of CPU core indexes, one per refresh worker.

## live.view.refresh.worker.count

- **Default**: `2` on hosts with up to 8 CPU cores, `3` on up to 32 cores, `4`
  on larger hosts
- **Reloadable**: no

Number of worker threads that refresh live views. A single view is refreshed by
one worker at a time, so more workers help when several views are busy at once,
not when one view is slow.

A value of `0` turns live view refresh off. `CREATE LIVE VIEW` then fails, and
existing views behave as described for
[`cairo.live.view.enabled`](#cairoliveviewenabled) set to `false`.

## live.view.refresh.worker.haltOnError

- **Default**: `false`
- **Reloadable**: no

Flag that indicates if a refresh worker thread must stop when an unexpected
error occurs.

## live.view.refresh.worker.nap.threshold

- **Default**: `7000`
- **Reloadable**: no

Number of idle worker-loop iterations before a refresh worker naps.

## live.view.refresh.worker.sleep.threshold

- **Default**: `10000`
- **Reloadable**: no

Number of idle worker-loop iterations before a refresh worker sleeps.

## live.view.refresh.worker.sleep.timeout

- **Default**: `10ms`
- **Reloadable**: no

Sleep duration when a refresh worker has no views to refresh.

## live.view.refresh.worker.yield.threshold

- **Default**: `1000`
- **Reloadable**: no

Number of idle worker-loop iterations before a refresh worker yields.

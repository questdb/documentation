---
title: Live views
description:
  "Live view server settings: refresh workers, memory limits, the in-memory
  tier, checkpoints, late-row repairs, partition compaction, and recovery."
---

These settings control live view SQL support, the in-memory tier, checkpoints,
late-row repairs, partition compaction, recovery, and the refresh worker pool.
For a conceptual overview, see [Live views](/docs/concepts/live-views/).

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
retained on their behalf. When you enable live views again, QuestDB rebuilds
each existing view from the base table. If the base table has lost rows a view
was computed from, the
[restatement guard](#cairoliveviewrebuildrestatementguardenabled) stops that
view instead.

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

Writes checkpoints more often while late rows arrive, so that a late row has a
checkpoint close to it and its repair stays cheap. The interval is set to half
of how far the latest late row was behind the newest row the view had
processed. It never drops below `FLUSH EVERY` or 1 minute, whichever is longer,
and never exceeds
[`cairo.live.view.checkpoint.max.duration.micros`](#cairoliveviewcheckpointmaxdurationmicros).

Applies only to anchored views. Views that use `lag`, `rank`, `dense_rank`,
`corr`, `covar_pop`, `covar_samp`, or an `EXCLUDE CURRENT ROW` frame keep a
fixed interval, because these functions save their whole state at every
checkpoint. Set to `false` to always use a fixed interval.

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
reach the row-count trigger. It is also the longest interval that
[adaptive cadence](#cairoliveviewcheckpointadaptivecadenceenabled) can choose.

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

When a base row arrives with a timestamp below rows the view already holds,
QuestDB recomputes the affected view rows. These settings control how much work
that repair does. Several apply only to
[anchored views](/docs/concepts/live-views/#anchored-windows), where an anchor
period is the span between two anchor boundaries, such as one day for
`ANCHOR DAILY '00:00'`. The current anchor period is open, and earlier ones are
closed.

### cairo.live.view.checkpoint.repair.isolated.runtime.enabled

- **Default**: `true`
- **Reloadable**: no

Some repairs don't need to replace the view's current window state, for
example a repair limited to one closed anchor period. QuestDB runs these
through a second, separately compiled copy of the view's query, so the current
state stays in place. This costs one extra compiled query per view that runs such a
repair. Set to `false` to save that memory; QuestDB then copies the current
state aside during the repair and restores it afterwards.

### cairo.live.view.checkpoint.repair.keyed.replay.enabled

- **Default**: `true`
- **Reloadable**: no

When late rows land in a closed anchor period, recomputes only the symbols that
received them, reading those symbols through the base table's symbol index.
QuestDB takes this path only when all of the following hold:

- `checkpoint_keyed_scan_gate` in
  [`live_views()`](/docs/query/functions/meta/#live_views) is `available`.
- No more than
  [`cairo.live.view.checkpoint.repair.scan.max.keys`](#cairoliveviewcheckpointrepairscanmaxkeys)
  symbols are affected.
- Reading only those symbols is estimated to cost less than reading the whole
  period.

If the view has
[hidden deduplication keys](#cairoliveviewcheckpointrepairsparsepublicationenabled),
QuestDB writes back only the recomputed rows, as long as no two of them share a
timestamp and symbol. Otherwise it rewrites the whole period, copying the other
symbols' rows unchanged. Set to `false` to always recompute the whole period
from the base table.

### cairo.live.view.checkpoint.repair.keyed.scan.index.open.rows

- **Default**: `256`
- **Reloadable**: no

Estimated cost, in base rows, of opening a symbol index on one partition. QuestDB
uses it to decide whether recomputing only the affected symbols in a closed
anchor period costs less than reading the whole period. Each lookup of one
symbol in one chunk of a partition counts as one sixth of this value. Raise it
to make QuestDB read the whole period more often when the two options cost
about the same. For repairs in the open anchor period, both costs are capped at
`4` rows, or lower if this setting gives a lower value.

### cairo.live.view.checkpoint.repair.max.chained.boundaries

- **Default**: `256`
- **Reloadable**: no

Maximum number of later checkpoints a late-row repair updates. Updating them
keeps checkpoints close to future late rows, so later repairs stay cheap. If
more checkpoints would need updating, QuestDB deletes every checkpoint after
the late row and writes one new checkpoint instead. It does the same when the
updated checkpoints together would hold more state than both the number of
base rows the repair read and
[`cairo.live.view.checkpoint.repair.scan.max.keys`](#cairoliveviewcheckpointrepairscanmaxkeys).
Set to `0` or less to always delete the later checkpoints and write one new
checkpoint.

### cairo.live.view.checkpoint.repair.open.segment.keyed.replay.enabled

- **Default**: `true`
- **Reloadable**: no

When late rows land in the open anchor period, recomputes only the symbols that
received them and writes back only their rows, instead of recomputing every
base row since the period started. Applies only to views with
[hidden deduplication keys](#cairoliveviewcheckpointrepairsparsepublicationenabled)
that have no `WHERE` filter and read a base table without deduplication. Set
to `false` to always recompute the whole open period.

### cairo.live.view.checkpoint.repair.per.segment.enabled

- **Default**: `true`
- **Reloadable**: no

Recomputes only the anchor periods that received late rows, instead of
everything from the earliest late row up to the newest view row. Applies only
to anchored views where every window function restarts at the anchor boundary,
shown as `checkpoint_segment_repair_gate = 'available'` in
[`live_views()`](/docs/query/functions/meta/#live_views). Set to `false` to
always recompute the whole range.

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

Maximum number of distinct partition keys QuestDB examines when it plans a
localized `ROWS` repair or a repair limited to the affected symbols. Past this
limit, QuestDB recomputes a wider range instead. The value also caps checkpoint
updates, as described in
[`cairo.live.view.checkpoint.repair.max.chained.boundaries`](#cairoliveviewcheckpointrepairmaxchainedboundaries).
Set to `0` or less to remove the limit.

### cairo.live.view.checkpoint.repair.scan.max.rows

- **Default**: `1000000`
- **Reloadable**: no

Maximum number of base rows QuestDB scans when it plans a localized `ROWS`
repair, or when it finds the late rows for a symbol-limited repair in the open
anchor period. Rows that the view's `WHERE` filter discards count too. Past
this limit, QuestDB recomputes a wider range instead. Set to `0` or less to
remove the limit.

### cairo.live.view.checkpoint.repair.segment.yield.enabled

- **Default**: `true`
- **Reloadable**: no

Lets the repair of one anchor period pause when it reaches
[`cairo.live.view.checkpoint.repair.replay.max.rows`](#cairoliveviewcheckpointrepairreplaymaxrows)
or
[`cairo.live.view.refresh.turn.max.duration.micros`](#cairoliveviewrefreshturnmaxdurationmicros),
and continue on a later refresh turn. Until the repair finishes, queries see
the view as it was before the repair, and the view keeps a snapshot of the base
table open. Set to `false` to finish each period's repair in one turn.

### cairo.live.view.checkpoint.repair.sparse.publication.enabled

- **Default**: `true`
- **Reloadable**: no

When you create a live view whose window functions partition by a single
`SYMBOL` column that the view also selects, QuestDB adds hidden deduplication
keys on the designated timestamp and that column. With these keys, a late-row
repair writes back only the rows it recomputed, instead of rewriting the whole
affected time range. Views partitioned any other way never get these keys.

QuestDB reads this setting only when it creates a view, so changing it doesn't
affect existing views. The keys cost write throughput: a view with them writes
each base commit to disk separately instead of batching several commits
together. If write throughput matters more than cheap late-row repairs, set
this to `false` before creating the view.

QuestDB 10.2.0 reads these keys as ordinary deduplication keys and silently
merges view rows that share a timestamp and symbol. See
[Downgrading from 10.3.0](/docs/operations/upgrade/#downgrading-from-1030)
before rolling back.

## Partition compaction

An anchored window keeps state for every partition key it has seen. A key whose
last row is older than the previous anchor boundary is stale, and a sweep can
drop its state. These settings decide when the sweep runs.

### cairo.live.view.partition.compact.stale.percent

- **Default**: `50`
- **Reloadable**: no

Minimum percentage of the anchored window's keys that must be stale before the
sweep runs. Lower values make the sweep run more often and drop fewer keys each
time, which keeps the checkpoint that follows each sweep smaller. Set to `0` to
rely on
[`cairo.live.view.partition.compact.threshold`](#cairoliveviewpartitioncompactthreshold)
alone.

### cairo.live.view.partition.compact.threshold

- **Default**: `100000`
- **Reloadable**: no

The sweep runs when all of the following hold:

- The anchored window holds state for more than this many keys.
- At least this many of them are stale.
- The stale share is at least
  [`cairo.live.view.partition.compact.stale.percent`](#cairoliveviewpartitioncompactstalepercent).

Only anchors that return `TIMESTAMP` and move forward with the designated
timestamp are swept. Anchors that move backwards or return `NULL`, and
`ANCHOR EXPRESSION` clauses that return `LONG` or `INT`, are never swept.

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
before it is marked invalid. The time counts from the first failure in a row,
so with a value of `0` or less, the view is invalidated on the second
consecutive failure, not the first.

The same value limits how long a restore after a restart, a seed, or a rebuild
waits for the base table to apply its WAL. While it waits, the view shows
`checkpoint_recovery_phase = 'rebuild_deferred'`. A wait longer than this
limit, or any wait when the value is `0` or less, counts as a failed refresh.
See
[`cairo.live.view.flush.retry.max`](#cairoliveviewflushretrymax) for how the
two budgets interact.

### cairo.live.view.rebuild.restatement.guard.enabled

- **Default**: `true`
- **Reloadable**: no

Stops a live view instead of rebuilding it from the base table when the rebuild
would delete view rows, because the base table no longer has the rows they were
computed from. This can happen after TTL eviction, `DROP PARTITION`,
`DETACH PARTITION`, or `TRUNCATE` on the base table. The stopped view keeps its
rows and checkpoints, stops holding the base table's WAL files, and shows
`view_status = 'invalid'` and `checkpoint_recovery_phase = 'rebuild_blocked'`
in [`live_views()`](/docs/query/functions/meta/#live_views).

The guard doesn't apply to live views over materialized views, or to the
one-time rebuild after
[upgrading to QuestDB 10.3.0 or Enterprise 4.2.2](/docs/operations/upgrade/#live-views-10-3).
To recover a stopped view, see
[Stopped vs invalidated views](/docs/concepts/live-views/#stopped-vs-invalidated-views).

### cairo.live.view.refresh.memory.limit.bytes

- **Default**: `0` (unlimited)
- **Reloadable**: yes

Per-live-view limit on tracked native memory. It covers persistent window state,
the `IN MEMORY` recent-row tier, memory used to write checkpoints (which can
exceed 2 GiB), staging memory, and transient buffers such as Parquet row-group
decode buffers. Exceeding the limit invalidates the view immediately; recovery
requires dropping and recreating it. Process-wide out-of-memory errors are not
limit breaches and are retried instead.

This is one of the four workload
[memory limits](/docs/configuration/cairo-engine/#memory-limits) and counts
tracked native allocations only. A view acquires the limit when it is first
compiled and keeps it until it is dropped or invalidated, so the limit applies
to the view's running footprint across refreshes rather than to a single cycle.
Persistent state grows with the number of distinct partition keys the view has
seen and does not shrink when keys go quiet, unless
[partition compaction](#partition-compaction) drops them. The in-memory tier
does not shrink after a burst either. A limit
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

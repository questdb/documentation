---
title: Merge-append partitions
sidebar_label: Merge-append partitions
description: Reduce out-of-order write amplification with merge-append partitions, and manage their disk space with partition compaction.
---

Merge-append partitions reduce the data copied by backdated writes into large
native partitions. A partition holds several pieces over one set of column
files: a commit appends the affected pieces at the tail and leaves untouched
pieces in place.

## When to use it

Merge-append helps most with repeated late data or corrections ingested through
[deduplication](/docs/concepts/deduplication/) in narrow time ranges. It saves
less when backdated rows are spread across the whole partition. Purely in-order
workloads do not benefit from it and bypass the in-order fast-append path.

The trade-offs are extra disk space until compaction reclaims superseded rows
and extra query page frames at piece boundaries.

## Enable or disable

[`cairo.o3.partition.merge.append.enabled`](/docs/configuration/cairo-engine/#cairoo3partitionmergeappendenabled)
applies to every partitioned WAL table on the instance, including in-order
workloads, and requires a restart. It defaults to `true` from QuestDB 10.3.0,
and `false` in QuestDB 10.1.0, 10.2.0, and QuestDB Enterprise 4.1.0 through
4.2.2.

To turn it off, set it to `false` in `server.conf` (or
`QDB_CAIRO_O3_PARTITION_MERGE_APPEND_ENABLED=false`) and restart:

```ini
cairo.o3.partition.merge.append.enabled=false
```

Each table's writer converts its merge-append partitions back to the standard
layout when it opens; disabling is not an immediate server-wide conversion.
Conversion can delay writer opening and ingestion, and may need temporary disk
space for replacement files.

:::warning
Non-WAL tables do not support merge-append partitions. Before converting a
partitioned WAL table to non-WAL, disable the setting, restart, run
`ALTER TABLE <table> SQUASH PARTITIONS`, then run
`ALTER TABLE <table> SET TYPE BYPASS WAL` and restart again.
:::

## Compaction

Compaction reclaims dead space and reduces piece counts on commit. A background
`partition-compaction` worker also sweeps WAL tables on non-read-only servers,
including when merge-append is disabled:

1. Every two minutes, look for idle partitions, skipping partitions whose
   event-time range is too recent, including future-dated data.
2. Non-active split partitions become eligible for merging after all folders
   have been idle for 30 minutes; individual merge-append folders and Parquet
   dead space become eligible for compaction after one hour without writes.
3. Build copies in the background, then let the writer check and publish them.
   If intervening writes make a copy stale, discard it and retry on a later
   sweep; stop starting new work when the sweep's I/O or time budget is spent.

The active partition is not merged by the sweep. Remote partitions and
symbolically linked partitions are skipped. Most users only need the sweep
interval and two idle timeouts in the
[partition compaction settings](/docs/configuration/cairo-engine/#partition-compaction).
Use [`SQUASH PARTITIONS`](/docs/query/sql/alter-table-squash-partitions/)
for an explicit conversion to the standard layout and merge of split folders.

## Monitor partitions

[`SHOW PARTITIONS`](/docs/query/sql/show/#show-partitions) and
[`table_partitions()`](/docs/query/functions/meta/#table_partitions) expose
`deadRows`, `lastWriteTimestamp` and `pieceCount`. For example, this projection
was captured after backdated inserts into a day initially containing one million
rows:

```questdb-sql
SELECT name, numRows, deadRows, lastWriteTimestamp, pieceCount
FROM table_partitions('trades');
```

| name | numRows | deadRows | lastWriteTimestamp | pieceCount |
| ---- | ------- | -------- | ------------------ | ---------- |
| 2026-01-01 | 1010001 | 126 | 2026-10-22T17:24:07.013120Z | 3 |
| 2026-01-02 | 1 | 0 | null | 1 |

Pieces need not imply dead rows: a cut can create pieces without copying data.
`lastWriteTimestamp` is the layout's wall-clock update time, not the latest
event timestamp; compaction can advance it without ingesting rows. It can be
null when unavailable.

:::note
Log messages use the name "composite partition" for a merge-append partition.
:::

## Downgrade safely

QuestDB 10.3.0 and QuestDB Enterprise 4.2.1 and later lock every table they
write against earlier releases; see
[Downgrade to an earlier release](/docs/concepts/durability/#downgrade).

- **To QuestDB 10.1.0 or 10.2.0:** Unlock tables on the current version by
  restarting once with `cairo.commit.mode=nosync` and
  `cairo.commit.mode.adaptive.downgrade=true`, stop cleanly, and start the older
  release with `cairo.o3.partition.merge.append.enabled=true` so tables do not
  rewrite partitions on open.
- **Below QuestDB 10.1.0 (or Enterprise below 4.1.0):** Earlier binaries refuse
  tables that still contain merge-append partitions. Fold every merge-append
  partition on the current version before switching binaries. Keep the unlock
  settings above active during that restart (or run the unlock restart last) so
  the fold writes do not re-lock tables.

:::warning
Before downgrading below 10.1.0 (or Enterprise below 4.1.0), stop ingestion,
set `cairo.o3.partition.merge.append.enabled=false`, and restart on the current
version. Run `ALTER TABLE <table> SQUASH PARTITIONS` for every affected table to
open its writer and convert all its partitions, and wait for these operations to
complete before stopping the server and installing the older binary.
Do not rely on disabling the setting alone: an unopened table can retain the
layout.
:::

Materialized and live views cannot use `ALTER TABLE ... SQUASH PARTITIONS`.
For their backing partitions, use background compaction instead:

1. Stop ingestion and let pending WAL apply and view refresh finish. Temporarily
   set the following in `server.conf` (the live-view setting is only needed for
   live views; keep the unlock settings active when downgrading from 10.3.0 or
   Enterprise 4.2.1+):

   ```ini
   cairo.o3.partition.merge.append.enabled=false
   mat.view.refresh.worker.count=0
   live.view.refresh.worker.count=0
   cairo.partition.compaction.check.interval=0
   cairo.partition.compaction.idle.timeout=0
   cairo.partition.compaction.squash.idle.timeout=0
   ```

   The worker counts disable view refresh. Zero is the minimum enabled sweep
   interval; zero idle timeouts remove the normal waiting periods.
2. Restart on the current version and wait for background compaction to finish.
   Keep WAL apply enabled so pending work and compaction commands can complete.
3. Inspect each affected view with `table_partitions('trades_1m')`, replacing
   `trades_1m` with its name. Before downgrading, every native partition must
   report `pieceCount=1`, `deadRows=0` and a null `lastWriteTimestamp`.
   The [sweep's eligibility restrictions](#compaction) still apply; do not
   downgrade while any merge-append partitions remain.
4. Stop the server cleanly, install the older binary, remove the temporary
   compaction, merge-append, and `cairo.commit.mode.adaptive.downgrade`
   settings, restore the previous refresh-worker settings, and start the older
   version.

## QuestDB Enterprise

Backups preserve the merge-append layout. Storage policies first fold split or
merge-append partitions into the standard layout before converting to Parquet;
conversion can wait for a later policy check while background compaction runs.
Replicas also run compaction unless the server is read-only.

---
title: REFRESH MATERIALIZED VIEW
sidebar_label: REFRESH MATERIALIZED VIEW
description:
  Documentation for the REFRESH MATERIALIZED VIEW SQL keyword in QuestDB.
---

Manually triggers a refresh of a materialized view. Use this to make an invalid
view valid again, force an immediate update, or refresh a specific time range.

## Syntax

```
REFRESH MATERIALIZED VIEW viewName
  { FULL | INCREMENTAL | RANGE FROM timestamp TO timestamp | RESUME [ SKIP BACKLOG ] }
```

## Parameters

| Parameter | Description |
| --------- | ----------- |
| `viewName` | Name of the materialized view to refresh |
| `FULL` | Rebuild the view from the base table |
| `INCREMENTAL` | Process only new data since last refresh |
| `RANGE FROM ... TO` | Refresh only the specified time range |
| `RESUME` | Make an invalid view valid again, keeping its rows |
| `SKIP BACKLOG` | With `RESUME`, skip the base table changes made while the view was invalid |

## Refresh modes

### FULL

Rebuilds the materialized view from the rows that the base table holds now:

```questdb-sql title="Full refresh"
REFRESH MATERIALIZED VIEW trades_hourly FULL;
```

**What happens:**
1. QuestDB checks that the base table exists, the view's query compiles, and its
   columns map to the view's columns. If a check fails, the refresh stops
   before it deletes anything: the view keeps its rows and becomes, or stays,
   invalid.
2. Existing view data is deleted. On a view with a
   [`REFRESH LIMIT`](/docs/query/sql/alter-mat-view-set-refresh-limit/), only
   the buckets newer than the limit boundary are deleted. See below.
3. The view query runs against the entire base table
4. Results are inserted into the view
5. View status becomes `valid` (reactivates incremental refresh)

**When to use:**
- The view is invalid and you want to rebuild it rather than
  [resume](#resume) it
- View data is corrupted or inconsistent
- You want to drop the view rows that the base table no longer holds, such as
  rows from dropped partitions

On a view with a `REFRESH LIMIT`, a full refresh keeps the rows older than the
limit boundary, including
[backfilled](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit)
rows, and rebuilds only the newer buckets. To rebuild every bucket, remove the
limit first with `ALTER MATERIALIZED VIEW ... SET REFRESH LIMIT 0h`, or drop and
create the view again.

:::warning
A FULL refresh deletes the view's data before rebuilding it, and can take a long
time on large base tables. You can still query the view while it rebuilds, but
queries may see it empty or half-rebuilt as the refresh runs. If the rebuild
fails, the view is not automatically restored to its previous contents.
:::

:::warning Breaking change in QuestDB 10.3.0 and QuestDB Enterprise 4.3.0

Before these versions, a full refresh deleted every row of a view with a
`REFRESH LIMIT`, and rebuilt it from the base table.

:::

### INCREMENTAL

Schedules an incremental refresh that processes only new data:

```questdb-sql title="Incremental refresh"
REFRESH MATERIALIZED VIEW trades_hourly INCREMENTAL;
```

**What happens:**
1. Identifies new rows in the base table since the last refresh
2. Processes only the affected time slices
3. Updates the view with new aggregated data

**When to use:**
- Incremental refresh is automatic for most views, so this is rarely needed
- Use when automatic refresh isn't triggering as expected
- Use with `MANUAL` refresh strategy to control exactly when updates happen

:::note
Only works on valid views. On an invalid view it fails with
`materialized view is invalid, run REFRESH MATERIALIZED VIEW ... RESUME first`.
Use [`RESUME`](#resume) or `FULL` instead.
:::

### RANGE

Refreshes only data within a specific time range:

```questdb-sql title="Range refresh"
REFRESH MATERIALIZED VIEW trades_hourly
  RANGE FROM '2025-05-01T00:00:00Z' TO '2025-05-02T00:00:00Z';
```

**What happens:**
1. Re-runs the view query for the buckets of that range that overlap a
   partition of the base table
2. Replaces the view rows in those buckets with fresh results

View rows in buckets with no base table partition stay as they are, such as
rows computed from partitions that the base table has dropped since.
[Backfilled](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit)
rows in the recomputed buckets are replaced.

**When to use:**
- Including data that arrived late (older than
  [`REFRESH LIMIT`](/docs/query/sql/alter-mat-view-set-refresh-limit/))
- Correcting a specific time period without full rebuild
- Recalculating after base table data was modified in a known range
- Recomputing older rows after a change to the view's query with
  [`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/), or
  filling a column added with
  [`ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/)

:::note
Range refresh does not update the incremental refresh checkpoint. Future
incremental refreshes continue from where they left off, independent of range
refreshes.
:::

A range refresh that fails keeps the view valid. The view keeps the rows of the
buckets that the refresh did not reach, and
[`materialized_views()`](/docs/query/functions/meta/#materialized_views) reports
the error in `last_refresh_error` until a later range refresh succeeds. Run the
range refresh again once you fix the cause. Like `INCREMENTAL`, a range refresh
fails on an invalid view.

### RESUME

Makes an invalid view valid again and keeps its rows. Fix the cause of the
invalidation first, for example with
[`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/#fix-a-view-that-no-longer-refreshes)
when the view's query no longer compiles:

```questdb-sql title="Resume an invalid view"
REFRESH MATERIALIZED VIEW trades_hourly RESUME;
```

**What happens:**
1. QuestDB waits until the view's WAL is applied
2. It compiles the view's query and checks that its columns map to the view's
   columns. If the query fails, `RESUME` fails and the view stays invalid
3. It makes the view valid, keeping its rows and its refresh position
4. The next refresh recomputes the time ranges that the base table changed while
   the view was invalid, its backlog. An `IMMEDIATE` view refreshes right away

`RESUME` runs synchronously, and does nothing on a valid view.
`materialized_views()` reports the view as valid once the view's WAL applies the
change, usually right away.

While a view is invalid, QuestDB keeps track of its backlog. If it cannot, the
backlog is lost, and `RESUME` fails and names the cause:

```text title="Error"
materialized view backlog is lost [reason=base table replaced]; RESUME cannot catch up on base changes made while the view was invalid. Run REFRESH MATERIALIZED VIEW trades_hourly RESUME SKIP BACKLOG, then REFRESH ... RANGE over the gap
```

The backlog is lost, for example, when the base table was dropped and created
again, renamed, or [rebased](/docs/query/sql/alter-table-rebase-wal/), when
[`ALTER MATERIALIZED VIEW ... WITH BASE`](/docs/query/sql/alter-mat-view-as/#move-the-view-to-another-base-table)
moved the view to another base table, when the base table's WAL that the view
needs is missing, or when the view became invalid on an earlier version, before
the upgrade.

`RESUME SKIP BACKLOG` makes the view valid without recomputing the backlog: the
view refreshes from the base table's latest transaction. Recompute the time
range of the gap with `RANGE`:

```questdb-sql title="Resume without the backlog"
REFRESH MATERIALIZED VIEW trades_hourly RESUME SKIP BACKLOG;

REFRESH MATERIALIZED VIEW trades_hourly
  RANGE FROM '2025-05-01T00:00:00Z' TO '2025-05-08T00:00:00Z';
```

A view that never completed a refresh has no backlog: its next refresh builds it
from the base table.

`RESUME` reads every bare name in the view's query as a column. A view created
by an earlier version that calls a zero-argument function without parentheses,
such as `count`, needs its query rewritten with `count()` through
`ALTER MATERIALIZED VIEW ... AS` first.

`RESUME` differs from
[`ALTER MATERIALIZED VIEW RESUME WAL`](/docs/query/sql/alter-mat-view-resume-wal/),
which restarts a suspended WAL and does not make an invalid view valid.

## Examples

### Restore an invalid view

```questdb-sql title="Check status and resume"
-- Check why the view is invalid
SELECT view_name, view_status, invalidation_reason
FROM materialized_views()
WHERE view_name = 'trades_hourly';

-- Fix the cause, then make the view valid again, keeping its rows
REFRESH MATERIALIZED VIEW trades_hourly RESUME;

-- Verify it's valid again
SELECT view_name, view_status
FROM materialized_views()
WHERE view_name = 'trades_hourly';
```

### Manual refresh workflow

For views with `REFRESH MANUAL` strategy:

```questdb-sql title="Manual refresh pattern"
-- Create a manually-refreshed view
CREATE MATERIALIZED VIEW daily_summary
REFRESH MANUAL AS
SELECT timestamp, symbol, sum(amount) AS volume
FROM trades
SAMPLE BY 1d;

-- Refresh when ready (e.g., after batch load completes)
REFRESH MATERIALIZED VIEW daily_summary INCREMENTAL;
```

### Backfill old data

When data arrives after the
[refresh limit](/docs/query/sql/alter-mat-view-set-refresh-limit/):

```questdb-sql title="Backfill with range refresh"
-- Late data arrived for May 1st
-- Incremental refresh won't pick it up if outside the limit

-- Refresh just that day
REFRESH MATERIALIZED VIEW trades_hourly
  RANGE FROM '2025-05-01T00:00:00Z' TO '2025-05-02T00:00:00Z';
```

## Behavior

| Aspect | Description |
| ------ | ----------- |
| Execution | Asynchronous - command returns immediately. `RESUME` is synchronous |
| View availability | Still queryable; a FULL refresh may show empty or half-rebuilt contents (see [FULL](#full)) |
| Concurrency | Only one refresh runs at a time per view |
| Cancellation | Use [`CANCEL QUERY`](/docs/query/sql/cancel-query/) to stop a long-running refresh |

### Monitoring refresh progress

```questdb-sql title="Check refresh status"
SELECT
  view_name,
  view_status,
  refresh_base_table_txn,
  base_table_txn,
  last_refresh_start_timestamp,
  last_refresh_finish_timestamp
FROM materialized_views()
WHERE view_name = 'trades_hourly';
```

When `refresh_base_table_txn` equals `base_table_txn`, the view is fully
up-to-date.

## Permissions (Enterprise)

Refreshing a materialized view, including `RESUME`, requires the
`REFRESH MATERIALIZED VIEW` permission on the specific view:

```questdb-sql title="Grant refresh permission"
GRANT REFRESH MATERIALIZED VIEW ON trades_hourly TO user1;
```

The view creator automatically receives this permission with the `GRANT` option.

## Errors

| Error | Cause |
| ----- | ----- |
| `materialized view does not exist` | View with specified name doesn't exist |
| `materialized view is invalid, run REFRESH MATERIALIZED VIEW ... RESUME first` | `INCREMENTAL` or `RANGE` on an invalid view. Use `RESUME` or `FULL` |
| `TO timestamp must not be earlier than FROM timestamp` | `FROM` timestamp is after `TO` timestamp |
| `materialized view SQL does not compile, fix it with ALTER MATERIALIZED VIEW ... AS first` | `RESUME` on a view whose query no longer compiles |
| `materialized view backlog is lost` | `RESUME` cannot recompute the base table changes made while the view was invalid. Use `RESUME SKIP BACKLOG` |
| `materialized view WAL is suspended` | `RESUME` on a view whose WAL is suspended. Run `ALTER MATERIALIZED VIEW ... RESUME WAL` first |
| `materialized view full refresh is pending, it recovers the view` | `RESUME` while a full refresh is queued for the view, which makes it valid itself |
| `permission denied` | Missing `REFRESH MATERIALIZED VIEW` permission (Enterprise) |

## See also

- [Materialized views concept](/docs/concepts/materialized-views/)
- [CREATE MATERIALIZED VIEW](/docs/query/sql/create-mat-view/)
- [ALTER MATERIALIZED VIEW SET REFRESH](/docs/query/sql/alter-mat-view-set-refresh/)
- [ALTER MATERIALIZED VIEW SET REFRESH LIMIT](/docs/query/sql/alter-mat-view-set-refresh-limit/)
- [ALTER MATERIALIZED VIEW AS](/docs/query/sql/alter-mat-view-as/)
- [DROP MATERIALIZED VIEW](/docs/query/sql/drop-mat-view/)

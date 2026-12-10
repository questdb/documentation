---
title: ALTER MATERIALIZED VIEW SET REFRESH LIMIT
sidebar_label: SET REFRESH LIMIT
description:
  ALTER MATERIALIZED VIEW SET REFRESH LIMIT SQL keyword reference documentation.
---

Sets a time limit for incremental refresh, preventing old data from overwriting
existing aggregations in a materialized view.

## Syntax

```
ALTER MATERIALIZED VIEW viewName SET REFRESH LIMIT n timeUnit
```

Where `timeUnit` is: `HOURS | DAYS | WEEKS | MONTHS | YEARS` (or shorthand:
`h`, `d`, `w`, `M`, `y`)

## Parameters

| Parameter | Description |
| --------- | ----------- |
| `viewName` | Name of the materialized view to modify |
| `n` | Number of time units. `0` removes the limit |
| `timeUnit` | Time unit for the limit |

## When to use

Set a refresh limit when:

- You want to protect historical aggregations from late-arriving data
- You need predictable refresh behavior for auditing
- You want to [backfill](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit)
  the view with history that the base table does not hold

## How it works

The limit sets a boundary: refresh never recomputes the view's buckets older than
it. Incremental refresh ignores base table rows with timestamps older than the
boundary, which protects already-computed aggregations from being recalculated.

The boundary counts back from the timestamp of the base table's newest row, or
from the current time if that is earlier. When ingestion lags behind the clock,
the boundary stays with the data rather than moving on with the clock. When the
base table loses its newest rows, for example to `DROP PARTITION`, the boundary
counts back from the view's newest row instead, so it does not move back over
rows that the view kept.

**Example scenario:**

```questdb-sql title="Set 1-week refresh limit"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH LIMIT 1 WEEK;
```

If the newest row of `trades` is at `2025-05-02T12:00:00Z` and you insert:

```questdb-sql title="Insert rows with various timestamps"
INSERT INTO trades VALUES
  ('2025-03-02T12:00:00Z', 'BTC-USD', 39269.98, 0.042),  -- 2 months old, ignored
  ('2025-04-02T12:00:00Z', 'BTC-USD', 39170.01, 0.042),  -- 1 month old, ignored
  ('2025-05-02T12:00:00Z', 'BTC-USD', 38450.10, 0.042);  -- current, processed
```

Only the third row (within the 1-week limit) triggers an incremental refresh.

:::note
A [`REFRESH MATERIALIZED VIEW FULL`](/docs/query/sql/refresh-mat-view/#full)
keeps the view's rows older than the boundary, and rebuilds only the newer
buckets from the base table. To recompute older buckets, use a
[range refresh](#refreshing-data-outside-the-limit).
:::

:::warning Breaking change in QuestDB 10.3.0 and QuestDB Enterprise 4.3.0

Before these versions, the limit counted back from the current time, and a full
refresh rebuilt every bucket of the view. To restore that behavior, and turn off
backfill, set
[`cairo.mat.view.refresh.limit.wall.clock.enabled`](/docs/configuration/materialized-views/#cairomatviewrefreshlimitwallclockenabled)
to `true`.

:::

## Backfill

Since refresh never recomputes the buckets older than the boundary, you can
write rows into them directly with `INSERT`, ILP, QWP, or CSV import. The
`backfill_max_ts` column of
[`materialized_views()`](/docs/query/functions/meta/#materialized_views) shows
how far a backfill can go. See
[Backfill past the `REFRESH LIMIT`](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit).

## Changing the limit

| Change | Effect |
| ------ | ------ |
| Shorter limit | The boundary moves forward. Buckets between the old and new boundary stop being refreshed |
| Longer limit | The boundary moves back. Refresh can recompute the buckets between the new and old boundary again, replacing rows that were backfilled into them |
| `SET REFRESH LIMIT 0h` | Removes the limit. The next `REFRESH ... FULL` rebuilds every bucket, removing backfilled rows. The view no longer accepts backfill |

## Limits on period views

On a view with a [`REFRESH PERIOD`](/docs/query/sql/create-mat-view/#period-clause)
and any refresh strategy apart from `MANUAL`, the limit must cover the period's
`LENGTH` plus its `DELAY`. With a `TIME ZONE` that observes daylight saving
time, the limit must also cover the zone's daylight saving step, usually one
hour. A limit in months or years always covers the period.

QuestDB refuses a shorter limit because the view could then miss data. QuestDB
refreshes each period `DELAY` after the period ends: with `LENGTH 1d DELAY 2h`,
it refreshes May 1 at 02:00 on May 2. At that point, a 1-day limit reaches back
only to about 02:00 on May 1, so the view can end up without the first two hours
of May 1.

```questdb-sql title="A daily period view in Berlin"
CREATE MATERIALIZED VIEW trades_berlin
REFRESH PERIOD (LENGTH 1d TIME ZONE 'Europe/Berlin' DELAY 2h) AS
SELECT timestamp, symbol, avg(price) AS avg_price FROM trades SAMPLE BY 1h;

-- Fails: needs 24h + 2h + 1h for daylight saving time = 27 hours
ALTER MATERIALIZED VIEW trades_berlin SET REFRESH LIMIT 1 DAY;

-- Passes the check, but leaves no margin
ALTER MATERIALIZED VIEW trades_berlin SET REFRESH LIMIT 27 HOURS;

-- Passes the check, with a margin
ALTER MATERIALIZED VIEW trades_berlin SET REFRESH LIMIT 2 DAYS;
```

```text title="Error"
REFRESH LIMIT must cover PERIOD LENGTH plus DELAY plus 1 hour for daylight saving time in the TIME ZONE for a materialized view that refreshes on a period timer [refreshLimitHours=24, minRefreshLimitHours=27]
```

:::warning The minimum limit is not a safe limit

The check is a hard minimum: it refuses only limits that are too short in every
case. A limit at or just above the minimum can still lose data. When refreshes fall behind, for
example during a long refresh of the same view while new rows keep arriving,
the oldest buckets of a just-completed period can already be older than the
limit, and refresh skips them for good. Leave a generous margin over the
minimum, such as an extra day.

:::

The rule applies to this statement and to
[`ALTER MATERIALIZED VIEW SET REFRESH`](/docs/query/sql/alter-mat-view-set-refresh/)
when it sets a `PERIOD` on a view with a limit. It also applies when
`cairo.mat.view.refresh.limit.wall.clock.enabled` is `true`. A `MANUAL` period
view takes any limit.

QuestDB checks the rule against the view's definition after its earlier
`ALTER` statements have applied. Two statements run back to back, one changing
the limit and the other the period, can still leave a shorter limit, as can a
view set up before QuestDB 10.3.0 and QuestDB Enterprise 4.3.0. Such a view can
miss data. Backfill into it refuses rows in a period that no refresh has
computed. Run
[`wait_wal_table()`](/docs/query/functions/meta/#wait_wal_table) on the view
between the two statements to have the second one checked against the first.

## Time units

| Unit | Singular | Plural | Shorthand |
| ---- | -------- | ------ | --------- |
| Hours | `HOUR` | `HOURS` | `h` |
| Days | `DAY` | `DAYS` | `d` |
| Weeks | `WEEK` | `WEEKS` | `w` |
| Months | `MONTH` | `MONTHS` | `M` |
| Years | `YEAR` | `YEARS` | `y` |

**Fixed vs calendar-based:**

- `HOURS`, `DAYS`, `WEEKS`: Fixed durations (1 week = 7 days exactly)
- `MONTHS`, `YEARS`: Calendar-based (1 month from Jan 15 → Feb 15)

## Examples

```questdb-sql title="Set limit to 1 day"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH LIMIT 1 DAY;
```

```questdb-sql title="Set limit to 8 hours (shorthand)"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH LIMIT 8h;
```

```questdb-sql title="Set limit to 2 weeks"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH LIMIT 2 WEEKS;
```

```questdb-sql title="Remove the limit"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH LIMIT 0h;
```

## Refreshing data outside the limit

To refresh data older than the limit, use
[range refresh](/docs/query/sql/refresh-mat-view/#range):

```questdb-sql title="Refresh a specific time range"
REFRESH MATERIALIZED VIEW trades_hourly
  RANGE FROM '2025-03-01T00:00:00Z' TO '2025-03-02T00:00:00Z';
```

A range refresh replaces backfilled rows in the buckets it recomputes.

## Permissions (Enterprise)

Changing refresh limit requires the `SET REFRESH LIMIT` permission:

```questdb-sql title="Grant permission to set the refresh limit"
GRANT SET REFRESH LIMIT ON trades_hourly TO user1;
```

## Errors

| Error | Cause |
| ----- | ----- |
| `materialized view does not exist` | View with specified name doesn't exist |
| `invalid time unit` | Unrecognized time unit |
| `REFRESH LIMIT must cover PERIOD LENGTH plus DELAY` | The limit is too short for the view's `REFRESH PERIOD`. See [Limits on period views](#limits-on-period-views) |
| `permission denied` | Missing `SET REFRESH LIMIT` permission (Enterprise) |

## See also

- [Materialized views concept](/docs/concepts/materialized-views/)
- [Backfill past the `REFRESH LIMIT`](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit)
- [REFRESH MATERIALIZED VIEW](/docs/query/sql/refresh-mat-view/)
- [ALTER MATERIALIZED VIEW SET REFRESH](/docs/query/sql/alter-mat-view-set-refresh/)

---
title: ALTER MATERIALIZED VIEW SET REFRESH
sidebar_label: SET REFRESH
description:
  ALTER MATERIALIZED VIEW SET REFRESH SQL keyword reference documentation.
---

Changes a materialized view's refresh strategy and parameters without recreating
the view.

## Syntax

```
ALTER MATERIALIZED VIEW viewName SET REFRESH
[ IMMEDIATE | MANUAL | EVERY interval [ START timestamp ] [ TIME ZONE timezone ] ]
[ PERIOD ( LENGTH length [ TIME ZONE timezone ] [ DELAY delay ] ) ]
[ PERIOD ( SAMPLE BY INTERVAL ) ]
```

## Parameters

| Parameter | Description |
| --------- | ----------- |
| `viewName` | Name of the materialized view to modify |
| `IMMEDIATE` | Refresh after each base table transaction |
| `MANUAL` | Refresh only when explicitly triggered |
| `EVERY interval` | Refresh on a timer (e.g., `10m`, `1h`, `1d`) |
| `START timestamp` | When to begin the timer schedule |
| `TIME ZONE` | Timezone for schedule alignment |
| `PERIOD LENGTH` | Define fixed-length refresh periods |
| `PERIOD SAMPLE BY INTERVAL` | Match period to the view's `SAMPLE BY` interval |
| `DELAY` | Grace period before period closes |

## When to use

Change refresh strategy when:

- Switching from real-time (`IMMEDIATE`) to batched (`EVERY`) for performance
- Adding period-based refresh for data that arrives at fixed intervals
- Switching to `MANUAL` for full control during maintenance windows

## Examples

### Switch to timer-based refresh

```questdb-sql title="Refresh every 12 hours"
ALTER MATERIALIZED VIEW trades_hourly
SET REFRESH EVERY 12h START '2025-12-31T00:00:00Z' TIME ZONE 'Europe/London';
```

### Add period-based refresh

```questdb-sql title="Daily periods with 1-hour delay for late data"
ALTER MATERIALIZED VIEW trades_daily
SET REFRESH PERIOD (LENGTH 1d DELAY 1h);
```

### Match period to SAMPLE BY

```questdb-sql title="Period matches view's aggregation interval"
ALTER MATERIALIZED VIEW trades_hourly
SET REFRESH PERIOD (SAMPLE BY INTERVAL);
```

### Switch to immediate refresh

```questdb-sql title="Real-time refresh"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH IMMEDIATE;
```

### Switch to manual refresh

```questdb-sql title="Manual control"
ALTER MATERIALIZED VIEW trades_hourly SET REFRESH MANUAL;
```

## Behavior

| Aspect | Description |
| ------ | ----------- |
| Existing data | Preserved; only future refresh behavior changes |
| Pending refresh | Completes before new strategy takes effect |
| Timer reset | `EVERY` schedule resets based on `START` time |

### PERIOD and REFRESH LIMIT

On a view with a
[`REFRESH LIMIT`](/docs/query/sql/alter-mat-view-set-refresh-limit/) and any
refresh strategy apart from `MANUAL`, a `PERIOD` requires a limit that covers
the period's `LENGTH`, its `DELAY`, and the daylight saving step of its
`TIME ZONE`. A shorter limit fails, with the error pointing at `PERIOD`:

```questdb-sql title="Refused: the view's 1-hour limit cannot cover a 1-day period"
-- trades_daily has REFRESH LIMIT 1 HOUR
ALTER MATERIALIZED VIEW trades_daily SET REFRESH EVERY 1h PERIOD (LENGTH 1d DELAY 2h);
```

```text title="Error"
REFRESH LIMIT must cover PERIOD LENGTH plus DELAY for a materialized view that refreshes on a period timer [refreshLimitHours=1, minRefreshLimitHours=26]
```

Set a longer limit first, or use `MANUAL`. A limit that only just passes the
check can still lose data, so leave a generous margin. See
[Limits on period views](/docs/query/sql/alter-mat-view-set-refresh-limit/#limits-on-period-views).

## Permissions (Enterprise)

Changing refresh settings requires the `SET REFRESH TYPE` permission:

```questdb-sql title="Grant permission to change the refresh strategy"
GRANT SET REFRESH TYPE ON trades_hourly TO user1;
```

## Errors

| Error | Cause |
| ----- | ----- |
| `materialized view does not exist` | View with specified name doesn't exist |
| `invalid interval` | Timer interval is invalid or below minimum (`1m`) |
| `REFRESH LIMIT must cover PERIOD LENGTH plus DELAY` | The view's `REFRESH LIMIT` is too short for the new `PERIOD`. See [PERIOD and REFRESH LIMIT](#period-and-refresh-limit) |
| `permission denied` | Missing `SET REFRESH TYPE` permission (Enterprise) |

## See also

- [Materialized views concept](/docs/concepts/materialized-views/)
- [CREATE MATERIALIZED VIEW](/docs/query/sql/create-mat-view/)
- [REFRESH MATERIALIZED VIEW](/docs/query/sql/refresh-mat-view/)

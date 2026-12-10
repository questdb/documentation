---
title: ALTER MATERIALIZED VIEW DROP PARTITION
sidebar_label: DROP PARTITION
description:
  ALTER MATERIALIZED VIEW DROP PARTITION SQL keyword reference documentation.
---

Drops one or more partitions of a materialized view. The view stays valid and
keeps refreshing.

:::caution

Once you drop their partition, rows whose base rows are gone and rows that you
[inserted into the view directly](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit)
are **lost for good**. Other dropped rows come back when a
[`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) recomputes their
time range from the base table.

:::

## Syntax

```questdb-sql title="By partition name list"
ALTER MATERIALIZED VIEW viewName DROP PARTITION LIST partitionName [, partitionName ...];
```

```questdb-sql title="By WHERE clause on the designated timestamp"
ALTER MATERIALIZED VIEW viewName DROP PARTITION WHERE booleanExpression;
```

The forms and the partition names are the same as for
[`ALTER TABLE DROP PARTITION`](/docs/query/sql/alter-table-drop-partition/).

## Examples

```questdb-sql title="Drop a monthly partition by name"
ALTER MATERIALIZED VIEW trades_hourly DROP PARTITION LIST '2024-05';
```

```questdb-sql title="Drop all partitions before 2025"
ALTER MATERIALIZED VIEW trades_hourly
DROP PARTITION WHERE timestamp < '2025-01-01';
```

## When to use

- Remove old rows from a view on demand, without a [TTL](/docs/concepts/ttl/).
- Remove rows that the base table no longer holds. The view keeps such rows when
  the base table drops partitions, truncates, or expires them by TTL. See
  [Removed base rows](/docs/concepts/materialized-views/#removed-base-rows).
- Clear a range of the view before you load it again by
  [backfill](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit).

## Behavior

| Aspect            | Description                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------- |
| View status       | Unchanged                                                                                                      |
| Refresh position  | Unchanged. Later incremental refreshes do not recompute the dropped rows, unless new base rows land in their time range |
| Recompute         | [`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) over the dropped range recomputes it from the rows the base table holds |
| Dependent views   | Materialized views and [live views](/docs/concepts/live-views/) built on this view stay valid                  |

The statement goes through the view's [WAL](/docs/concepts/write-ahead-log/):
it drops the partitions that the view has when the WAL applies the statement.

## Permissions (Enterprise)

Dropping partitions of a materialized view requires the `DROP PARTITION`
permission on the view:

```questdb-sql title="Grant drop partition permission"
GRANT DROP PARTITION ON trades_hourly TO user1;
```

## Errors

| Error | Cause |
| ----- | ----- |
| `partition name missing` | `LIST` is not followed by a partition name |
| `no partitions matched WHERE clause` | The `WHERE` clause matches no partition of the view |
| `permission denied` | Missing `DROP PARTITION` permission (Enterprise) |

## See also

- [ALTER TABLE DROP PARTITION](/docs/query/sql/alter-table-drop-partition/)
- [Materialized views concept](/docs/concepts/materialized-views/)
- [REFRESH MATERIALIZED VIEW](/docs/query/sql/refresh-mat-view/)

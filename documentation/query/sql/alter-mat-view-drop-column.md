---
title: ALTER MATERIALIZED VIEW DROP COLUMN
sidebar_label: DROP COLUMN
description:
  ALTER MATERIALIZED VIEW DROP COLUMN SQL keyword reference documentation.
  Remove a column from a materialized view, keeping its rows.
---

Removes a column from an existing materialized view, keeping the view's rows and
its other columns.

:::caution

`DROP COLUMN` deletes the column's data. To get it back, add the column again
and recompute it with
[`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range).

The recompute covers only the rows that the base table still holds. Rows whose
base rows are gone, for example through a base table TTL, keep `NULL` in the
column. So do rows that you
[inserted into the view directly](/docs/concepts/materialized-views/#backfill-past-the-refresh-limit).

:::

## Syntax

```questdb-sql
ALTER MATERIALIZED VIEW viewName DROP COLUMN columnName
```

## Parameters

| Parameter    | Description                   |
| ------------ | ----------------------------- |
| `viewName`   | Name of the materialized view |
| `columnName` | Name of the column to remove  |

## Example

```questdb-sql title="Remove a column"
ALTER MATERIALIZED VIEW trades_hourly DROP COLUMN max_price;
```

If the view's query still computes `max_price`, refresh ignores that query
column, and
[`materialized_views()`](/docs/query/functions/meta/#materialized_views) lists
it in `ignored_query_columns`. To stop computing it, remove it from the query
with [`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/):

```questdb-sql title="Stop computing the dropped column"
ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume
  FROM trades
  SAMPLE BY 1h
);
```

## Behavior

| Aspect                | Description                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| View rows             | Kept, without the dropped column                                                                                   |
| Columns per statement | One. Run one statement per column                                                                                  |
| View status           | Unchanged. A view that is invalid stays invalid                                                                    |
| Dependent views       | A [live view](/docs/concepts/live-views/) that reads the dropped column becomes invalid. A materialized view that reads it becomes invalid at its next refresh, when its query no longer compiles |

You cannot drop:

- The view's designated timestamp.
- A column that the view's [`EXPIRE ROWS`](/docs/concepts/expire-rows/) policy
  reads. Change or drop the policy first with
  [`ALTER MATERIALIZED VIEW SET EXPIRE`](/docs/query/sql/alter-mat-view-set-expire/).

To rename a view column, add a column with the new name, change the query to
produce it, then drop the old column. See
[Changing a materialized view](/docs/concepts/materialized-views/#rename-a-column).

## Permissions (Enterprise)

Dropping a column of a materialized view requires the `DROP COLUMN` permission
on the view:

```questdb-sql title="Grant drop column permission"
GRANT DROP COLUMN ON trades_hourly TO user1;
```

## Errors

| Error                                                                         | Cause                                                                                                                                         |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid column: <name>`                                                      | The view has no column of that name                                                                                                           |
| `materialized views accept one column per statement`                          | The statement lists more than one column                                                                                                      |
| `cannot drop the designated timestamp column of a materialized view`          | The column is the view's designated timestamp                                                                                                 |
| `the EXPIRE ROWS policy of the materialized view reads the column`            | The view's `EXPIRE ROWS` policy reads the column                                                                                              |
| `materialized view SQL relies on generated column names, give its columns explicit names with ALTER MATERIALIZED VIEW ... AS first` | The view was created by an earlier version from a query with unnamed columns, such as `avg(price)`. Name them with `ALTER ... AS` first |
| `permission denied`                                                           | Missing `DROP COLUMN` permission (Enterprise)                                                                                                 |

## See also

- [Changing a materialized view](/docs/concepts/materialized-views/#changing-a-materialized-view)
- [ALTER MATERIALIZED VIEW ADD COLUMN](/docs/query/sql/alter-mat-view-add-column/)
- [ALTER MATERIALIZED VIEW AS](/docs/query/sql/alter-mat-view-as/)

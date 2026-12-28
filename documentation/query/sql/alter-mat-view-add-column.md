---
title: ALTER MATERIALIZED VIEW ADD COLUMN
sidebar_label: ADD COLUMN
description:
  ALTER MATERIALIZED VIEW ADD COLUMN SQL keyword reference documentation. Add a
  column to a materialized view, keeping its rows.
---

Adds a column to an existing materialized view, keeping the view's rows.

Refresh fills each view column from the query column of the same name. A new
column that the view's query does not produce yet holds `NULL` in every row
until you change the query with
[`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/). See
[Changing a materialized view](/docs/concepts/materialized-views/#changing-a-materialized-view)
for the full workflow.

## Syntax

```questdb-sql
ALTER MATERIALIZED VIEW viewName ADD [ COLUMN ] [ IF NOT EXISTS ] columnName typeDef
```

`typeDef` is a column type, with the same options as
[`ALTER TABLE ADD COLUMN`](/docs/query/sql/alter-table-add-column/), such as
`SYMBOL CAPACITY 1024 INDEX`.

## Parameters

| Parameter       | Description                                                         |
| --------------- | ------------------------------------------------------------------- |
| `viewName`      | Name of the materialized view                                       |
| `IF NOT EXISTS` | Do nothing if the view already has a column of that name and type   |
| `columnName`    | Name of the new column                                              |
| `typeDef`       | Type of the new column                                              |

## Example

Add a `max_price` column to an hourly view, then change the view's query to
compute it:

```questdb-sql title="Add a column and fill it"
ALTER MATERIALIZED VIEW trades_hourly ADD COLUMN max_price DOUBLE;

ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume,
    max(price) AS max_price
  FROM trades
  SAMPLE BY 1h
);
```

Refresh computes `max_price` for the buckets it refreshes from then on. Rows
that the view already holds keep `NULL` in the new column. To compute it for
them as well, run a
[`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) over their time
range.

If the query already produces a column of the new column's name, the next
refresh fills it, with no `ALTER ... AS` needed. A passthrough view whose query
is `SELECT *` is such a case: a column that the base table gains later reaches
the view once you add it with `ADD COLUMN`. See
[Columns after base table changes](/docs/concepts/materialized-views/#columns-are-fixed-at-creation).

## Behavior

| Aspect            | Description                                                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing rows     | Hold `NULL` in the new column                                                                                                                               |
| Columns per statement | One. Run one statement per column                                                                                                                       |
| Type check        | When the query produces a column of the same name, its type must be convertible to the new column's type, as in `INSERT INTO ... SELECT`                    |
| View status       | Unchanged. A view that is invalid stays invalid                                                                                                              |
| Monitoring        | `unmapped_view_columns` in [`materialized_views()`](/docs/query/functions/meta/#materialized_views) lists the view columns that the query does not produce |

You can add a column even when the view's query no longer compiles, for
example because the base table lost a column. QuestDB then skips the type check,
so you can add the column that your fixed query will produce.

## Permissions (Enterprise)

Adding a column to a materialized view requires the `ADD COLUMN` permission on
the view:

```questdb-sql title="Grant add column permission"
GRANT ADD COLUMN ON trades_hourly TO user1;
```

## Errors

| Error                                                                                                         | Cause                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `materialized views accept one column per statement`                                                          | The statement lists more than one column                                                                                                      |
| `column '<name>' already exists`                                                                              | The view already has a column of that name. Use `IF NOT EXISTS` to skip it                                                                   |
| `column already exists with a different column type`                                                          | `IF NOT EXISTS` named a column that the view has with another type                                                                           |
| `inconvertible types: <query type> -> <view type>`                                                            | The query produces a column of that name whose type isn't convertible to the new column's type                                                |
| `materialized view SQL relies on generated column names, give its columns explicit names with ALTER MATERIALIZED VIEW ... AS first` | The view was created by an earlier version from a query with unnamed columns, such as `avg(price)`. Name them with `ALTER ... AS` first |
| `permission denied`                                                                                           | Missing `ADD COLUMN` permission (Enterprise)                                                                                                  |

## See also

- [Changing a materialized view](/docs/concepts/materialized-views/#changing-a-materialized-view)
- [ALTER MATERIALIZED VIEW AS](/docs/query/sql/alter-mat-view-as/)
- [ALTER MATERIALIZED VIEW DROP COLUMN](/docs/query/sql/alter-mat-view-drop-column/)
- [REFRESH MATERIALIZED VIEW](/docs/query/sql/refresh-mat-view/)

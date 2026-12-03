---
title: ALTER MATERIALIZED VIEW AS
sidebar_label: AS
description:
  ALTER MATERIALIZED VIEW AS SQL keyword reference documentation. Replace the
  query of a materialized view, or move it to another base table, keeping its
  rows.
---

Replaces the query of an existing materialized view, keeping the view's rows,
columns, refresh settings, partitioning, `TTL`, `EXPIRE ROWS` policy, indexes,
and grants. With `WITH BASE`, it also moves the view to another base table.

## Syntax

```
ALTER MATERIALIZED VIEW viewName [ WITH BASE baseTableName ] AS { query | ( query ) }
```

## Parameters

| Parameter   | Description                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------- |
| `viewName`  | Name of the materialized view                                                                     |
| `WITH BASE` | Base table of the new query. Required when the query reads more than one table, or to move the view to another base table |
| `query`     | The new query of the view                                                                         |

## Example

Change how an hourly view computes its rows, here by ignoring zero-size trades:

```questdb-sql title="Replace the view's query"
ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume
  FROM trades
  WHERE amount > 0
  SAMPLE BY 1h
);
```

Refresh uses the new query for the buckets it refreshes from then on. The view
keeps the rows it already holds, so older buckets still show what the old query
computed. To recompute them with the new query, run a
[`REFRESH ... RANGE`](/docs/query/sql/refresh-mat-view/#range) over their time
range, or a [`REFRESH ... FULL`](/docs/query/sql/refresh-mat-view/#full).

## How the new query maps to the view

The statement does not change the view's columns. Refresh writes each query
column into the view column of the same name, in any order, converting its type
as `INSERT INTO ... SELECT` would:

- A view column that the new query does not produce holds `NULL` in the rows
  that refresh writes.
- A query column that the view lacks is ignored. Add it to the view first with
  [`ALTER MATERIALIZED VIEW ADD COLUMN`](/docs/query/sql/alter-mat-view-add-column/).

`unmapped_view_columns` and `ignored_query_columns` in
[`materialized_views()`](/docs/query/functions/meta/#materialized_views) list
both kinds. See
[Changing a materialized view](/docs/concepts/materialized-views/#changing-a-materialized-view)
for workflows that combine `ADD COLUMN`, `ALTER ... AS`, and `DROP COLUMN`.

## Rules for the new query

The new query follows the rules of
[`CREATE MATERIALIZED VIEW`](/docs/query/sql/create-mat-view/#rules-and-defaults),
including [explicit column names](/docs/query/sql/create-mat-view/#column-names).
It also has to fit the view:

- **Same kind of view.** An aggregating view takes an aggregating query, and a
  [passthrough view](/docs/concepts/materialized-views/#passthrough-views) takes
  a passthrough query.
- **Same time buckets.** An aggregating query keeps the view's `SAMPLE BY`
  interval, time zone, and offset.
- **Same designated timestamp.** The query produces the view's designated
  timestamp under its name and type, taken from the base table's designated
  timestamp.
- **Every column converts.** Each query column converts to the view column of
  its name.
- **No accidental rename.** A query column that the view lacks cannot take the
  place of a view column that the query stops producing. To keep the view
  column, alias the query column to its name. To replace it, add the new column
  with `ADD COLUMN` first.
- **Reads its base table.** Without `WITH BASE`, the query must read the view's
  current base table, and that table must still exist.

The statement cannot change the view's refresh strategy, partitioning, `TTL`, or
`EXPIRE ROWS` policy. Use the other `ALTER MATERIALIZED VIEW` statements for
those.

## When the new query takes effect

The statement checks the new query, then writes the new definition to the
view's [WAL](/docs/concepts/write-ahead-log/) and returns. The view switches to
the new query once its WAL applies that entry, usually right away.

Until then, statements that depend on the view's definition wait for it, up to
the query timeout: `REFRESH MATERIALIZED VIEW`, and further
`ALTER MATERIALIZED VIEW ... AS`, `ADD COLUMN`, and `DROP COLUMN` statements.
Automatic refreshes wait as well.

If the view's WAL is suspended before it applies the entry, the `ALTER`
statements and `REFRESH ... RANGE` fail and name the cause, while `FULL` and
`INCREMENTAL` refreshes wait. Run
[`ALTER MATERIALIZED VIEW RESUME WAL`](/docs/query/sql/alter-mat-view-resume-wal/)
to let the entry apply.

## Fix a view that no longer refreshes

When a base table change breaks the view's query, for example a dropped or
renamed column, the view becomes invalid at its next refresh. Replace the query
with one that works, then bring the view back with
[`REFRESH ... RESUME`](/docs/query/sql/refresh-mat-view/#resume), which keeps
the view's rows:

```questdb-sql title="Repair a view after a base column rename"
-- The base table renamed price to px
ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(px) AS avg_price, sum(amount) AS volume
  FROM trades
  SAMPLE BY 1h
);

REFRESH MATERIALIZED VIEW trades_hourly RESUME;
```

`ALTER ... AS` works on an invalid view, and leaves it invalid until `RESUME`.

## Move the view to another base table

`WITH BASE` names the new base table. It has to be a WAL table or a materialized
view, with the same designated timestamp type as the view, such as
`TIMESTAMP` or `TIMESTAMP_NS`. The query has to read it:

```questdb-sql title="Move a view to a new base table"
ALTER MATERIALIZED VIEW trades_hourly WITH BASE trades_v2 AS (
  SELECT timestamp, symbol, avg(price) AS avg_price, sum(amount) AS volume
  FROM trades_v2
  SAMPLE BY 1h
);
```

The view keeps its rows but becomes invalid, with the reason
`base table changed`: its refresh position belongs to the old base table. Bring
it back with `RESUME SKIP BACKLOG`, which starts refreshing from the new base
table's latest transaction, then recompute the time range you need with
`REFRESH ... RANGE`:

```questdb-sql title="Start refreshing from the new base table"
REFRESH MATERIALIZED VIEW trades_hourly RESUME SKIP BACKLOG;

REFRESH MATERIALIZED VIEW trades_hourly
  RANGE FROM '2025-01-01T00:00:00Z' TO '2025-07-01T00:00:00Z';
```

Use `WITH BASE` also when the view's base table was dropped or renamed: without
it, the statement fails with `base table does not exist`. `WITH BASE` that names
the current base table changes nothing about the base table.

## Views from earlier versions

Earlier versions accepted queries with unnamed columns, such as `avg(price)`,
and gave the view's columns generated names, such as `avg`. Refresh copies such
a query's columns into the view by position, not by name, and
`ADD COLUMN` and `DROP COLUMN` refuse the view until its query names its
columns.

[`SHOW CREATE MATERIALIZED VIEW`](/docs/query/sql/show/#show-create-materialized-view)
prints such a query with the aliases that the view's columns need. Run that
query with `ALTER ... AS`:

```questdb-sql title="Name the columns of an older view"
-- An earlier version stored: SELECT timestamp, symbol, avg(price) FROM trades SAMPLE BY 1h
SHOW CREATE MATERIALIZED VIEW trades_hourly;
-- ... AS (SELECT timestamp, symbol, avg(price) AS avg FROM trades SAMPLE BY 1h) ...

ALTER MATERIALIZED VIEW trades_hourly AS (
  SELECT timestamp, symbol, avg(price) AS avg
  FROM trades
  SAMPLE BY 1h
);
```

## Permissions (Enterprise)

Replacing the query requires the `ALTER MATERIALIZED VIEW` permission on the
view, and `SELECT` on every table the new query reads:

```questdb-sql title="Grant alter permission"
GRANT ALTER MATERIALIZED VIEW ON trades_hourly TO user1;
```

The view creator receives this permission with the `GRANT` option. On upgrade,
QuestDB Enterprise grants it to every principal that holds
`DROP MATERIALIZED VIEW`, at the same level.

## Errors

| Error | Cause |
| ----- | ----- |
| `column '<expr>' requires an explicit alias` | A computed column, constant, or repeated column name has no alias |
| `materialized view query must keep the view's sampling interval` | The query changes the `SAMPLE BY` interval |
| `materialized view query must keep the view's SAMPLE BY time zone and offset` | The query changes the `SAMPLE BY` time zone or offset |
| `materialized view query must produce the view's designated timestamp as its designated timestamp` | The query renames, drops, or changes the type of the view's designated timestamp |
| `materialized view without a sampling interval takes no SAMPLE BY or GROUP BY timestamp_floor()` | The view is a passthrough view and the query aggregates |
| `non-aggregating materialized view takes only a non-aggregating query over its base table` | The view is a passthrough view and the query is not a passthrough query |
| `inconvertible types: <query type> -> <view type>` | A query column does not convert to the view column of its name |
| `materialized view column does not match the query column at the same position` | A query column that the view lacks takes the place of a view column that the query stops producing |
| `materialized view query does not read its base table, name the new base table with WITH BASE` | The query reads another table than the view's base table |
| `base table does not exist, name the new base table with WITH BASE` | The view's base table was dropped or renamed |
| `materialized view WAL is suspended` | The view's WAL is suspended before an earlier `ALTER ... AS`. Resume it first |
| `permission denied` | Missing `ALTER MATERIALIZED VIEW` permission, or `SELECT` on a table the query reads (Enterprise) |

## See also

- [Changing a materialized view](/docs/concepts/materialized-views/#changing-a-materialized-view)
- [ALTER MATERIALIZED VIEW ADD COLUMN](/docs/query/sql/alter-mat-view-add-column/)
- [ALTER MATERIALIZED VIEW DROP COLUMN](/docs/query/sql/alter-mat-view-drop-column/)
- [REFRESH MATERIALIZED VIEW](/docs/query/sql/refresh-mat-view/)
- [SHOW CREATE MATERIALIZED VIEW](/docs/query/sql/show/#show-create-materialized-view)

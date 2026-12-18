---
title: ORDER BY keyword
sidebar_label: ORDER BY
description: ORDER BY SQL keyword reference documentation.
---

Sort the results of a query in ascending or descending order.

## Syntax

```questdb-sql
SELECT ...
ORDER BY columnName [ASC | DESC] [NULLS FIRST | NULLS LAST] [, ...];
```

Default order is `ASC`. You can omit to order in ascending order.

`NULLS FIRST` and `NULLS LAST` set where `NULL` goes, whatever the direction. If
you omit both, see [Where NULL sorts](#where-null-sorts).

## Notes

Ordering data requires holding it in RAM. For large operations, we suggest you
check you have sufficient memory to perform the operation.

## Where NULL sorts

By default, `NULL` sorts below every value: first in ascending order, last in
descending order.

| Clause                        | Where `NULL` goes |
| :---------------------------- | :---------------- |
| `ORDER BY x`                  | First             |
| `ORDER BY x DESC`             | Last              |
| `ORDER BY x NULLS LAST`       | Last              |
| `ORDER BY x DESC NULLS FIRST` | First             |

In `FLOAT` and `DOUBLE` columns, `NaN`, `Infinity` and `-Infinity` count as
`NULL`. They sort together with it, in no particular order among themselves.

`LONG128` is the one exception to the default: a few of its values sort below
`NULL`. Write `NULLS FIRST` or `NULLS LAST` if the place of `NULL` matters
there.

With `LIMIT`, an ascending sort returns the `NULL` rows first. To get the lowest
values instead, put `NULL` last or filter it out:

```questdb-sql title="The ten lowest prices, NULL only if there are fewer than ten"
SELECT * FROM trades ORDER BY price NULLS LAST LIMIT 10;
```

```questdb-sql title="The ten lowest prices, never NULL"
SELECT * FROM trades WHERE price IS NOT NULL ORDER BY price LIMIT 10;
```

### Limitations

- A window cannot take the clause: `OVER (ORDER BY x NULLS LAST)` is an error.
  Windows use the default order.
- A correlated [`LATERAL`](/docs/query/sql/lateral-join/) sub-query cannot
  combine the clause with `LIMIT`.
- `ORDER BY timestamp DESC NULLS FIRST` sorts the rows, although the designated
  timestamp is never `NULL`. Leave the clause out, and QuestDB reads the table
  backwards instead.

:::note

Versions of QuestDB that do not support `NULLS FIRST` and `NULLS LAST` sort
`NULL` in `FLOAT` and `DOUBLE` columns the other way round: last in ascending
order, first in descending order. If a query relies on that, write
`ORDER BY x NULLS LAST` or `ORDER BY x DESC NULLS FIRST`.

[`array_sort()`](/docs/query/functions/array/#array_sort) sorts the elements of
an array and has its own rule for `NULL`.

:::

## Examples

```questdb-sql title="Omitting ASC will default to ascending order" demo
SELECT * FROM trades
WHERE timestamp IN '$now-1m..$now'
ORDER BY symbol;
```

```questdb-sql title="Ordering in descending order" demo
SELECT * FROM trades
WHERE timestamp IN '$now-1m..$now'
ORDER BY symbol DESC;
```

```questdb-sql title="Multi-level ordering" demo
SELECT * FROM trades
WHERE timestamp IN '$now-1m..$now'
ORDER BY symbol, side DESC;
```

```questdb-sql title="NULL at the end, whatever the direction"
SELECT * FROM trades
WHERE timestamp IN '$now-1m..$now'
ORDER BY price DESC NULLS LAST
LIMIT 10;
```

---
title: ALTER TABLE RESUME REMOTE
sidebar_label: RESUME REMOTE
description:
  ALTER TABLE RESUME REMOTE SQL keyword reference documentation. Binds a
  QuestDB Enterprise remote table to its source table again, keeping the data
  the remote table already holds.
---

Binds a [remote table](/docs/query/sql/create-remote-table/) to a source table
again and resumes following it, keeping the data the remote table already
holds. Use it when the remote table stopped because its source changed under
it: the writer was rebuilt or rebased the table, dropped it and created a
successor, or cleaned up WAL the remote table had not reached. Dropping and
creating the remote table again would lose every partition that the source no
longer has.

:::note

Remote tables are available in **QuestDB Enterprise** only.

:::

## Syntax

```questdb-sql
ALTER TABLE tableName RESUME REMOTE FROM [source] TABLE 'sourceTable'
    [AT 'timestamp' | FROM LATEST | FROM BACKUP];
```

- `tableName` is the remote table.
- `source` is the location to follow. Leave it out to keep the current one.
  The same rules apply as in
  [`CREATE REMOTE TABLE`](/docs/query/sql/create-remote-table/#description).
- `sourceTable` is the table to follow in that location, as a string. It may
  be a different table from the one followed so far, such as the successor of
  a dropped table.

The last clause sets where following starts:

| Clause           | Following starts                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| none             | Right after the last source transaction the table applied                                              |
| `AT 'timestamp'` | At the first source transaction committed at or after this time. This is the commit time, not a timestamp in the rows. A time before the oldest transaction the source still holds starts at that transaction, and a time after its last one works as `FROM LATEST` |
| `FROM LATEST`    | After the source table's last transaction. Earlier transactions are skipped                            |
| `FROM BACKUP`    | With the source's latest backup of the table that its WAL continues, followed by the WAL after it      |

## Description

The statement checks the source table and records the new binding as a
transaction of the remote table, which replicates to the replicas like every
other change. The primary then follows the source from the new starting point.
A resume while the table is being seeded cancels that seed and takes its
place.

Without a clause, the statement continues exactly where the table stopped. It
fails when that is not possible, and asks for `AT`, `FROM LATEST` or
`FROM BACKUP`:

- `target source table has a different identity or directory`: the source
  table is not the one followed so far. It was rebased or created again, or
  the source holds another database
- `source WAL no longer holds the next transaction`: the source cleaned up
  WAL the table had not reached

### FROM BACKUP

`FROM BACKUP` fills a gap with the source's latest backup of the table, while
keeping the remote table's older data. The remote table drops every local
partition from the backup's oldest partition onward, in one transaction, then
copies the backup's rows in their place, in transactions of up to 100,000 rows.
Partitions strictly older than the backup stay as they are, which can leave a
[gap](#gaps). When the remote table holds no partition older than the backup,
it replaces the whole table.
Following then continues with the WAL after the backup.

While the copy runs, queries see the dropped partitions empty, then filling.

The statement returns once the copy is complete. It fails when the source has
no backup of the table that its WAL continues, with
`cannot resume remote table from backup`, or when the backup holds cold
storage partitions. Because it replaces data, materialized views and live
views over the table are invalidated.

### Gaps

A resume leaves a gap when the remote table keeps rows and moves past source
transactions without replaying them:

- `AT` and `FROM LATEST` can skip source transactions. The remote table lacks
  their rows.
- A partial `FROM BACKUP` takes everything up to the backup from the backup, but
  only for the partitions the backup replaces. The older partitions lack
  whatever the skipped transactions inserted, updated or removed in them. The
  gap is reported even when those transactions only touched newer partitions,
  as the server does not check that.
- With `AT`, `FROM LATEST`, or a partial `FROM BACKUP`, following a different
  source table always counts as a gap.

The most recent gap is in
[`remote_tables()`](/docs/query/functions/meta/#remote_tables):

- `gap_from_txn` and `gap_from_ts`: the last source transaction the table
  applied before the gap, and its commit time
- `gap_to_txn`: the first source transaction the table applied after the gap
- `gap_to_ts`: for `AT`, the commit time of the first source transaction
  applied after the gap (or the supplied `AT` timestamp when `AT` is at or
  past the source's last transaction); for `FROM LATEST`, the commit time of
  the source's last transaction at the resume; for `FROM BACKUP`, the time of
  the backup

A later resume that skips nothing leaves the gap as it is, one that skips more
transactions extends it or reports the newer gap, and an `AT` that goes back
into or before it removes what is replayed. A `FROM BACKUP` that replaces the
whole table clears the gap. So does a `RESUME REMOTE` without a clause: run it
to acknowledge a gap once you have checked that the remote table lacks nothing
you need.

`AT` can also apply a transaction whose rows the table already holds. Those
rows are deduplicated only when the source table has
[deduplication](/docs/concepts/deduplication/) enabled. `FROM LATEST` never
overlaps.

### Compatibility checks

The source table must match the remote table in partitioning, in the name and
type of the designated timestamp, and in the type of every column the two have
in common. Columns that exist on only one side are allowed. A column that only
the remote table has keeps its type: if the source later adds a column of that
name with another type, the remote table is suspended as malformed.

The values of `SYMBOL` columns stay correct across the change: after the
remote table starts following a different source table, or skips
transactions, it maps the source's symbols to its own by value. To build that
mapping, a table with `SYMBOL` columns needs a backup of the source table that
is no later than the point following resumes from, and that the source's WAL
continues. Only when the source still holds the table's WAL from its creation
is no backup needed. Without such a backup, the statement fails with
`cannot resume remote table with SYMBOL columns`. When the source has only
backups after that transaction, as for an `AT` in the past, the error asks for
a later `AT` or `FROM LATEST`. Otherwise it asks for a backup on the source.

### Where it runs

The statement runs on the primary, and needs the `RESUME WAL` permission on
the table and the database-level `REPLICATION` permission.

## Examples

The edge node that writes `sensor` was rebuilt, and the central cluster's
`edge1_sensor` holds 60 days the edge no longer has. Follow the rebuilt table
from its latest backup, keeping the older days:

```questdb-sql
ALTER TABLE edge1_sensor RESUME REMOTE FROM TABLE 'sensor' FROM BACKUP;
```

Follow the rebuilt table from a point in time:

```questdb-sql
ALTER TABLE edge1_sensor RESUME REMOTE FROM TABLE 'sensor'
    AT '2026-12-08T00:00:00Z';
```

Follow only new data, from now on:

```questdb-sql
ALTER TABLE edge1_sensor RESUME REMOTE FROM TABLE 'sensor' FROM LATEST;
```

Check the result and any gap:

```questdb-sql
SELECT table_name, state, last_source_txn, gap_from_ts, gap_to_ts
FROM remote_tables()
WHERE table_name = 'edge1_sensor';
```

## See also

- [`CREATE REMOTE TABLE`](/docs/query/sql/create-remote-table/)
- [`ALTER TABLE RESUME WAL`](/docs/query/sql/alter-table-resume-wal/)
- [Replication destinations](/docs/high-availability/replication-destinations/#follow-a-table-another-database-writes)

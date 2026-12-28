---
title: ALTER TABLE SET TYPE
sidebar_label: SET TYPE
description: ALTER TABLE SET TYPE SQL keyword reference documentation.
---

Converts a non-WAL table to WAL, or a WAL table to non-WAL.

:::info

**Upgrading QuestDB?**

Apply table conversions separately from the version upgrade.

If upgrading, match the following sequence:

1. Convert/`ALTER` tables
2. Restart
3. Upgrade
4. Restart

:::

## Syntax

```questdb-sql
ALTER TABLE tableName SET TYPE [BYPASS] WAL;
```

## Description

The command schedules the conversion of the specified table to WAL or non-WAL
type. The actual conversion takes place on the next restart of the server.

The conversion keeps the table's settings, including its
[TTL](/docs/concepts/ttl/), `FORMAT PARQUET`, per-column Parquet encoding, and
[deduplication](/docs/concepts/deduplication/) keys and mode. A table with a
TTL keeps dropping partitions that are past the TTL after the conversion.

:::note

QuestDB versions before 10.2.0 and QuestDB Enterprise versions before 4.2.1
dropped the TTL, `FORMAT PARQUET`, and per-column Parquet encoding of a table
they converted to WAL. Check the TTL of a table before you convert it, because
it stays in effect after the conversion.

:::

:::warning Merge-append partitions

[Merge-append partitions](/docs/concepts/merge-append-partitions/) are not
supported on non-WAL tables. Before converting a partitioned WAL table to
non-WAL, set `cairo.o3.partition.merge.append.enabled=false`, restart, and run
`ALTER TABLE tableName SQUASH PARTITIONS`. Only then run
`ALTER TABLE tableName SET TYPE BYPASS WAL` and restart again.

:::

If the command is issued more than once before the restart, the last command
overrides all previous ones.

If the target type of the conversion is the same as the current type of the
table, the statement cancels a pending conversion, if any.

In QuestDB Enterprise with [cold storage](/docs/concepts/cold-storage/) enabled,
`SET TYPE` is refused:

- on a table that cold storage tracks, that has a cold storage manifest, or whose storage policy has a `TO REMOTE` stage, and on every table of an instance that is not the cold storage manager until its first catalog sync, with `cannot change table type, table is tracked by cold storage or its catalog is not synced yet`
- on every table while the instance changes cold storage role, with `cannot change table type, cold storage state is not known yet, retry`
- on a table that holds partitions with [late rows in cold storage](/docs/concepts/cold-storage-late-rows/), with `cannot change table type, table has a delta-active partition or delta data`

The conversion restarts the table's WAL transaction numbers, which cold storage
uses to match partitions with their objects. On startup, QuestDB cancels a
pending conversion of a table with cold storage or late-row state. A pending
conversion also blocks `TO REMOTE`. See
[SET STORAGE POLICY](/docs/query/sql/alter-table-set-storage-policy/#constraints).

Since QuestDB 10.2.0 and QuestDB Enterprise 4.2.1, a conversion to non-WAL
loses no committed transaction: the restart first applies every transaction
still waiting in the WAL and flushes the table, then converts it. If that
cannot finish, because the table is suspended or a transaction fails to apply,
the conversion is refused: the table stays a WAL table, keeps its WAL and the
pending conversion, and the start logs a critical error (one line in the log,
wrapped here):

```text
could not apply the WAL before the conversion to non-WAL, the table stays a WAL
table; resume it, let it catch up and restart [table=..., seqTxn=...,
lastSeqTxn=..., suspended=...]
```

Resume the table with
[`ALTER TABLE RESUME WAL`](/docs/query/sql/alter-table-resume-wal/), let the
WAL apply catch up, and restart: the next start tries the conversion again. If
a flush fails during the conversion, QuestDB stops, in every commit mode.

Converting to non-WAL no longer drops the transactions waiting in the WAL: the
next start applies them first. Convert a table once it has caught up, when
`writerTxn` equals `sequencerTxn` in
[`wal_tables()`](/docs/query/functions/meta/#wal_tables).

To drop the transactions not yet applied on purpose, use
[`ALTER TABLE REBASE WAL`](/docs/query/sql/alter-table-rebase-wal/) instead of
converting the table to non-WAL and back. No restart required. Enable
`cairo.wal.apply.suspended.write.denied`, then suspend and rebase the table:

```questdb-sql
ALTER TABLE trades SUSPEND WAL;
ALTER TABLE trades REBASE WAL;
```

A non-WAL table gets no power-loss protection from
[adaptive durability mode](/docs/concepts/durability/): it behaves as in
`nosync`.

## Examples

To convert a non-WAL table to WAL:

```sql
ALTER TABLE weather SET TYPE WAL;
-- now restart instance
```

To convert a WAL table to non-WAL:

```sql
ALTER TABLE weather SET TYPE BYPASS WAL;
-- now restart instance
```

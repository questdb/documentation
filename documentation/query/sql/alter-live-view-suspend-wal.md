---
title: ALTER LIVE VIEW SUSPEND WAL
sidebar_label: SUSPEND WAL
description:
  ALTER LIVE VIEW SUSPEND WAL pauses WAL apply and background refreshes for a
  live view until you resume it with ALTER LIVE VIEW RESUME WAL.
---

Pauses [WAL](/docs/concepts/write-ahead-log/) apply and background refreshes for
a [live view](/docs/concepts/live-views/). Reverse it with
[`ALTER LIVE VIEW RESUME WAL`](/docs/query/sql/alter-live-view-resume-wal/).

## Syntax

```questdb-sql
ALTER LIVE VIEW viewName SUSPEND WAL;
```

## Parameters

| Parameter | Description |
| --------- | ----------- |
| `viewName` | Name of the live view to suspend |

## Behavior

While a live view is suspended:

- Background refreshes pause cleanly and the view stays queryable with the rows
  it has already published.
- The view continues holding the base table's WAL purge floor and pinned base
  snapshots until resumed, so a long suspension increases base WAL retention.
- [`live_views()`](/docs/query/functions/meta/#live_views) still reports
  `view_status = 'active'`. Check
  [`wal_tables()`](/docs/query/functions/meta/#wal_tables) or
  [`tables()`](/docs/query/functions/meta/#tables) to see suspended live views:

```questdb-sql title="Find suspended live views"
SELECT w.name, w.writerTxn, w.sequencerTxn, w.errorTag
FROM wal_tables() w
JOIN live_views() v ON w.name = v.view_name
WHERE w.suspended;
```

## Suspending across a restart

`ALTER LIVE VIEW ... SUSPEND WAL` applies at runtime and does not survive a
restart. To keep a live view suspended across restarts, add its physical
directory name (`view_table_dir_name` from
[`live_views()`](/docs/query/functions/meta/#live_views), for example
`trades_ma~3`, not `view_name`) to
[`cairo.wal.apply.suspended.tables`](/docs/configuration/wal/#cairowalapplysuspendedtables).

A view listed in `cairo.wal.apply.suspended.tables` cannot be resumed with
`ALTER LIVE VIEW RESUME WAL`; remove it from the setting and call
[`reload_config()`](/docs/query/functions/meta/#reload_config) instead.

## Examples

```questdb-sql title="Suspend refreshes on a live view"
ALTER LIVE VIEW trades_ma SUSPEND WAL;
```

```questdb-sql title="Resume refreshes"
ALTER LIVE VIEW trades_ma RESUME WAL;
```

## Permissions (Enterprise)

Suspending and resuming WAL share the `RESUME WAL` permission on the view:

```questdb-sql title="Grant suspend and resume permission"
GRANT RESUME WAL ON trades_ma TO user1;
```

## Errors

Messages are shown by their stable prefix. The server may append details, such
as `[name=trades_ma]`.

| Error | Cause |
| ----- | ----- |
| `live view name expected` | The name refers to a table or view that is not a live view |
| `table does not exist` | No table or view with this name exists |
| `'resume' or 'suspend' expected` | The statement uses an unsupported `ALTER LIVE VIEW` operation, such as `SET TTL` or `ADD COLUMN`. Only `RESUME WAL` and `SUSPEND WAL` are supported |

## See also

- [Live views concept](/docs/concepts/live-views/)
- [ALTER LIVE VIEW RESUME WAL](/docs/query/sql/alter-live-view-resume-wal/)
- [ALTER TABLE SUSPEND WAL](/docs/query/sql/alter-table-suspend-wal/)
- [CREATE LIVE VIEW](/docs/query/sql/create-live-view/)
- [wal_tables() function](/docs/query/functions/meta/#wal_tables)

---
title: ALTER LIVE VIEW SUSPEND WAL
sidebar_label: SUSPEND WAL
description:
  ALTER LIVE VIEW SUSPEND WAL pauses WAL apply and background refreshes for a
  live view until you resume it with ALTER LIVE VIEW RESUME WAL.
---

Pauses a [live view](/docs/concepts/live-views/): it stops refreshing and stops
applying its own [WAL](/docs/concepts/write-ahead-log/), but stays queryable.
Resume it with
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

- The view doesn't refresh. Queries see the rows it had when you paused it.
- The base table keeps its WAL files for the view until you resume it, so a
  long pause increases the base table's disk usage.
- [`live_views()`](/docs/query/functions/meta/#live_views) still reports
  `view_status = 'active'`. Use
  [`wal_tables()`](/docs/query/functions/meta/#wal_tables) or
  [`tables()`](/docs/query/functions/meta/#tables) to find suspended live
  views:

```questdb-sql title="Find suspended live views"
SELECT w.name, w.writerTxn, w.sequencerTxn, w.errorTag
FROM wal_tables() w
JOIN live_views() v ON w.name = v.view_name
WHERE w.suspended;
```

## Suspending across a restart

`ALTER LIVE VIEW ... SUSPEND WAL` doesn't survive a restart. To keep a live
view paused across restarts, add its directory name to
[`cairo.wal.apply.suspended.tables`](/docs/configuration/wal/#cairowalapplysuspendedtables).
The directory name is in the `view_table_dir_name` column of
[`live_views()`](/docs/query/functions/meta/#live_views), for example
`trades_ma~3`. The view name doesn't work here.

`ALTER LIVE VIEW RESUME WAL` can't resume a view listed in
`cairo.wal.apply.suspended.tables`. Remove the view from the setting and call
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

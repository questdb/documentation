---
title: Monitoring and alerting
description: Monitor QuestDB health and detect table issues like suspended WAL, memory pressure, and slow queries.
---

There are many variables to consider when monitoring an active production
database. This document is designed to be a helpful starting point. We plan to
expand this guide to be more helpful. If you have any recommendations, feel free
to [create an issue](https://github.com/questdb/documentation/issues) or a PR on
GitHub.

For detailed instructions on setting up Prometheus to scrape QuestDB metrics,
see the [Prometheus integration guide](/docs/integrations/other/prometheus/).
To chart metric history with SQL instead, query the built-in
[`sys.metrics`](/docs/operations/logging-metrics/#persisted-metrics) table.

## Basic health check

QuestDB comes with an out-of-the-box health check HTTP endpoint:

```shell title="GET health status of local instance"
curl -v http://127.0.0.1:9003
```

Getting an OK response means the QuestDB process is up and running. This method
provides no further information.

If you allocate 8 vCPUs/cores or less to QuestDB, the HTTP server thread may not
be able to get enough CPU time to respond in a timely manner. Your load balancer
may flag the instance as dead. In such a case, create an isolated thread pool
just for the health check service (the `min` HTTP server), by setting this
configuration option:

```text
http.min.worker.count=1
```

## Alert on critical errors

QuestDB includes a log writer that sends any message logged at critical level to
Prometheus Alertmanager over a TCP/IP socket. To configure this writer, add it
to the `writers` config alongside other log writers. This is the basic setup:

```ini title="log.conf"
writers=stdout,alert
w.alert.class=io.questdb.log.LogAlertSocketWriter
w.alert.level=CRITICAL
```

For more details, see the
[Logging and metrics page](/docs/operations/logging-metrics/#prometheus-alertmanager).

## Detect table health issues

This section covers monitoring and troubleshooting table health issues. For
detailed per-table monitoring, use the [`tables()`](/docs/query/functions/meta/#tables)
function which returns real-time statistics including WAL status, memory pressure,
and performance histograms. The function is lightweight and fully in-memory,
suitable for frequent polling.

:::note

In QuestDB Enterprise, `tables()` and `wal_tables()` list only the tables the
querying principal [can see](/docs/security/rbac/#object-visibility), so a
suspended table hidden from the monitoring account raises no alert. See
[monitoring account](/docs/security/rbac/#monitoring-account) for the grants
that let it see every table.

:::

### Health dashboard query

```questdb-sql
SELECT
    table_name,
    table_row_count,
    wal_pending_row_count,
    CASE
        WHEN table_suspended THEN 'SUSPENDED'
        WHEN table_memory_pressure_level = 2 THEN 'BACKOFF'
        WHEN table_memory_pressure_level = 1 THEN 'PRESSURE'
        ELSE 'OK'
    END AS status,
    wal_txn - table_txn AS lag_txns,
    table_write_amp_p50 AS write_amp,
    table_merge_rate_p99 AS slowest_merge
FROM tables()
WHERE walEnabled
ORDER BY
    table_suspended DESC,
    table_memory_pressure_level DESC,
    wal_pending_row_count DESC;
```

### Detect suspended tables

A WAL table becomes suspended when an error occurs during WAL apply, such as
disk full, corrupted WAL segment, kernel limits reached, or a WAL apply batch
breaching its [memory limit](/docs/configuration/cairo-engine/#memory-limits).
While suspended, new data continues to be written to WAL but is not applied to
the table.

**Detection:**

```questdb-sql
SELECT table_name, table_type FROM tables() WHERE table_suspended;
```

The result includes suspended materialized views (`table_type = 'M'`) and live
views (`table_type = 'L'`). Resume those with
[`ALTER MATERIALIZED VIEW RESUME WAL`](/docs/query/sql/alter-mat-view-resume-wal/)
or [`ALTER LIVE VIEW RESUME WAL`](/docs/query/sql/alter-live-view-resume-wal/);
`ALTER TABLE ... RESUME WAL` fails on views with `cannot modify materialized view`
or `cannot modify live view`.

To see why a table was suspended, query `wal_tables()`. Its `errorTag` column
reads `OUT OF MEMORY` when the cause was a memory limit breach:

```questdb-sql
SELECT name, errorTag, errorMessage FROM wal_tables() WHERE suspended;
```

**Resolution:**

Resume a suspended table from the failed transaction:

```questdb-sql
ALTER TABLE my_table RESUME WAL;
```

If the transaction is corrupted, skip it by specifying the next transaction:

```questdb-sql
-- Find the last applied transaction
SELECT writerTxn FROM wal_tables() WHERE name = 'my_table';

-- Resume from the next transaction
ALTER TABLE my_table RESUME WAL FROM TXN <next_txn>;
```

For corrupted WAL segments (common after disk full errors), you may need to skip
multiple transactions. Query `wal_transactions()` to find all transactions in
the corrupted segment, then resume from the first transaction after that segment.

See [ALTER TABLE RESUME WAL](/docs/query/sql/alter-table-resume-wal/) for
detailed recovery procedures including corrupted segment handling.

### Detect invalid materialized views

Materialized views become invalid when refresh can no longer run their query,
for example after the base table drops or renames a column that the query
reads, or when the base table itself is dropped or renamed. A view is also
invalidated when its refresh keeps failing with an out-of-memory error,
including a breach of the
[refresh memory limit](/docs/configuration/cairo-engine/#memory-limits), after
the deferred retries are exhausted.

**Detection:**

```questdb-sql
SELECT view_name, invalidation_reason
FROM materialized_views()
WHERE view_status = 'invalid';
```

**Resolution:**

Fix the cause first. If the view's query no longer compiles, replace it with
[`ALTER MATERIALIZED VIEW ... AS`](/docs/query/sql/alter-mat-view-as/). If
`invalidation_reason` reports a memory limit breach, raise the
[refresh memory limit](/docs/configuration/cairo-engine/#memory-limits).
Otherwise the view's next refresh breaches it again. Then recover the view,
keeping its rows:

```questdb-sql
REFRESH MATERIALIZED VIEW my_view RESUME;
```

To rebuild the view from the base table instead, run
`REFRESH MATERIALIZED VIEW my_view FULL`. For large tables, this may take
significant time.

See [Materialized view invalidation](/docs/concepts/materialized-views/#view-invalidation)
for more details on causes and prevention.

### Detect stalled cold storage uploads

_Enterprise only._

A [cold storage](/docs/concepts/cold-storage/) partition that stays in the `pending` state is registered for upload but has no durable object yet. A few minutes is normal; hours are not, and usually mean the manager cannot write to the object store.

**Detection:**

```questdb-sql
SELECT timestamp, state, partition_path
FROM table_cold_partitions('trades')
WHERE state = 'pending';
```

**Resolution:**

Confirm this instance actually holds the manager role, since a refresher does not upload:

```questdb-sql
SWITCH COLD STORAGE STATUS;
```

If the role is correct, check credentials, network reachability, and quota against the object store, and confirm `storage.policy.worker.count` is greater than zero. Do not edit the manifest by hand.

See [Operating cold storage](/docs/operations/cold-storage/#troubleshooting) for the full symptom table.

### Detect cold storage maintenance problems

_Enterprise only._

No metric reports the [late rows in cold storage](/docs/concepts/cold-storage-late-rows/) that wait for compaction, so watch these signals.

**Failed compactions**, on every instance, since [`cold_storage_compactions()`](/docs/query/functions/meta/#cold_storage_compactions) reports this instance only:

```questdb-sql
SELECT table_name, partition_name, kind, origin, since, error
FROM cold_storage_compactions()
WHERE status = 'failed';
```

**WAL apply paused on run pressure**, as described in [Batch your writes](/docs/concepts/cold-storage-late-rows/#batch-your-writes). Alert on these log lines, and on the [WAL lag](#detect-transaction-lag-and-pending-rows) of a table that is not suspended:

```text
Delta WAL apply stopped on Run pressure [tableDirName=..., partition=..., retainedRuns=..., oldestSnapshot=...]
Delta WAL apply stopped, pressure check failed [...]
```

**Refused promotions:** a non-null `last_refusal` in [`SWITCH STATUS`](/docs/query/sql/switch-role/) on a replica, such as [`ER011`](/docs/troubleshooting/error-codes/#er011), means it cannot take over as primary yet.

**Failed backups** on a database with cold partitions often mean missing [`_retention/*` permissions](/docs/operations/cold-storage/#1-prepare-the-object-store-root).

**Resolution:** fix the cause that the `error` column or the log names, then run [`ALTER TABLE COMPACT`](/docs/query/sql/alter-table-compact/) again, or wait for the background retry. For run pressure, send fewer, larger transactions. See [Detect small transactions](#detect-small-transactions).

### Detect memory pressure

Memory pressure indicates the system is running low on memory for out-of-order
(O3) operations. Level 1 reduces parallelism to conserve memory. Level 2 enters
backoff mode, which can significantly impact throughput.

**Detection:**

```questdb-sql
SELECT table_name,
       CASE table_memory_pressure_level
           WHEN 1 THEN 'PRESSURE'
           WHEN 2 THEN 'BACKOFF'
       END AS status
FROM tables()
WHERE table_memory_pressure_level > 0;
```

**Resolution:**

Reduce O3 memory allocation per column. The default of 256K actually uses 512K
(2x the configured size). Reducing this frees memory for other operations:

```ini title="server.conf"
cairo.o3.column.memory.size=128K
```

Other options:

- Add more RAM to the server
- Reduce concurrent ingestion load
- Reduce the number of tables with active O3 writes
- Cap the memory a single query or view refresh may allocate with the
  per-workload [memory limits](/docs/configuration/cairo-engine/#memory-limits),
  which leaves more headroom for O3 merges

See [Capacity planning](/docs/getting-started/capacity-planning/#memory-page-size-configuration)
and [Optimize for many tables](/docs/cookbook/operations/optimize-many-tables/)
for detailed configuration guidance.

### Detect small transactions

Small transaction sizes may indicate that the client is sending individual rows
instead of batching. Larger batch sizes reduce transaction overhead and improve
ingestion throughput.

**Detection:**

```questdb-sql
SELECT table_name, wal_tx_size_p50, wal_tx_size_p90, wal_tx_size_max
FROM tables()
WHERE walEnabled
  AND wal_tx_size_p90 > 0
  AND wal_tx_size_p90 < 100;
```

**Resolution:**

- Use the [official client libraries](/docs/connect/overview/#client-libraries)
  which handle batching automatically
- For custom ILP clients, configure auto-flush by row count or time interval
  rather than flushing after each row
- For HTTP/PostgreSQL ingestion, send multiple rows per request
- On QuestDB Enterprise tables with
  [late rows in cold storage](/docs/concepts/cold-storage-late-rows/#batch-your-writes),
  every transaction into a cold partition adds a run of late rows, and many
  small transactions can pause WAL apply

### Detect high write amplification

Write amplification measures how many times data is rewritten during ingestion.
A value of 1.0 is ideal, meaning each row is written exactly once. Higher values
indicate O3 merge overhead from out-of-order data being merged into existing
partitions.

| Value     | Interpretation                                                 |
| --------- | -------------------------------------------------------------- |
| 1.0 – 1.5 | Excellent – minimal rewrites                                   |
| 1.5 – 3.0 | Normal for moderate out-of-order data                          |
| 3.0 – 5.0 | Consider reducing partition size                               |
| > 5.0     | High – reduce partition size or investigate ingestion patterns |

**Detection:**

```questdb-sql
SELECT table_name,
       table_write_amp_p50,
       table_write_amp_p99,
       table_merge_rate_p99 AS slowest_merge
FROM tables()
WHERE walEnabled
  AND table_write_amp_p50 > 3.0
ORDER BY table_write_amp_p99 DESC;
```

**Resolution:**

Reduce partition size to limit the scope of O3 merges. For example, a table
with `PARTITION BY DAY` experiencing high amplification may benefit from
`PARTITION BY HOUR`:

```questdb-sql
-- Recreate with smaller partitions
CREATE TABLE trades_new (
    ...
) TIMESTAMP(ts) PARTITION BY HOUR;
```

Other options:

- Reduce `cairo.writer.data.append.page.size` in server.conf
- Enable [deduplication](/docs/concepts/deduplication/) if data can be replayed
- Investigate client-side to reduce out-of-order data at the source

See [Write amplification](/docs/getting-started/capacity-planning/#write-amplification)
for detailed guidance.

### Detect transaction lag and pending rows

When `wal_txn - table_txn` (pending transactions) or `wal_pending_row_count`
(pending rows) continuously grows, the WAL apply process cannot keep up with
ingestion. The data is safely stored in WAL but not yet visible to queries.

A continuously rising difference indicates that either a table has become
suspended and WAL can't be applied to it, or QuestDB is not able to keep up
with the ingestion rate.

**Detection:**

```questdb-sql
SELECT table_name,
       wal_txn - table_txn AS pending_txns,
       wal_pending_row_count
FROM tables()
WHERE walEnabled
  AND (wal_txn - table_txn > 10 OR wal_pending_row_count > 1000000)
ORDER BY wal_pending_row_count DESC;
```

**Resolution:**

- Check if the table is suspended and resume it. See
  [Detect suspended tables](#detect-suspended-tables).
- Check for memory pressure which limits parallelism. See
  [Detect memory pressure](#detect-memory-pressure).
- Check for high write amplification which slows merges. See
  [Detect high write amplification](#detect-high-write-amplification).
- On QuestDB Enterprise with late rows in cold storage, check for run pressure,
  which stops WAL apply without suspending the table. See
  [Detect cold storage maintenance problems](#detect-cold-storage-maintenance-problems).
- Temporarily reduce ingestion rate to allow the backlog to clear.

See the [`tables()` reference](/docs/query/functions/meta/#tables) for the
complete list of columns and additional example queries.

### Detect adaptive durability problems {#detect-adaptive-commit-problems}

In [adaptive durability mode](/docs/concepts/durability/), commits reach the
disk within about one group-commit window, and a table that is being written
takes a save point about once a minute.

**Detection:**

- The log line `could not advance adaptive durable epoch`: a table's save
  points fail, so its WAL is never removed and the replay after a crash keeps
  growing.
- The server exits with code 55 after `fatal durability barrier failure`: a
  flush failed, and the data it covered may not be on the disk.
- A `not_yet_on_disk` value that keeps growing, from the query in
  [Monitor adaptive durability mode](/docs/concepts/durability/#monitor-adaptive-mode):
  the disk does not keep up with the flushes.

**Resolution:** see
[Troubleshooting](/docs/concepts/durability/#troubleshooting).

## Detect slow queries

QuestDB maintains a table called `_query_trace`, which records each executed
query and the time it took. You can query this table to find slow queries.

Read more on query tracing on the
[Concepts page](/docs/concepts/deep-dive/query-tracing/).

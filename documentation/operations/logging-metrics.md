---
title: Logging and metrics
description:
  Configure and understand QuestDB logging and metrics, including log levels,
  configuration options, Prometheus integration, and the sys.metrics table of
  metric history.
---

This page outlines logging in QuestDB. It covers how to configure logs via
`log.conf`, expose metrics via Prometheus, and query metric history in the
`sys.metrics` table.

- [Logging](/docs/operations/logging-metrics/#logging)
- [Metrics](/docs/operations/logging-metrics/#metrics)

## Log location

QuestDB creates the following file structure in its
[root_directory](/docs/concepts/deep-dive/root-directory-structure/):

```filestructure
questdb
├── conf
├── db
├── log
├── public
└── snapshot (optional)
```

Log files are stored in the `log` folder:

```filestructure
├── log
│   ├── stdout-2020-04-15T11-59-59.txt
│   └── stdout-2020-04-12T13-31-22.txt
```

## Understanding log levels

QuestDB provides the following types of log information:

| Type     | Marker | Details                                                                                                                                                                                                           | Default  |
| -------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Advisory | A      | Startup information such as hosts, listening ports, etc. Rarely used after startup                                                                                                                                | Enabled  |
| Critical | C      | Internal database errors. Serious issues. Things that should not happen in general operation.                                                                                                                     | Enabled  |
| Error    | E      | An error, usually (but not always) caused by a user action such as inserting a `symbol` into a `timestamp` column. For context on how this error happened, check for Info-level messages logged before the error. | Enabled  |
| Info     | I      | Logs for activities. Info-level messages often provide context for an error if one is logged later.                                                                                                               | Enabled  |
| Debug    | D      | Finer details on what is happening. Useful to debug issues.                                                                                                                                                       | Disabled |

For more information, see the
[QuestDB source code](https://github.com/questdb/questdb/blob/master/core/src/main/java/io/questdb/log/LogLevel.java).

### Example log messages

Advisory:

```
2023-02-24T14:59:45.076113Z A server-main Config:
2023-02-24T14:59:45.076130Z A server-main  - http.enabled : true
2023-02-24T14:59:45.076144Z A server-main  - tcp.enabled  : true
2023-02-24T14:59:45.076159Z A server-main  - pg.enabled   : true
```

Critical:

```
2022-08-08T11:15:13.040767Z C i.q.c.p.WriterPool could not open [table=`sys.text_import_log`, thread=1, ex=could not open read-write [file=/opt/homebrew/var/questdb/db/sys.text_import_log/_todo_], errno=13]
```

Error:

```
2023-02-24T14:59:45.059012Z I i.q.c.t.t.InputFormatConfiguration loading input format config [resource=/text_loader.json]
2023-03-20T08:38:17.076744Z E i.q.c.l.u.AbstractLineProtoUdpReceiver could not set receive buffer size [fd=140, size=8388608, errno=55]
```

Info:

```
2020-04-15T16:42:32.879970Z I i.q.c.TableReader new transaction [txn=2, transientRowCount=1, fixedRowCount=1, maxTimestamp=1585755801000000, attempts=0]
2020-04-15T16:42:32.880051Z I i.q.g.FunctionParser call to_timestamp('2020-05-01:15:43:21','yyyy-MM-dd:HH:mm:ss') -> to_timestamp(Ss)
```

Debug:

```
2023-03-31T11:47:05.723715Z D i.q.g.FunctionParser call cast(investmentMill,INT) -> cast(Li)
2023-03-31T11:47:05.723729Z D i.q.g.FunctionParser call rnd_symbol(4,4,4,2) -> rnd_symbol(iiii)
```

## Logging

The logging behavior of QuestDB may be set in dedicated configuration files or
by environment variables.

This section describes how to configure logging using these methods.

### Enable debug log

QuestDB `DEBUG` logging can be set globally.

1. Provide the java option `-Debug` on startup
2. Setting the `QDB_DEBUG=true` as an environment variable

### Configure log.conf

Logs may be configured via a dedicated configuration file `log.conf`.

QuestDB will look for `/log.conf` first in `conf/` directory and then on the
classpath, unless this name is overridden via a command line property:
`-Dout=/something_else.conf`.

QuestDB will create `conf/log.conf` using default values if `-Dout` is not set
and file doesn't exist .

On Windows log messages go to depending on run mode :

- interactive session - console and `$dataDir\log\stdout-%Y-%m-%dT%H-%M-%S.txt`
  (default is `.\log\stdout-%Y-%m-%dT%H-%M-%S.txt` )
- service - `$dataDir\log\service-%Y-%m-%dT%H-%M-%S.txt` (default is
  `C:\Windows\System32\qdbroot\log\service-%Y-%m-%dT%H-%M-%S.txt` )

The possible values to enable within the `log.conf` appear as such:

```shell title="log.conf"
# list of configured writers
writers=file,stdout,http.min

# rolling file writer
w.file.class=io.questdb.log.LogRollingFileWriter
w.file.location=${log.dir}/questdb-rolling.log.${date:yyyyMMdd}
w.file.level=INFO,ERROR
w.file.rollEvery=day
w.file.rollSize=1g

# Optionally, use a single log
# w.file.class=io.questdb.log.LogFileWriter
# w.file.location=questdb-docker.log
# w.file.level=INFO,ERROR,DEBUG

# stdout
w.stdout.class=io.questdb.log.LogConsoleWriter
w.stdout.level=INFO

# min http server, used for error monitoring
w.http.min.class=io.questdb.log.LogConsoleWriter
w.http.min.level=ERROR
## Scope provides specific context for targeted log parsing
w.http.min.scope=http-min-server
```

#### Log writer types

There are four types of writer.

Which one you need depends on your use case.

| Available writers | Description                                                                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| file              | Select from one of the two above patterns. Write to a single log that will grow indefinitely, or write a rolling log. Rolling logs can be split into `minute`, `hour`, `day`, `month` or `year`. |
| stdout            | Writes logs to standard output.                                                                                                                                                                  |
| http.min          | Enabled at port `9003` by default. For more information, see the next section: [minimal HTTP server](#minimal-http-server).                                                                      |

### Minimal HTTP server

To provide a dedicated health check feature that would have no performance knock
on other system components, QuestDB decouples health checks from the REST
endpoints used for querying and ingesting data. For this purpose, a `min` HTTP
server runs embedded in a QuestDB instance and has a separate log and thread
pool configuration.

The `min` server is enabled by default and will reply to any `HTTP GET` request
to port `9003`:

```shell title="GET health status of local instance"
curl -v http://127.0.0.1:9003
```

The server will respond with an HTTP status code of `200`, indicating that the
system is operational:

```shell title="200 'OK' response"
*   Trying 127.0.0.1...
* TCP_NODELAY set
* Connected to 127.0.0.1 (127.0.0.1) port 9003 (#0)
> GET / HTTP/1.1
> Host: 127.0.0.1:9003
> User-Agent: curl/7.64.1
> Accept: */*
>
< HTTP/1.1 200 OK
< Server: questDB/1.0
< Date: Tue, 26 Jan 2021 12:31:03 GMT
< Transfer-Encoding: chunked
< Content-Type: text/plain
<
* Connection #0 to host 127.0.0.1 left intact
```

Path segments are ignored which means that optional paths may be used in the URL
and the server will respond with identical results, e.g.:

```shell title="GET health status with arbitrary path"
curl -v http://127.0.0.1:9003/status
```

For configuration options, see the
[Minimal HTTP server](/docs/configuration/http-min-server/) reference.

From QuestDB 10.3.0 and QuestDB Enterprise 4.2.2, the
[HTTP host and browser checks](/docs/configuration/http-server/#security)
also apply to health checks, Prometheus scrapes, and lifecycle requests.
Without HTTP authentication, list custom host names such as
`questdb.monitoring` in
[`http.allowed.hosts`](/docs/configuration/http-server/#httpallowedhosts) to
avoid `403 Forbidden`.

:::warning

On systems with
[8 Cores and less](/docs/getting-started/capacity-planning/#cpu-cores),
contention for threads might increase the latency of health check service
responses. If you use a load balancer, and it thinks the QuestDB service is dead
with nothing apparent in the QuestDB logs, you may need to configure a dedicated
thread pool for the health check service. To do so, increase
`http.min.worker.count` to `1`.

:::

#### Lifecycle endpoint

`GET /lifecycle` on the same port returns the startup and shutdown state of
every server component as JSON, for probes and coordinators that need more than
the `200` of the health check:

```shell
curl http://127.0.0.1:9003/lifecycle
```

```json
{
  "capturedAtMicros": 1756380000123456,
  "components": [
    {
      "name": "engine",
      "state": "READY",
      "lastTransitionMicros": 1756379991204000,
      "latestProgress": null,
      "hardRequiredDependencies": ["factory-provider"],
      "softDependencies": []
    }
  ]
}
```

- `capturedAtMicros` and `lastTransitionMicros` are epoch microseconds.
- `state` is one of `INIT`, `STARTING`, `DEGRADED`, `READY`, `SWITCHING`,
  `STOPPING`, `STOPPED`, `FAILED`.
- `latestProgress` is `null`, or a progress object while a component is
  restoring data.
- The dependency lists name the components a component waits for.

The response is chunked and lists every component in registration order. Like
the health check, the endpoint follows
[`http.health.check.authentication.required`](/docs/configuration/http-min-server/#httphealthcheckauthenticationrequired).

In QuestDB Enterprise the response also carries `currentRole`, `switchInFlight`,
and `ready`, and the port accepts `POST /lifecycle/switch`. See
[Failover and role switch](/docs/high-availability/failover/#lifecycle-api).

### Environment variables

Values in the log configuration file can be overridden with environment
variables. All configuration keys must be formatted as described in the
[environment variables](#environment-variables) section above.

For example, to set logging on `ERROR` level only:

```shell title="Setting log level to ERROR in log-stdout.conf"
w.stdout.level=ERROR
```

This can be passed as an environment variable as follows:

```shell title="Setting log level to ERROR via environment variable"
export QDB_LOG_W_STDOUT_LEVEL=ERROR
```

### Docker logging

When mounting a volume to a Docker container, a logging configuration file may
be provided in the container located at `./conf/log.conf`. For example, a file
with the following contents can be created:

```shell title="./conf/log.conf"
# list of configured writers
writers=file,stdout,http.min

# file writer
w.file.class=io.questdb.log.LogFileWriter
w.file.location=questdb-docker.log
w.file.level=INFO,ERROR,DEBUG

# stdout
w.stdout.class=io.questdb.log.LogConsoleWriter
w.stdout.level=INFO

# min http server, used for monitoring
w.http.min.class=io.questdb.log.LogConsoleWriter
w.http.min.level=ERROR
## Scope provides specific context for targeted log parsing
w.http.min.scope=http-min-server
```

The current directory can be mounted:

```shell title="Mount the current directory to a QuestDB container"
docker run -p 9000:9000 -v "$(pwd):/var/lib/questdb/" questdb/questdb
```

The container logs will be written to disk using the logging level and file name
provided in the `./conf/log.conf` file, in this case in `./questdb-docker.log`.

### Windows log locations

When running QuestDB as Windows service you can check status in both:

- Windows Event Viewer: Look for events with "QuestDB" source in
  `Windows Logs | Application`
- The service log file: `$dataDir\log\service-%Y-%m-%dT%H-%M-%S.txt`
  - Default: `C:\Windows\System32\qdbroot\log\service-%Y-%m-%dT%H-%M-%S.txt`

## Metrics

QuestDB exposes a `/metrics` endpoint on port `9003` for internal system metrics
in the Prometheus format. To use this functionality and get started with an
example configuration, enable it in within your `server.conf`:

| Property        | Default | Description                         |
| --------------- | ------- | ----------------------------------- |
| metrics.enabled | false   | Enable or disable metrics endpoint. |

For an example on how to setup Prometheus, see the
[QuestDB and Prometheus documentation](/docs/integrations/other/prometheus/).

QuestDB also keeps a history of these metrics in the `sys.metrics` table, with
or without the endpoint. See [Metric history](#persisted-metrics).

### Metric history in `sys.metrics` {#persisted-metrics}

QuestDB samples its own metrics every second and appends them to the
`sys.metrics` table, so you can chart metric history with SQL without running
Prometheus. This is on by default and does not need `metrics.enabled`.
The table holds the metrics of the local node only: it is not replicated, and
[QuestDB Enterprise backups](/docs/operations/backup/) exclude it.

Like other system tables, `sys.metrics` is hidden from `SHOW TABLES` and the
Web Console, so query it by name. It has one row per sample, with `ts` as the
designated timestamp, and one `LONG` or `DOUBLE` column per metric:

- Column names are usually the Prometheus names without the `questdb_` prefix
  and the `_total` suffix, for example `commits` and `memory_rss`.
- Labelled metrics get one column per label value, joined with `__`, for
  example `worker_pool_fiber_live__shared_network`.
- On a network pool split into
  [worker groups](/docs/configuration/shared-workers/#monitoring-worker-groups),
  the fiber metrics get one column per group, with `_g<N>` added to the pool
  name, for example `worker_pool_fiber_live__shared_network_g0`. The columns
  without the suffix get no new values, so queries and dashboards that read
  them need the per-group columns instead.
- Counters are cumulative since server start and reset on restart.
- The memory gauges `memory_rss`, `memory_mem_used`, `memory_free_count`,
  `memory_malloc_count`, `memory_realloc_count` and `memory_jvm_*` are
  refreshed every 60 seconds by default, and rows in between repeat the last
  value. On QuestDB Enterprise, so are `replication_pending_upload_txn`,
  `backup_active_at_last_demote` and `tls_cert_ttl_seconds_*`.

```questdb-sql title="List the available metric columns" demo
SELECT "column", type
FROM table_columns('sys.metrics')
ORDER BY "column";
```

```questdb-sql title="Hourly memory and CPU over the last day" demo
SELECT
    ts,
    max(memory_rss) AS rss_max,
    avg(cpu_questdb_percent) AS cpu_avg
FROM 'sys.metrics'
WHERE ts IN '$now-1d..$now'
SAMPLE BY 1h;
```

```questdb-sql title="Commits per second over the last hour" demo
SELECT ts, commit_delta / elapsed_seconds AS commits_per_sec
FROM (
    SELECT
        ts,
        commits - lag(commits) OVER (ORDER BY ts) AS commit_delta,
        (ts - lag(ts) OVER (ORDER BY ts)) / 1000000.0 AS elapsed_seconds
    FROM 'sys.metrics'
    WHERE ts IN '$now-1h..$now'
)
WHERE commit_delta >= 0 AND elapsed_seconds > 0;
```

This uses the time between samples, so it also works with a different sampling
interval or gaps in the history. Negative changes are omitted; they can occur
when counters reset after a restart.

Data is kept for one week by default, and completed day partitions are
converted to [Parquet](/docs/concepts/parquet/). To change the interval,
retention or excluded metrics, or to turn persistence off with
`metrics.persist.enabled=false`, see the
[persisted metrics configuration](/docs/configuration/logging-metrics/#persisted-metrics).

:::note

QuestDB owns `sys.metrics`. Don't write to or alter it. If its schema is
incompatible at startup, QuestDB drops and recreates it, losing its history.

:::

To monitor QuestDB without an external tool, put queries like these in a Web
Console notebook and turn it into a
[live dashboard](/docs/getting-started/web-console/notebooks/live-dashboards/)
with the grid layout and auto-refresh.

<Screenshot
  alt="A Web Console notebook in grid layout charting WAL rows per second, WAL backlog, CPU and open connections by protocol from sys.metrics"
  title="A monitoring dashboard built from sys.metrics, refreshing every 30 seconds."
  src="images/docs/console/sys-metrics-dashboard.webp"
  height={769}
  width={1568}
/>

### Cold storage read metrics

_Enterprise only._

When [cold storage](/docs/concepts/cold-storage/) is enabled, the endpoint
exposes fifteen additional metrics under the `questdb_cold_chunk_` prefix,
covering the chunk cache and the range reads that serve remote partitions:

| Metric                                         | Type    | Description                                                                  |
| ---------------------------------------------- | ------- | ---------------------------------------------------------------------------- |
| `questdb_cold_chunk_acquire_full_hit_total`    | counter | Reads that found every chunk already resident                                |
| `questdb_cold_chunk_acquire_partial_hit_total` | counter | Reads that found some chunks and fetched the rest                            |
| `questdb_cold_chunk_acquire_full_miss_total`   | counter | Reads where every chunk had to be fetched                                    |
| `questdb_cold_chunk_acquire_hit_chunks_total`  | counter | Chunk lookups served from the cache                                          |
| `questdb_cold_chunk_acquire_miss_chunks_total` | counter | Chunk lookups that had to be fetched                                         |
| `questdb_cold_chunk_download_started_total`    | counter | Range requests dispatched, one per coalesced group                           |
| `questdb_cold_chunk_download_finished_total`   | counter | Range requests that returned data                                            |
| `questdb_cold_chunk_download_failed_total`     | counter | Range requests that failed after retries                                     |
| `questdb_cold_chunk_download_coalesced_total`  | counter | Readers that attached to an in-flight download instead of starting a new one |
| `questdb_cold_chunk_release_evictions_total`   | counter | Chunks evicted when their last lease was released                            |
| `questdb_cold_chunk_in_flight_downloads`       | gauge   | Range requests dispatched but not yet complete                               |
| `questdb_cold_chunk_pending_batches`           | gauge   | Batches the read coordinator is tracking                                     |
| `questdb_cold_chunk_busy_leases`               | gauge   | Currently allocated leases                                                   |
| `questdb_cold_chunk_ready_chunks`              | gauge   | Chunks resident in the ready cache                                           |
| `questdb_cold_chunk_pinned_bytes`              | gauge   | Compressed bytes resident in the ready cache                                 |

Watch rates and ratios rather than raw totals. Sustained
`download_failed_total`, `pending_batches` sitting at its configured cap, or
`pinned_bytes` staying non-zero after query traffic stops are all worth
investigating. See
[Operating cold storage](/docs/operations/cold-storage/#cold-read-metrics).

There are no metrics for
[late rows in cold storage](/docs/concepts/cold-storage-late-rows/) waiting
for compaction; see
[Detect cold storage maintenance problems](/docs/operations/monitoring-alerting/#detect-cold-storage-maintenance-problems).

### Replication metrics

_Enterprise only._

Two gauges describe the state of an in-place
[role switch](/docs/high-availability/failover/):

| Metric                                   | Type  | Description                                                                                                                                                                                                  |
| ---------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `questdb_replication_pending_upload_txn` | gauge | Committed transactions not yet uploaded to the object store, summed over the replicated tables. Poll it before demoting a primary: a demote that cannot bring it to zero within its timeout is not completed |
| `questdb_backup_active_at_last_demote`   | gauge | `1` if a backup was still running when the node was last demoted, `0` otherwise. Cleared by the next promotion                                                                                               |

The following metrics describe
[replication destinations](/docs/high-availability/replication-destinations/)
and [remote tables](/docs/query/sql/create-remote-table/). The primary keeps
its upload metrics, `questdb_replication_up_*`, and its cleaner metrics per
destination: those of a named location carry a `destination` label, and those
of `default` carry none, as before.

| Metric                                                    | Type    | Description                                                                                                                                       |
| --------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `questdb_replication_up_failing_tables`                   | gauge   | Tables whose uploads to the destination keep failing. While it stays above zero, the destination cannot be reached and local WAL piles up        |
| `questdb_replication_cleaner_participating_instances`     | gauge   | Backup instances whose backups take part in the destination's WAL cleanup. `0` while no instance has taken `replication.primary.cleaner.backup.window.count` backups there, and its WAL is not cleaned meanwhile |
| `questdb_replication_cleaner_stalest_backup_timestamp`    | gauge   | The oldest of the newest backups of the participating instances, in epoch microseconds. An instance that stopped taking backups holds cleanup back |
| `questdb_replication_cleaner_history_errors_total`        | counter | Cleanup cycles or dropped-table removals skipped because the backup history or another destination's index could not be read                     |
| `questdb_replication_seeding_failed_tables`               | gauge   | Failed `(table, destination)` seed requests that cannot write a starting point in a joined destination                                            |
| `questdb_replication_leaving_directories`                 | gauge   | Destinations still receiving a table that left them, because its new destinations have not caught up. While it stays above zero, the table is uploaded twice |
| `questdb_replication_unreadable_destinations_tables`      | gauge   | Tables whose destination set cannot be read. They accept no writes and upload nothing until it can be read                                        |
| `questdb_replication_renamed_frozen_tables`               | gauge   | Frozen tables renamed to `<name>_frozen_<txn>` because a replicated table took their name                                                         |
| `questdb_replication_tables_waiting_for_table_id`         | gauge   | Tables a replica received but does not register, because a local table has their table id. The replica cannot be promoted meanwhile              |
| `questdb_replication_seeding_remote_tables`               | gauge   | Remote tables whose seed is pending or retrying                                                                                                   |
| `questdb_replication_suspended_remote_tables`             | gauge   | Remote tables that stopped following their source                                                                                                 |
| `questdb_replication_remote_tables_lag_txn_max`           | gauge   | The most source transactions any remote table has not taken yet                                                                                   |
| `questdb_replication_unreachable_remote_sources`          | gauge   | Sources of remote tables that cannot be read                                                                                                      |

A replica with `replication.object.store` downloads from `default` only, and
reports no per-location download metrics. A node that downloads from named
locations reports them, per location and with a `destination` label: during a
[point-in-time recovery](/docs/operations/point-in-time-recovery/#named-replication-destinations),
or as a node without `replication.object.store` that was restored from backup
and follows its named locations until it is promoted:

| Metric                                                        | Type    | Description                                                                 |
| ------------------------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| `questdb_replication_down_destination_followed`               | gauge   | `1` when this replica takes transactions from the location, `0` otherwise   |
| `questdb_replication_down_destination_caught_up`              | gauge   | `1` when this replica holds every transaction the location's index lists    |
| `questdb_replication_down_destination_downloaded_bytes_total` | counter | Bytes downloaded from the location                                          |

See [Monitoring](/docs/high-availability/replication-destinations/#monitoring)
for which of them to alert on.

### Resource group metrics

_Enterprise only._

When [resource groups](/docs/concepts/resource-groups/) are enabled, the
endpoint exposes one series per group, labelled with `resource_group`:

| Metric                                              | Type    | Description                                                  |
| --------------------------------------------------- | ------- | ------------------------------------------------------------ |
| `questdb_resource_group_active_queries`             | gauge   | Queries holding an admission slot                            |
| `questdb_resource_group_queued_queries`             | gauge   | Queries waiting for a slot                                   |
| `questdb_resource_group_oldest_queue_wait_millis`   | gauge   | How long the longest waiting query has waited                |
| `questdb_resource_group_memory_bytes`               | gauge   | Tracked query memory in use                                  |
| `questdb_resource_group_memory_limit_bytes`         | gauge   | Effective group memory ceiling, `0` when the group sets none |
| `questdb_resource_group_cpu_nanos_total`            | counter | CPU measured under managed scheduling                        |
| `questdb_resource_group_cpu_wait_nanos_total`       | counter | Time the group spent waiting for CPU                         |
| `questdb_resource_group_admission_rejections_total` | counter | Queries rejected because the queue was full                  |
| `questdb_resource_group_admission_timeouts_total`   | counter | Queries that timed out while queued                          |

`cpu_nanos_total` counts only CPU that managed scheduling measured, so treat it
as a floor rather than a full account. While `DEFAULT` is the only group, CPU
scheduling is disengaged and nothing is sampled, so the series reads `0` however
busy the instance is. It also undercounts once scheduling is engaged: a query
already running when a second group was created stays outside scheduling until
it next suspends, and a degraded scheduler stops sampling altogether.

A flat counter therefore does not imply an idle group. Check
`questdb_resource_groups_cpu_managed_dispatch` and
`questdb_resource_groups_cpu_scheduler_degraded` before drawing that conclusion,
along with query activity. Memory gauges show published accounting and can lag
worker-local deltas.

Instance-wide series describe the feature itself:

| Metric                                                        | Type    | Description                                                           |
| ------------------------------------------------------------- | ------- | --------------------------------------------------------------------- |
| `questdb_resource_groups_enabled`                             | gauge   | `1` when the feature is on                                            |
| `questdb_resource_groups_catalog_current`                     | gauge   | `1` when the group catalog is current; `0` while a replica catches up |
| `questdb_resource_groups_catalog_lag_unmanaged_queries_total` | counter | Queries that ran unmanaged because the catalog was not current yet    |
| `questdb_resource_groups_cpu_managed_dispatch`                | gauge   | `1` while managed CPU scheduling is engaged                           |
| `questdb_resource_groups_cpu_scheduler_degraded`              | gauge   | `1` after an internal fault has disengaged CPU scheduling             |

A non-zero `questdb_resource_groups_cpu_scheduler_degraded` means CPU shares are
no longer enforced until the instance restarts. Admission and memory limits stay
enforced.

### Prometheus Alertmanager

QuestDB includes a log writer that sends any message logged at critical level
(logger.critical("may-day")) to Prometheus Alertmanager over a TCP/IP socket. To
configure this writer, add it to the `writers` config alongside other log
writers:

```ini title="log.conf"
# Which writers to enable
writers=stdout,alert

# stdout
w.stdout.class=io.questdb.log.LogConsoleWriter
w.stdout.level=INFO

# Prometheus Alerting
w.alert.class=io.questdb.log.LogAlertSocketWriter
w.alert.level=CRITICAL
w.alert.location=/alert-manager-tpt.json
w.alert.alertTargets=localhost:9093,localhost:9096,otherhost:9093
w.alert.defaultAlertHost=localhost
w.alert.defaultAlertPort=9093

# The `inBufferSize` and `outBufferSize` properties are the size in bytes for the
# socket write buffers.
w.alert.inBufferSize=2m
w.alert.outBufferSize=4m
# Delay in milliseconds between two consecutive attempts to alert when
# there is only one target configured
w.alert.reconnectDelay=250
```

Of all properties, only `w.alert.class` and `w.alert.level` are required, the
rest assume default values as stated above (except for `w.alert.alertTargets`
which is empty by default).

Alert targets are specified using `w.alert.alertTargets` as a comma-separated
list of up to 12 `host:port` TCP/IP addresses. Specifying a port is optional and
defaults to the value of `defaultAlertHost`. One of these alert managers is
picked at random when QuestDB starts, and a connection is created.

All alerts will be sent to the chosen server unless it becomes unavailable. If
it is unavailable, the next server is chosen. If there is only one server
configured and a fail-over cannot occur, a delay of 250 milliseconds is added
between send attempts.

The `w.alert.location` property refers to the path (absolute, otherwise relative
to `-d database-root`) of a template file. By default, it is a resource file
which contains:

```json title="/alert-manager-tpt.json"
[
  {
    "Status": "firing",
    "Labels": {
      "alertname": "QuestDbInstanceLogs",
      "service": "QuestDB",
      "category": "application-logs",
      "severity": "critical",
      "version": "${QDB_VERSION}",
      "cluster": "${CLUSTER_NAME}",
      "orgid": "${ORGID}",
      "namespace": "${NAMESPACE}",
      "instance": "${INSTANCE_NAME}",
      "alertTimestamp": "${date: yyyy/MM/ddTHH:mm:ss.SSS}"
    },
    "Annotations": {
      "description": "ERROR/cl:${CLUSTER_NAME}/org:${ORGID}/ns:${NAMESPACE}/db:${INSTANCE_NAME}",
      "message": "${ALERT_MESSAGE}"
    }
  }
]
```

Four environment variables can be defined, and referred to with the
`${VAR_NAME}` syntax:

- _ORGID_
- _NAMESPACE_
- _CLUSTER_NAME_
- _INSTANCE_NAME_

Their default value is `GLOBAL`, they mean nothing outside a cloud environment.

In addition, `ALERT_MESSAGE` is a placeholder for the actual `critical` message
being sent, and `QDB_VERSION` is the runtime version of the QuestDB instance
sending the alert. The `${date: <format>}` syntax can be used to produce a
timestamp at the time of sending the alert.

### Unhandled error detection

When metrics or [metrics persistence](#persisted-metrics) are enabled, the
health endpoint may be configured to
check the occurrences of any unhandled errors since the database started. For
any errors detected, it returns the HTTP 500 status code. The check is based on
the `questdb_unhandled_errors_total` metric.

To enable this setting, set the following in `server.conf`:

```ini title="server.conf to enable critical error checks in the health check endpoint"
http.pessimistic.health.check.enabled=true
```

When both `metrics.enabled` and `metrics.persist.enabled` are `false`, the
health check endpoint always returns the HTTP 200 status code.

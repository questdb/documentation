---
title: Query Activity
sidebar_label: Query Activity
description: Monitor live running queries, inspect per-query memory usage, and cancel active queries from the QuestDB Web Console Query Activity drawer.
---

import Screenshot from "@theme/Screenshot"

The **Query Activity** drawer provides a live view of queries currently running on your QuestDB instance. Open it from the pulse icon in the right sidebar to see active query counts, track memory usage against each query's memory limit, open any running query in a new editor tab, or cancel long-running queries.

<Screenshot
  alt="Query Activity drawer listing active queries with memory usage, search, sorting, and cancel actions"
  src="images/docs/console/query-activity-drawer.webp"
  width={503}
  height={728}
/>

## Summary metrics and toolbar

The top of the drawer displays two live summary cards and a toolbar:

- **Running queries**: The count of currently active queries on the server.
- **Memory in use**: Total memory currently consumed across all active queries reporting memory usage.
- **Search**: Filter queries by SQL text, query ID, or username.
- **Sort by**: Order the query list by **Most memory** (default), **Least memory**, **Newest first**, **Oldest first**, **Highest ID**, or **Lowest ID**.
- **Auto refresh**: Toggle automatic polling on or off. When enabled, Query Activity refreshes automatically and shows a **Last updated** timestamp below the toolbar.

## Reading query rows

Each row in the drawer represents a single query and shows:

- **Status**: **Running**, **Cancelled**, or **Finished**.
- **Memory usage**: Current memory used and, when configured, the query's memory limit. Usage is highlighted as a query approaches its memory limit.
- **Elapsed time**: How long the query has been running; hover or click the timestamp to view and copy the exact start time.
- **SQL preview**: Formatted SQL preview with buttons to copy the query or open it in a new editor tab.
- **Metadata**: Username, worker ID, a **WAL** badge for internal WAL apply queries, and the query ID.

## Cancelling a query

Non-WAL queries in the **Running** state display a stop button (**Cancel query**) at the bottom right of the row.

<Screenshot
  alt="Cancel query confirmation dialog in the Query Activity drawer"
  src="images/docs/console/query-activity-cancel.webp"
  width={460}
  height={207}
/>

Internal **WAL** queries cannot be cancelled.

## Next steps

- [Query Log](/docs/getting-started/web-console/query-log) reviews execution timings and errors for queries run in your console session
- [Metrics View](/docs/getting-started/web-console/metrics-view) tracks WAL throughput, commit latency, and server telemetry over time
- [Table Details](/docs/getting-started/web-console/table-details) inspects per-table ingestion health, performance alerts, and live view freshness

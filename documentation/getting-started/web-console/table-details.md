---
title: Table Details
description: Monitor real-time ingestion metrics and health status, and view metadata for database objects in QuestDB Web Console
---

import Screenshot from "@theme/Screenshot"

The **Table Details** panel provides real-time monitoring and detailed metadata for your database objects. It displays health status, WAL ingestion and live view freshness metrics, performance alerts, one-click monitoring dashboards, and a full view of the object's DDL, columns, and storage configuration.

<Screenshot
  alt="Table Details panel in the Web Console"
  src="images/docs/console/table-details.webp"
  width={517}
  height={758}
/>

## Opening Table Details

You can open the Table Details panel by clicking on the information icon next to the table name, or the "View details" context menu option in the [Schema Explorer](/docs/getting-started/web-console/schema-explorer). The panel opens as a drawer on the right side of the Web Console.

## Header

The header displays the following information:

- **Health Status Icon**: Color-coded indicator showing the overall health of the object (`Healthy`, `Warning`, `Error`, or `Unknown`)
- **Table Selector**: Searchable selector showing the current object name, with a copy button
- **Type Badge**: Indicates whether the object is a **Table**, **Materialized View**, **Live View**, or **View**

For tables, materialized views, and live views, the panel is organized into two tabs: **Monitoring** and **Details**. Regular views open directly on the **Details** view.

## Monitoring tab

The Monitoring tab provides real-time health and ingestion information. It is the default view when opening the panel.

<Screenshot
  alt="Table Details Monitoring tab"
  src="images/docs/console/monitoring.webp"
  width={509}
  height={720}
/>

### Critical error banners

When critical issues are detected, error banners appear at the top of the tab with actionable options:

- **WAL Suspended**: Shown when Write-Ahead Log operations are suspended. Includes a **Resume WAL** button, an **Ask AI** button, and a link to relevant documentation.
- **Materialized View Invalid**: Shown when a materialized view is in an invalid state. Displays the invalidation reason along with **Ask AI** and documentation links.
- **Memory backoff - system under pressure**: Shown when a table enters memory backoff pressure.
- **Live View critical errors**: Shown when a live view is invalid or unreadable.

### Row count

Displays the current row count and the last write timestamp. Hover over the timestamp to see the exact ISO timestamp with a copy option.

### Materialized view status

For materialized views, an additional status section shows:

- **View Status**: `Valid`, `Refreshing`, `Retrying refresh` (amber warning), or `Invalid`
- **Base Table Status**: `Valid`, `Suspended`, `Dropped`, or `Unknown`, with a link to navigate to the base table's details

### Live view monitoring

For [live views](/docs/concepts/live-views), the **Monitoring** tab displays live view health and tier metrics instead of WAL table metrics:

- **View Status**: Current state of the live view (`Valid`, `Invalid`, or error state) along with its base table link.
- **Freshness**: Lag between the latest data in the base table and the live view's current in-memory state.
- **In-Memory Tier**: Active in-memory retention window, row count, and memory footprint of the hot tier before flush.
- **Writer Stall alert**: Warning banner when a slow or stalled writer prevents the live view from advancing cleanly.

<Screenshot
  alt="Table Details Monitoring tab for a live view showing View Status, Freshness, and In-Memory Tier metrics"
  src="images/docs/console/table-details-live-view.webp"
  width={508}
  height={778}
/>

### Creating a monitoring dashboard

For WAL-enabled tables and materialized views, the **Monitoring** tab includes a **Create monitoring dashboard** button directly below the row count. Clicking it opens a ready-made, auto-refreshing [notebook dashboard](/docs/getting-started/web-console/notebooks/live-dashboards#built-in-monitoring-dashboards) preconfigured with WAL throughput, transaction lag, pending rows, write amplification, and commit-size charts scoped to that object.

### Ingestion

For WAL-enabled tables, the Ingestion section displays real-time metrics in a two-column grid. This section is collapsible and automatically expands when warnings are detected.

<Screenshot
  alt="Table Details ingestion metrics"
  src="images/docs/console/ingestion.webp"
  width={506}
  height={311}
/>

The following metrics are available:

- **Pending Rows**: Rows waiting in WAL to be written to table storage, with a trend indicator (increasing, decreasing, or stable) and rate
- **Transaction Lag**: Number of transactions committed to WAL but not yet applied to table storage, with trend indicator and rate
- **WAL Transaction Number**: Current WAL transaction count
- **Memory Pressure**: Current memory pressure level (None, Reduced Parallelism, or Backoff)
- **Deduped Rows**: Total deduplicated rows since table start
- **Transaction Size (p90)**: 90th percentile transaction size in rows
- **Write Amplification (p50)**: Median write amplification ratio
- **Merge Rate (p99)**: 99th percentile merge rate in rows per second

A pulsing indicator appears when active ingestion is detected.

:::info
For tables without WAL enabled, the Ingestion section displays a "Write-Ahead Log is disabled" status instead of the metrics grid.
:::

### Performance alerts

When the health check system detects performance issues, alerts are displayed with:

- The issue title and a warning icon
- Current value compared to the optimal value
- An "Ask AI" button for troubleshooting assistance
- A link to the relevant documentation

## Details tab

The Details tab provides structural information about the data source.

<Screenshot
  alt="Table Details tab"
  src="images/docs/console/details-section.webp"
  width={501}
  height={1054}
/>

### Base table

For materialized views and live views, this section shows the base table name with a clickable link to navigate to its details. For invalid regular views, an error banner appears at the top.

### DDL

Displays the DDL (Data Definition Language) statement for the data source.

Available actions:
- **Explain with AI**: Opens an AI chat to explain the schema
- **Copy**: Copies the full DDL to the clipboard
- **Open in Editor**: Opens the DDL in a preview editor tab

### Columns

An expandable list showing all columns with their names and data types. Hover over a column to reveal a copy button for the column name.

### Details

A grid displaying key storage configuration:

| Property | Description |
| --- | --- |
| TTL | Time-to-live value and unit (shown when configured) |
| Deduplication | Whether deduplication is enabled or disabled (tables and materialized views) |
| Partitioning | Partition strategy of the data source |
| Refresh Type | Refresh mode of a materialized view. See [materialized view refresh docs](/docs/query/sql/refresh-mat-view) for details |
| Flush Every | Flush interval of a live view |
| In Memory | In-memory retention window of a live view |
| Start From | Lower timestamp bound of a live view, or "Beginning" |

### Storage policy

For tables with a [storage policy](/docs/concepts/storage-policy/), this section lists the configured stages, such as **To Parquet**, **To Remote**, **Drop Local**, and **Drop Remote**, along with their schedules. The two remote stages drive [cold storage](/docs/concepts/cold-storage/).

:::note
Storage policy is [Enterprise](/enterprise/) only.
:::

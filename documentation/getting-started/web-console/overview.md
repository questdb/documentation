---
title: Web Console overview
sidebar_label: Overview
description: "Tour of the QuestDB Web Console: the SQL editor, notebooks with
  charts and live dashboards, the AI Assistant, the QuestDB MCP server for
  coding agents, and monitoring."
---

import Screenshot from "@theme/Screenshot"

The QuestDB Web Console is a browser-based SQL client bundled with every
QuestDB instance. Write and run SQL, explore your schema, build notebook
dashboards with live charts, bring in AI assistance, and monitor ingestion,
all without installing anything.

<Screenshot
  alt="The Web Console: schema explorer, a live dashboard notebook, and the monitoring panel"
  src="images/docs/console/overview.webp"
/>

## Accessing the Web Console

The Web Console is available at `http://[server-address]:9000`. When
running locally, this is `http://localhost:9000`.

From QuestDB 10.3.0 and QuestDB Enterprise 4.2.2, a server without HTTP
authentication serves the Web Console at a custom host name, such as
`questdb.example.com`, only if that name is listed in
[`http.allowed.hosts`](/docs/configuration/http-server/#httpallowedhosts).
`localhost` and IP addresses work without configuration. If CSV imports or
settings saves return `403 Forbidden` behind a proxy, see
[Reverse proxies](/docs/connect/compatibility/rest-api/#reverse-proxies).

## Layout

<Screenshot
  alt="Preview of the different sections in the Web Console"
  height={860}
  src="images/docs/console/layout.webp"
  width={1512}
/>

The left sidebar switches between **Data sources** (Schema Explorer), **Tabs**, and **Search in tabs**, with **Grid**, **Chart in notebook**, and **Import CSV** at the bottom. The center holds your SQL editor, notebook, and metrics tabs, and the right sidebar provides quick access to the **AI Assistant**, **Table Details**, **Query Activity**, **QuestDB News**, and **Help**. The top bar includes instance naming, the **Theme** selector, AI settings, and docs search, while the bottom bar shows connection status and the **MCP status pill**.

The Web Console is organized into the following main sections that work together to provide a complete workflow:

## Code Editor

The **Code Editor** is where you write and execute SQL queries with features like syntax highlighting, auto-completion, and error tracing. It supports executing queries by selection, multiple query execution, and query planning.

[Learn more about the Code Editor →](/docs/getting-started/web-console/code-editor)

## Notebooks

**Notebooks** combine SQL cells, markdown notes, and live charts in a single tab. Use them to explore data step by step, or flip to the grid layout and arrange cells into an auto-refreshing dashboard.

[Learn more about Notebooks →](/docs/getting-started/web-console/notebooks/overview)

## QuestDB MCP Server

The official [**QuestDB MCP server**](https://github.com/questdb/mcp-server-questdb) ([@questdb/mcp-server-questdb](https://www.npmjs.com/package/@questdb/mcp-server-questdb)) links AI coding agents such as Claude Code or Codex to your running Web Console. Agents explore schemas, run SQL, and build notebook dashboards through your browser session, with a four-level permission model controlling what they can see and do.

[Learn more about the QuestDB MCP server →](/docs/getting-started/web-console/mcp-server)

## AI Assistant

The built-in **AI Assistant** generates, explains, and fixes SQL, answers questions about your schema, and creates notebooks and dashboards from natural-language prompts. It is bring-your-own-key: you connect OpenAI, Anthropic, custom providers, or local models such as Ollama, and your keys and data remain under your control.

[Learn more about the AI Assistant →](/docs/getting-started/web-console/questdb-ai)

## Metrics View

The **Metrics View** provides real-time monitoring and telemetry capabilities for your QuestDB instance. It displays interactive charts and widgets to track database performance, WAL operations, and table-specific metrics.

[Learn more about the Metrics View →](/docs/getting-started/web-console/metrics-view)

## Schema Explorer

The **Schema Explorer** is the navigation hub for exploring your database objects. It provides detailed information about each data source including columns with data types, storage configuration (partitioning and WAL status), and for materialized and live views, their base tables.

[Learn more about the Schema Explorer →](/docs/getting-started/web-console/schema-explorer)

## Table Details

The **Table Details** panel provides real-time monitoring and detailed metadata for your database objects. It includes health status indicators, WAL ingestion and live view freshness metrics, performance alerts, one-click monitoring dashboard creation for WAL tables and materialized views, and a full view of the object's DDL, columns, and storage configuration.

[Learn more about Table Details →](/docs/getting-started/web-console/table-details)

## Result Grid

The **Result Grid** displays your query results in an interactive table format with features for data navigation, export, and visualization.

[Learn more about the Result Grid →](/docs/getting-started/web-console/result-grid)

## Query Log

The **Query Log** monitors query execution status and performance metrics, providing real-time feedback and maintaining a history of recent operations. It shows execution times, row counts, and detailed error information to help optimize your queries.

[Learn more about the Query Log →](/docs/getting-started/web-console/query-log)

## Query Activity

The **Query Activity** drawer monitors live queries currently running on the server, showing active counts, per-query memory usage with warning thresholds, formatted SQL previews, and cancellation controls for non-WAL queries.

[Learn more about Query Activity →](/docs/getting-started/web-console/query-activity)

## Import CSV

The **Import CSV** interface allows you to upload and import CSV files into QuestDB with automatic schema detection, flexible configuration options, and detailed progress tracking. You can create new tables or append to existing ones with full control over the import process.

[Learn more about Import CSV →](/docs/getting-started/web-console/import-csv)

## Tabs panel

Open the **Tabs** panel from the left sidebar to browse, filter, and organize all SQL editor, notebook, and metrics tabs in one place.

<Screenshot
  alt="Tabs panel in the left sidebar showing grouped open tabs and closed tabs toggle"
  src="images/docs/console/tabs-panel.webp"
  width={406}
  height={640}
/>

- **Groups vs List views**: Switch between **Groups** (organizing tabs into **Notebooks**, **Editors**, and **Metrics**, with an **Include closed tabs** toggle) and **List** (splitting **Open** and **Closed** tabs with sorting and reordering).
- **Reordering**: In **List** view, drag tabs to reorder the tab bar.
- **Closed tab preview**: Click any closed tab in the panel to preview it without restoring it yet. Click **Keep open** to restore it into your active tab bar, or **Close** to return to your previous tab. You can also permanently delete closed tabs from their menu.

## Themes (Light and Dark)

Use the theme selector in the top navigation bar to switch the Web Console between **System** (follows your operating system preference), **Light**, and **Dark** themes. The chosen theme applies immediately across the SQL editor, notebook charts and tables, and all open console tabs.

<Screenshot
  alt="Theme selector menu in the top bar offering System, Light, and Dark appearance modes"
  src="images/docs/console/theme-switcher.webp"
  width={192}
  height={206}
/>

## Right Sidebar

The **Right Sidebar** provides quick access to essential tools and information:
- **AI Assistant**: Open the AI Assistant chat window and manage conversations
- **Table Details**: Monitor real-time ingestion metrics and health status, and view metadata for database objects
- **Query Activity**: Monitor live running queries across the server, inspect memory usage, and cancel active queries
- **QuestDB News**: Stay up-to-date with the latest QuestDB announcements and updates
- **Help**: Access quick links, keyboard shortcuts, and contact options through the help menu

## Instance naming

Web Console allows you to set the instance name, type, and color. This functionality is particularly useful for production users who manage multiple deployments and frequently navigate between them. This feature makes it easier to keep track of instance information and label instances with meaningful names for their users.<br/>
The instance name, instance type, and description are displayed when hovering over the icon in the instance information badge.

Instance information can be modified through the dialog that opens when clicking the edit icon:

<Screenshot
  alt="Instance information edit popper in Web Console"
  height={494}
  src="images/docs/console/instance-naming.webp"
  width={672}
/>

:::info
If `http.settings.readonly` configuration is set to true, instance information is not editable.
:::

:::info
When using QuestDB Enterprise with Role-Based Access Control (RBAC), only the users with `SETTINGS` or `DATABASE ADMIN` permission can edit the instance information. See [Database Permissions](/docs/security/rbac/#database-permissions) for more details.
:::

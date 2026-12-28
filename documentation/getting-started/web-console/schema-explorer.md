---
title: Schema Explorer
description: Browse and explore your database structure with the Schema Explorer in QuestDB Web Console
---

import Screenshot from "@theme/Screenshot"

The **Schema Explorer** is the navigation panel on the left side of the Web Console that helps you browse and understand your database structure. It provides a hierarchical view of all data sources with detailed information about their columns, data types, storage configuration, and relationships.

You can toggle the Schema Explorer by using the database icon on the left.

In QuestDB Enterprise, the Schema Explorer lists only the tables and views the
signed-in user [can see](/docs/security/rbac/#object-visibility).

<Screenshot
  alt="Schema Explorer in the Web Console"
  src="images/docs/console/schema-explorer.webp"
  height={720}
  width={357}

/>

## Tree view

The Schema Explorer displays database objects in four collapsible root folders: **Tables**, **Materialized views**, **Live views**, and **Views**. When you expand a database object, the following information is available:

### Folders

#### Columns
All table columns are displayed with their names and data types, each represented by type-specific icons:
- **Designated Timestamp**: The designated timestamp column is highlighted with a distinctive green-colored icon
- **Symbol Columns**: Distinguished by tag icons, these can be further expanded to reveal:
  - **Indexed**: Indicates whether the symbol column has an index for faster filtering
  - **Symbol Capacity**: The number of distinct symbols the column holds before its symbol table is resized (e.g., 256). Resizing is automatic.
  - **Cached**: Shows whether symbol values are cached in memory for improved performance

#### Storage details
Available for tables, materialized views, and live views (omitted for regular views):
- **Partitioning**: Displays the object's partitioning approach (e.g., "By day", "By week", "None")
- **WAL**: Indicates whether Write-Ahead Log is enabled or disabled (shown for tables and materialized views)

:::tip
Icons of the data sources visually indicate key storage details such as partitioning and WAL status. Hover over these icons to see detailed information including partitioning strategy, ordering configuration, and WAL status, allowing you to quickly assess critical storage details without expanding the full table structure.
::: 

#### Base tables

For materialized views and live views, shows the underlying source tables.

### Hover actions and context menu

Hovering over (or focusing) any data source reveals quick action buttons on the right:

- **Query in a notebook (`Ctrl/Cmd + Enter`)**: Opens a live auto-refreshing [notebook](/docs/getting-started/web-console/notebooks/overview) cell querying the latest rows of that data source
- **Table details (`Enter`)**: Opens the [Table Details](/docs/getting-started/web-console/table-details) drawer

Right-clicking on any data source opens a context menu with the following actions:
<Screenshot
  alt="Table context menu for quick actions"
  src="images/docs/console/table-context-menu.webp"
  height={300}
  width={600}

/>
- **View details**: Opens [Table details panel](/docs/getting-started/web-console/table-details) for viewing detailed information about the data source
- **Copy schema**: Copies the DDL schema of the data source to the clipboard
- **Query in a notebook**: Opens a live auto-refreshing notebook cell querying that data source
- **Create materialized view**: Generates a `CREATE MATERIALIZED VIEW` statement for the selected data source and adds it to the editor. For tables, this requires WAL to be enabled and a designated timestamp to be set.
- **Explain schema with AI**: If [AI Assistant](/docs/getting-started/web-console/questdb-ai) is enabled, this action starts a conversation about the schema of the data source
- **Resume WAL**: If WAL is suspended for a data source, an error icon appears next to the name. You can resume WAL from a specific transaction number by clicking this item.
  
:::info
When a view or materialized view is invalid or unreadable, an error icon appears to the right of its name with the reason on hover.
:::

### Keyboard navigation

You can navigate in the tree view using arrow keys, Home, End, Page Up, and Page Down.

## Toolbar

The toolbar provides essential actions for filtering, managing, and interacting with your database objects.

<Screenshot
  alt="Schema Explorer Toolbar"
  src="images/docs/console/schema-toolbar.webp"
  height={57}
  width={329}
/>

### Filter

Type to filter data sources by table or column name. Tables with a matching
column appear expanded so you can see the match.

### Suspended tables

When tables have suspended WAL operations, an error icon with a count of suspended tables appears. Click to filter and show only suspended tables.

### Table management actions

- **Add Metrics**: Chart icon button to add metrics for monitoring database performance. See [Metrics View](/docs/getting-started/web-console/metrics-view) for details.
- **Select Mode**: Checkbox circle icon to enter multi-select mode across data sources for copying multiple schemas to the clipboard.
- **Auto Refresh**: Refresh icon to toggle automatic updates of the schema explorer when database structure changes. Disabling auto refresh is recommended only for development purposes.

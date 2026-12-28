---
title: Notebook tables
sidebar_label: Tables
description:
  Explore query results in QuestDB notebook table cells. Execution
  notifications, multi-statement result tabs, Result Grid actions, and Grid
  settings for highlights, column formats, in-cell visuals, and interactions.
---

import Screenshot from "@theme/Screenshot"

Running a SQL cell in **Table** view renders the query output in an interactive
table inside the cell. Notebook tables build on the console's
[Result Grid](/docs/getting-started/web-console/result-grid) with execution
notifications, multi-statement result tabs, and **Grid settings** for
formatting, in-cell visuals, rule-based highlights, and click interactions.

## Execution notifications and result tabs

### Notifications and status bar

Every table result displays a notification bar directly above the table showing:

- **Run timestamp and status**: indicates whether the statement is running,
  succeeded, failed, or was cancelled, with a **Stop** button while execution is
  in progress.
- **Row count and timings**: displays the number of returned rows along with
  execute, network, and total timings.
- **Errors and statement messages**: syntax errors, runtime errors, and DDL/DML
  notifications appear inline in the status area so you can diagnose issues
  without leaving the cell.

### Multiple statements and result tabs

A single SQL cell can contain multiple statements. In Table view, statements run
sequentially from top to bottom and stop at the first error. Each statement gets
its own **result tab** with a status icon (queued, running, success, error, or
cancelled). While a run is in progress, the active tab follows the executing
statement until you select a tab yourself.

<Screenshot
  alt="A three-statement cell after a successful run, with one result tab per statement and execution notifications"
  src="images/docs/console/notebook-statement-tabs.webp"
  height={784}
  width={1196}
/>

## Result actions and table navigation

Notebook tables share the same toolbar actions and table interactions as the SQL
editor's [Result Grid](/docs/getting-started/web-console/result-grid),
including:

- Copying the current page as a Markdown table, freezing the left column, moving
  the selected column to the front, resetting the column layout, re-running the
  active tab's statement, and **Download as Parquet / CSV**.
- Column resizing and reordering, full-value hover tooltips with one-click copy,
  cell selection, and keyboard navigation.

See the [Result Grid](/docs/getting-started/web-console/result-grid) page for
the complete reference on result actions, column features, and keyboard
shortcuts.

Results and table column layouts are saved with the notebook and restored when
you return. Table cells also support scheduled refresh; see
[Auto-refresh](/docs/getting-started/web-console/notebooks/live-dashboards#auto-refresh).

## Grid settings

Open **Grid settings** from a table cell's **⋮** menu → **Grid settings**.

The **Grid settings** drawer has three tabs: **Highlights**, **Formats**, and
**Interactions**.

### Highlights

The **Highlights** tab colors cells or whole rows dynamically based on static
values or changes across auto-refreshes, turning a table cell into a live
watchlist.

<Screenshot
  alt="Live notebook table with trend arrows, colored threshold rules, and new row highlights"
  src="images/docs/console/notebook-grid-highlights.webp"
  width={1348}
  height={476}
/>

#### Row matching and new rows

Comparison rules compare each refreshed row against the same row from the
previous execution:

- **Match rows using**: select the identity columns that uniquely identify each
  row (for example `symbol` or `symbol, side`). When left blank, identity
  columns are inferred automatically.
- **Mark new rows**: highlights rows whose identity did not appear in the
  previous result, using either **Flash** (fades out briefly) or **Permanent**
  (stays shaded until the next refresh).

#### Rule types

Add one or more ordered rules in the **Highlights** tab. Rules are evaluated top
to bottom for each cell, and the first matching rule sets the color (with **Mark
new rows** taking priority on newly arrived rows):

| Rule kind | Conditions | Behavior |
| --- | --- | --- |
| **Compare to previous** | `>` previous, `<` previous, `changed`, or `changed by at least` (absolute or `%` threshold) | Highlights cells that moved since the last refresh and displays `▲` / `▼` trend arrows for numeric increases and decreases. |
| **Compare to value** | `>`, `>=`, `<`, `<=`, `=`, `between`, `is null`, `contains`, or `matches` (regex) | Matches fixed numbers, timestamps, strings, or booleans. Targeting `All numeric columns` applies one rule across every numeric column. |
| **Gradient scale** | `between` with **Gradient** fill | Blends smoothly from a low color to a high color across the range. Leaving bounds empty auto-scales to each result's current min and max for a self-scaling heatmap. |
| **Steps** | Ascending numeric thresholds with a base color below the lowest threshold | Bands numeric values into discrete color steps (highest matching threshold wins). |

<Screenshot
  alt="Grid settings Highlights tab showing row identity columns and ordered highlight rules"
  src="images/docs/console/notebook-grid-settings-highlights.webp"
  width={1216}
  height={762}
/>

For every rule, choose whether it **Applies to** the matching **Cell** or entire
**Row**, whether it displays as a **Flash** or **Permanent** highlight, and pick
a theme-aware color from the console palette. Highlight rules can also be
authored by the built-in [AI Assistant](/docs/getting-started/web-console/questdb-ai)
or coding agents via the
[QuestDB MCP server](/docs/getting-started/web-console/mcp-server).

### Column formats

The **Formats** tab controls how column values display in the table (and is
shared with the cell's Chart view for tooltips, axes, and KPI charts):

- **Show as**: `Number`, `Percent`, `Price`, `Bytes`, `Duration`, or `Text`.
- **Decimals**: fixed precision for numeric display.
- **Compact (1.2K, 3.4M)**: shorten large numbers with compact suffixes.
- **Prefix / Suffix**: add custom unit text before or after formatted values
  (for example `$` or ` bps`).
- **Color**: choose **None**, **Fixed**, **Green when positive, red when
  negative**, or **By thresholds** (ascending threshold bands with a base color
  and per-band palette hues).

#### In-cell visuals

Under **In the grid cell**, you can render compact visualizations directly
inside table cells alongside formatted values:

- **Bar** (numeric columns): horizontal proportional bar scaled across the
  column's values.
- **Meter** (numeric columns): segmented progress meter that respects the
  column's color or threshold rules.
- **Sparkline** (`ARRAY` columns): inline mini trend line rendered directly from
  QuestDB `ARRAY` values (for example `array_agg(price)` per symbol).

<Screenshot
  alt="Notebook result table with in-cell bars, meters, and array sparklines alongside the Grid settings Formats tab"
  src="images/docs/console/notebook-grid-cell-visuals.webp"
  width={1216}
  height={732}
/>

### Interactions

The **Interactions** tab binds clicks on table rows to a
[notebook variable](/docs/getting-started/web-console/notebooks/variables).
Clicking a row updates the target `@variable` with the selected column's value
and refreshes every cell referencing that variable. See
[Click-to-variable cross-filtering](/docs/getting-started/web-console/notebooks/live-dashboards#click-to-variable-cross-filtering)
for details.

## Next steps

- [Notebook charts](/docs/getting-started/web-console/notebooks/charts) covers
  built-in chart types, AI-authored custom ECharts charts, controls, and chart
  settings
- [Result Grid](/docs/getting-started/web-console/result-grid) documents the
  core toolbar actions, cell copying, and keyboard navigation
- [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards)
  pairs auto-refresh with table highlights and click cross-filtering
- [Notebook cells](/docs/getting-started/web-console/notebooks/cells) covers SQL
  and markdown cells, resizing, and undo history

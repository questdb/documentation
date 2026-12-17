---
title: Notebooks overview
sidebar_label: Overview
description:
  SQL notebooks in the QuestDB Web Console combine queries, markdown notes,
  and live charts in one tab. Create a notebook, run a query, and draw your
  first chart.
---

import Screenshot from "@theme/Screenshot"

import LazyVideo from "@theme/LazyVideo"

Notebooks are SQL notebooks built into the QuestDB Web Console: each combines
SQL cells, markdown notes, and live charts in a single tab. Use one to explore
a dataset step by step, keep queries and commentary together, or arrange cells
into an auto-refreshing dashboard.

[Explore live example notebooks in the QuestDB demo →](https://demo.questdb.io/index.html?templateId=fx-orderbook)

<Screenshot
  alt="A dashboard notebook in the grid layout: a markdown header above candlestick, volume, VWAP, and per-symbol charts"
  src="images/docs/console/notebook-overview.webp"
  height={1183}
  width={1268}
/>

## Creating a notebook

:::info Agent-first workflow
Notebooks are designed around an agent-first workflow. The fastest and primary way to create notebooks and live dashboards is to connect a coding agent (such as Claude Code or Codex) through the [QuestDB MCP server](/docs/getting-started/web-console/mcp-server), or use the built-in [AI Assistant](/docs/getting-started/web-console/questdb-ai). Describe what you want in natural language and let the agent write the SQL, configure charts and tables, and arrange the dashboard for you.
:::

To create a notebook manually, click the **+** button in the tab bar and choose **New notebook**. The new
notebook opens as its own tab beside your SQL editors, marked with a notebook
icon, and starts with a single empty SQL cell. Notebooks are named
"Notebook 1", "Notebook 2", and so on until you [rename them](/docs/getting-started/web-console/notebooks/manage-share).

You can also open notebooks directly from other Web Console workflows:

- **SQL Editor**: click **Convert to notebook** on a multi-statement script, run multiple queries at once, click **Add query to notebook** in the Result Grid toolbar, or click **Chart in notebook** in the bottom-left sidebar.
- **Schema Explorer**: click the play button (**Query in a notebook**, `Ctrl/Cmd+Enter`) or right-click any data source and choose **Query in a notebook**.
- **Table Details**: click **Create monitoring dashboard** on any WAL-enabled table or materialized view.
- **AI & MCP**: the [AI Assistant](/docs/getting-started/web-console/questdb-ai) and coding agents connected over [MCP](/docs/getting-started/web-console/mcp-server) can create notebooks for you. See [Notebooks and AI](#notebooks-and-ai).

## The notebook at a glance

<Screenshot
  alt="The notebook toolbar with numbered callouts for each control"
  src="images/docs/console/notebook-toolbar.webp"
  height={118}
  width={1400}
/>

1. **Notebook name**: click the pencil to rename, up to 100 characters.
2. **Build with AI**: opens an AI chat bound to this notebook. Disabled until an [AI provider](/docs/getting-started/web-console/questdb-ai) is configured.
3. **Duplicate notebook**: copies the notebook, including current results.
4. **Export notebook**: downloads the notebook as a JSON file. See [Managing and sharing](/docs/getting-started/web-console/notebooks/manage-share).
5. **Variables**: notebook-wide `@name` variables available to every cell. See [Variables](/docs/getting-started/web-console/notebooks/variables).
6. **Link time charts**: links time-axis charts across the notebook with a shared crosshair, shared tooltips, and synchronized zooming.
7. **Refresh cells**: refreshes every chart and table cell at once; the dropdown sets the notebook's auto-refresh default (**Off** by default). See [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards).
8. **Undo / Redo**: reverts or reapplies recent cell edits (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`).
9. **List | Grid** toggle: switch between the list layout and the grid layout used for dashboards.
10. **Fullscreen**: expands the notebook across the browser viewport, hiding the surrounding console chrome.
11. **Preview / Edit**: switches between the editing view and a clean dashboard presentation view.

Below the toolbar sits the cell stack, with **Add Cell**, **Add Markdown**, and **Paste Cell** buttons at the end. The toolbar hides while a cell is [maximized](/docs/getting-started/web-console/notebooks/cells#focus-modes).

## From query to chart

The fastest way to get a feel for notebooks:

1. Type a query into the empty cell, for example per-symbol trade counts over
   the last hour of `trades`, and press **Run** (or `Ctrl/Cmd+Enter`). The
   results appear as a table under the editor.
2. Press **Draw** instead, and the same query renders as a chart. The chart
   type is inferred from the result's shape.
3. Use the **Table | Chart** toggle to flip between the two views without
   re-running the query.

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Running a notebook query and switching between table and chart"
  poster="images/docs/console/notebook-draw-flow-poster.webp"
  src="images/docs/console/notebook-draw-flow.mp4"
  width="100%"
/>

[Notebook cells](/docs/getting-started/web-console/notebooks/cells) covers running SQL in depth, and [Charts](/docs/getting-started/web-console/notebooks/charts)
covers chart types and configuration.

## Notebooks and AI

Coding agents connected through the
**QuestDB MCP server** can build and
edit notebooks too. Agents work in the background without taking over your
tab: when an agent changes a notebook you are not looking at, a notification
appears above the MCP status pill with a **View** action that jumps to the
change. Until you connect the MCP server for the first time, new notebooks
show a dismissible card prompting you to set it up.

[Learn more about the QuestDB MCP server →](/docs/getting-started/web-console/mcp-server)

**Build with AI** on the toolbar opens an AI chat that knows this notebook: it
can add cells, write queries, and configure charts in place. Each notebook has
its own conversation. The button is disabled with an explanatory tooltip until
an AI provider and model are configured in
**AI Assistant settings**.

[Learn more about the AI Assistant →](/docs/getting-started/web-console/questdb-ai)

## Next steps

- [Notebook cells](/docs/getting-started/web-console/notebooks/cells) covers SQL and markdown cells, running queries, and
  organizing the notebook
- [Charts](/docs/getting-started/web-console/notebooks/charts) covers built-in chart types, AI-authored custom ECharts charts, controls, and chart settings
- [Tables](/docs/getting-started/web-console/notebooks/tables) covers result tabs, notifications, column formatting, in-cell visuals, and rule-based table highlights
- [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards) covers the grid layout, Preview mode, click cross-filtering, and auto-refresh

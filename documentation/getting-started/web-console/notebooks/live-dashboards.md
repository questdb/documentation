---
title: Live dashboards
sidebar_label: Live dashboards
description:
  Turn a QuestDB notebook into a live dashboard with the grid layout,
  auto-refreshing charts, and notebook variables.
---

import Screenshot from "@theme/Screenshot"

import LazyVideo from "@theme/LazyVideo"

A notebook becomes a live dashboard by combining the grid layout, auto-refresh
for charts and tables, [variables](/docs/getting-started/web-console/notebooks/variables),
linked time charts, click-to-variable cross-filtering, and **Preview** /
**Fullscreen** presentation modes. Everything runs inside the console with no
external dashboard tool required; for dashboards outside it, see the
[Grafana integration](/docs/integrations/visualization/grafana/). To see live
dashboards in action, explore the example dashboards on the
[QuestDB demo instance](https://demo.questdb.io).

<Screenshot
  alt="A live trading dashboard built from notebook cells in the grid layout"
  src="images/docs/console/notebook-dashboard.webp"
  height={1130}
  width={1268}
/>

## Grid layout

The **List | Grid** toggle on the toolbar switches the notebook's layout. The
grid snaps cells to fixed columns. Drag a cell by its header to move it, and
resize it from its edges and corners. Cells pack upward to fill gaps, and new
cells land full-width at the bottom.

Two shortcuts: double-click a cell's header to expand it to the full width,
and double-click a side resize handle to expand the cell toward that side.

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Arranging and resizing notebook cells in grid layout"
  poster="images/docs/console/notebook-grid-arrange-poster.webp"
  src="images/docs/console/notebook-grid-arrange.mp4"
  width="100%"
/>

:::tip
For a clean dashboard, hide the SQL editors with **Hide editor**, use markdown cells for titles, and switch to **Preview** (or **Fullscreen**) mode to remove editing chrome and tighten the grid spacing.
:::

## Auto-refresh

Both chart cells and table cells can refresh themselves on a schedule.
The schedule has a notebook-wide default, and any cell can override it.

### The notebook default

The **Refresh cells** split button on the toolbar refreshes every chart and
table cell immediately; it is disabled when no cell has an active result or
chart. Its dropdown sets the notebook default interval: **Off** (the default),
**Auto**, **250ms**, **500ms**, **1s**, **5s**, **10s**, **30s**, **1m**, or a
**Custom interval**.

Table cells containing write statements (DDL or DML) are excluded from
auto-refresh.

### Per-cell overrides

Any chart or table cell's own interval dropdown (or **Auto-refresh** in its
**⋮** menu) offers the same options, plus **Notebook default** to remove the
override. A cell uses its own setting if set, otherwise the notebook default.
Overridden cells are marked with a dot, and so is the toolbar control; when
overrides exist, the toolbar dropdown gains **Reset cell overrides**.

<Screenshot
  alt="The notebook auto-refresh menu with an active cell override"
  src="images/docs/console/notebook-refresh-menu.webp"
  height={484}
  width={340}
/>

### How Auto works

**Auto** adapts the interval to how long your queries take: fast queries
refresh often, slow ones back off. Cells only poll while they are visible
(scrolled into view and with the browser tab in the foreground) and catch up as
soon as you return. **Off** still draws or runs the cell once, and a manual
refresh always goes through.

## Preview and Fullscreen modes

Switch a notebook from authoring into presentation mode directly from the right side of the toolbar:

- **Preview** (`Edit` / `Preview`): Hides cell editing chrome, SQL editors, cell action menus, and add-cell bars while tightening grid spacing so charts and tables take center stage. Live auto-refresh indicators remain visible beside cell titles, and clicking **Edit** returns to authoring mode.
- **Fullscreen**: Expands the active notebook across the browser viewport (hiding the sidebars, tab strip, and top bar) for wallboard displays or presentations.

<Screenshot
  alt="Live dashboard notebook in Preview mode with clean toolbar and tight grid spacing"
  src="images/docs/console/notebook-preview-fullscreen.webp"
  width={1508}
  height={963}
/>

## Interactive dashboards: linked charts and click filtering

Connect multiple cells in a dashboard so exploring one visual updates the rest of the board:

### Linking time charts

Toggle **Link time charts** (the crosshair icon on the notebook toolbar) to synchronize crosshairs, tooltips, and zoom/pan time ranges across every temporal chart in the notebook. Hovering or zooming any time-axis chart moves the crosshair and window on all linked charts simultaneously.

<Screenshot
  alt="Link time charts enabled on the notebook toolbar with synchronized crosshairs across multiple charts"
  src="images/docs/console/notebook-link-time-charts.webp"
  width={1508}
  height={508}
/>

### Click-to-variable cross-filtering

Open the **Interactions** tab inside **Chart settings** or **Grid settings** to bind clicks on a chart point, bar, slice, or table row to a [notebook variable](/docs/getting-started/web-console/notebooks/variables). When a user clicks a value (such as a `symbol` bar or table row), the console updates `@symbol` and refreshes every cell referencing that variable.

<Screenshot
  alt="Chart settings Interactions tab binding a chart click to a notebook variable"
  src="images/docs/console/notebook-interactions-drawer.webp"
  width={1216}
  height={552}
/>

## Built-in monitoring dashboards

You do not have to build every dashboard from scratch. From the [Table Details](/docs/getting-started/web-console/table-details#creating-a-monitoring-dashboard) Monitoring tab of any WAL table or materialized view, click **Create monitoring dashboard** to generate a ready-made live notebook tracking WAL ingestion throughput, transaction lag, pending rows, write amplification, and refresh latency.

<Screenshot
  alt="Auto-generated live table monitoring dashboard created from Table Details"
  src="images/docs/console/notebook-monitoring-dashboard.webp"
  width={1508}
  height={963}
/>

## Example: a live trading dashboard

The **Markets desk** dashboard shown below, built on the demo `fx_trades` and
`market_data` tables:

1. Define `@symbol := 'EURUSD'` under **Variables**.
2. Add the **Prices** cell as a **Stat tiles** chart (one tile per series, with
   sparklines and change percentages) querying 5-second prices for `EURUSD`,
   `GBPUSD`, `USDCHF`, and `USDJPY` from `fx_trades`.
3. Add the **Candles · @symbol (5s)** cell. Two statements in one cell draw
   5-second OHLC candles with volume bars behind them; assign the volume query
   to the right axis in
   [Chart settings](/docs/getting-started/web-console/notebooks/charts#chart-settings)
   and cap that axis so the bars stay low:

   ```questdb-sql title="5-second candles and volume for @symbol"
   SELECT timestamp AS ts,
     first(price) AS open, max(price) AS high,
     min(price) AS low, last(price) AS close
   FROM fx_trades
   WHERE symbol = @symbol AND timestamp >= dateadd('m', -3, now())
   SAMPLE BY 5s;

   SELECT timestamp AS ts, sum(quantity) AS volume
   FROM fx_trades
   WHERE symbol = @symbol AND timestamp >= dateadd('m', -3, now())
   SAMPLE BY 5s;
   ```

4. Add the two supporting cells for `@symbol`: an **Order book** chart reading
   the latest `bids` and `asks` levels from `market_data`, and a **Liquidity
   heatmap** aggregating `fx_trades` quantity across 5-second time and price
   buckets.
5. Switch to the grid layout, arrange the cells, and hide the SQL editors with
   **Hide editor**.
6. Set the notebook auto-refresh default to **1s**, then switch to **Preview**
   (and optionally **Fullscreen**) mode.

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Live dashboard charts refreshing automatically"
  poster="images/docs/console/notebook-dashboard-live-poster.webp"
  src="images/docs/console/notebook-dashboard-live.mp4"
  width="75%"
  style={{ display: "block", margin: "0 auto" }}
/>

:::tip
A coding agent connected over
[MCP](/docs/getting-started/web-console/mcp-server) can build this whole
dashboard from a single prompt. So can the built-in
[AI Assistant](/docs/getting-started/web-console/questdb-ai), with no coding
agent needed.
:::

## Next steps

- [QuestDB MCP server](/docs/getting-started/web-console/mcp-server) lets a coding agent build this whole dashboard from a
  single prompt
- [Notebook charts](/docs/getting-started/web-console/notebooks/charts) covers built-in chart types, AI-authored custom ECharts charts, controls, and chart settings
- [Notebook tables](/docs/getting-started/web-console/notebooks/tables) covers result tabs, notifications, formatting, in-cell visuals, and rule-based highlights
- [Managing and sharing notebooks](/docs/getting-started/web-console/notebooks/manage-share) covers exporting the dashboard to share it

---
title: Notebook charts
sidebar_label: Charts
description:
  Draw charts from SQL in QuestDB Web Console notebooks. Built-in chart types,
  AI-authored custom ECharts charts, interactive chart controls, and Chart
  settings with formats, guides, and interactions.
---

import Screenshot from "@theme/Screenshot"

import LazyVideo from "@theme/LazyVideo"

Any `SELECT` query in a notebook cell can render as a chart in place: press
**Draw** and the cell plots the result, picking a sensible chart type from its
shape. Charts live inside their cells, refresh on a schedule, and combine
several queries on one canvas. To see live interactive charts in action, explore
the example dashboards on the [QuestDB demo instance](https://demo.questdb.io).

<Screenshot
  alt="A chart cell combining 1-minute OHLC candles with traded volume on the right axis"
  src="images/docs/console/notebook-chart-candlestick.webp"
  height={402}
  width={1348}
/>

## Drawing a chart

**Draw** runs the cell's query and charts the result. The initial chart type
is inferred from the columns the query returns: a timestamp and a number
become a line chart; a timestamp, a symbol, and a number become a line per
symbol; a category and a number become a bar or pie chart; an `EXPLAIN` output
becomes a query plan tree. You can change everything afterwards in
[Chart settings](#chart-settings).

Only `SELECT` queries can be drawn. A cell containing DDL or DML is refused
with a message telling you to run it with **Run** instead. Each statement plots
up to the per-statement row cap (see
[Storage and limits](/docs/getting-started/web-console/notebooks/manage-share#storage-and-limits)).

## Chart types

The **Chart type** picker in **Chart settings** offers a wide range of built-in
chart types covering time series, comparisons, distributions, KPIs, market
microstructure, flows, maps, and query plans, and highlights the types that fit
your query's columns.

### Time-series, comparison, and distribution charts

- **Line** and **Area**: standard temporal and trend charts.
- **Candlestick**: OHLC candles from open, high, low, and close columns.
- **Step line** and **Step area**: discrete step transitions between points.
- **Bar** and **Stacked bar**: vertical or horizontal bars, with optional 100%
  stacking.
- **Scatter**: point plots with optional point-size and color-scale encoding.
- **Pie**: Pie, Donut, or Half donut breakdown by category.

<Screenshot
  alt="Built-in chart types side by side in a notebook grid"
  src="images/docs/console/notebook-chart-types.webp"
  height={832}
  width={1940}
/>

- **Heatmap**: color-encodes a numeric value across two axes (such as time
  buckets vs symbol).
- **Band**: shaded envelope between a lower and upper numeric column (useful for
  Bollinger bands, confidence intervals, or min/max ranges).
- **Range bars / Gantt**: horizontal intervals between start and end timestamps
  or numeric bounds grouped by category or lane.
- **Box plot**: category distributions from min, Q1, median, Q3, and max
  columns.
- **Events**: overlays vertical timestamp markers or shaded event spans from a
  secondary query onto any temporal chart.

<Screenshot
  alt="Additional built-in chart types including Heatmap, Band, Range bars, Box plot, and Events overlay"
  src="images/docs/console/notebook-chart-new-presets.webp"
  width={1460}
  height={832}
/>

### KPI and progress charts

<Screenshot
  alt="Notebook dashboard displaying Stat tiles, Gauge, and Bullet bars charts"
  src="images/docs/console/notebook-visual-kpis.webp"
  width={1220}
  height={562}
/>

- **Stat tiles**: summary tiles with `Label`, `Value`, and optional `Caption`,
  `Change`, and `ARRAY` `Sparkline`. Supports **One per row** or **One per
  series** (deriving latest value, change, and sparkline automatically from a
  time series), with optional digit animation.
- **Gauge**: displays the first row's numeric value on a circular scale with
  explicit min/max bounds; threshold rules in **Formats** define the color
  zones.
- **Bullet bars**: horizontal bars comparing actual values against targets or
  SLAs.

### Market and trading charts

<Screenshot
  alt="Trading dashboard showing Order book, Liquidity heatmap, Volume profile, and Footprint charts"
  src="images/docs/console/notebook-visual-trading.webp"
  width={1460}
  height={832}
/>

- **Order book**: bid and ask price levels with depth bars, mid-price, and
  optional digit animation.
- **Liquidity heatmap**: depth intensity across time and price buckets, with an
  optional price line overlay and support for reference guides.
- **Volume profile**: horizontal traded volume across price levels, optionally
  split by side.
- **Footprint**: bar-by-bar buy and sell volume at each price level (from either
  pre-aggregated levels or individual trades), highlighting the point of control
  with an optional candlestick overlay.

### Flows, hierarchies, maps, and status charts

<Screenshot
  alt="Notebook showing Treemap, Sankey, World map, and Uptime charts"
  src="images/docs/console/notebook-visual-flows-map.webp"
  width={1460}
  height={832}
/>

- **Treemap** and **Sunburst**: hierarchical breakdowns from one or more ordered
  path columns and a numeric value (with optional color encoding).
- **Sankey**, **Graph**, and **Chord**: flow and relationship charts from
  `From`, `To`, and `Value` columns.
- **World map**: plots regional values by country name/ISO code (**Countries**
  mode) or geographic coordinates with optional labels and sizes (**Points**
  mode).
- **Uptime** and **State timeline**: service availability bars (mapping states
  to **Up** / **Down** to compute uptime percentage) and lane-based state
  transitions over time.

### Query plan

- **Query plan**: turns the output of any QuestDB `EXPLAIN` statement into an
  interactive, zoomable operator tree.

<Screenshot
  alt="Interactive Query plan operator tree rendered from an EXPLAIN statement"
  src="images/docs/console/notebook-visual-plan-tree.webp"
  width={756}
  height={536}
/>

## Custom charts with AI agents

QuestDB provides a wide variety of built-in chart types out of the box. When you
need a specialized visualization that goes beyond the built-in types, the
**Custom chart (ECharts JSON)** option lets you render virtually any Apache
ECharts chart directly inside a notebook cell.

Rather than authoring raw ECharts JSON by hand, **custom charts are best driven
by AI agents**: either a coding agent connected through the
[QuestDB MCP server](/docs/getting-started/web-console/mcp-server) or the
built-in [AI Assistant](/docs/getting-started/web-console/questdb-ai). Describe
the chart you want in natural language and let the agent write the SQL, generate
the ECharts JSON specification, inspect the rendered chart, and iterate on it
with you.

<Screenshot
  alt="Custom chart ECharts JSON editor inside Chart settings beside a pictorial bar chart"
  src="images/docs/console/notebook-custom-chart-json.webp"
  width={1216}
  height={632}
/>

## Combining multiple queries

A cell with several `SELECT` statements draws them all on one chart. The first
successful statement anchors the x-axis; other queries join when their x-axis is
the same kind (time with time, categories with categories). A query that cannot
combine is left out of the chart and flagged with a warning on its tab in the
drawer.

Each query keeps its own chart type and axis assignment on the shared canvas.
Below, one statement returns 1-minute OHLC candles and a second computes a
running session VWAP; drawn together, the VWAP line overlays the candles:

<Screenshot
  alt="Candlestick and session VWAP queries combined on one chart"
  src="images/docs/console/notebook-chart-ohlc-vwap.webp"
  height={402}
  width={1196}
/>

## Chart controls

### Reading and filtering series

Y-axes fit the data automatically instead of forcing zero, and re-fit as new
data arrives. A scrolling legend sits below the plot: click any legend entry to
hide or show that series. Hover over the canvas to inspect exact values across
every series in a tooltip.

### Zooming

When a chart has more points than fit cleanly at once, a range slider appears
under the plot. Drag the slider, drag-select directly on the plot, or scroll
while focused to zoom in, and drag on the plot to pan. While zoomed, a **Reset
zoom** button lets you return to the full range. To synchronize crosshairs,
tooltips, and zoom windows across every time-axis chart in a notebook, enable
**Link time charts** on the notebook toolbar (see
[Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards#linking-time-charts)).

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Zooming and panning a notebook chart"
  poster="images/docs/console/notebook-chart-zoom-poster.webp"
  src="images/docs/console/notebook-chart-zoom.mp4"
  width="100%"
/>

### Keeping charts fresh

Click **Refresh** in the cell header (or **Refresh now** in the **⋮** menu) to
re-run a chart on demand, or schedule automatic updates at the notebook or cell
level. See
[Auto-refresh](/docs/getting-started/web-console/notebooks/live-dashboards#auto-refresh)
for interval options.

## Chart settings

Open the **Chart settings** drawer from the cell's **⋮** menu → **Chart
settings**. Nothing is applied until you press **Save**.

<Screenshot
  alt="The chart settings drawer beside an OHLC and volume chart, showing the Chart, Formats, Guides, and Interactions tabs"
  src="images/docs/console/notebook-chart-settings.webp"
  height={756}
  width={1268}
/>

The drawer is organized into four tabs:

- **Chart**: pick the **Chart type** and **Source** (**Combine queries** or a
  single query), configure axis and series column mappings, **Partition by**
  (splitting one query into a series per category value), per-series **Colors**,
  **Left / Right Y-axis** assignment and axis bounds (**Name**, **Minimum**,
  **Maximum**), and **Reset query settings**.
- **Formats**: control how numeric columns display in axes, tooltips, and KPI
  charts (units, decimals, compact suffixes, prefixes/suffixes, and color
  thresholds). Format settings are shared with the cell's Table view; see
  [Column formats](/docs/getting-started/web-console/notebooks/tables#column-formats).
- **Guides**: overlay static or query-driven reference lines and shaded bands
  along either axis (see [Reference guides](#reference-guides)).
- **Interactions**: bind clicks on chart points, bars, or slices to a notebook
  `@variable` for cross-filtering across the dashboard. See
  [Click-to-variable cross-filtering](/docs/getting-started/web-console/notebooks/live-dashboards#click-to-variable-cross-filtering).

### Reference guides

The **Guides** tab overlays reference lines and shaded bands on Cartesian and
supported trading/timeline charts:

- **Manual guides**: enter fixed values (a single value for a line, or a `From`
  and `To` pair for a shaded band) on the X-axis, Left Y-axis, or Right Y-axis,
  with custom label, color, and line style.
- **Query-driven guides**: bind guide values to columns returned by a query in
  the same cell so targets or threshold bands update automatically on every
  refresh.

<Screenshot
  alt="Chart settings Guides tab configuring horizontal reference lines and shaded bands on a price chart"
  src="images/docs/console/notebook-chart-guides.webp"
  width={1216}
  height={712}
/>

## Next steps

- [Notebook tables](/docs/getting-started/web-console/notebooks/tables) covers
  result tabs, notifications, column formatting, in-cell visuals, and rule-based
  table highlights
- [Notebook variables](/docs/getting-started/web-console/notebooks/variables)
  covers parameterizing queries with `@name` values
- [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards)
  covers the grid layout, linked charts, Preview mode, and auto-refresh
- [QuestDB MCP server](/docs/getting-started/web-console/mcp-server) lets coding
  agents build dashboards and custom ECharts charts from natural-language
  prompts

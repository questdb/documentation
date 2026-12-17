---
title: Notebook cells
sidebar_label: Cells
description:
  Working with cells in QuestDB Web Console notebooks. SQL and markdown cells,
  running multi-statement queries, result tabs, naming, organizing, and
  resizing.
---

import Screenshot from "@theme/Screenshot"

import LazyVideo from "@theme/LazyVideo"

A notebook is a stack of cells. SQL cells hold queries and their results;
markdown cells hold notes, titles, and commentary. Every cell has a header with
its name and controls, and cells can be named, reordered, resized, duplicated,
and focused individually.

[Try live notebook examples in the QuestDB demo →](https://demo.questdb.io/index.html?templateId=fx-orderbook)

<Screenshot
  alt="A chart cell with numbered callouts for each header control"
  src="images/docs/console/notebook-cell-anatomy.webp"
  height={680}
  width={1348}
/>

1. **Cell name**: doubles as the chart title. See [Naming cells](#naming-cells).
2. **Refresh**: re-runs the table or chart cell on demand.
3. **Auto-refresh interval**: this cell's refresh schedule; the dot marks an
   override of the notebook default. See
   [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards#auto-refresh).
4. **Table | Chart**: flip between table and chart views of the same result.
5. **Hide / Show editor**: hides or reveals the SQL editor within the cell without changing the cell's size.
6. **Copy cell**: copies the cell (SQL/markdown and settings) to the clipboard so you can paste it in the same or another notebook.
7. **Maximize**: expands the cell to fill the whole notebook.
8. **More actions**: see the [cell menu reference](#cell-menu-reference).

When a cell has a result or chart open, a floating **Close results** (`×`) button appears at the top-right corner of the result pane to clear the result and return to the editor-only view.

## Adding cells

Use **Add Cell** for a SQL cell, **Add Markdown** for a markdown cell, or **Paste Cell** (shown when cells are on the clipboard). These buttons sit at the end of the notebook, and in the list layout they also appear between cells when you hover over the gap.

## Running SQL

### Running a statement

Press **Run** in the cell header, or `Ctrl/Cmd+Enter` inside the editor, to
run the statement under the cursor (or the selected portion according to your
[Run with selection](/docs/getting-started/web-console/code-editor/#editor-settings)
editor setting: **Partial queries**, **Complete queries**, or **Off**).
`Ctrl/Cmd+Shift+Enter` runs every statement in the cell. A running query shows a **Stop** button in its status line, and you can keep editing while it runs.

### Multiple statements

A cell can hold several statements. In table mode they run sequentially, top
to bottom, and stop at the first error; in chart mode they run in parallel and
do not block each other (see [Table and chart views](#table-and-chart-views)).

When a cell has more than one statement, each gets its own result tab with a
status icon: queued, running, success, error, or cancelled. While a run is in
progress the active tab follows the executing statement until you click a tab
yourself.

<Screenshot
  alt="A three-statement cell after a successful run, with one result tab per statement"
  src="images/docs/console/notebook-statement-tabs.webp"
  height={784}
  width={1196}
/>

## Results in a cell

Results render in the same grid as the editor's
[Result Grid](/docs/getting-started/web-console/result-grid), with the same
column resizing, reordering, freezing, and keyboard navigation. The actions
bar above the grid offers: copy the result as a markdown table, freeze the
left column, move the selected column to the front, reset the grid layout,
re-run the active tab's query, and **Download as Parquet / CSV**.

Each statement fetches up to the per-statement row cap (see
[Storage and limits](/docs/getting-started/web-console/notebooks/manage-share#storage-and-limits));
larger results show "N of M rows (truncated)". Results and your grid layout
are saved with the notebook and restored when you come back to it.

Notebook tables also support **Grid settings** for conditional highlights, column formatting, in-cell visuals, and click-to-variable filtering. See [Tables](/docs/getting-started/web-console/notebooks/tables) for details.

## Table and chart views

Before a cell has a result, its header shows **Run** and **Draw**. Once a
result exists, a **Table | Chart** toggle replaces them. To clear the result
and collapse the cell back to the editor, click the floating **Close results**
(`×`) button at the top-right corner of the result pane.

The same query, in each view:

<Screenshot
  alt="A SAMPLE BY query shown as a result grid in Table view"
  src="images/docs/console/notebook-table-view.webp"
  height={586}
  width={1196}
/>

<Screenshot
  alt="The same SAMPLE BY query rendered as a line chart in Chart view"
  src="images/docs/console/notebook-chart-view.webp"
  height={512}
  width={1196}
/>

Drawing charts is covered on the
[Charts](/docs/getting-started/web-console/notebooks/charts) page.

## Markdown cells

Double-click a markdown cell (or use its **Edit** button) to edit the source.
Save with **Apply**, `Ctrl/Cmd+Enter`, or by clicking elsewhere.
Markdown cells render headings, lists, links, code, tables, quotes, and emojis.
Use them for dashboard titles and commentary.

<Screenshot
  alt="A rendered markdown cell with headings, a list, links, and emoji"
  src="images/docs/console/notebook-markdown-preview.webp"
  height={239}
  width={1196}
/>

## Naming cells

The label on the left of the cell header reads "Untitled" until you name the
cell. Double-click it (or press `Enter` with the label focused) to rename, up to
100 characters. Pressing `Enter` or clicking away saves; `Escape` cancels; an
empty name clears it.

<Screenshot
  alt="A cell header with the name in its editable state"
  src="images/docs/console/notebook-cell-name-edit.webp"
  height={58}
  width={1198}
/>

## Organizing cells

In the list layout, reorder cells with **Move up** / **Move down** in the cell
menu, or press the arrow keys with the cell focused. In the grid layout you
drag cells by their headers instead:

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Reordering notebook cells in list view"
  poster="images/docs/console/notebook-cell-reorder-poster.webp"
  src="images/docs/console/notebook-cell-reorder.mp4"
  width="100%"
/>

## Resizing a cell

In the list layout, drag the divider between the editor and the result to
rebalance them, or drag the cell's bottom edge to change its overall height.
Double-click a handle to reset it. The editor grows with your SQL until you
resize it manually; after that, your chosen height sticks and the editor
scrolls internally.

In the grid layout, cells resize from their edges and corners instead, and
neighboring cells reflow to make room. Double-click a left or right edge
handle to expand the cell as far as it can go toward that side, or
double-click the cell's header to make it full-width:

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Resizing notebook cells in list and grid layouts"
  poster="images/docs/console/notebook-cell-resize-poster.webp"
  src="images/docs/console/notebook-cell-resize.mp4"
  width="100%"
/>

## Focus modes

### Maximize a cell

The **Maximize** button expands the cell to fill the entire notebook, hiding
the toolbar and all other cells, which is useful for working on one query
without distraction. **Restore** brings the notebook back.

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Maximizing and restoring a notebook cell"
  poster="images/docs/console/notebook-cell-maximize-poster.webp"
  src="images/docs/console/notebook-cell-maximize.mp4"
  width="75%"
  style={{ display: "block", margin: "0 auto" }}
/>

### Hide and show editor

The **Hide editor** / **Show editor** button beside the **Table | Chart**
toggle hides the SQL editor so the table or chart fills the cell.
Unlike [maximizing a cell](#maximize-a-cell), the cell's footprint in the
notebook does not change. Click it again (**Show editor**) to bring the editor
back. This is the main tool for clean dashboards, where cells show only their
charts or tables.

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  label="Hiding the SQL editor so the cell result fills the panel"
  poster="images/docs/console/notebook-result-only-poster.webp"
  src="images/docs/console/notebook-result-only.mp4"
  width="100%"
/>

## Copying, cutting, pasting, and undoing cells

Notebook cells support various clipboard and undo operations:

- **Copy (`Ctrl/Cmd+C`) and Cut (`Ctrl/Cmd+X`)**: Copy or cut the active cell, preserving its SQL, name, view mode, chart configuration, column formats, highlights, and auto-refresh setting. You can paste cells within the same notebook or across different notebook tabs.
- **Paste (`Ctrl/Cmd+V`)**: Paste directly below the active cell, or click the **Paste Cell** button in the add-cell bar at the bottom of the notebook whenever the clipboard holds a notebook cell.
- **Duplicate (`Ctrl/Cmd+D`)**: Clone the active cell immediately below it.
- **Undo (`Ctrl/Cmd+Z`) and Redo (`Ctrl/Cmd+Shift+Z`)**: Use the keyboard shortcuts or the Undo/Redo buttons in the notebook toolbar to revert or reapply recent cell and layout edits.
- **Closing results**: Hover over a cell's result pane to reveal a floating **Close results** (`×`) button that clears the table or chart without deleting the SQL cell.

<Screenshot
  alt="Notebook toolbar Undo and Redo buttons and the Paste Cell action in the add-cell bar"
  src="images/docs/console/notebook-undo-paste.webp"
  width={1322}
  height={586}
/>

## Cell menu reference

The **⋮** menu on each cell shows the actions that are not already visible as
buttons at the cell's current width:

<Screenshot
  alt="The cell menu opened on a chart cell"
  src="images/docs/console/notebook-cell-menu.webp"
  height={245}
  width={1202}
/>

| Item | Purpose |
| --- | --- |
| Run / Draw | Run or draw a narrow cell that has no result yet |
| View table / View chart / Show editor | Switch what a narrow cell displays |
| Reset zoom | Reset a zoomed chart. See [Charts](/docs/getting-started/web-console/notebooks/charts#zooming) |
| Chart settings | Open the chart configuration drawer (Chart, Formats, Guides, and Interactions). See [Charts](/docs/getting-started/web-console/notebooks/charts#chart-settings) |
| Grid settings | Open conditional highlights, column formats, and interactions for a table cell. See [Tables](/docs/getting-started/web-console/notebooks/tables#grid-settings) |
| Auto-refresh | Per-cell refresh interval. See [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards#auto-refresh) |
| Refresh now | Re-run the table cell or refresh its chart |
| Move up / Move down | Reorder the cell (list layout) |
| Duplicate (`Ctrl/Cmd+D`) | Copy the cell directly below the original |
| Copy cell (`Ctrl/Cmd+C`) | Copy the cell to the clipboard |
| Cut cell (`Ctrl/Cmd+X`) | Cut the cell to the clipboard |
| Paste cell below (`Ctrl/Cmd+V`) | Paste copied cells below the current cell |
| Delete (`Cmd+Backspace` / `Del`) | Remove the cell |

## Next steps

- [Charts](/docs/getting-started/web-console/notebooks/charts) covers built-in chart types, custom ECharts charts with AI agents, controls, and chart settings
- [Tables](/docs/getting-started/web-console/notebooks/tables) covers result tabs, notifications, column formatting, in-cell visuals, and rule-based table highlights
- [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards) arranges cells into an auto-refreshing grid
- [Managing and sharing notebooks](/docs/getting-started/web-console/notebooks/manage-share) covers renaming, duplicating, and
  exporting notebooks

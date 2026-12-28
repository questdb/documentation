---
title: Result Grid
description: View, analyze, and export query results with the interactive Result Grid in QuestDB Web Console
---

import Screenshot from "@theme/Screenshot"

The **Result Grid** displays your query results in an interactive table format that makes it easy to explore, analyze, and export data. It provides a clean, organized view of your query results with powerful features for data navigation and manipulation.

<Screenshot
  alt="Result Grid in the Web Console"
  src="images/docs/console/result-grid.webp"
  width={1401}
  height={518}
/>

## Actions

The Result Grid provides several action buttons in the toolbar to help you work with your data:

- **Copy current page to Markdown**: Copies the grid contents to your clipboard in Markdown table format for easy sharing and documentation
- **Freeze left column**: Freezes the leftmost column in place while scrolling horizontally through the rest of the data (you can also drag the freeze handle directly on the grid)
- **Move selected column to the front**: Moves the currently selected column to the leftmost position for better visibility
- **Reset grid layout**: Resets the grid to its default column arrangement and removes all customizations including column widths, frozen columns, and column reordering
- **Re-run query**: Re-executes the last query to update the results with fresh data
- **Add query to notebook**: Transfers the query and its result into a [notebook](/docs/getting-started/web-console/notebooks/overview) cell.
- **Download as Parquet**: Downloads all data in the current result set as a [Parquet](/docs/concepts/parquet/) file for external analysis
- **Download as CSV**: Available from the download dropdown next to the Parquet button; downloads the current result set as a CSV file for external analysis

To plot the current query result as a chart, click **Chart in notebook** in the bottom-left sidebar to send the query and rows directly into a notebook chart cell.

## Grid

The Result Grid utilizes vertical and horizontal virtualization to efficiently handle large datasets while providing comprehensive interaction capabilities.

### Column features

- **Column headers**: Display both column names and [data types](/docs/query/datatypes/overview/)
- **Column sizing**: Columns are sized automatically based on their content. Drag the column borders to adjust width manually. You can limit the automatic width with the **Maximum column width** setting in [Editor settings](/docs/getting-started/web-console/code-editor/#editor-settings).
- **Copying column name**: Click a column header's copy button to copy the column name for quick query building

### Cell interaction

- **Cell selection**: Click on any cell to select and highlight it
- **Cell copying**: Select a cell and press `Ctrl+C` (or `Cmd+C` on Mac) to copy the cell value to your clipboard
- **Full value on hover**: Hover over a truncated cell or column header to see the full value in a tooltip. The tooltip includes a copy button.
- **Keyboard navigation**: The grid supports comprehensive keyboard navigation for efficient data exploration
  - **Arrow keys**: Navigate between cells in all directions
  - **Page Up/Page Down**: Focus the first/last cell in the view
  - **Home**: Jump to the first column of the current row
  - **End**: Jump to the last column of the current row

:::tip
In [notebook tables](/docs/getting-started/web-console/notebooks/tables), **Grid settings** adds rule-based highlights and trends, column formatting, in-cell bars/meters/sparklines, and click-to-variable filtering.
:::

### Performance features

- **Virtual rendering**: The Result Grid only renders visible cells by using horizontal and vertical virtualization
- **Lazy loading**: Data is loaded in pages of 1000 rows as you scroll to minimize memory usage

The Result Grid integrates with other Web Console components, providing immediate visual feedback for your queries and supporting the complete data analysis workflow from query execution to data export.

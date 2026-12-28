---
title: Code Editor
description: Write and execute SQL queries with the powerful Code Editor in QuestDB Web Console
---

import Screenshot from "@theme/Screenshot"

The **Code Editor** is the main workspace where you write and execute SQL queries in the QuestDB Web Console. It provides a modern, feature-rich editing experience with syntax highlighting, auto-completion, and multiple query execution mechanisms.

<Screenshot
  alt="Code Editor in the Web Console"
  src="images/docs/console/code-editor.webp"
  width={1050}
  height={520}
/>

## Editor

The Monaco-based editor provides a powerful development environment for writing SQL queries with professional IDE features. It offers syntax highlighting, intelligent auto-completion for database objects, and multiple execution modes to suit different query workflows.

### Key features

- **Syntax highlighting**: Color-coded SQL keywords, strings, comments, and functions specific to QuestDB SQL
- **Auto-completion**: Intelligent suggestions for table names, columns, and SQL functions as you type
- **Visual query status**: Glyph icons in the editor margin show query execution status (success, error, running)
- **Error markers**: Underlined error positions based on query results
- **Multiple execution modes**: Support for single query execution, selection-based execution, and multi-query execution in notebooks
- **SQL formatting**: Format the whole document (`Shift+Alt+F`) or the current selection (`Alt+F`), with optional keyword capitalization
- **Query planning**: Analyze query execution plans with EXPLAIN functionality

:::info
Error markers and the query log are dynamically updated based on cursor position. When you place your cursor within a query, the query log will display the status of that specific query, and error markers will appear if the query execution was previously unsuccessful.
:::

### Running a query

Individual query execution offers flexible options for running specific SQL statements within your editor content.

#### Running a query from the icon

Click the icon in the left margin next to any SQL query to execute it.
<Screenshot
  alt="Run icon variants in the editor"
  src="images/docs/console/editor-glyphs.webp"
  height={97}
  width={307}
  margin={false}
/>

The icon provides visual feedback:

- **Hollow play icon**: Ready to execute
- **Success icon**: Query executed successfully  
- **Error icon**: Query failed with errors
- **Cancel icon**: Currently running, click to cancel

When multiple queries exist on the same line, a dropdown menu appears with execution options for each query.

:::info
Only one query runs at a time. If you start a new query while another one is running, the Web Console asks for confirmation before cancelling the running query.
:::

#### Running a query with selection

Select a portion of the query in the editor and press `Ctrl/Cmd + Enter`, or click on the run icon to execute only the selected portion. This allows you to run specific parts of larger queries or test query fragments independently.

You can control how selection-based execution behaves with the **Run with selection** setting (**Partial queries**, **Complete queries**, or **Off**). See [Editor settings](#editor-settings) for details.

:::info
When a query is executed with a selection, the selected portion of text is highlighted with a green or red background to indicate the status. You can also track the status from the run icon of the parent query.
:::

#### Getting query plan

Right-click on a run icon to access the context menu and select "Get query plan" to see how QuestDB will execute your query. This runs an `EXPLAIN` command and displays the execution plan in the result grid. See [EXPLAIN](/docs/query/sql/explain) for details.

### Running multiple queries

The Code Editor supports executing multiple queries in sequence. When you run more than one statement at once, the console opens the queries in a [notebook](/docs/getting-started/web-console/notebooks/overview) and runs them sequentially so each query keeps its own result cell.

The editor provides dedicated buttons on the top right for query execution:

<Screenshot
  alt="Run query dropdown"
  src="images/docs/console/editor-run-query.webp"
  height={141}
  width={327}
  margin={false}
/>

**Run query button**:

- Dynamically adapts based on your current selection and context
- For a single query: Shows **Run query** or **Run selected query**
- For multiple selected queries: Shows **Run selected queries**
- **Keyboard shortcut**: `Ctrl/Cmd + Enter`

**Run all queries button**:

- Executes every query in the current tab sequentially (opening a notebook when the tab has multiple statements)
- **Keyboard shortcut**: `Ctrl/Cmd + Shift + Enter`

#### Execution modes

**Selected queries mode**:
When you have multiple queries selected, the console runs the selected queries in a notebook (either the selected text or each complete query, depending on your **Run with selection** setting). This allows you to:

- Run a subset of queries from your tab side by side
- Compare results from multiple statements without losing earlier output
- Test query fragments before running a full script

**All queries mode**:
When you choose **Run all queries** on a multi-statement tab, the console opens the statements in a notebook and runs them from top to bottom. This mode includes:

- **Confirmation dialog**: Prevents accidental execution of all queries
- **Stop running after a failed query**: Checkbox to halt execution when a query fails (enabled by default)
- **Progress tracking**: Live batch status and a **Stop run** control in the notebook toolbar

:::tip
Running multiple queries in a notebook is ideal for data migration, bulk operations, or comparing related queries. The **Stop running after a failed query** option helps prevent cascading errors in multi-step scripts.
:::

### Formatting SQL

Press `Shift + Alt + F` (or `Alt + F`) in the SQL editor to format the SQL in your tab with consistent indentation and line breaks. To capitalize SQL keywords automatically during formatting, enable **Capitalize keywords on format** in [Editor settings](#editor-settings).

### Moving from SQL Editor to Notebooks

You can promote SQL editor work into a [notebook](/docs/getting-started/web-console/notebooks/overview) at any point without copying queries manually:

- **Convert to notebook**: When an editor tab contains two or more SQL statements, click **Convert to notebook** next to **Run query** to move the statements into a new notebook without running them immediately.
- **Run multiple statements**: Selecting multiple queries or choosing **Run all queries** opens a notebook and runs each statement in sequence so every result stays visible.
- **Add query to notebook**: From the [Result Grid](/docs/getting-started/web-console/result-grid) toolbar, click **Add query to notebook** to open the current query in a new notebook cell.
- **Chart in notebook**: Click the chart icon in the bottom-left rail (**Chart in notebook**) to open the active query directly as a notebook chart cell.

<Screenshot
  alt="Convert to notebook button beside Run query on a multi-statement SQL editor tab"
  src="images/docs/console/convert-to-notebook.webp"
  width={429}
  height={92}
/>

<Screenshot
  alt="Chart in notebook button in the bottom-left sidebar rail"
  src="images/docs/console/chart-in-notebook-button.webp"
  width={260}
  height={150}
/>

### Sharing queries

You can copy a link to a query and share it with others. Opening a single-statement link loads the query into the editor; opening a multi-statement link loads the statements into a notebook.

Read-only shared queries execute automatically. If a shared link contains write statements (DDL/DML), the console opens a **Run shared query?** confirmation dialog so you can inspect the SQL before running it or open it in the editor.

<Screenshot
  alt="Run shared query confirmation dialog with SQL preview before executing a shared write statement"
  src="images/docs/console/share-link-confirmation.webp"
  width={580}
  height={376}
/>

- **Copy query link**: Press `Alt/Option + L` to copy a link to the complete query under the cursor or overlapping your selection.
- **Copy queries link**: Press `Alt/Option + Shift + L` to copy a link to all queries in the tab.

You can also right-click a run icon and select **Copy link to**, followed by the query text, for a specific query, or choose **Copy link to all queries** from the run dropdown.

## Tabs

The Code Editor supports multiple tabs to help you organize and manage different SQL queries simultaneously. Each tab represents a separate query buffer with its own content and execution state.

### Adding a new tab

Click the `+` button and choose **New notebook** to open a [notebook](/docs/getting-started/web-console/notebooks/overview), or **New editor** for another SQL tab. Press `Alt/Option + T` to add a new tab and `Alt/Option + W` to close the current tab.

### Renaming a tab

Double-click on a tab name to rename it for better organization.

### Tab history

Access previously closed tabs and manage your query history from the **Tab history** button in the tab bar, or browse open and closed tabs together in the **Tabs** panel on the left sidebar.

<Screenshot
  alt="Tab history in the Web Console"
  src="images/docs/console/tab-history.webp"
  height={232}
  width={270}
  margin={false}
/>

- **Restore tab**: Click an item to restore a previously closed tab from the history
- **Delete from history**: Click the trash icon next to an entry to remove that tab permanently
- **Clear history**: Remove all stored closed tabs

### Importing and exporting tabs

Click the **Editor options** button (three dots) in the tab bar to import or export tabs:

- **Export tabs**: Downloads all tabs as a JSON file
- **Import tabs**: Restores tabs from an exported file. A summary dialog lists the imported and skipped tabs.

:::info
Web Console maintains a separate query log for each tab. See [Query Log](/docs/getting-started/web-console/query-log) for details.
:::

## Editor settings

Click the **Editor options** button (three dots) in the tab bar and select **Editor settings**.

<Screenshot
  alt="Editor settings modal in the Web Console"
  src="images/docs/console/editor-settings.webp"
  height={382}
  width={500}
  margin={false}
/>

The following settings are available:

- **Run with selection**: Controls how run actions apply your text selection:
  - **Partial queries** (default): Selecting part of a query runs only the selected text.
  - **Complete queries**: Selecting part of a query runs the whole query containing the selection.
  - **Off**: Ignores the selection and runs the query at the cursor.
- **Capitalize keywords on format**: When enabled, formatting SQL (`Shift+Alt+F` or `Alt+F`) writes SQL keywords in uppercase. Disabled by default.
- **Maximum column width (px)**: The maximum automatic column width of the [Result Grid](/docs/getting-started/web-console/result-grid), in pixels. Accepts values between `60` and `4000`. Leave empty (`Auto`) to size columns based on their content.

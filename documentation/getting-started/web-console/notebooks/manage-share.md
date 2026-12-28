---
title: Managing and sharing notebooks
sidebar_label: Manage and share
description:
  Rename, duplicate, export, and restore QuestDB Web Console notebooks, and
  understand where they are stored and their limits.
---

import Screenshot from "@theme/Screenshot"

Notebooks live in your browser, and this page covers their lifecycle: naming,
duplicating, moving them between machines, restoring closed ones, and the
limits that apply.

## Renaming and duplicating

Rename a notebook from the pencil icon on its tab or beside its name in
the toolbar; names hold up to 100 characters. **Duplicate notebook** on the
toolbar creates "&lt;name&gt; (copy)" right after the original, including its
current results.

## Exporting and importing

**Export notebook** on the toolbar downloads the notebook as a JSON file named
`questdb-notebook-<timestamp>.json`. It contains the cells, layout, settings,
and variables, but not query results, so an imported notebook starts clean.

<Screenshot
  alt="The Export notebook button on the notebook toolbar"
  src="images/docs/console/notebook-export-button.webp"
  height={108}
  width={1400}
/>

To import, use the tab bar's **Editor options** (`⋮`) menu → **Import tabs**,
which accepts both notebook exports and full tab exports and shows a summary of
imported and skipped tabs. Cells that previously had results run automatically
when you open the imported notebook. **Export tabs** in the same menu exports
every tab, notebooks included.

<Screenshot
  alt="The tab bar menu with Import tabs and Export tabs"
  src="images/docs/console/notebook-import-tabs.webp"
  height={194}
  width={180}
/>

:::info
Shared notebooks with permissions are coming soon to QuestDB.
:::

## Closing and restoring

Closing a notebook tab archives it rather than deleting it outright. You can
browse, preview, reopen, or permanently delete closed tabs in two places:

- **Tab history** (clock icon at the right of the tab bar): click an entry to
  restore it, click the trash icon to delete a single entry permanently, or
  click **Clear history** to delete all archived tabs.
- **Tabs panel** (left sidebar): enable **Include closed tabs** in **Groups**
  mode or open the **Closed** section in **List** mode. Clicking a closed tab
  opens a preview (**Keep open** restores it); row actions let you **Reopen**
  or permanently **Delete tab**.

<Screenshot
  alt="The tab history dropdown listing archived notebooks"
  src="images/docs/console/notebook-history.webp"
  height={232}
  width={270}
/>

## Storage and limits

Notebooks are stored in the browser, per browser and per machine. Nothing is
kept on the QuestDB server, so a notebook does not follow you to another
computer unless you export it. Query results are snapshotted locally too, so
cells reload their last results when you return. Snapshots are kept for open notebooks and the ten most recently used inactive
notebooks, up to 2 MB per statement.

| Limit | Value |
| --- | --- |
| Cells per notebook | 200 |
| Tabs (all kinds) | 100 |
| Notebook and cell name length | 100 characters |
| Rows fetched per statement | 10,000 |
| Snapshot size per statement | 2 MB |

## Finding content in notebooks

The console's **Search in tabs** panel indexes cell SQL, markdown text, and
cell names across all open notebooks (and closed notebooks when **Include
closed tabs** is checked). Selecting a search result opens the notebook and
highlights the matching cell. You can also filter tabs by name in the **Tabs**
panel.

## Next steps

- [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards) covers turning a notebook into a shareable dashboard
- [Notebooks overview](/docs/getting-started/web-console/notebooks/overview) covers creating notebooks and the toolbar
- [QuestDB MCP server](/docs/getting-started/web-console/mcp-server) lets coding agents build and edit notebooks

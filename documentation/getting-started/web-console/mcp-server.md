---
title: QuestDB MCP Server
sidebar_label: MCP server
description:
  The official QuestDB MCP server connects AI coding agents like Claude Code,
  Codex, and Cursor to the QuestDB Web Console, where they explore schemas,
  run SQL, and build notebooks and live dashboards. Covers setup, pairing,
  permission levels, and the available tools.
---

import Screenshot from "@theme/Screenshot"

import LazyVideo from "@theme/LazyVideo"

import Tabs from "@theme/Tabs"

import TabItem from "@theme/TabItem"

The official <a href="https://github.com/questdb/mcp-server-questdb" target="_blank">QuestDB MCP server</a> (`@questdb/mcp-server-questdb`) connects coding agents to a running Web Console. The agent gets tools to explore your database schema, run SQL, and build [notebooks](/docs/getting-started/web-console/notebooks/overview) with charts and live dashboards. Every action executes in the browser through your already-authenticated console session: the server runs locally on your machine, listens on loopback only, and never handles credentials.

The setup wizard detects and configures Claude Code, Codex, Cursor, OpenCode, and Gemini CLI. Any other MCP client works with the manual configuration.

:::tip
No coding agent? The built-in [AI Assistant](/docs/getting-started/web-console/questdb-ai) has the same capabilities: it builds notebooks and dashboards from a prompt right inside the console, using your own API keys or a local model.
:::

## Do you need an MCP server to query QuestDB?

Not for plain data access. QuestDB speaks HTTP natively, so any coding agent
can [use the REST API out of the box](/docs/getting-started/ai-coding-agents/),
with no MCP server in between. What the MCP server adds is the Web Console:
the agent builds notebooks, charts, and live dashboards in the browser tab you
are looking at, through your existing session. A direct HTTP connection cannot
do that. This also gives you SSO support: on QuestDB Enterprise, the agent
works through your SSO-authenticated console session, with no credentials of
its own.

## Setup

One command configures the MCP server for every supported agent on your machine; the only prerequisite is Node.js, which provides `npx`. Each Web Console version expects a specific server version: click the **MCP status pill** at the bottom of the Web Console to see the setup command for your console, already pinned to the expected version.

<Tabs defaultValue="wizard" values={[
  { label: "Setup wizard (recommended)", value: "wizard" },
  { label: "Manual configuration", value: "manual" },
]}>

<TabItem value="wizard">

Copy the setup command from the MCP status pill and run it in your terminal:

```shell
npx @questdb/mcp-server-questdb@<expected-version> setup
```

The wizard detects your installed coding agents, lets you pick which ones to configure, and writes the server into each agent's MCP config, pinned to that version. To upgrade an existing installation when a newer console expects a new MCP server version, run:

```shell
npx @questdb/mcp-server-questdb@<expected-version> upgrade
```

</TabItem>

<TabItem value="manual">

Add the server to your MCP client's config file by hand, pinning the version shown in the MCP status pill. For Claude Code that file is `.mcp.json` in the project root; other clients name their own location:

```json
{
  "mcpServers": {
    "questdb": {
      "command": "npx",
      "args": ["-y", "@questdb/mcp-server-questdb@<expected-version>"]
    }
  }
}
```

</TabItem>

</Tabs>

The server reads these environment variables:

| Variable | Default | Description |
|---|---|---|
| `CONSOLE_ORIGIN` | optional | Optional Web Console URL to pair with. If omitted, you can tell the agent your Web Console URL any time you connect (for example `http://127.0.0.1:9000` or a remote instance URL). |
| `MCP_BRIDGE_PORT` | auto-allocated | Fixed WebSocket port for the server. |
| `LOG_PATH` | `/tmp/questdb-mcp-bridge/…` | Log file location. |
| `LOG_LEVEL` | `INFO` | `DEBUG` adds heartbeats and full tool payloads. |

### Codex in non-interactive mode

`codex exec` runs with nobody present to approve a tool call, so it refuses any MCP tool call that needs approval, with `MCP tool call requires approval, but approval policy is never`. Pre-approve the QuestDB server's tools in `~/.codex/config.toml`:

```toml
[mcp_servers.questdb]
command = "npx"
args = ["-y", "@questdb/mcp-server-questdb@<expected-version>"]
default_tools_approval_mode = "approve"
```

This does not widen what the agent can do in the database: the [permission level](#permission-levels) you grant when pairing still applies, and the Web Console enforces it.

## Pairing

Before any tool works, your browser has to pair with the MCP server. The agent drives the flow, and you do not need the Web Console open beforehand: if `CONSOLE_ORIGIN` is not set in your configuration, you can tell the agent your Web Console URL whenever connecting (or answer when it asks). The server then opens a pairing link in your default browser, and the Web Console shows a consent prompt where you review the connection, pick a permission level, and connect.

If the automatic open does not reach the right browser, the agent also shows the pairing credentials so you can pair yourself:

- Click the deep link it surfaces to open the pairing prompt in your browser.
- Or paste the WebSocket URL and token into the MCP status pill at the bottom of the console.

<Screenshot
  alt="The QuestDB MCP server pairing consent prompt in the Web Console"
  src="images/docs/console/mcp-pairing-consent.webp"
  height={556}
  width={516}
/>

Each server run generates a fresh pairing token, held only in memory. By
default, the server also auto-allocates a port; when `MCP_BRIDGE_PORT` is set,
it uses that fixed port instead. If the console and server versions do not
match, the consent prompt tells you which server version to run.

## Permission levels

You choose what the agent is allowed to see and do when you accept the pairing, and you can change it at any time from the MCP status pill in the footer.

| Level | What the agent gets |
|---|---|
| None | Notebook, query-validation, and documentation tools. Direct database schema tools and query-result rows are unavailable; existing notebook SQL and markdown remain visible to the agent. |
| Schema access | The table list, column definitions, and table statistics. |
| Read | Schema access, plus ad-hoc DQL queries that return result rows to the agent. |
| Write | Read, plus DDL and DML execution (`CREATE`, `INSERT`, `UPDATE`, `DROP`). |

<Screenshot
  alt="The four QuestDB MCP server permission levels in the pairing prompt"
  src="images/docs/console/mcp-permission-levels.webp"
  height={342}
  width={474}
/>

Permissions are enforced by the Web Console, not by the MCP server or the agent. The console classifies every SQL statement before execution and does not let DDL/DML run unless the Write permission is given.

At every level, the agent can still run cells inside a notebook. The results render in your console, while query-result rows and chart screenshots are only returned to the agent with **Read** (or **Write**) permission.

## What agents can do

Once paired, the agent has tools covering several areas:

- **Schema exploration**: list database objects, fetch DDL, and read runtime table statistics.
- **SQL execution**: run ad-hoc queries with results returned to the agent (100 rows by default, up to 10,000, capped at about 1 MB per response), and validate query syntax without executing.
- **Documentation lookup**: built-in reference for QuestDB functions, operators, and SQL keywords, so generated SQL uses correct QuestDB syntax without web searches.
- **Tab management**: archive, permanently delete, restore, activate, and rename notebook, editor, and metrics tabs.
- **Notebooks and dashboards**: create and duplicate notebooks; add, edit, move, and run SQL and markdown cells; draw built-in [charts](/docs/getting-started/web-console/notebooks/charts) (line, candlestick, heatmaps, stat tiles, gauges, order books, sankey, world maps, and more) as well as custom ECharts JSON charts; configure column formats, in-cell visuals, rule-based [table highlights](/docs/getting-started/web-console/notebooks/tables), guides, click-to-variable interactions, and linked time charts; switch between Edit and Preview modes; set cell dimensions and grid layouts; set per-cell or notebook-wide auto-refresh for both charts and tables; and inspect chart screenshots.
- **Two-way handoff**: hand analysis back and forth with the agent; it snapshots the workspace and fetches a digest of your recent edits, so you can both work on the same notebook without conflicts.

## Background edits

The agent builds and edits notebooks without taking over the console. New notebooks are created as background tabs, and when an agent changes a notebook you are not looking at, the console shows a "New changes from the agent" notification with a **View** action that jumps to the change, while the MCP status pill signals the pending changes.

<Screenshot
  alt="The 'New changes from the agent' notification in the Web Console"
  src="images/docs/console/background-edits.webp"
  height={129}
  width={373}
/>

## Example: An FX Markets Desk dashboard from one prompt

With the MCP server configured and QuestDB running, a single prompt is enough
for a full interactive trading dashboard:

```text
Build a live FX Markets Desk dashboard in my QuestDB Web Console using the `fx_trades` and `market_data` tables (and related materialized views), defaulting to `'EURUSD'` with a `@symbol` variable so I can switch pairs.

Include these panels:

1. **Prices:** Live stat tiles for the major FX pairs (`EURUSD`, `GBPUSD`, `USDJPY`, `USDCHF`) with sparklines and change percentages. Clicking a tile should update `@symbol`.
2. **Candles & Volume (`@symbol`):** Candlestick chart with volume bars on a right axis scaled so volume stays cleanly in the bottom ~15% of the chart, plus a reference guide for the session VWAP.
3. **Order book (`@symbol`):** Live L2 order book showing bid and ask depth from `market_data`.
4. **Liquidity heatmap (`@symbol`):** Heatmap of traded volume across time and price levels over the last hour.
5. **Volume profile (`@symbol`):** Horizontal volume distribution by price level, split by buy/sell side.
6. **Watchlist:** Live table of active FX pairs with formatted prices, in-cell volume bars, price sparklines, and live highlight rules for price moves. Clicking a row should also update `@symbol`.
7. **Pair correlation:** A custom ECharts chart showing short-term return correlations across the major FX pairs.

Arrange everything in a clean grid layout with editors hidden, link the time charts, set auto-refresh to every second, and switch to Preview mode.
```

The agent [pairs](#pairing) with the console, inspects the FX tables and
materialized views, validates each query, and builds the whole dashboard in a
[background tab](#background-edits). You approve the connection once, click the
notification when it is ready, and click any pair tile to switch the entire
dashboard live:

<LazyVideo
  autoPlay
  muted
  loop
  playsInline
  controls
  label="Coding agent building a live FX Markets Desk dashboard through MCP"
  poster="images/docs/console/mcp-fx-dashboard-poster.webp"
  src="images/docs/console/mcp-fx-dashboard.mp4"
  width="100%"
/>

## Next steps

- The MCP server is open source at <a href="https://github.com/questdb/mcp-server-questdb" target="_blank">github.com/questdb/mcp-server-questdb</a> and published on npm as <a href="https://www.npmjs.com/package/@questdb/mcp-server-questdb" target="_blank">@questdb/mcp-server-questdb</a>: issues and contributions welcome
- [AI coding agents](/docs/getting-started/ai-coding-agents/) covers agent skills and REST API access
- [Live dashboards](/docs/getting-started/web-console/notebooks/live-dashboards) shows how to build the same dashboards by hand
- [Web Console overview](/docs/getting-started/web-console/overview/) tours the console surfaces

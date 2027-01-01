---
title: Automatio
description:
  Ask questions about your QuestDB data in plain language and build web pages
  that show it live, with the Automatio AI agent and the QuestDB REST API.
---

[Automatio](https://automatio.ai) is an AI agent for automation, coding and
research that runs in the browser. It reaches QuestDB through the
[REST API](/docs/connect/compatibility/rest-api/), so there is no driver or
connector to install. With both together you can:

- Ask a question in plain language. The agent writes the SQL, runs it, and
  answers with the values it read.
- Have a web page built that reads QuestDB on its server side and shows live
  charts.

If your agent runs on your own machine next to the Web Console, the official
[QuestDB MCP server](/docs/getting-started/web-console/mcp-server/) is the
direct route. This page is for a hosted agent that reaches QuestDB over HTTPS.

## Prerequisites

- QuestDB with its HTTP port reachable over HTTPS, for example behind a reverse
  proxy that terminates TLS.
- HTTP basic authentication switched on. In QuestDB Open Source, set
  [`http.user` and `http.password`](/docs/configuration/http-server/#httpuser).
- An Automatio account. A free one is enough to follow this page.

:::tip Give the agent read access only

To keep the HTTP interface from changing data, set
[`http.security.readonly=true`](/docs/configuration/http-server/#httpsecurityreadonly)
and restart QuestDB. A statement such as `DROP TABLE` is then refused with
`Write permission denied`. The setting covers the whole HTTP interface, the Web
Console included.

:::

## Save the login as a key

HTTP basic authentication sends the user name and password as one Base64 value.
Create it on your machine:

```shell
printf '%s' 'your_user:your_password' | base64
```

In Automatio, open **Integrations**, then the **API Keys** tab, and select
**Add API Key**. Name the key `QUESTDB_BASIC` and paste the value. From now on
you refer to the key by its name, and the value does not appear in the chat.

## Ask a question

Start a chat and tell the agent where QuestDB is, which key to use, and what you
want to know:

```text
My QuestDB server is at https://questdb.example.com. Its REST API is
GET /api/v1/sql/execute with the SQL in the query parameter "query", and it
needs the header Authorization: Basic with my saved key QUESTDB_BASIC.

The table pump_readings has the columns ts, pump, temperature and pressure.
Which pump got hottest between 25 and 31 December 2026, and in which hour?
```

Naming the table and its columns saves the agent a look at the schema. The
requests it makes are listed in the chat above the answer, so you can see what
was run.

## Build a live page

In the same chat, describe the page:

```text
Build a small web page that shows this data live, as one Next.js project: a line
chart of the average temperature per hour for each pump, the highest value of
each pump, and a refresh button. Read QuestDB on the server side only, with the
saved key QUESTDB_BASIC from the environment, and SAMPLE BY 1h for the hourly
averages.
```

The project opens beside the chat. It gets a saved key only after you allow it:

1. Open **Project**, then **Environment variables**.
2. Tick `QUESTDB_BASIC` and select **Save**.
3. Go back to **Preview** and select **Restart now**.

The page then reads QuestDB each time it is loaded or refreshed. The query
behind the chart is ordinary QuestDB SQL:

```questdb-sql title="Average temperature per pump and hour"
SELECT ts, pump, avg(temperature)
FROM pump_readings
WHERE ts IN '2026-12'
SAMPLE BY 1h;
```

The project stays private until you publish it. Publishing makes the page
public, so add a sign-in first if the data is not meant for everyone.

## Troubleshooting

- **`401 Unauthorized`**: the saved value is not the Base64 form of
  `user:password`, or it was made with a trailing line break. Use `printf` as
  shown above, not `echo`.
- **The page shows no data and cannot log in**: the key is not ticked under
  **Environment variables**, or the preview was not restarted afterwards.

## See also

- [REST API reference](/docs/connect/compatibility/rest-api/)
- [SAMPLE BY](/docs/query/sql/sample-by/)
- [Automatio documentation](https://automatio.ai/docs)

---
slug: /connect/wire-protocols/qwp-egress-websocket
title: QWP egress (WebSocket)
description:
  Wire-protocol specification for QuestDB's WebSocket-based streaming
  query-result protocol.
---

import QwpMessageHeader from "../../partials/_qwp.message-header.partial.mdx"

:::info Audience

This is a **wire-protocol specification** for client implementers building a
new QuestDB query client from scratch. End users should see the
[language client guides](/docs/query/overview) and the
[connect string reference](/docs/connect/clients/connect-string).

:::

QWP egress streams SQL query results to clients over
[WebSocket](https://datatracker.ietf.org/doc/html/rfc6455). It reuses the
columnar table blocks of [QWP ingress](/docs/connect/wire-protocols/qwp-ingress-websocket/)
and adds query requests, result batches, and byte-credit flow control. Egress
version 3 also has three [result-only column types](#version-3-result-types):
`INTERVAL`, `LONG128` and untyped `NULL`.

A Web Console using version 3 can display `SELECT today()` and `SELECT NULL`
without running them again over HTTP `/exec`, and `LONG128` columns, which
`/exec` cannot return at all. Two [query flags](#query_flags) let a result grid
highlight the designated timestamp and display BINARY values as `[]` without
downloading their contents.

## Why implement a QWP query client

If your language already has a QuestDB client, use it — the
[language client guides](/docs/query/overview) list what's available. The
rest of this section is for implementers writing a new one (e.g., to bring
QWP query support to PHP or runtimes that the existing clients don't cover).

Compared with the row-oriented HTTP `/api/v1/sql/execute` JSON endpoint, QWP
egress trades a denser binary encoding for higher throughput and lower CPU on
both ends:

- **Columnar result batches.** Each batch is a single QWP table block — the
  same shape QuestDB uses on disk. No per-row type tags, no JSON parsing.
- **Schema once per query.** The first batch of a query carries the column
  schema inline; continuation batches carry rows only. No repeated column
  metadata on the wire within a result stream.
- **Per-connection symbol dictionary.** Repeated queries on the same
  connection (BI dashboards refreshing identical SELECTs) reuse prior
  symbol IDs without retransmitting strings.
- **Byte-credit flow control.** The client tells the server how many bytes
  it's ready to receive; the server pauses production when the window is
  exhausted. Bounded memory for arbitrarily large result sets.
- **zstd compression (optional).** Negotiated at the upgrade,
  applied per-batch when it shrinks the payload.
- **Bind parameters.** Typed binds prevent SQL injection and let the
  server reuse plans without re-parsing.
- **Multi-host failover (Enterprise).** Connect strings can list multiple
  endpoints with role/zone preferences; clients reconnect and replay
  on transport failure.

A minimum-viable client that supports SELECTs with the common column types
(BOOLEAN, LONG, DOUBLE, TIMESTAMP, VARCHAR, SYMBOL) plus simple binds is
on the order of ~600 lines in a typed language, plus a WebSocket library
and (optionally) a zstd dependency.

The authoritative reference implementation is
[`java-questdb-client`](https://github.com/questdb/java-questdb-client). It's
worth keeping open in a tab as you read this page.

## Overview

Key properties:

- **Columnar result batches.** Each batch is a single QWP table block of
  per-column data with null bitmaps. The first batch of a query also carries
  the inline schema section; continuation batches carry rows only.
- **Per-query schema scope.** The schema is transmitted once per query, in the
  first batch. There is no connection-scoped schema registry and no
  schema-by-id reference.
- **Per-connection symbol dictionary.** The server accumulates symbol entries
  across all queries on the connection. Repeated queries reuse prior IDs
  without retransmitting the strings.
- **Byte-credit flow control.** The client grants the server permission to
  send up to N bytes of result data. The server pauses once the credit window
  is exhausted. A row floor guarantees forward progress.
- **One result set per request.** One `QUERY_REQUEST` produces zero or more
  `RESULT_BATCH` frames followed by exactly one terminator (`RESULT_END`,
  `EXEC_DONE`, or `QUERY_ERROR`).

## Transport and versioning

### Endpoint

Egress uses a dedicated endpoint, separate from ingress:

```text
GET /read/v1
```

This separation lets operators route, scale, and authorize ingest and query
workloads independently. Mixed-mode clients open one connection per direction.

### Version negotiation

Version and compression are negotiated at the HTTP upgrade:

**Client request headers:**

| Header                  | Required | Description                                                                 |
|-------------------------|----------|-----------------------------------------------------------------------------|
| `X-QWP-Max-Version`     | No       | Highest egress version the client can decode. |
| `X-QWP-Client-Id`       | No       | Free-form client identifier (e.g., `java-egress/1.0.0`).                   |
| `X-QWP-Accept-Encoding` | No       | Comma-separated list of acceptable result batch body encodings (see below). |
| `X-QWP-Max-Batch-Rows`  | No       | Client-preferred per-batch row cap; the server clamps to its own hard limit, so this only ever asks for *smaller* batches (lower latency to first row, more per-batch overhead). `0` or absent = server default. |

**Server response headers:**

| Header                   | Description                                                              |
|--------------------------|--------------------------------------------------------------------------|
| `X-QWP-Version`          | Egress version selected for this connection. |
| `X-QWP-Content-Encoding` | Server's selected encoding from the client's accept list. Absent = raw. |

A browser WebSocket cannot set `X-QWP-Max-Version`. Use
`/read/v1?qwp_max_version=3` instead. If both are present, the URL parameter
takes precedence. A missing, invalid, or nonpositive maximum defaults to 1.
Browsers cannot read the `X-QWP-Version` response header either. Read the
selected version from the QWP header of the first `SERVER_INFO` frame.

### Authentication

Authentication is handled at the HTTP level during the WebSocket upgrade,
identical to ingress. See the
[ingress authentication section](/docs/connect/wire-protocols/qwp-ingress-websocket/#authentication)
for supported methods.

### Batch body compression

`X-QWP-Accept-Encoding` is a comma-separated list of tokens. First match wins.

| Token    | Description                                                                     |
|----------|---------------------------------------------------------------------------------|
| `raw`    | No compression (also accepted as `identity`).                                   |
| `zstd`   | Whole-batch zstd compression. Optional `level=N` hint; server clamps to [1,9]. |

When `zstd` is negotiated, individual `RESULT_BATCH` frames set `FLAG_ZSTD`
on a per-batch basis. A batch whose compressed form is larger than raw ships
uncompressed. The region before the payload (msg_kind + request_id +
batch_seq) is never compressed so the client can dispatch frames without
decompressing first.

Absent `X-QWP-Accept-Encoding`, the server defaults to `raw`.

### Current version

A server with [egress version 3 support](https://github.com/questdb/questdb/pull/8693)
selects version 3 for a client maximum of 3 or higher, and version 1 for a
maximum of 1 or 2. A version 1 server still selects 1 when asked for 3.
On a version 1 connection, nulls in typed columns work, but a result with an
`INTERVAL`, `LONG128` or untyped `NULL` column fails with `QUERY_ERROR`.
Ingress stays at version 1.

Version 2 is retired. QuestDB 9.4.0 through 9.4.2 and QuestDB Enterprise 3.3.0
through 3.3.1 reply with version 2 for an earlier, incompatible result format
when a client sends `X-QWP-Max-Version: 3`. A client that supports only 1
and 3 must reject that response at upgrade, before waiting for `SERVER_INFO`.
Upgrade those servers to use the client.

## Client lifecycle

The end-to-end shape of a QWP query client session, before the encoding
details:

1. **Open WebSocket to `/read/v1`.** Standard `Upgrade: websocket` headers,
   plus:
   - `X-QWP-Max-Version: 3` if the client supports version 3 result types.
   - `X-QWP-Client-Id: <name>/<version>` — recommended.
   - `X-QWP-Accept-Encoding: zstd, raw` — optional; opt into compression.
   - `X-QWP-Max-Batch-Rows: <n>` — optional; request smaller batches than
     the server default (for lower latency to first row).
   - Authentication header (`Authorization: Basic …` or `Authorization: Bearer …`).
2. **Verify the upgrade.** On `101 Switching Protocols`:
   - Check that `X-QWP-Version` is a version the client supports. Every
     server frame, starting with `SERVER_INFO`, must carry that version in
     its QWP header. Reject a `RESULT_BATCH` with a different version.
   - `X-QWP-Content-Encoding` is the server's chosen compression (absent
     means `raw`).
3. **Read `SERVER_INFO`.** The first WebSocket binary frame carries the
   server's role, cluster/node identity, and zone (if advertised). Apply your
   `target=` / `zone=` filter before sending a `QUERY_REQUEST`; if the role
   doesn't match, close and try the next endpoint.
4. **Send `QUERY_REQUEST`.** Assign a fresh `request_id` (client-owned,
   unique within the connection), include SQL text, bind parameters, and
   `initial_credit` (`0` for unbounded streaming). The WebSocket binary
   frame body starts directly with `msg_kind = 0x10` — see
   [Message structure](#message-structure); client-to-server frames carry
   no 12-byte QWP header.
5. **Drain frames demuxed by `request_id`.** The server streams
   `RESULT_BATCH(seq=0)` carrying the inline schema, then
   `RESULT_BATCH(seq=1+)` carrying rows only, until a terminator:
   - `RESULT_END`: the result set or requested page has been delivered.
   - `EXEC_DONE` — non-SELECT statement, no rows; carries `rows_affected`.
   - `QUERY_ERROR` — failure at any point in the lifecycle; terminal.
   The server may interpose a `CACHE_RESET` between a terminator and the
   next query's first frame; clients must process it before assuming
   symbol-dict continuity.
6. **Flow control.** If you set a non-zero `initial_credit`, send
   `CREDIT(request_id, additional_bytes)` frames to keep the byte window
   open. The server pauses production when the budget reaches zero (with
   a one-batch row floor to guarantee progress).
7. **Cancel (optional).** Send `CANCEL(request_id)` to abort. Continue
   draining in-flight `RESULT_BATCH` frames until the terminator
   (`QUERY_ERROR(CANCELLED)` or, if it raced, `RESULT_END`).
8. **Close.** Send a WebSocket `Close` frame after the last expected
   terminator has been drained.

Reconnects reset connection-scoped state on both sides: the symbol dictionary
and `batch_seq` (which restarts at `0` for any replayed query on the new
connection).

## Message structure

Egress framing is **asymmetric**:

- **Server → client** frames carry the full 12-byte QWP header followed
  by the payload. The header is byte-identical to the
  [ingress header](/docs/connect/wire-protocols/qwp-ingress-websocket/#message-structure):

  <QwpMessageHeader />

- **Client → server** frames carry **only the payload**, starting directly
  with `msg_kind`. There is no 12-byte QWP header on outbound client frames.

```text
+------------------------------------------+
| WebSocket frame body, server -> client:  |
|   Header (12 bytes)                      |
|   Payload                                |
|     msg_kind: uint8                      |
|     (kind-specific body)                 |
+------------------------------------------+

+------------------------------------------+
| WebSocket frame body, client -> server:  |
|   Payload                                |
|     msg_kind: uint8                      |
|     (kind-specific body)                 |
+------------------------------------------+
```

:::warning Asymmetric framing — common stumbling block

If you copy the ingress framing (which is symmetric — header on both
directions) into an egress client, the server reads the QWP magic's first
byte (`0x51`, the ASCII `Q`) as an unknown `msg_kind` and closes the
WebSocket with code 1006. Client frames must start directly with
`msg_kind`.

The header is retained server-to-client because `RESULT_BATCH` uses the
header's `flags` byte (Gorilla, delta dict, zstd) and `payload_length`.
Client-to-server frames have no analogous needs: version is fixed from the
upgrade, `table_count` doesn't apply to control kinds, and the WebSocket
frame already carries the payload length.

:::

### Flags byte

For `RESULT_BATCH` frames, the flags byte uses the ingress bit definitions
plus one egress-specific bit:

| Bit    | Name                     | Description                                                           |
|--------|--------------------------|-----------------------------------------------------------------------|
| `0x04` | `FLAG_GORILLA`           | Gorilla delta-of-delta encoding on timestamp columns.                 |
| `0x08` | `FLAG_DELTA_SYMBOL_DICT` | Connection-scoped delta symbol dictionary section present.            |
| `0x10` | `FLAG_ZSTD`              | Payload after msg_kind/request_id/batch_seq is zstd-compressed.       |

`FLAG_GORILLA` and `FLAG_DELTA_SYMBOL_DICT` are always set on `RESULT_BATCH`
frames in the current implementation. When `FLAG_GORILLA` is set, every
TIMESTAMP, TIMESTAMP_NANOS, and DATE column carries a 1-byte encoding flag
before its value region: `0x00` = raw int64 values, `0x01` = Gorilla
bitstream. The server picks Gorilla when the column has at least three
non-null values and the delta-of-delta bitstream is smaller than
`nonNullCount * 8` bytes; unordered or jumpy columns fall back to raw.

:::warning DATE is timestamp-ish on egress only — opposite of ingress

The encoding flag (plus optional Gorilla) applies to `DATE` (`0x0B`)
**only on the egress wire**. On the **ingress** wire `DATE` is a plain
`int64` column written exactly like `LONG`: no encoding flag, never
Gorilla-encoded, even under `FLAG_GORILLA`. See the DATE asymmetry warning
in the [QWP ingress protocol](/docs/connect/wire-protocols/qwp-ingress-websocket/).

A codec that reuses its egress DATE path for ingress (or vice-versa)
shifts every DATE value by one byte (a clean ×256) and breaks Gorilla DATE
entirely.

:::

## Message kinds

| Code   | Name          | Direction | Description                             |
|--------|---------------|-----------|-----------------------------------------|
| `0x10` | QUERY_REQUEST | C -> S    | SQL query plus bind parameters          |
| `0x11` | RESULT_BATCH  | S -> C    | One table block of result rows          |
| `0x12` | RESULT_END    | S -> C    | Result set or page complete (success)   |
| `0x13` | QUERY_ERROR   | S -> C    | Mid-stream or parse-time error          |
| `0x14` | CANCEL        | C -> S    | Stop a running query                    |
| `0x15` | CREDIT        | C -> S    | Extend the byte-credit window           |
| `0x16` | EXEC_DONE     | S -> C    | Non-SELECT statement acknowledgement    |
| `0x17` | CACHE_RESET   | S -> C    | Clear connection-scoped caches          |
| `0x18` | SERVER_INFO   | S -> C    | Server role and identity (first frame)  |

Codes `0x00` and `0x01` are the ingress DATA_BATCH and RESPONSE kinds
(not used on the egress endpoint). Codes `0x19` through `0x1F` are reserved
for future egress kinds. `0x20+` is reserved for protocol extensions.

## QUERY_REQUEST (0x10)

Client to server. Initiates a new query cursor.

```text
+----------------------------------------------------------+
| msg_kind:        uint8       0x10                        |
| request_id:      int64       Client-assigned, unique     |
|                              within the connection       |
| sql_length:      varint      UTF-8 byte length           |
| sql_bytes:       bytes       SQL text                    |
| initial_credit:  varint      Bytes; 0 = unbounded        |
| bind_count:      varint      Number of bind parameters   |
| For each bind parameter (in declaration order):          |
|   type_code:     uint8       Column type code            |
|   bind_block:    column_data Ingress column encoding     |
|                              with row_count = 1          |
| (if server advertised CAP_QUERY_FLAGS and flags != 0):   |
|   query_flags:   varint      Optional flag bitmask       |
|   (flag-gated fields, in ascending order of flag bits):  |
|   (if query_flags & 0x02):                               |
|     timeout_ms:  varint      Per-query timeout (> 0 ms)  |
|   (if query_flags & 0x20):                               |
|     skip_rows:   varint      Rows to skip                |
|   (if query_flags & 0x40):                               |
|     max_rows:    varint      Maximum rows to stream      |
|   (if query_flags & 0x200):                              |
|     service_account: varint length, then UTF-8 bytes     |
+----------------------------------------------------------+
```

### request_id

64-bit client-assigned identifier. It is echoed back by every server-to-client
frame related to the query (`RESULT_BATCH`, `RESULT_END`, `QUERY_ERROR`). The
client may reuse a `request_id` only after observing the terminator for the
previous use.

### Bind parameters

A bind parameter is encoded exactly as a one-row column under the
[ingress column data encoding](/docs/connect/wire-protocols/qwp-ingress-websocket/#column-data-encoding).
Each block begins with a `type_code` (uint8), followed by the standard
`null_flag` byte and either zero or one value.

A NULL bind parameter is: `type_code` + `null_flag = 0x01` + bitmap byte
`0x01`, with no value bytes following.

DECIMAL binds carry the 1-byte scale prefix. ARRAY binds carry the per-row
dimension header. Symbol bind parameters are encoded as VARCHAR (no dictionary
for a single value).

:::note Server leniency

The current server decoder accepts a SYMBOL wire type code for a bind
parameter and treats it identically to VARCHAR. Compliant clients should still
send VARCHAR. A future revision may reject SYMBOL bind type codes.

:::

### query_flags

An optional varint trailer followed by any flag-gated payload fields. Append
`query_flags` **only** when the server advertised `CAP_QUERY_FLAGS` in
[`SERVER_INFO.capabilities`](#server_info-0x18); omit it otherwise. Sending the
trailer to a server without `CAP_QUERY_FLAGS` is a protocol error. When
`query_flags == 0`, omit the trailer so baseline frames stay byte-identical.

Each bit also requires its own capability alongside `CAP_QUERY_FLAGS`:

| Bit | Name | Required capability | Trailing field | Effect |
|-----|------|---------------------|----------------|--------|
| `0x01` | `QUERY_FLAG_RESET_DICT` | `CAP_QUERY_FLAGS` (`0x00000002`) | *(none)* | Reset the connection-scoped SYMBOL dictionary before running this query. |
| `0x02` | `QUERY_FLAG_TIMEOUT` | `CAP_QUERY_TIMEOUT` (`0x00000008`) | `timeout_ms:varint` | Override the server's `query.timeout` for this query with `timeout_ms` milliseconds. |
| `0x04` | `QUERY_FLAG_ERROR_POSITION` | `CAP_QUERY_DETAILS` | *(none)* | Request a separate SQL error position in [`QUERY_ERROR`](#query_error-0x13). |
| `0x08` | `QUERY_FLAG_STATS` | `CAP_QUERY_DETAILS` | *(none)* | Append [execution statistics](#execution-statistics-block) to `RESULT_END` or `EXEC_DONE`. |
| `0x10` | `QUERY_FLAG_COUNT_ROWS` | `CAP_QUERY_DETAILS` | *(none)* | Append the full SQL result count to [`RESULT_END`](#result_end-0x12). |
| `0x20` | `QUERY_FLAG_SKIP_ROWS` | `CAP_QUERY_DETAILS` | `skip_rows:varint` | Skip this many rows at the start of the SQL result. |
| `0x40` | `QUERY_FLAG_MAX_ROWS` | `CAP_QUERY_DETAILS` | `max_rows:varint` | Stream at most this many rows after skipping. |
| `0x80` | `QUERY_FLAG_DESIGNATED_TIMESTAMP` | `CAP_QUERY_DETAILS` (`0x00000010`), version 3 | *(none)* | Append the designated timestamp column index to [`RESULT_END`](#result_end-0x12). |
| `0x100` | `QUERY_FLAG_OMIT_BINARY_VALUES` | `CAP_QUERY_DETAILS` (`0x00000010`), version 3 | *(none)* | Send [empty values in place of BINARY payloads](#omitting-binary-values) in every batch. |
| `0x200` | `QUERY_FLAG_SERVICE_ACCOUNT` | `CAP_QUERY_FLAGS` (`0x00000002`), version 3 | `service_account` (varint length, then UTF-8 bytes) | Run the query as the [service account](#service-accounts) it names, and report the account the connection runs as afterward. |

Append only the fields selected by `query_flags`, in ascending flag-bit order:
`timeout_ms`, then `skip_rows`, then `max_rows`, then `service_account`.

`timeout_ms` is an unsigned LEB128 varint in milliseconds and must satisfy
`1 <= timeout_ms <= 2^63 - 1`. Sending `QUERY_FLAG_TIMEOUT` with a missing,
zero, or `>= 2^63` value returns `QUERY_ERROR(PARSE_ERROR)`. To use the
server's default `query.timeout`, omit `QUERY_FLAG_TIMEOUT` and `timeout_ms`.
See [Per-query timeout](#per-query-timeout).

QuestDB 10.3.0 and later advertise `CAP_QUERY_DETAILS` (`0x00000010`). Check
the capabilities of the connected endpoint before sending any query-detail
flags, including on a failover replay. If a row window was requested, do not
replay it as an unbounded query. See [Java query options](/docs/connect/clients/java/#query-options)
for the Java client's older-server behavior.

`skip_rows` and `max_rows` are unsigned LEB128 integers from `0` to `2^63 - 1`.
Omitting them skips zero rows and leaves the result unbounded. The window
applies **after** any SQL `LIMIT`. For a result set, `max_rows = 0` streams
only the schema. For a statement without a result set, such as
`INSERT INTO ... SELECT` or `DROP TABLE`, neither field limits or prevents its
effects.

The timestamp and BINARY flags came with version 3, after servers that
advertise `CAP_QUERY_DETAILS` had shipped. Check the version and capabilities
of each connection, including after failover. Without version 3 and
`CAP_QUERY_DETAILS`, omit both bits: a version 1 server such as QuestDB 10.3.0
ignores them, sends no timestamp index, and sends BINARY values in full.
Neither bit adds a request field after `query_flags`. Requesting both and no
other flags encodes `0x180` as the two varint bytes `80 03`.

`QUERY_FLAG_RESET_DICT` reaches the same state as a server-initiated
`CACHE_RESET` with `RESET_MASK_DICT`. It is the only client-side way to bound
[symbol dictionary](#symbol-dictionary) growth on a long-lived connection,
which matters for BI-style workloads that run many queries over one session.

Set `QUERY_FLAG_SERVICE_ACCOUNT` only on a connection that negotiated version
3 with a server that advertises `CAP_QUERY_FLAGS`: servers that speak only
version 1 don't know it. It adds the `service_account` field after
`query_flags`: the UTF-8 byte length of the name as a varint, then its bytes.
When `QUERY_FLAG_TIMEOUT` (`0x02`), `QUERY_FLAG_SKIP_ROWS` (`0x20`), or
`QUERY_FLAG_MAX_ROWS` (`0x40`) is set too, their varints come first.

### Service accounts

With `QUERY_FLAG_SERVICE_ACCOUNT`, each query names the service account it runs
as, the way HTTP `/exec` applies the `qdbServiceAccount` cookie to every
request. Service accounts are a QuestDB Enterprise feature: the open-source
server accepts the empty name and refuses any other.

- A name makes the server assume that account for the query, as
  `ASSUME SERVICE ACCOUNT` does, and check again that the user may assume it.
  If the user may not, because the grant was revoked or the account was
  dropped or disabled, the query fails with a `QUERY_ERROR`, and the
  connection runs as the user.
- An empty name runs the query as the account the connection opened as. That
  is the user, unless the `qdbServiceAccount` cookie of a browser's
  cookie-authenticated upgrade made the connection open as a service account,
  which the server then checks the same way. A WebSocket can't clear that
  cookie as an `/exec` response does, so on such a connection
  `EXIT SERVICE ACCOUNT` lasts until the next query that names no account.
- `RESULT_END`, `EXEC_DONE`, and `QUERY_ERROR` end with the account the
  connection runs as after the query, in the same encoding, empty for the
  user. `ASSUME SERVICE ACCOUNT` and `EXIT SERVICE ACCOUNT` change it, and so
  does a failed check. A `QUERY_ERROR` for a request the server rejected
  before reading its `query_flags` has no trailers.

A client that sends the reported account with its next query keeps it on every
connection it opens, across reconnects and failover, and a pool that sends the
empty name with the first query of each lease starts every borrower as the
account its connection opened as. Without the flag, `ASSUME SERVICE ACCOUNT`
lasts for the rest of the connection, and the server reports nothing.

### Concurrency

:::note Phase 1 limitation

The current implementation supports a single in-flight query per connection.
The server rejects a second `QUERY_REQUEST` before the active query terminates.
The wire protocol allows multiple in-flight queries (demultiplexed by
`request_id`); multi-query support is planned for a future release.

:::

## RESULT_BATCH (0x11)

Server to client. Carries one table block of result rows.

```text
+----------------------------------------------------------+
| msg_kind:        uint8       0x11                        |
| request_id:      int64       From the originating        |
|                              QUERY_REQUEST               |
| batch_seq:       varint      Monotonic per request,      |
|                              starting at 0               |
| (rest of payload: optional delta symbol dictionary,      |
|  then exactly one table block)                           |
+----------------------------------------------------------+
```

The header's `table_count` is `1`. The table block carries its data in column
order and has an empty table name (`name_length = 0`).

**Schema handling:**

- First batch (`batch_seq == 0`): the table block carries the full schema
  inline — `column_count` followed by the column definitions.
- Continuation batches (`batch_seq > 0`): the table block omits `column_count`
  and the column definitions; the client reuses the schema from batch 0.

If the result set or the requested page is empty, the server still sends one `RESULT_BATCH` with
`batch_seq == 0` and `row_count = 0` so the client receives the schema,
followed by `RESULT_END`.

### Version 3 result types

In addition to the [column types shared with ingress](/docs/connect/wire-protocols/qwp-ingress-websocket/#column-types),
a version 3 result schema can contain the following three codes. None is
valid in writes or bind parameters.

- `TYPE_INTERVAL` (`0x19`), for example `SELECT today()`: read the null flag
  and optional bitmap, then one unit byte for the column, even in an empty
  batch. `0` means raw integer bounds (`lo:hi`), `1` means microseconds since
  the Unix epoch (`TIMESTAMP`), and `2` means nanoseconds since the epoch
  (`TIMESTAMP_NS`). For each non-null row, read `lo` then `hi` as signed
  little-endian 64-bit integers. Both bounds are inclusive. Null rows have no
  bound bytes.
- `TYPE_NULL` (`0x1A`), for example `SELECT NULL` or `SELECT NaN`: every row
  is null. The type code appears in the schema, but the column consumes no
  bytes in the data section, not even a null flag or bitmap. A typed null
  such as `CAST(NULL AS LONG)` still uses its declared column type. Decoders
  that build an all-null bitmap can share one across all `TYPE_NULL` columns
  in a batch.
- `TYPE_LONG128` (`0x1C`), for example `SELECT to_long128(1, 2)`: a 128-bit
  value in the layout of `TYPE_UUID`. Read the null flag and optional bitmap,
  then, for each non-null row, the low half and then the high half as signed
  little-endian 64-bit integers: the first and the second argument of
  `to_long128(lo, hi)`. A value whose two halves are both `Long.MIN_VALUE` is
  null; one such half alone leaves a value. QuestDB has no text form for the
  type. The Web Console shows it in hex, as it shows `LONG256`: `0x`, then the
  high half without leading zero bytes, then the low half as 16 digits, such
  as `0x020000000000000001` for `to_long128(1, 2)`.

For example, the column data after the schema for `SELECT 1:3, NULL` is:

```text
00                       # INTERVAL: no null bitmap
00                       # raw integer bounds
01 00 00 00 00 00 00 00  # lo = 1
03 00 00 00 00 00 00 00  # hi = 3
                         # NULL column: no bytes
```

The column data after the schema for `SELECT to_long128(1, 2)` is:

```text
00                       # LONG128: no null bitmap
01 00 00 00 00 00 00 00  # low half = 1
02 00 00 00 00 00 00 00  # high half = 2
```

### Omitting BINARY values

With `QUERY_FLAG_OMIT_BINARY_VALUES`, each BINARY column keeps its type, null
flag, optional bitmap, and `non_null_count + 1` little-endian uint32 offsets.
All offsets are zero. The server neither copies nor sends the value bytes, so
a non-null value decodes as zero bytes and a null stays null. Other columns
are unchanged. This flag adds no field to the batch and no trailer to
`RESULT_END`.

## RESULT_END (0x12)

Server to client. Signals successful end of stream.

```text
+----------------------------------------------------------+
| msg_kind:    uint8        0x12                           |
| request_id:  int64                                       |
| final_seq:   varint       Sequence of last RESULT_BATCH  |
|                           (or 0 if none)                 |
| total_rows:  varint       Rows streamed for this request |
| (if query_flags & 0x10):                                 |
|   row_count: varint       Full SQL result count          |
| (if query_flags & 0x08):                                 |
|   stats:     stats_block  Execution statistics           |
| (if query_flags & 0x80):                                 |
|   designated_timestamp: int32  Timestamp column index    |
| (if query_flags & 0x200):                                |
|   service_account: varint length, then UTF-8 bytes       |
+----------------------------------------------------------+
```

Read the optional fields according to the request flags actually sent, not
just the capabilities advertised by the server. Without any of these flags, the
frame ends at `total_rows`. With `QUERY_FLAG_COUNT_ROWS`, `row_count` includes
rows skipped or omitted from the page, but still respects any SQL `LIMIT`.
Counting can require scanning the remaining rows without transmitting them.

When `QUERY_FLAG_DESIGNATED_TIMESTAMP` is set, read `designated_timestamp`
**after** any `row_count` and statistics block as a signed little-endian
int32. It is the zero-based index in the **first result batch's schema**, not
the source table, or `-1` if the result has no designated timestamp. This matches the `timestamp`
field of HTTP `/exec`, including for an empty result. A truncated index or a
value outside `-1` through `2047` is a decode error. Without the flag, the
field is absent. Neither `EXEC_DONE` nor `QUERY_ERROR` carries it.

When `QUERY_FLAG_SERVICE_ACCOUNT` is set, `service_account` is the last field,
see [Service accounts](#service-accounts).

The header's `table_count` is `0`. After `RESULT_END`, the server has no
further state for this `request_id` and the client may reuse it.

### Execution statistics block

`QUERY_FLAG_STATS` adds the same block to `RESULT_END` and
[`EXEC_DONE`](#exec_done-0x16). Decode the following fields in order:

| Field | Type | Meaning |
|-------|------|---------|
| `compile_ns` | varint | SQL compilation time; zero on a compiled-query cache hit. |
| `execute_ns` | varint | Total elapsed time on the server, including compilation, counting, and waiting for the client. |
| `count_ns` | varint | Time spent counting rows beyond the window. |
| `client_wait_ns` | varint | Time waiting for the client to read results or grant credit. |
| `stats_flags` | uint8 | Bit `0x01` means the query used a JIT-compiled filter. Ignore reserved bits. |

The four durations are unsigned LEB128 integers in nanoseconds. No statistics
block is sent on error.

## QUERY_ERROR (0x13)

Server to client. Signals failure at any point in the lifecycle: before any
`RESULT_BATCH` (parse or security failure) or mid-stream (storage failure,
cancellation, server shutdown).

```text
+----------------------------------------------------------+
| msg_kind:    uint8        0x13                           |
| request_id:  int64                                       |
| status:      uint8        See Status codes below         |
| msg_length:  uint16       UTF-8 byte length              |
| msg_bytes:   bytes        Human-readable error message   |
| (if QUERY_FLAG_ERROR_POSITION was read for the request): |
|   position:  int32        SQL offset in UTF-16 units     |
| (if QUERY_FLAG_SERVICE_ACCOUNT was read):                |
|   service_account: varint length, then UTF-8 bytes       |
+----------------------------------------------------------+
```

`msg_length` counts only the UTF-8 message bytes. With
`QUERY_FLAG_ERROR_POSITION`, the server omits the `[position]` message prefix
and appends a signed, little-endian 32-bit integer (not a varint). The offset
is zero-based in UTF-16 code units, not UTF-8 bytes. `-1` means there is no
SQL position, for example for a client `CANCEL`. The SQL engine can report `0`
when it has no more specific location, including for a timeout or `CANCEL QUERY`.

Without either flag, the frame ends at `msg_bytes`. Accept that baseline frame
even if a position was requested: the server may reject a request before
reading its flags, for example when another query is already in flight.

The header's `table_count` is `0`. `QUERY_ERROR` is terminal: the client must
not expect any further frames for this `request_id`. A `QUERY_ERROR` for a
request the server rejected before reading its `query_flags` has no trailers,
whatever the request asked for.

## CANCEL (0x14)

Client to server. Requests termination of a running query.

```text
+---------------------------+
| msg_kind:    uint8   0x14 |
| request_id:  int64        |
+---------------------------+
```

The server acknowledges by emitting either `RESULT_END` (if the cursor
finished first) or `QUERY_ERROR` with status `CANCELLED`. The client must
continue to drain any in-flight `RESULT_BATCH` frames the server sent before
processing the cancel; the terminator is the synchronization point.

If `request_id` does not refer to an active query, the server silently drops
the cancel.

## CREDIT (0x15)

Client to server. Extends the byte-credit window for a specific query.

```text
+----------------------------------------------+
| msg_kind:        uint8     0x15              |
| request_id:      int64                       |
| additional_bytes: varint   Bytes to add      |
+----------------------------------------------+
```

See [Flow control](#flow-control) for the credit model.

## EXEC_DONE (0x16)

Server to client. Terminates a non-SELECT `QUERY_REQUEST` (DDL, INSERT,
UPDATE, ALTER, DROP, TRUNCATE, CREATE TABLE, CREATE MATERIALIZED VIEW). No
`RESULT_BATCH` frames are sent for these statements.

```text
+----------------------------------------------------------+
| msg_kind:      uint8    0x16                             |
| request_id:    int64                                     |
| op_type:       uint8    Statement type discriminator     |
| rows_affected: varint   Row count for INSERT/UPDATE;     |
|                         0 for DDL                        |
| (if query_flags & 0x08):                                 |
|   stats:       stats_block  Execution statistics         |
| (if query_flags & 0x200):                                |
|   service_account: varint length, then UTF-8 bytes       |
+----------------------------------------------------------+
```

The [execution statistics block](#execution-statistics-block) follows
`rows_affected` only when requested. `EXEC_DONE` never carries a `row_count`,
even if `QUERY_FLAG_COUNT_ROWS` was set.

The header's `table_count` is `0`. `EXEC_DONE` is terminal: the client must
not expect any further frames for this `request_id`. If the statement fails,
the server sends `QUERY_ERROR` instead.

## CACHE_RESET (0x17)

Server to client. Instructs the client to clear the connection-scoped symbol
delta dictionary. Emitted at a query boundary (between the previous query's
terminator and the next query's first `RESULT_BATCH` or `EXEC_DONE`); never
mid-stream.

```text
+----------------------------------------------+
| msg_kind:    uint8    0x17                   |
| reset_mask:  uint8    Bit 0 = symbol dict    |
|                       Bits 1-7 reserved (0)  |
+----------------------------------------------+
```

The header's `table_count` is `0`. No `request_id`: the frame targets
connection state, not a specific query.

**Semantics by bit:**

- **Bit 0 (RESET_MASK_DICT)**: clear the connection-scoped symbol dictionary.
  After the reset, the dictionary is empty. The next `RESULT_BATCH` with
  `FLAG_DELTA_SYMBOL_DICT` must start its delta section at `deltaStart = 0`.
Clients must ignore unknown reserved bits.

**Default soft caps:**

| Cap                              | Default   | Triggers          |
|----------------------------------|-----------|--------------------|
| Symbol dict entries              | 100,000   | `RESET_MASK_DICT`  |
| Symbol dict UTF-8 heap bytes     | 8 MiB     | `RESET_MASK_DICT`  |

Actual cap values are implementation-defined. Clients must accept any cap
policy and must be prepared to receive `CACHE_RESET` after any query
terminator.

**Why never mid-stream:** resetting the dictionary while a `RESULT_BATCH` is in
flight would invalidate IDs already referenced in that batch's payload. The
server postpones the reset until a natural query boundary. Under a saturating
workload, the server may temporarily exceed its soft caps for the duration of a
single query; the caps are self-healing and bounded by any one query's distinct
symbol footprint.

**Wire-level example:**

```text
client -> QUERY_REQUEST(request_id=42, ...)
server -> CACHE_RESET(reset_mask=0x01)       # dict bit only
server -> RESULT_BATCH(request_id=42, batch_seq=0, deltaStart=0, ...)
server -> RESULT_BATCH(request_id=42, batch_seq=1, ...)
server -> RESULT_END(request_id=42, ...)
```

## SERVER_INFO (0x18)

Server to client. Unsolicited frame delivered as the first WebSocket frame
after the HTTP upgrade on the read endpoint. Every egress client reads it
before sending the first `QUERY_REQUEST`.

```text
+----------------------------------------------------------+
| msg_kind:        uint8    0x18                           |
| role:            uint8    See role table                 |
| epoch:           uint64   Monotonic role epoch           |
| capabilities:    uint32   Bitfield                       |
| server_wall_ns:  int64    Server wall-clock (ns since    |
|                           Unix epoch)                    |
| cluster_id_len:  uint16   UTF-8 byte length              |
| cluster_id:      bytes    Cluster identifier             |
| node_id_len:     uint16   UTF-8 byte length              |
| node_id:         bytes    Node identifier                |
| (if capabilities & 0x01):                                |
|   zone_id_len:   uint16   UTF-8 byte length              |
|   zone_id:       bytes    Geographic/logical zone        |
+----------------------------------------------------------+
```

**Role values:**

| Value  | Role             | Description                                              |
|--------|------------------|----------------------------------------------------------|
| `0x00` | STANDALONE       | No replication configured. Behaves like a primary.       |
| `0x01` | PRIMARY          | Authoritative write node; reads see latest commits.      |
| `0x02` | REPLICA          | Read-only replica; reads may lag the primary.            |
| `0x03` | PRIMARY_CATCHUP  | Promotion in flight; behaves like a primary.             |

**Capabilities:**

| Bit          | Name              | Description                                       |
|--------------|-------------------|---------------------------------------------------|
| `0x00000001` | CAP_ZONE          | `zone_id` fields are appended after `node_id`.    |
| `0x00000002` | CAP_QUERY_FLAGS   | The server parses the optional [`query_flags`](#query_flags) varint trailer on `QUERY_REQUEST` and accepts `QUERY_FLAG_RESET_DICT`. |
| `0x00000008` | CAP_QUERY_TIMEOUT | The server honours [`QUERY_FLAG_TIMEOUT`](#query_flags) (`timeout_ms:varint`) on `QUERY_REQUEST` and reports expiry with `STATUS_QUERY_TIMEOUT` (`0x0E`). Adds no fields to `SERVER_INFO`. |
| `0x00000010` | CAP_QUERY_DETAILS | The server accepts [query flags](#query_flags) for paging, full counts, statistics, and error positions, and, on a version 3 connection, for designated timestamp reporting and BINARY value omission. Adds no fields to `SERVER_INFO`. |

Clients encountering unknown capability bits must ignore them. Trailing fields
gated by unset bits are absent from the frame.

**epoch:** monotonic across role transitions on the same node (e.g., replica
promoted to primary). Clients tracking a specific primary can use it to refuse
a stale reconnect that lands on a node which no longer holds the primary role
at the current cluster epoch. The field is 0 on releases where fencing has not
been wired up yet; clients may treat it as a hint.

**Delivery timing:** `SERVER_INFO` is included in the same TCP send buffer as
the 101 upgrade response, so on a healthy connection the frame is already in
the client's kernel recv buffer by the time the client parses the upgrade. The
server always emits it post-handshake on the read endpoint, so an egress client
can rely on reading exactly one `SERVER_INFO` before its first `QUERY_REQUEST`.

### Client routing

Egress clients can accept multiple endpoints plus role and zone preferences on
the connect string:

```text
wss::addr=db-a:9000,db-b:9000,db-c:9000;target=any;zone=eu-west-1a;failover=on;
```

| Key        | Values                    | Default | Description                                   |
|------------|---------------------------|---------|-----------------------------------------------|
| `target`   | `any`, `primary`, `replica` | `any`   | Role filter applied per endpoint after reading `SERVER_INFO`. |
| `zone`     | free-form string          |         | Compared case-insensitively against `zone_id` from `SERVER_INFO`. |
| `failover` | `on`, `off`               | `on`    | Master switch for per-query reconnect loop. `off` surfaces transport errors directly. |

When `target=primary`, zone preference is still recorded but every host's zone
tier is treated as equivalent (the primary must be followed across zones).

The `421 + X-QuestDB-Role` (and optional `X-QuestDB-Zone`) upgrade-reject
convention is shared with ingress: the server returns HTTP 421 when its role
cannot serve the connection (for example, a replica refusing a write), allowing
the client to try the next endpoint without completing the WebSocket handshake.
The `target` filter itself is applied by the client after it reads
`SERVER_INFO`.

## Null sentinel conventions

For typed result columns, the server recognizes QuestDB's null sentinels,
marks null rows in the bitmap, and writes only non-null values. An
[untyped `NULL` column](#version-3-result-types) needs no bitmap.

| Type                                         | Null sentinel       |
|----------------------------------------------|---------------------|
| INT, IPv4                                    | `Integer.MIN_VALUE` (INT); `0` (IPv4) |
| LONG, DATE, TIMESTAMP, TIMESTAMP_NANOS, DECIMAL64 | `Long.MIN_VALUE`    |
| FLOAT                                        | any `NaN` (incl. `0.0f / 0.0f`) |
| DOUBLE                                       | any `NaN` (incl. `0.0 / 0.0`) |
| GEOHASH (all widths)                         | All-ones (`-1`)     |
| INTERVAL (version 3)                         | `Long.MIN_VALUE` denotes a null bound; both bounds null denote a null interval. |
| UUID                                         | Both halves `Long.MIN_VALUE` |
| LONG128 (version 3)                          | Both halves `Long.MIN_VALUE` |
| LONG256                                      | All four longs `Long.MIN_VALUE` |
| BOOLEAN, BYTE, SHORT, CHAR                   | No null sentinel; these types cannot carry NULL in QuestDB |

Some in-engine bit patterns therefore cannot be expressed as non-null:

- **IPv4 `0.0.0.0`** is the IPv4 null sentinel; a non-null `0.0.0.0` cannot be
  round-tripped and decodes as NULL.
- **GEOHASH "all ones"** is the geohash null sentinel; a geohash whose bit
  pattern is all-ones cannot be round-tripped and decodes as NULL.
- **FLOAT / DOUBLE `NaN`** of any bit pattern (including non-canonical NaNs
  like `0.0 / 0.0`) decodes as NULL. There is no separate "QWP NaN".

### Array element nulls

Array columns (`DOUBLE_ARRAY`, `LONG_ARRAY`) have no per-element null bitmap.
Element-level NULL uses the element type's row-level sentinel:

- `DOUBLE_ARRAY` element: `NaN` (a non-null `NaN` is indistinguishable from NULL)
- `LONG_ARRAY` element: `Long.MIN_VALUE` (cannot be represented as non-null)

The row-level null bitmap bit signals "the array itself is NULL", which is
distinct from a non-null array that happens to have zero elements:

- A **NULL** array is carried only in the column's null bitmap; no inline
  array bytes are emitted for that row.
- A non-null **empty** array (cardinality 0) is emitted inline with
  `n_dims >= 1` and a `dim_length` of 0 in at least one dimension
  (`product(dims) == 0`, so no element bytes follow). Empty arrays of
  different shapes (e.g. `[0]`, `[2, 0]`) are distinct values, and an empty
  array is never equal to NULL.

Decoders must accept a 0-length dimension and surface such a row as non-null
with zero elements; only `n_dims == 0` or a negative dimension length is
malformed. See the array encoding in the
[QWP ingress spec](/docs/connect/wire-protocols/qwp-ingress-websocket/) for
the byte layout.

## Schema and symbol dictionary scope

### Schema scope (per query)

The schema is transmitted once per query, in the first `RESULT_BATCH`
(`batch_seq == 0`), inline — `column_count` followed by the column
definitions. Continuation batches (`batch_seq > 0`) omit it and carry rows
only; the client holds the schema from batch 0 for the lifetime of the query.

There is no connection-scoped schema registry and no schema-by-id reference.
Every query re-ships its schema in batch 0, even when an identical query ran
earlier on the same connection. The cost is a few dozen bytes of column
descriptors per result; the benefit is that each result is self-describing and
the server holds no cross-query schema state. A client keys its per-query
schema state by `request_id`, so interleaved queries each track their own
columns.

### Symbol dictionary

Egress uses a connection-scoped delta dictionary (the same
`FLAG_DELTA_SYMBOL_DICT` mechanic as ingress). The server maintains a global
mapping of symbol strings to sequential integer IDs starting at 0, shared
across every query on the connection. Each `RESULT_BATCH` carries a delta
section listing newly added symbols.

Per-connection scope benefits repeated queries (e.g. BI dashboards refreshing
the same SELECTs). The server enforces soft caps on entry count and heap bytes.
When either cap is crossed, the server emits `CACHE_RESET` with
`RESET_MASK_DICT` and both sides clear the dictionary; the next delta section
starts at `deltaStart = 0`.

On disconnect, both sides reset the dictionary.

A client can also opt into per-query scope rather than waiting for the caps.
Setting [`QUERY_FLAG_RESET_DICT`](#query_flags) on a `QUERY_REQUEST` clears the
dictionary before that query runs, reaching the same state as a server-initiated
`CACHE_RESET` with `RESET_MASK_DICT`. This requires the server to have
advertised `CAP_QUERY_FLAGS`.

## Cursor lifecycle

```text
                     QUERY_REQUEST
 client  ---------------------------------> server
                                              |
                                        (parse, plan,
                                         open cursor)
                                              |
 client  <---------- RESULT_BATCH(seq=0) -----  schema inline
 client  <---------- RESULT_BATCH(seq=1) -----  rows only
 client  <---------- RESULT_BATCH(seq=N) -----
                                              |
 client  <----------- RESULT_END --------------
```

**Error path:**

```text
 client  <---------- RESULT_BATCH(seq=K) -----
 client  <----------- QUERY_ERROR ------------- (terminal)
```

**Cancel path:**

```text
 client  ----------- CANCEL ------------------>
 client  <--- (any in-flight RESULT_BATCH) ----
 client  <----------- QUERY_ERROR ------------- status = CANCELLED
                                          (or RESULT_END if it raced)
```

**Non-SELECT path:**

```text
                     QUERY_REQUEST (DDL/INSERT/UPDATE)
 client  ---------------------------------> server
 client  <----------- EXEC_DONE ---------------
```

**Cache reset at query boundary:**

```text
 client  <----------- RESULT_END -------------- (query N)
 client  <----------- CACHE_RESET ------------- (optional)
                     QUERY_REQUEST
 client  ---------------------------------> server  (query N+1)
 client  <---------- RESULT_BATCH(seq=0) -----  deltaStart=0 after reset
```

A connection-level error (malformed header, authentication failure) closes the
WebSocket. The server's last frame before close should be a `QUERY_ERROR` with
`request_id = -1` if the failure is not attributable to a specific request.

## Failover and high availability

Egress clients can drive a per-query reconnect loop across multiple endpoints.
When a transport error occurs mid-stream, the client reconnects to the next
healthy endpoint, reads `SERVER_INFO` to verify the role filter, and replays
the query. `batch_seq` restarts at 0 on the new connection.

The connect-string keys that control egress failover
(`failover_max_attempts`, `failover_backoff_initial_ms`,
`failover_backoff_max_ms`, `failover_max_duration_ms`) are documented in the
[reconnect and failover](/docs/connect/clients/connect-string#reconnect-keys)
section of the connect string reference. The shared failover primitives
(host-health model, backoff, role filter, error classification) are covered in
[multi-host failover](/docs/connect/clients/connect-string#failover-keys).

Key behaviors:

- An authentication error at any host fails the query; the reconnect loop does
  not continue past it. A client with a token provider (Java 1.3.11, C, C++,
  and Rust 7.3.0, and Python 6.1.0 or later) first retries the same host once
  after an eligible `401`, if the provider supplies a different token, and its
  next query connects again. A browser query session that authenticates with
  the browser client's `auth` option cannot see the status of a failed
  upgrade, so a rejected credential looks like an unreachable host: it does
  not end the endpoint walk, and a session that has connected before keeps
  failing over until its failover limits run out. See
  [Authentication failures and token providers](/docs/connect/wire-protocols/qwp-client-behavior/#authentication-failures-and-token-providers).
- A `CANCEL` acknowledged with `QUERY_ERROR(CANCELLED)` routes through the
  normal error path, not the transport-error path, so it never triggers
  failover.
- `QUERY_ERROR(QUERY_TIMEOUT)` (`0x0E`) routes through the normal error path,
  not the transport-error path, so it never triggers failover. On failover after
  a transport error, the replayed `QUERY_REQUEST` carries the same `timeout_ms`
  (subject to the new endpoint's `CAP_QUERY_TIMEOUT`).
- An upgrade-time version mismatch is per-endpoint, not terminal. A host
  whose upgrade response selects an unsupported QWP version, including the
  retired version 2, is recorded as a transport error and the walk continues.

:::note Enterprise

Multi-host failover with automatic reconnect requires QuestDB Enterprise.

Try it with a [free 30-day trial](https://questdb.com/enterprise/trial/).
:::

## Flow control

:::note Byte credits

Egress uses byte-credit flow control to prevent the server from overwhelming
the client with result data. The client tells the server how many bytes it is
willing to receive, and the server pauses when the budget is exhausted.

:::

### Initial credit

The client sets `initial_credit` in `QUERY_REQUEST`. A value of `0` means
unbounded: the server streams without waiting for credit. A nonzero value is
the byte budget the server may emit before pausing.

### Granting more credit

The client sends `CREDIT` frames to extend the window. The server adds
`additional_bytes` to the remaining budget. There is no upper bound on a
single grant.

### Accounting

The server decrements the budget by the total wire length of each
`RESULT_BATCH` (header + payload). When the budget would go non-positive, the
server pauses production for that `request_id`.

### Row floor

To prevent deadlock on rows larger than the remaining window, the server may
send one additional `RESULT_BATCH` of at least one row even if doing so drives
the budget negative. The next batch will not be sent until credit returns to a
positive value.

This guarantees forward progress for any well-formed query regardless of
credit size. Clients should size buffers to absorb up to one extra batch.

### Independence per request

Each `request_id` has its own credit accounting. Granting credit on one
request does not unblock another.

## Per-query timeout

`QUERY_FLAG_TIMEOUT` (`0x02`) overrides the server's `query.timeout` for a
single `QUERY_REQUEST`, matching the HTTP `/exec` `Statement-Timeout` header.
The timeout is enforced on the server; the client sends `timeout_ms` and waits
for the server's terminal frame.

### Server enforcement

At the start of every `QUERY_REQUEST`, the server resets its circuit breaker to
`query.timeout` and applies `timeout_ms` if `QUERY_FLAG_TIMEOUT` is set. Values
larger than `query.timeout` are honoured; there is no server-side ceiling. The
next request without `QUERY_FLAG_TIMEOUT` reverts to `query.timeout`.

- When the circuit breaker trips on a query that carried `QUERY_FLAG_TIMEOUT`,
  the server sends `QUERY_ERROR(STATUS_QUERY_TIMEOUT)` (`0x0E`) and keeps the
  connection open. If the timeout happens mid-stream, the server rolls back any
  uncommitted delta symbols from the unsent batch, so the connection-scoped
  symbol dictionary stays in sync (clients must not clear it on
  `STATUS_QUERY_TIMEOUT`).
- When a query without `QUERY_FLAG_TIMEOUT` hits the default `query.timeout`,
  the server sends `STATUS_LIMIT_EXCEEDED` (`0x0B`) for compatibility with
  older clients.
- Writer-lock wait timeouts (`SqlTimeoutException`), memory limits, and OOM
  always report `STATUS_LIMIT_EXCEEDED` (`0x0B`), even with
  `QUERY_FLAG_TIMEOUT` set.
- Statements that do not check the circuit breaker (such as some DDL) run to
  completion and end normally with `RESULT_END` or `EXEC_DONE`.

### Client rules

- Never send `QUERY_FLAG_TIMEOUT` or `timeout_ms` unless
  `SERVER_INFO.capabilities` sets both `CAP_QUERY_FLAGS` (`0x00000002`) and
  `CAP_QUERY_TIMEOUT` (`0x00000008`).
- Keep no local deadline. Do not send `CANCEL` or drop the connection when
  `timeout_ms` elapses; deliver every `RESULT_BATCH` the server sends (even
  after `timeout_ms` or while the caller's handler is slow) and wait for
  `RESULT_END`, `EXEC_DONE`, or `QUERY_ERROR`. Caller wait bounds are handled
  separately via timed-wait APIs and explicit `CANCEL` (`0x14`) frames.
- Treat `STATUS_QUERY_TIMEOUT` (`0x0E`) as a query error so the connection
  stays open and reusable, and expose `0x0E` separately from `CANCELLED`
  (`0x0A`) and `LIMIT_EXCEEDED` (`0x0B`).
- Re-send the original `timeout_ms` verbatim on a failover replay (do not
  subtract elapsed time), after checking `CAP_QUERY_TIMEOUT` on the new
  endpoint.
- If a caller abandons an in-flight query (callback throws or thread is
  interrupted), send `CANCEL` (`0x14`) for its `request_id` and discard any
  remaining frames carrying that `request_id` so they do not answer the next
  query on the reused connection.

For `query_timeout_ms`, per-query override and rounding rules, and
unsupported-server handling, see
[Per-query timeout behaviour](/docs/connect/wire-protocols/qwp-client-behavior/#per-query-timeout).

## Status codes

`QUERY_ERROR` reuses the ingress status code namespace and adds egress-specific
codes:

| Code | Hex    | Name            | Description                                       |
|------|--------|-----------------|---------------------------------------------------|
| 3    | `0x03` | SCHEMA_MISMATCH | Bind parameter type incompatible with placeholder |
| 5    | `0x05` | PARSE_ERROR     | Malformed message or SQL syntax error             |
| 6    | `0x06` | INTERNAL_ERROR  | Server-side execution failure                     |
| 8    | `0x08` | SECURITY_ERROR  | Authorization failure                             |
| 10   | `0x0A` | CANCELLED       | Query cancelled by a client `CANCEL` or server-side `CANCEL QUERY` |
| 11   | `0x0B` | LIMIT_EXCEEDED  | Server-side limit hit (default `query.timeout` without `QUERY_FLAG_TIMEOUT`, writer lock timeout, memory cap, OOM, or protocol limit) |
| 14   | `0x0E` | QUERY_TIMEOUT   | Per-query timeout expired (reported only when `QUERY_FLAG_TIMEOUT` was sent; connection stays usable) |

OK (0x00) is not used in egress; success terminates with `RESULT_END` or
`EXEC_DONE`.

## Protocol limits

| Limit                            | Default value | Notes                                              |
|----------------------------------|---------------|----------------------------------------------------|
| Max in-flight queries            | 1             | Per connection. Wire protocol allows more; Phase 1 enforces 1. |
| Max SQL text length              | 1 MiB         | UTF-8 bytes.                                       |
| Max bind parameters              | 1,024         | Per QUERY_REQUEST.                                 |
| Max RESULT_BATCH wire size       | 16 MiB        | Same as ingress batch ceiling.                     |
| Symbol dict soft cap (entries)   | 100,000       | Per connection. Exceeding triggers CACHE_RESET.    |
| Symbol dict soft cap (heap)      | 8 MiB         | Per connection, UTF-8 bytes.                       |

Soft caps are implementation-defined and may be tuned by the server operator.

### Practical WebSocket frame cap

The 16 MiB `RESULT_BATCH` limit and 1 MiB SQL limit are **QWP protocol
ceilings**, not effective server-side caps. The HTTP receive buffer for the
`/read/v1` endpoint applies to **client → server** frames (`QUERY_REQUEST`,
`CANCEL`, `CREDIT`) and is checked before the QWP parser sees the payload:

| Server config key       | Default | Effect                                                                                     |
|-------------------------|---------|--------------------------------------------------------------------------------------------|
| `http.recv.buffer.size` | 2 MiB   | Maximum WebSocket frame the server will accept on `/read/v1`.                              |

A client-side frame larger than this is rejected with WebSocket close code
`1009 MESSAGE_TOO_BIG` and the connection is dropped — the client observes an
abrupt disconnect (`ECANCELED`, `EPIPE`, or similar) before any
`QUERY_ERROR` arrives.

**For client implementers:** a `QUERY_REQUEST` carries SQL text plus all bind
parameter values. Keep the total under `http.recv.buffer.size` minus
WebSocket frame overhead (≤ 14 bytes). With the default 2 MiB recv buffer,
~1.9 MiB of SQL + binds is a safe ceiling. Long SQL or large array binds are
the realistic triggers.

`RESULT_BATCH` frames (server → client) are bounded by the server's own
producer-side configuration; sizing the client's WebSocket library to handle
up to 16 MiB receive frames covers any well-configured server.

## Examples

### Simple unbounded query

Client sends `SELECT id, value FROM sensors LIMIT 2` with no bind parameters
and unbounded credit.

```text
QUERY_REQUEST  (client -> server; WebSocket binary frame body
                — no QWP header, see "Message structure" above):

  10                       # msg_kind = QUERY_REQUEST
  01 00 00 00 00 00 00 00  # request_id = 1
  24                       # sql_length = 36
  53 45 4C 45 43 54 20 69  # "SELECT i"
  64 2C 20 76 61 6C 75 65  # "d, value"
  20 46 52 4F 4D 20 73 65  # " FROM se"
  6E 73 6F 72 73 20 4C 49  # "nsors LI"
  4D 49 54 20 32           # "MIT 2"
  00                       # initial_credit = 0 (unbounded)
  00                       # bind_count = 0
```

Server responds with one result batch and end-of-stream:

```text
RESULT_BATCH (seq=0):
  Header:
    51 57 50 31              # Magic: "QWP1"
    01                       # Version: 1
    00                       # Flags
    01 00                    # table_count = 1
    XX XX XX XX              # payload_length

  Payload:
    11                       # msg_kind = RESULT_BATCH
    01 00 00 00 00 00 00 00  # request_id = 1
    00                       # batch_seq = 0

    Table block:
      00                     # name_length = 0 (anonymous)
      02                     # row_count = 2
      02                     # column_count = 2

      Schema (batch 0, inline):
        02 69 64  05         # "id" : LONG
        05 76 61 6C 75 65  07  # "value" : DOUBLE

      Column 0 (LONG):
        00                   # null_flag = 0
        01 00 00 00 00 00 00 00  # 1
        02 00 00 00 00 00 00 00  # 2

      Column 1 (DOUBLE):
        00                   # null_flag = 0
        CD CC CC CC CC CC F4 3F  # 1.3
        9A 99 99 99 99 99 01 40  # 2.2

RESULT_END:
  Header:
    51 57 50 31  01  00  00 00  XX XX XX XX

  Payload:
    12                       # msg_kind = RESULT_END
    01 00 00 00 00 00 00 00  # request_id = 1
    00                       # final_seq = 0
    02                       # total_rows = 2
```

### Bind parameter

A LONG bind parameter with value `42`:

```text
05                       # type_code = LONG
00                       # null_flag = 0 (no nulls)
2A 00 00 00 00 00 00 00  # value = 42
```

A NULL LONG bind parameter:

```text
05                       # type_code = LONG
01                       # null_flag = nonzero (bitmap follows)
01                       # bitmap byte: bit 0 set = NULL
                         # (no value bytes)
```

### Credit-controlled streaming

Client opens a query with a 64 KiB initial credit:

```text
QUERY_REQUEST: initial_credit = 65536, request_id = 7
```

Server emits `RESULT_BATCH` frames totaling 60 KiB, then pauses. Client
grants more credit:

```text
CREDIT:
  15                           # msg_kind = CREDIT
  07 00 00 00 00 00 00 00      # request_id = 7
  80 80 04                     # additional_bytes = 65536
```

Server resumes streaming.

### Page with a full result count

For `SELECT x FROM long_sequence(2) ORDER BY x`, request the second row and
the full count. With `CAP_QUERY_FLAGS` and `CAP_QUERY_DETAILS` advertised,
append these bytes immediately after `bind_count = 0` in `QUERY_REQUEST`:

```text
70    # query_flags = COUNT_ROWS | SKIP_ROWS | MAX_ROWS
01    # skip_rows = 1
01    # max_rows = 1
```

The single `RESULT_BATCH` contains `x = 2`. After `msg_kind` and `request_id`,
the `RESULT_END` payload is:

```text
00    # final_seq = 0
01    # total_rows = 1 (streamed)
02    # row_count = 2 (before applying the window)
```

### Query with per-query timeout

Assuming the server's `SERVER_INFO.capabilities` included both
`CAP_QUERY_FLAGS` (`0x00000002`) and `CAP_QUERY_TIMEOUT` (`0x00000008`), the
client sends `SELECT id, value FROM sensors LIMIT 2` with a 5,000 ms timeout:

```text
QUERY_REQUEST (client -> server; no QWP header):

  10                       # msg_kind = QUERY_REQUEST
  01 00 00 00 00 00 00 00  # request_id = 1
  25                       # sql_length = 37
  53 45 4C 45 43 54 20 69  # "SELECT i"
  64 2C 20 76 61 6C 75 65  # "d, value"
  20 46 52 4F 4D 20 73 65  # " FROM se"
  6E 73 6F 72 73 20 4C 49  # "nsors LI"
  4D 49 54 20 32           # "MIT 2"
  00                       # initial_credit = 0 (unbounded)
  00                       # bind_count = 0
  02                       # query_flags = QUERY_FLAG_TIMEOUT (0x02)
  88 27                    # timeout_ms = 5000 (unsigned LEB128 varint)
```

If the query exceeds 5,000 ms on the server's circuit breaker, the server ends
it with `QUERY_ERROR` carrying `STATUS_QUERY_TIMEOUT` (`0x0E`) and keeps the
connection open:

```text
QUERY_ERROR (server -> client):
  Header:
    51 57 50 31              # Magic: "QWP1"
    01                       # Version: 1
    00                       # Flags
    00 00                    # table_count = 0
    22 00 00 00              # payload_length = 34

  Payload:
    13                       # msg_kind = QUERY_ERROR
    01 00 00 00 00 00 00 00  # request_id = 1
    0E                       # status = QUERY_TIMEOUT (0x0E)
    16 00                    # msg_length = 22
    74 69 6D 65 6F 75 74 2C  # "timeout,"
    20 71 75 65 72 79 20 61  # " query a"
    62 6F 72 74 65 64        # "borted"
```

## Reference implementation

The [Java client 1.3.13](https://github.com/questdb/java-questdb-client/tree/1.3.13)
implements paging, query details, and per-query timeouts. The server's
[egress message definitions](https://github.com/questdb/questdb/blob/10.3.0/core/src/main/java/io/questdb/cutlass/qwp/codec/QwpEgressMsgKind.java)
list the capability and flag values for QuestDB 10.3.0.

Version 3, its result types, and the designated timestamp, BINARY, and
service account flags are implemented by `java-questdb-client` at commit
[`e7ec940`](https://github.com/questdb/java-questdb-client/commit/e7ec94065d96ece6d881cf66c6da5547485588c0)
and by the server in [QuestDB #8693](https://github.com/questdb/questdb/pull/8693).

## Version history

| Version    | Description                                                |
|------------|------------------------------------------------------------|
| 1 (`0x01`) | Baseline result types. |
| 2 (`0x02`) | Retired. Earlier incompatible format; a version 3 server never selects it. |
| 3 (`0x03`) | Adds `TYPE_INTERVAL`, `TYPE_NULL` and `TYPE_LONG128` result columns. |

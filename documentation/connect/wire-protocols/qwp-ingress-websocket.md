---
slug: /connect/wire-protocols/qwp-ingress-websocket
title: QWP ingress (WebSocket)
description:
  Wire-protocol specification for QuestDB's WebSocket-based columnar binary
  ingest protocol.
---

import QwpMessageHeader from "../../partials/_qwp.message-header.partial.mdx"

:::info Audience

This is a **wire-protocol specification** for client implementers building a
new QuestDB ingest client from scratch. End users should see the
[language client guides](/docs/connect/overview) and the
[connect string reference](/docs/connect/clients/connect-string).

:::

QuestDB Wire Protocol (QWP) is QuestDB's columnar binary protocol for
high-throughput data ingestion over WebSocket. Each message carries one or more
table blocks, where every column's values are stored contiguously. Batched
messages, columnar layout, and Gorilla-compressed timestamps reduce wire
overhead for sustained streaming workloads.

This page covers WebSocket ingress only. For streaming query results back to
clients, see [QWP egress (WebSocket)](/docs/connect/wire-protocols/qwp-egress-websocket/).

## Why implement a QWP client

If your language already has a QuestDB client, use it — the
[language client guides](/docs/connect/overview) list what's available. The
rest of this section is for implementers writing a new one (e.g., to bring
QWP to PHP or an embedded runtime that the existing clients don't cover).

Compared with the line-oriented ILP protocols (`http`, `https`, `tcp`),
QWP trades a denser binary encoding for higher throughput and lower CPU on
both ends:

- **Schema per block, not per row.** A table block names its columns once in
  its header, then packs every row column-by-column — no per-row type tags or
  per-value field names.
- **Columnar wire format.** Each column's values are contiguous in the
  message, so the server commits them column-at-a-time without row-by-row
  parsing. This is the same shape QuestDB uses on disk.
- **Gorilla timestamps.** Steady-cadence timestamps collapse from 8 bytes to
  as little as 1 bit each via delta-of-delta encoding.
- **Global symbol delta dictionary.** Low-cardinality string columns send
  each distinct value once per connection, then reference it by varint ID.
- **Multi-table batches.** A single WebSocket frame can carry rows for many
  tables in one trip across the wire.
- **Server-acknowledged commits.** Every batch gets an OK frame carrying the
  per-table sequencer transaction it landed in. An optional
  `X-QWP-Request-Durable-Ack` opt-in on the upgrade adds acknowledgements
  once the commits are on the server's disk, in the object store, or both,
  so a store-and-forward client knows when it can discard its copy.

A minimum-viable client that supports BOOLEAN, LONG, DOUBLE, TIMESTAMP, and
VARCHAR — the five types that cover most real workloads — is on the order of
~500 lines in a typed language, plus a WebSocket library. Adding the
remaining ~20 types is mostly extending switch statements; the framing,
schema handling, and ack loop stay the same.

The authoritative reference implementation is
[`java-questdb-client`](https://github.com/questdb/java-questdb-client). It's
worth keeping open in a tab as you read this page.

## Overview

QWP encodes data in a column-major layout: all values for a single column are
packed together before the next column begins. This allows the server to
decompress and commit each column independently, avoiding row-by-row
deserialization.

Design goals:

- **Column-oriented**: values for each column are contiguous in the message.
- **Batch-oriented**: a single message can carry rows for multiple tables.
- **Timestamp compression**: designated timestamp columns can use
  Gorilla delta-of-delta encoding, reducing 8 bytes per timestamp to as
  little as 1 bit for steady-rate streams.

Every QWP message begins with a 4-byte magic:

| Magic  | Hex value      | Description           |
|--------|----------------|-----------------------|
| `QWP1` | `0x31505751`   | Standard data message |

## Transport and versioning

### WebSocket endpoints

The client initiates an HTTP GET request to either `/write/v4` or `/api/v4/write`
with standard [WebSocket](https://datatracker.ietf.org/doc/html/rfc6455) upgrade
headers. After the server responds with `101 Switching Protocols`, all
communication uses binary WebSocket frames.

### Version negotiation

During the HTTP upgrade, the client and server negotiate the protocol version
using custom headers.

**Client request headers:**

| Header              | Required | Description                                                                          |
|---------------------|----------|--------------------------------------------------------------------------------------|
| `X-QWP-Max-Version` | No       | Maximum QWP version the client supports (positive integer). Defaults to 1 if absent. |
| `X-QWP-Client-Id`   | No       | Free-form client identifier (e.g., `java/1.0.2`, `zig/0.1.0`).                      |
| `X-QWP-Request-Durable-Ack` | No | Durable-ack tiers to request: `local`, `replicated`, `local,replicated`, or `true` (the original value, same as `replicated`). See [Durable acknowledgement](#durable-acknowledgement). |
| `X-QWP-Owned-By` | No | Percent-encoded UTF-8 name of the user, group, or service account to receive grants on auto-created tables and columns. QuestDB Enterprise only. See [Auto-create grants](#owner-of-auto-created-tables). |

**Server response headers:**

| Header                 | Description                                                                                                                                                                                                                                                                |
|------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `X-QWP-Version`        | The QWP version selected for this connection.                                                                                                                                                                                                                              |
| `X-QWP-Max-Batch-Size` | Server's effective per-message payload cap in bytes, computed as `min(http.recv.buffer.size − 14, 16 MiB)` (the protocol ceiling clamped by the actual WebSocket recv buffer minus the worst-case frame header). Clients should size batches to stay under this value. Absent on servers older than the introduction of this header — clients fall back to their locally configured byte budget. |
| `X-QWP-Durable-Ack`    | The granted durable-ack tiers: `local`, `replicated`, or `local,replicated`, or `enabled` for a `true` request. Sent only when the client opted in via `X-QWP-Request-Durable-Ack` *and* the server can grant every requested tier. Absent in every other case. |
| `X-QWP-Owned-By`       | The grant recipient, in the canonical encoding described in [Auto-create grants](#owner-of-auto-created-tables). Sent only when the client supplied a name and the server accepted it. |

The server selects the version as `min(clientMax, serverMax)`. The selected
version is never higher than either side's maximum. The server may also
consider the `X-QWP-Client-Id` when selecting the version.

### Connection-level contract

All messages on a connection must carry the negotiated version in the version
byte (offset 4) of the message header. The server validates every incoming
message against the negotiated version and rejects mismatches with a parse
error.

### Current version

Ingress uses version 1. Ingress clients advertise `X-QWP-Max-Version: 1`.
The [version 3 result types](/docs/connect/wire-protocols/qwp-egress-websocket/#version-3-result-types)
apply only to egress, not to writes.

## Authentication

Authentication is handled at the HTTP level during the WebSocket upgrade
handshake, before any QWP binary frames are exchanged.

Supported methods:

- **HTTP basic auth** (OSS and Enterprise): see
  [HTTP basic authentication](/docs/connect/compatibility/rest-api/#http-basic-authentication).
- **Token-based auth** (Enterprise only): see
  [Authentication via token in QuestDB Enterprise](/docs/connect/compatibility/rest-api/#authentication-via-token-in-questdb-enterprise).
- **OIDC** (Enterprise only): see [OpenID Connect](/docs/security/oidc/).

A failed authentication results in a `401` or `403` HTTP response before the
WebSocket connection is established. No QWP-level auth handshake exists.

The credential is checked only on the upgrade request: QuestDB never
authenticates an established connection again, so a connection stays open
when its token expires. A client with an expiring token must present a valid
one on its next connect, such as a reconnect or a failover. The Java client
1.3.11 or later, the C, C++, and Rust clients 7.3.0 or later, and the Python
client 6.1.0 or later can request and renew tokens with a token provider for
this; see [Rotating bearer tokens](/docs/security/oidc/#rotating-bearer-tokens).

### Grants on auto-created tables and columns {#owner-of-auto-created-tables}

The `X-QWP-Owned-By` request header carries the
[`owned_by`](/docs/connect/clients/connect-string/#owned-by) connect-string
option (QuestDB Enterprise 4.2.2 or later). Like SQL
[`OWNED BY`](/docs/query/sql/create-table/#owned-by), it directs all
permissions on each auto-created table or column, with the `GRANT` option,
to the named user, group, or service account instead of the creator.
QuestDB stores no owner: the entity named in `owned_by` receives ordinary
grants, which can be revoked like any other.

- **Encoding.** The value is the name as UTF-8, percent-encoded as in
  [RFC 3986](https://datatracker.ietf.org/doc/html/rfc3986#section-2.1): the
  unreserved characters `A`–`Z`, `a`–`z`, `0`–`9`, `-`, `.`, `_`, and `~`
  stay as they are, and every other byte becomes `%XX`, with upper-case hex
  digits. `+` stands for itself, not for a space. The server reads the
  `qwp_owned_by` query parameter only when the request header is absent.
  URL-encode the name in the query parameter (for example, with `encodeURIComponent()`).
- **Confirmation.** The server checks the name before completing the upgrade,
  by the rules of `OWNED BY`. A local principal may name itself or one of its
  groups; an external user may name only one of its groups. The built-in
  admin may name any existing group, local user, or service account. The
  `101` response echoes the accepted name in `X-QWP-Owned-By`, in the header
  encoding above. If your client can read the upgrade response headers,
  check the echo whether you sent the name by header or by query parameter.
  If it is absent or names another recipient, fail the connection before
  sending data. Report an `owned_by` negotiation failure even if another host
  returned `421`: the host that returned `101` accepts writes, so the endpoint
  walk found a primary.
- **Browser clients.** Browser JavaScript cannot set the request header or
  read the `101` response headers. The server-info frame does not report the
  accepted owner either. Even if a browser sends `qwp_owned_by`, a successful
  upgrade does not confirm the owner: an older server can ignore the parameter
  and still accept the connection. If the grants must go to a specific
  recipient, use a client that can verify the response header.
- **Refusal.** A malformed value gets `400 Bad Request`. A server that
  recognizes the header returns `403 Forbidden` if the principal may not name
  the recipient or if the server cannot issue grants (open source or Enterprise
  with access control disabled). Like a failed authentication, the `403` ends
  the endpoint walk. Both responses carry the reason as a `text/plain` body.
- **Each auto-create.** The server checks the name again before creating
  each table or column. If the principal may no longer name the recipient, the
  batch fails with `SECURITY_ERROR` and that table or column is not created.
  The same applies when an [external user](/docs/security/oidc/#user-permissions)
  named no group: it cannot receive grants directly. If another connection
  creates the table or column first, this one writes to the existing schema
  instead. While the other connection still holds the name of a table it is
  creating, the server refuses the batch with `WRITE_ERROR`, which a client
  retries.

## Client lifecycle

The end-to-end shape of a QWP client session, before the encoding details:

1. **Open WebSocket.** Issue an HTTP `GET` to `/write/v4` (or `/api/v4/write`)
   with the standard `Upgrade: websocket` headers, plus:
   - `X-QWP-Max-Version: 1` — highest version supported.
   - `X-QWP-Client-Id: <name>/<version>` — recommended, helps server-side
     diagnostics and version negotiation.
   - Authentication header (`Authorization: Basic …` or `Authorization: Bearer …`).
   - `X-QWP-Request-Durable-Ack: <tiers>` — optional, opt-in for durable
     acks: `local`, `replicated`, `local,replicated`, or `true`.
   - `X-QWP-Owned-By: <owner>` — optional, the percent-encoded name of the
     grant recipient for auto-created tables and columns (Enterprise). See
     [Auto-create grants](#owner-of-auto-created-tables).
2. **Verify the upgrade.** If your client can inspect the upgrade response,
   check these headers on `101 Switching Protocols`:
   - `X-QWP-Version` — the version the connection runs on. Use it for the
     `version` byte in every outgoing message header. Reject the connection
     if it's outside the range your client supports.
   - `X-QWP-Durable-Ack` — confirms durable-ack frames will follow, only if
     you opted in. It must name exactly the requested tiers (`enabled` for
     `true`). If you opted in and this header is absent or different, fail the
     connection (don't silently wait for acks the server will never send).
   - `X-QWP-Owned-By` — if you requested an owner, fail the connection unless
     this header names that owner. Browser JavaScript cannot perform this
     check, even when it sends `qwp_owned_by`.
   - `X-QWP-Max-Batch-Size` (optional, older servers omit it) — server's
     effective per-message payload cap in bytes. Clients should clamp their
     batch-size triggers to fit under this value (a safety margin of ~10%
     absorbs encoding overhead such as schema and dict-delta bytes). When
     absent, fall back to a locally configured budget or a conservative
     default such as 1.9 MiB to stay under the typical 2 MiB recv buffer.
3. **Send binary frames.** Each frame is one QWP message:
   `12-byte header` + payload (`Delta Symbol Dictionary` if any, then one or
   more `Table Block`s). Each table block carries its column schema inline.
4. **Drain server responses.** The server sends an OK (or error) binary frame
   per request, in send order. Match responses to requests by their position
   in your in-flight queue — the server-assigned `sequence` field in each
   response is the authoritative confirmation. If you opted in to durable
   ack, you'll also receive `STATUS_LOCAL_DURABLE_ACK` or `STATUS_DURABLE_ACK`
   frames carrying cumulative per-table watermarks. The server sends them only
   while it handles inbound traffic, so send a WebSocket PING periodically
   (the clients default to every 200 ms) while acks are pending.
5. **Close.** Send a WebSocket `Close` frame after the last expected OK has
   been drained, or with durable ack, after the durable watermarks cover the
   last committed batch.

Every reconnect resets connection-scoped state on both sides: the symbol
dictionary and sequence counter. Clients that want sender-restart
durability layer a store-and-forward buffer on top — see the
[connect string reference](/docs/connect/clients/connect-string#sf-keys).

## Encoding primitives

### Byte ordering

All multi-byte numeric values are **little-endian**. Variable-length integers
use unsigned LEB128 (see below).

### Variable-length integer encoding (varint)

:::note LEB128

LEB128 (Little Endian Base 128) is a variable-length integer encoding from the
[DWARF debugging format](https://en.wikipedia.org/wiki/LEB128), also used by
Protocol Buffers and WebAssembly. It encodes small values in fewer bytes than
fixed-width integers.

:::

QWP uses **unsigned LEB128** for variable-length integers. Values are split into
7-bit groups, least significant first. The high bit of each byte is a
continuation flag: set (1) means more bytes follow, clear (0) means this is the
last byte. A 64-bit value requires at most 10 bytes.

**Encoding:**

```python
while (value & ~0x7F) != 0:
    output_byte((value & 0x7F) | 0x80)
    value >>= 7
output_byte(value)
```

**Decoding:**

```text
result = 0
shift = 0
while True:
    b = read_byte()
    result |= (b & 0x7F) << shift
    shift += 7
    if (b & 0x80) == 0:
        break
return result
```

**Examples:**

| Value | Encoded bytes      |
|-------|--------------------|
| 0     | `0x00`             |
| 1     | `0x01`             |
| 127   | `0x7F`             |
| 128   | `0x80 0x01`        |
| 255   | `0xFF 0x01`        |
| 300   | `0xAC 0x02`        |
| 16384 | `0x80 0x80 0x01`   |

### ZigZag encoding

:::note ZigZag encoding

ZigZag encoding maps signed integers to unsigned integers so that values with
small absolute values produce small varints. It was popularized by
[Protocol Buffers](https://protobuf.dev/programming-guides/encoding/#signed-ints).

:::

```python
def zigzag_encode(n):
    return (n << 1) ^ (n >> 63)

def zigzag_decode(n):
    return (n >> 1) ^ -(n & 1)
```

| Signed | Unsigned |
|--------|----------|
|  0     | 0        |
| -1     | 1        |
|  1     | 2        |
| -2     | 3        |
|  2     | 4        |

## Message structure

### Message header (12 bytes, fixed)

<QwpMessageHeader />

### Flags byte

| Bit | Mask   | Name                       | Description                                           |
|-----|--------|----------------------------|-------------------------------------------------------|
| 0   | `0x01` | `FLAG_DEFER_COMMIT`        | Append rows to WAL writers without committing them    |
| 1   |        | Reserved                   | Must be 0                                             |
| 2   | `0x04` | `FLAG_GORILLA`             | Gorilla delta-of-delta encoding for timestamp columns |
| 3   | `0x08` | `FLAG_DELTA_SYMBOL_DICT`   | Delta symbol dictionary mode enabled                  |
| 4-7 |        | Reserved                   | Must be 0                                             |

#### `FLAG_DEFER_COMMIT`

This flag is how a client sends rows that do not fit in a single frame but must
commit together. The server appends the frame's rows to WAL writers but does **not**
commit them; they commit when a later frame arrives with the flag clear. The
reference client sets the flag on every frame of a split except the last.

Four consequences an implementer must handle:

- **An OK on a deferred frame is not durability.** While deferred rows are
  uncommitted, the server withholds advancement of the cumulative OK
  watermark. Do not treat the ack as a commit.
- **Deferred rows are rolled back on disconnect.** A store-and-forward
  [sender directory](/docs/high-availability/store-and-forward/operating-and-tuning/#sender-directory-layout)
  (`<sf_dir>/<sender_id>/`) whose tail is entirely `FLAG_DEFER_COMMIT` frames with no covering commit
  frame is an aborted group. The reference client detects and skips it during
  recovery.
- **An empty message with the flag clear forces a commit** without sending any
  further data.
- **The server caps how much may sit uncommitted**, via
  [`qwp.max.uncommitted.rows`](/docs/configuration/qwp/#qwpmaxuncommittedrows).

### Complete message layout

```text
+---------------------------------------------+
| Message Header (12 bytes)                   |
+---------------------------------------------+
| Payload (variable)                          |
|   +- [Delta Symbol Dictionary] (if 0x08)    |
|   +- Table Block 0                          |
|   +- Table Block 1                          |
|   +- ... Table Block N-1                    |
+---------------------------------------------+
```

### Delta symbol dictionary

Present only when `FLAG_DELTA_SYMBOL_DICT` (0x08) is set. Appears at the start
of the payload, before any table blocks.

```text
+------------------------------------------------------------+
| delta_start:    varint   Starting global ID for this delta |
| delta_count:    varint   Number of new entries             |
| For each new entry:                                        |
|   name_length:  varint   UTF-8 byte length                 |
|   name_bytes:   bytes    UTF-8 encoded symbol string       |
+------------------------------------------------------------+
```

The client maintains a global symbol dictionary mapping symbol strings to
sequential integer IDs starting from 0. On each batch, only newly added
symbols (the "delta") are transmitted. The server accumulates these entries
across batches for the lifetime of the connection.

WebSocket clients set `FLAG_DELTA_SYMBOL_DICT` on every message and use global
delta dictionaries exclusively. Symbol columns then contain varint-encoded
global IDs instead of per-column dictionaries.

On connection loss, both sides reset the dictionary.

## Table blocks

Each table block contains data for a single table.

```text
+----------------------------------+
| Table Header (variable)          |
+----------------------------------+
| Schema Section (variable)        |
+----------------------------------+
| Column Data (variable)           |
|   +- Column 0 data               |
|   +- Column 1 data               |
|   +- ... Column N-1 data         |
+----------------------------------+
```

### Table header

| Field        | Type   | Description                        |
|--------------|--------|------------------------------------|
| name_length  | varint | Table name length in bytes         |
| name         | UTF-8  | Table name (max 127 bytes)         |
| row_count    | varint | Number of rows in this block       |
| column_count | varint | Number of columns                  |

## Schema definition

The schema section immediately follows the table header and lists every column
in the block, one definition per column in column order (`column_count`
definitions total):

```text
+----------------------------------+
| Column Definition 0              |
|   +- name_length: varint         |
|   +- name: UTF-8 bytes           |
|   +- type_code: uint8            |
+----------------------------------+
| Column Definition 1 ...          |
+----------------------------------+
```

The `type_code` byte holds the column type (`0x01` through `0x18`; see
[Column types](#column-types)).

A column with an **empty name** (length 0) and type TIMESTAMP denotes the
[designated timestamp](/docs/concepts/designated-timestamp/) column, the
per-table column that QuestDB uses for time-based partitioning and ordering.

Every table block carries its columns inline. There is no cross-message schema
registry and no schema-by-id reference: each block fully describes its own
columns, which keeps every message self-contained for store-and-forward replay.

## Column types

| Code | Hex    | Type            | Size    | Description                        |
|------|--------|-----------------|---------|------------------------------------|
| 1    | `0x01` | BOOLEAN         | 1 bit   | Bit-packed boolean                 |
| 2    | `0x02` | BYTE            | 1       | Signed 8-bit integer               |
| 3    | `0x03` | SHORT           | 2       | Signed 16-bit integer              |
| 4    | `0x04` | INT             | 4       | Signed 32-bit integer              |
| 5    | `0x05` | LONG            | 8       | Signed 64-bit integer              |
| 6    | `0x06` | FLOAT           | 4       | IEEE 754 single precision          |
| 7    | `0x07` | DOUBLE          | 8       | IEEE 754 double precision          |
| 9    | `0x09` | SYMBOL          | var     | Dictionary-encoded string          |
| 10   | `0x0A` | TIMESTAMP       | 8       | Microseconds since Unix epoch      |
| 11   | `0x0B` | DATE            | 8       | Milliseconds since Unix epoch      |
| 12   | `0x0C` | UUID            | 16      | UUID, two LE int64 halves, lo first |
| 13   | `0x0D` | LONG256         | 32      | 256-bit integer                    |
| 14   | `0x0E` | GEOHASH         | var     | Geospatial hash                    |
| 15   | `0x0F` | VARCHAR         | var     | Length-prefixed UTF-8              |
| 16   | `0x10` | TIMESTAMP_NANOS | 8       | Nanoseconds since Unix epoch       |
| 17   | `0x11` | DOUBLE_ARRAY    | var     | N-dimensional double array         |
| 18   | `0x12` | LONG_ARRAY      | var     | N-dimensional long array           |
| 19   | `0x13` | DECIMAL64       | 8       | Decimal (18 digits precision)      |
| 20   | `0x14` | DECIMAL128      | 16      | Decimal (38 digits precision)      |
| 21   | `0x15` | DECIMAL256      | 32      | Decimal (77 digits precision)      |
| 22   | `0x16` | CHAR            | 2       | Single UTF-16 code unit            |
| 23   | `0x17` | BINARY          | var     | Length-prefixed opaque bytes       |
| 24   | `0x18` | IPv4            | 4       | 32-bit IPv4 address                |

Code `0x08` is unassigned. It was previously STRING, which has been removed.
Use VARCHAR (`0x0F`) for text columns.

TIMESTAMP and TIMESTAMP_NANOS may use Gorilla encoding when `FLAG_GORILLA` is
set. See [Timestamp encoding](#timestamp-encoding) below.

:::warning DATE is not timestamp-ish on ingress — and this is deliberately asymmetric with egress

On the **ingress** wire, `DATE` (`0x0B`) is a plain fixed-width `int64`
column: written exactly like `LONG`, with **no** per-column encoding-flag
byte and **never** Gorilla-encoded, even when `FLAG_GORILLA` is set. Only
`TIMESTAMP` (`0x0A`) and `TIMESTAMP_NANOS` (`0x10`) carry the encoding flag
on ingress.

On the **egress** wire it is the opposite: `DATE` *is* grouped with
`TIMESTAMP` / `TIMESTAMP_NANOS` and *does* carry the 1-byte encoding flag
(plus optional Gorilla). See the `FLAG_GORILLA` description in the
[QWP egress protocol](/docs/connect/wire-protocols/qwp-egress-websocket/).

Reusing one direction's DATE rule for the other shifts every DATE value by
one byte (a clean ×256) and breaks Gorilla-encoded DATE entirely. Treat
`DATE` as a generic fixed-width `int64` column on ingress, the same as
`LONG`.

:::

## Null handling

Each column's data section begins with a 1-byte **null flag**. The flag tells
the decoder how nulls are represented in the data that follows.

### Sentinel mode (null flag = 0x00)

No bitmap follows. The column data contains one value per row (`row_count`
values total). Null rows are represented by a reserved marker value (a
"sentinel") that falls outside the column's valid range. For example, `0x00`
for BYTE or `0x0000` for SHORT. The decoder recognizes these values as null
rather than as real data.

Sentinel mode requires the type to have a dedicated null representation. Types
whose full value range is meaningful payload (e.g., VARCHAR, SYMBOL) cannot use
sentinel mode.

### Bitmap mode (null flag != 0x00)

A null bitmap follows immediately after the flag byte. The column data then
contains only non-null values, densely packed
(`value_count = row_count - null_count`).

**Bitmap format:**

- **Size**: `ceil(row_count / 8)` bytes
- **Bit order**: LSB first within each byte
- **Semantics**: bit = 1 means the row is NULL, bit = 0 means the row has a value

```text
Byte 0:  [row7][row6][row5][row4][row3][row2][row1][row0]
Byte 1:  [row15][row14][row13][row12][row11][row10][row9][row8]
...
```

**Accessing null status:**

```python
byte_index = row_index // 8
bit_index  = row_index % 8
is_null    = (bitmap[byte_index] & (1 << bit_index)) != 0
```

**Example:** 10 rows where rows 0, 2, and 9 are null:

```text
Byte 0: 0b00000101 = 0x05  (bits 0 and 2 set)
Byte 1: 0b00000010 = 0x02  (bit 1 set = row 9)
```

### Complete column data layout

```text
+------------------------------------------------------------+
| null_flag:     uint8     0 = sentinel, nonzero = bitmap    |
| [null bitmap:  ceil(row_count/8) bytes if flag != 0]       |
| Column values:                                             |
|   flag == 0 : row_count entries (null rows use sentinels)  |
|   flag != 0 : value_count non-null entries, densely packed |
|               (value_count = row_count - null_count)       |
+------------------------------------------------------------+
```

The encoder chooses the strategy per column. The decoder must support both.

### Sentinel values

When the reference implementation emits sentinel mode (null flag = 0x00), null
rows are encoded as:

| Type    | Sentinel                                                                                                                              |
|---------|---------------------------------------------------------------------------------------------------------------------------------------|
| BOOLEAN | bit `0` (false)                                                                                                                       |
| BYTE    | `0x00`                                                                                                                                |
| SHORT   | `0x0000`                                                                                                                              |
| CHAR    | `0x0000`                                                                                                                              |
| GEOHASH | All-ones (`0xFF...FF`), truncated to `ceil(precision_bits / 8)` bytes                                                                 |
| IPv4    | `0x00 0x00 0x00 0x00` (the bit pattern 0, i.e. address `0.0.0.0`)                                                                     |
| UUID    | two little-endian int64 halves, each equal to `Long.MIN_VALUE` (every byte `0x00` except the MSB of each half, which is `0x80`); 16 B |
| LONG256 | four little-endian int64 words, each equal to `Long.MIN_VALUE`; 32 B (the UUID pattern repeated)                                      |

Alternative implementations may freely choose sentinel mode for GEOHASH,
IPv4, UUID, or LONG256: the server's decoder recognizes these byte
patterns as null in sentinel mode regardless of which client emitted them.
The reference Java client itself currently encodes these types in bitmap
mode whenever the column contains any null rows.

### Reference implementation null strategy

The reference Java client uses these strategies per type:

| Strategy | Types                                                                                                                                                    |
|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| Sentinel | BOOLEAN, BYTE, SHORT, CHAR                                                                                                                               |
| Bitmap   | INT, LONG, FLOAT, DOUBLE, VARCHAR, BINARY, SYMBOL, TIMESTAMP, TIMESTAMP_NANOS, DATE, UUID, LONG256, IPv4, GEOHASH, DECIMAL64, DECIMAL128, DECIMAL256, DOUBLE_ARRAY, LONG_ARRAY |

Alternative implementations may make different per-column choices as long as
the null flag accurately describes the data that follows. A column with no null
rows produces identical output under either strategy (null flag = 0x00,
`row_count` values).

## Column data encoding

### Fixed-width types

For BYTE, SHORT, INT, LONG, FLOAT, DOUBLE, DATE, CHAR, and IPv4: values are
written as contiguous arrays of their respective sizes in little-endian byte
order.

```text
+------------------------------------------------------+
| [Null flag + bitmap (see Null handling)]             |
+------------------------------------------------------+
| Values:                                              |
|   value[0], value[1], ... value[N-1]                 |
|   N = row_count              if null_flag == 0       |
|   N = row_count - null_count if null_flag != 0       |
+------------------------------------------------------+
```

### Boolean

Values are bit-packed, 8 per byte, LSB-first. `ceil(N/8)` bytes are written
where `N = row_count` in sentinel mode or `N = row_count - null_count` in
bitmap mode. The reference implementation uses sentinel mode for BOOLEAN: null
rows appear as bit `0` (false).

```text
Values [true, false, true, true, false, false, false, true]:
  0b10001101 = 0x8D
```

### VARCHAR and BINARY

VARCHAR, and BINARY share the same wire format:

```text
+--------------------------------------------------+
| [Null flag + bitmap (see Null handling)]         |
+--------------------------------------------------+
| Offset array: (value_count + 1) x uint32 LE      |
|   offset[0] = 0                                  |
|   offset[i+1] = end of value[i]                  |
+--------------------------------------------------+
| Data: concatenated bytes                         |
+--------------------------------------------------+
```

- `value_count = row_count - null_count`
- Offsets are uint32, little-endian (all multi-byte numeric values in QWP are
  little-endian — restated here because the diagram is often skimmed).
- Value `i` spans bytes `[offset[i], offset[i+1])`
- For VARCHAR, the bytes are valid UTF-8. For BINARY, the bytes are opaque.
- The uint32 offsets bound individual values to 2^31 - 1 bytes.

### Symbol

Dictionary-encoded strings for low-cardinality columns.

:::info WebSocket uses global delta dictionaries only

WebSocket clients set `FLAG_DELTA_SYMBOL_DICT` (`0x08`) on every message and
use the global delta dictionary mode **exclusively**. The alternative
per-column mode described in
[Per-column dictionary mode](#per-column-dictionary-mode) applies to UDP
datagrams, which do not carry connection-scoped state.

:::

The dictionary entries themselves are sent in the message-level
[delta symbol dictionary](#delta-symbol-dictionary) section. Column data for a
SYMBOL column is then just a sequence of varint-encoded global IDs, one per
non-null row:

```text
+--------------------------------------------+
| [Null flag + bitmap (see Null handling)]   |
+--------------------------------------------+
| For each non-null row:                     |
|   global_id:   varint   Global symbol ID   |
+--------------------------------------------+
```

The client owns the global ID assignment. Each new string gets the next
sequential integer, starting from `0` on a fresh connection. Only the new
entries since the previous message are transmitted; the server accumulates the
dictionary for the lifetime of the connection.

#### Sent watermark and reconnect catch-up

A conformant client keeps a **monotonic sent watermark**: the highest global ID
it has already transmitted on the current connection. Each message's delta
section carries only the IDs above that watermark, so a symbol string crosses
the wire exactly once per connection no matter how many messages reference it.

The server holds the accumulated dictionary, so the two sides must not
disagree about what has been sent. Two rules follow:

- **On reconnect or failover the server's dictionary is empty.** Before any
  post-reconnect data frame, the client must replay its **entire** dictionary
  as a catch-up frame, re-establishing IDs `0..watermark`. Only then is the
  producer's existing ID baseline valid again on the new connection.
- **The catch-up may not fit one frame.** A dictionary larger than the
  server-advertised
  [`X-QWP-Max-Batch-Size`](#version-negotiation) must be split across as many
  frames as needed. Each catch-up frame carries
  [`FLAG_DEFER_COMMIT`](#flags-byte) so the server accumulates the entries
  without committing anything — there are no rows to commit.

If a client sends a delta whose `delta_start` runs past the server's current
dictionary, the server rejects the frame with
[`STATUS_DICTIONARY_GAP`](#status-codes). That status is **retriable**: the
correct response is to re-register the dictionary from ID `0`, not to treat the
frame as poisoned.

Clients that layer store-and-forward on top must persist the dictionary
alongside the frames, since frames on disk reference IDs rather than strings.
See
[store-and-forward concepts](/docs/high-availability/store-and-forward/concepts/#symbol-dict).

#### Per-column dictionary mode

When `FLAG_DELTA_SYMBOL_DICT` (`0x08`) is **not** set, each SYMBOL column
carries its own dictionary inline, and the message references no
connection-scoped state at all. This is the mode used by **UDP datagrams**,
which are independent and cannot rely on per-connection accumulation.

```text
+------------------------------------------------------------+
| [Null flag + bitmap (see Null handling)]                   |
+------------------------------------------------------------+
| dictionary_size: varint   Number of entries in this column |
| For each dictionary entry:                                 |
|   string_length: varint   UTF-8 byte length                |
|   string_data:   bytes    UTF-8 encoded symbol string      |
+------------------------------------------------------------+
| For each non-null row:                                     |
|   index: varint           0-based dictionary entry index   |
+------------------------------------------------------------+
```

The indices are local to this column in this message — they are **not** global
IDs. A decoder must parse the dictionary before reading the index array. The
[`MAX_SYMBOL_DICTIONARY_SIZE`](#protocol-limits) limit of 2,000,000 entries
applies per column in this mode, rather than per connection.

### Timestamp encoding

:::warning Applies to TIMESTAMP (`0x0A`) and TIMESTAMP_NANOS (`0x10`) only — DATE is excluded

Everything in this section applies **only** to `TIMESTAMP` (`0x0A`) and
`TIMESTAMP_NANOS` (`0x10`). Despite "milliseconds since epoch" looking
timestamp-like, `DATE` (`0x0B`) is a plain `int64` column on the ingress
wire (written like `LONG`: no encoding flag, never Gorilla), regardless of
`FLAG_GORILLA`. Do **not** apply the rules below to `DATE`. This is the
opposite of the egress wire, where `DATE` *is* timestamp-ish — see the DATE
asymmetry warning in [Column types](#column-types) above.

:::

:::note Gorilla compression

Gorilla is a time-series compression scheme from the
[Facebook/Meta Gorilla paper](https://www.vldb.org/pvldb/vol8/p1816-teller.pdf)
(Pelkonen et al., VLDB 2015). It exploits the regularity of timestamps in
time-series data by encoding the delta-of-deltas between consecutive values,
which are often zero or very small.

:::

When `FLAG_GORILLA` (0x04) is **not** set, `TIMESTAMP` and `TIMESTAMP_NANOS`
columns are written as plain int64 arrays with no encoding flag (`DATE` is
always written this way regardless of `FLAG_GORILLA`):

```text
+----------------------------------------------+
| [Null flag + bitmap (see Null handling)]     |
+----------------------------------------------+
| Timestamp values (non-null only):            |
|   value_count x int64                        |
+----------------------------------------------+
```

When `FLAG_GORILLA` (0x04) **is** set, a 1-byte encoding flag follows the null
handling section:

| Flag   | Mode         | Description                                    |
|--------|--------------|------------------------------------------------|
| `0x00` | Uncompressed | Array of int64 values (non-null only)          |
| `0x01` | Gorilla      | Delta-of-delta compressed                      |

**Uncompressed mode (0x00):**

```text
+----------------------------------------------+
| [Null flag + bitmap (see Null handling)]     |
+----------------------------------------------+
| encoding_flag: uint8 (0x00)                  |
+----------------------------------------------+
| Timestamp values (non-null only):            |
|   value_count x int64                        |
+----------------------------------------------+
```

**Gorilla mode (0x01):**

```text
+----------------------------------------------+
| [Null flag + bitmap (see Null handling)]     |
+----------------------------------------------+
| encoding_flag: uint8 (0x01)                  |
+----------------------------------------------+
| first_timestamp: int64                       |
+----------------------------------------------+
| second_timestamp: int64                      |
+----------------------------------------------+
| Bit-packed delta-of-deltas:                  |
|   For timestamps 3..N                        |
+----------------------------------------------+
```

#### Gorilla delta-of-delta algorithm

The first two timestamps are written in full as int64 values. Starting from
the third timestamp (index `i = 2`), each subsequent value is encoded as a
delta-of-deltas:

```text
delta_i  = t[i] - t[i - 1]
dod_i    = delta_i - delta_{i-1}    # delta_{i-1} = t[i-1] - t[i-2]
```

The very first encoded DoD applies at `i = 2`, where `delta_{i-1} = t[1] - t[0]`.
There is no implicit zero-delta anchor before that.

Encoding buckets (bits are written LSB-first):

| Condition            | Prefix | Value bits  | Total bits |
|----------------------|--------|-------------|------------|
| DoD == 0             | `0`    | 0           | 1          |
| DoD in [-64, 63]     | `10`   | 7 (signed)  | 9          |
| DoD in [-256, 255]   | `110`  | 9 (signed)  | 12         |
| DoD in [-2048, 2047] | `1110` | 12 (signed) | 16         |
| Otherwise            | `1111` | 32 (signed) | 36         |

The bit stream is padded to a byte boundary at the end. If any DoD value
exceeds the 32-bit signed integer range, the encoder falls back to
uncompressed mode.

### UUID

16 bytes per value: 8 bytes for the low 64 bits, then 8 bytes for the high
64 bits, both little-endian. Reverse all 16 bytes and you get the canonical
RFC 4122 order.

The C, C++, and Rust clients take RFC 4122 bytes in their APIs, so
they reverse each value on the way to the wire and again on the way back. The
one exception is the row-buffer call that takes the two 64-bit halves
directly — `line_sender_buffer_column_uuid(buffer, name, lo, hi, err)` and
its Rust equivalent — which is already in wire order and is passed through
unchanged.

### LONG256

32 bytes per value: four int64 values, least significant first, all
little-endian.

### GeoHash

```text
+------------------------------------------------------+
| [Null flag + bitmap (see Null handling)]             |
+------------------------------------------------------+
| precision_bits: varint (1-60)                        |
+------------------------------------------------------+
| Packed geohash values:                               |
|   bytes_per_value = ceil(precision_bits / 8)         |
|   total = bytes_per_value x N                        |
|   N = row_count              if null_flag == 0       |
|   N = row_count - null_count if null_flag != 0       |
+------------------------------------------------------+
```

The reference implementation uses sentinel mode for GEOHASH: null rows are
encoded as all-ones truncated to `bytes_per_value`.

### Array types (DOUBLE_ARRAY, LONG_ARRAY)

N-dimensional arrays, row-major order:

```text
+------------------------------------------------------+
| For each non-null row:                               |
|   n_dims:      uint8          Number of dimensions   |
|   dim_lengths: n_dims x int32 Length per dimension   |
|   values:      product(dims) x element               |
|                (float64 for DOUBLE_ARRAY,            |
|                 int64 for LONG_ARRAY)                |
+------------------------------------------------------+
```

**NULL and empty arrays are distinct values.** Both follow the column's
standard null handling, but they are not the same thing:

- A **NULL** array is carried in the null bitmap (bitmap mode), exactly like
  any other nullable type: the row's bit is set and no inline array bytes are
  written for it. `n_dims == 0` is never written and must be rejected on
  decode — a NULL array is always signalled by the bitmap, never inline.
- A non-null **empty** array (cardinality 0) is written inline like a regular
  row, with `n_dims >= 1` and at least one `dim_length` equal to 0, so
  `product(dims) == 0` and no value bytes follow. It is a distinct value from
  NULL. QuestDB stores empty arrays of different shapes as distinct values
  (for example `[0]`, `[2, 0]`, and `[0, 5]` are all different), and a
  `DOUBLE[]` column distinguishes `NULL` from `ARRAY[]` (a 1-D array of
  length 0).

Decoders must accept a `dim_length` of 0 and surface such a row as a non-null,
zero-element array. Only a negative `dim_length` or `n_dims == 0` is malformed.

### Decimal types (DECIMAL64, DECIMAL128, DECIMAL256)

Decimal values are stored as two's complement integers. A 1-byte scale prefix
is shared by all values in the column. The scale is the number of decimal
digits to the right of the decimal point — i.e., the real value is reconstructed
as:

```text
value = unscaled_int / 10^scale
```

For example, with `scale = 3` an unscaled int64 of `12345` decodes to `12.345`.
The scale is base-10, not base-2.

```text
+----------------------------------------------+
| [Null flag + bitmap (see Null handling)]     |
+----------------------------------------------+
| scale: uint8                                 |
+----------------------------------------------+
| Unscaled values:                             |
|   DECIMAL64:  8 bytes x value_count          |
|   DECIMAL128: 16 bytes x value_count         |
|   DECIMAL256: 32 bytes x value_count         |
+----------------------------------------------+
```

| Type        | Value size | Precision  |
|-------------|------------|------------|
| DECIMAL64   | 8 bytes    | 18 digits  |
| DECIMAL128  | 16 bytes   | 38 digits  |
| DECIMAL256  | 32 bytes   | 77 digits  |

## Server responses

Every response starts with a 1-byte status code. OK and error responses include
an 8-byte sequence number that correlates the response with the original
request.

### Sequence numbering

The QWP wire encoder does **not** put a sequence number into the request
header — the message header at offset 0 ends at offset 12 with `payload_length`,
and that is the entire client-side framing. The server assigns the sequence
number itself: it counts inbound binary frames on the connection (starting at
`0`) and echoes the assigned `wireSeq` in the `sequence` field of every OK and
error frame.

Two consequences for client implementers:

- **Frames must be sent in strict order.** The server assumes "the Nth frame
  received is wireSeq = N", so any reordering by the client breaks the mapping
  between requests and responses.
- **Match responses by send order.** The client tracks an ordered list of
  outstanding messages; the next OK/error response always corresponds to the
  oldest unacknowledged message, and the `sequence` field is the server's
  authoritative confirmation of which one.

On a fresh connection both sides start at `0`. On reconnect both sides reset.

### OK response

```text
+------------------------------------------------------+
| status:      uint8   (0x00)                          |
| sequence:    int64          Request sequence number  |
| tableCount:  uint16         Number of table entries  |
| Repeated tableCount times:                           |
|   nameLen:   uint16         Table name length        |
|   name:      bytes          UTF-8 table name         |
|   seqTxn:    int64          Sequencer txn for table  |
+------------------------------------------------------+
```

The per-table entries report the
[sequencer transaction](/docs/query/functions/meta/#wal_tables) assigned to each
table that committed data in the acknowledged batch. `tableCount` is 0 when no
[WAL](/docs/concepts/write-ahead-log/) (Write-Ahead Log) tables committed
(e.g., empty batches). QWP writes only to WAL tables: a batch for a non-WAL
table gets a `SCHEMA_MISMATCH` error response.

### Error response

```text
+-----------------------------------------------------+
| status:    uint8          Status code               |
| sequence:  int64          Request sequence number   |
| msg_len:   uint16         Error message length      |
| msg_bytes: bytes          UTF-8 error message       |
+-----------------------------------------------------+
```

### Status codes

| Code | Hex    | Name            | Description                                      |
|------|--------|-----------------|--------------------------------------------------|
| 0    | `0x00` | OK              | Batch accepted (written to WAL)                  |
| 2    | `0x02` | DURABLE_ACK     | Batch WAL uploaded to object store (Enterprise)  |
| 3    | `0x03` | SCHEMA_MISMATCH | Column type incompatible with existing table     |
| 5    | `0x05` | PARSE_ERROR     | Malformed message                                |
| 6    | `0x06` | INTERNAL_ERROR  | Server-side error                                |
| 8    | `0x08` | SECURITY_ERROR  | Authorization failure                            |
| 9    | `0x09` | WRITE_ERROR     | Write failure (e.g., table not accepting writes) |
| 10   | `0x0A` | CANCELLED       | Egress-only. Query aborted because the client sent a `CANCEL` frame, or the server invoked explicit cancellation. |
| 11   | `0x0B` | LIMIT_EXCEEDED  | Egress-only. Query aborted because a server-side limit was hit: query timeout, memory cap, circuit breaker, or OOM. |
| 12   | `0x0C` | NOT_WRITABLE    | **Reserved.** Node cannot accept writes (read-only replica, or a demoting primary). |
| 13   | `0x0D` | DICTIONARY_GAP  | A delta symbol dictionary whose start id runs past the server's connection dictionary. |
| 14   | `0x0E` | LOCAL_DURABLE_ACK | Batch is on the server's disk (WAL and sequencer record) |

The status namespace is shared between ingress and egress, which is why the two
egress-only codes appear here.

Two of these carry classification instructions a client cannot infer:

- **`NOT_WRITABLE` is retriable with endpoint rotation, never terminal.**
  Servers currently signal this condition with a reconnect-eligible
  `NORMAL_CLOSURE` close rather than a NACK, so the code is reserved for now.
  Treating it as fatal turns a routine primary demotion into an outage.
- **`DICTIONARY_GAP` is retriable.** The client must re-register its symbol
  dictionary from id 0 and resend. It is distinct from `PARSE_ERROR` because
  the verdict depends on per-connection server state rather than on the
  frame's bytes: the identical frame is accepted once the sender has
  re-registered.

### Durable acknowledgement

A standard OK confirms that the batch was committed to the server's WAL and
reports its per-table sequencer transaction. It does not by itself mean that the
transaction is on the disk: that depends on the server's
[commit mode](/docs/concepts/durability/#commit-modes). In the WebSocket upgrade request, a client can ask
the server to also confirm when its transactions are durable, with the
`X-QWP-Request-Durable-Ack` header:

| Request value | Confirmation | Status code | The server confirms a transaction once |
| --- | --- | --- | --- |
| `local` | `local` | `LOCAL_DURABLE_ACK` (`0x0E`) | its WAL and sequencer record are on the server's disk. It survives a crash or power loss of the server, not the loss of its disk or a failover to another node. |
| `replicated` | `replicated` | `DURABLE_ACK` (`0x02`) | it reached the replication object store. It survives the loss of the server. |
| `local,replicated` | `local,replicated` | both | both, as two separate streams of frames. |
| `true` | `enabled` | `DURABLE_ACK` (`0x02`) | as `replicated`. The original request value. |

Header values are case-insensitive. Servers also accept `replicated,local`, but
clients should send and expect `local,replicated`.

Which tiers a server grants:

| Tier | Granted by |
| --- | --- |
| `local` | a server in [adaptive durability mode](/docs/concepts/durability/) (on QuestDB Enterprise, the primary) |
| `replicated`, `true` | a QuestDB Enterprise primary with replication |
| `local,replicated` | a QuestDB Enterprise primary with replication, in adaptive durability mode |

QuestDB Enterprise 4.1.0 and earlier understand only `true`. QuestDB 10.1.0
and earlier grant no durable acknowledgement.

The grant is **all or nothing**. The server either confirms the full requested
set in `X-QWP-Durable-Ack` or omits the header; it never grants a weaker tier
than the one requested. A client that requested durable acknowledgements must
compare the header with the expected confirmation, and fail the connection when
it is missing or different, instead of waiting for frames that never come.
Explicit tier names therefore fail against servers that predate them, while
the `true` and `enabled` exchange works with every server that offers durable
acknowledgements.

Both status codes use the same layout:

```text
+------------------------------------------------------+
| status:      uint8   (0x02 or 0x0E)                  |
| tableCount:  uint16         Number of table entries  |
| Repeated tableCount times:                           |
|   nameLen:   uint16         Table name length        |
|   name:      bytes          UTF-8 table name         |
|   seqTxn:    int64          Durable seqTxn           |
+------------------------------------------------------+
```

Durable-ack frames have no request sequence field. They carry cumulative
per-table watermarks, and include only the tables whose watermark advanced since
the previous frame with the same status code. The server sends them only while
it handles inbound traffic, so a client that waits for them must keep sending,
for example a WebSocket PING every 200 ms.

A store-and-forward sender releases its copy of a batch on the strongest
requested tier:

- `local`: on `LOCAL_DURABLE_ACK`.
- `replicated` or `true`: on `DURABLE_ACK`.
- `local,replicated`: on `DURABLE_ACK`. `LOCAL_DURABLE_ACK` frames only report
  earlier progress.

A durable watermark trails the OK watermark. Messages that produced no WAL
commit, for example messages that only reference materialized views, are
durable as soon as every message before them is.

If a table is dropped while the client waits, the server reports everything
the connection committed to it as durable. When a table name starts to refer to
a new table during a connection, because the table was dropped and created
again, renamed, or rebased with `REBASE WAL`, the server adds an offset to the
new table's transaction numbers in both OK and durable-ack frames. The offset
keeps them above every value already reported for that name, so a watermark
never goes backwards on one connection. A new connection reports the real
numbers again.

Reconnects discard connection-local durable-ack tracking. The new connection
acknowledges replayed batches again with OK frames, and the server re-emits
cumulative durable watermarks, so clients must rebuild their trim state against
the new connection's request ordering. There is no durable-failure status: a
stalled flush or upload shows only as durable watermarks that stop advancing.

## Protocol limits

| Limit                         | Default value |
|-------------------------------|---------------|
| Max batch size                | 16 MB         |
| Max tables per connection     | 10,000        |
| Max rows per table block      | 1,000,000     |
| Max columns per table         | 2,048         |
| Max table name length         | 127 bytes     |
| Max column name length        | 127 bytes     |
| Max in-flight batches         | 128           |
| Max symbol dictionary entries | 2,000,000     |

The header's `table_count` field is a uint16, so the protocol ceiling for
tables per message is 65,535 regardless of the configured limit. Individual
string values have no dedicated length limit; they are bounded only by the max
batch size.

The symbol dictionary limit applies per column in per-table dictionary mode and
per connection in global delta dictionary mode. Exceeding it causes the server
to reject the message with `PARSE_ERROR`.

### Practical WebSocket frame cap

The 16 MB max batch is a **QWP protocol ceiling**, not an effective server-side
cap. The HTTP receive buffer used by the WebSocket plumbing is typically
smaller, and it is checked **before** the QWP parser ever sees the payload:

| Server config key       | Default | Effect                                                              |
|-------------------------|---------|---------------------------------------------------------------------|
| `http.recv.buffer.size` | 2 MiB   | Maximum WebSocket frame the server will accept on `/write/v4`. |

A WebSocket binary frame larger than this is rejected immediately with close
code `1009 MESSAGE_TOO_BIG` and the connection is dropped — the client will
observe an abrupt disconnect (`ECANCELED`, EPIPE, or similar depending on the
WebSocket library) partway through the send.

The effective per-message size limit is therefore
`min(http.recv.buffer.size − 14, 16 MiB)` — the server folds the 14-byte
worst-case WebSocket frame header into the value it advertises in the
[`X-QWP-Max-Batch-Size`](#version-negotiation) response header on the 101
upgrade. Clients that parse the header can size batches against that exact
value rather than guessing the operator's `http.recv.buffer.size`.

**Recommendation for client implementers:** read `X-QWP-Max-Batch-Size` from
the 101 response and clamp the batch-size trigger to ~90% of it. The 10%
margin absorbs schema / dict-delta / framing overhead that wire bytes can
carry beyond raw column-buffer bytes. Older servers omit the header — fall
back to ~1.9 MiB (safe against the default 2 MiB recv buffer). Operators who
want larger batches must raise `http.recv.buffer.size` on the server (e.g.,
`http.recv.buffer.size=17m` to use the full QWP 16 MB headroom); the next
handshake will advertise the new ceiling automatically.

Rows that exceed the cap do not have to be split into separate transactions.
Send them as several frames, setting
[`FLAG_DEFER_COMMIT`](#flag_defer_commit) on all but the last, and the server
commits the whole group when the final frame arrives with the flag clear.

## Client operation

This section describes the high-level batching and I/O behavior a client
implements. The full client-side substrate (on-disk store-and-forward, frame
sequence numbers, ACK-driven trim, reconnect/replay semantics) is specified in
the [connect string reference](/docs/connect/clients/connect-string).

### Double-buffered async I/O

The client uses double-buffered microbatches:

1. The user thread writes rows to the **active** buffer.
2. When a buffer reaches its threshold (row count, byte size, or age), the
   client seals it and enqueues it for sending.
3. A dedicated I/O thread sends batches over the WebSocket.
4. The client swaps to the other buffer so writing can continue without
   blocking.

### Auto-flush triggers

| Trigger              | Default    |
|----------------------|------------|
| Row count            | 1,000 rows |
| Byte size            | disabled   |
| Time since first row | 100 ms     |

### Failover and high availability

Ingress senders use a reconnect loop regardless of whether store-and-forward
is configured. The two storage modes share identical failover semantics; they
differ only in where unacknowledged data lives:

- **`sf_dir` set** (store-and-forward): segments are memory-mapped files under
  `sf_dir`. Unacknowledged data survives sender restarts and is replayed by
  the next sender that uses the same
  [sender directory](/docs/high-availability/store-and-forward/operating-and-tuning/#sender-directory-layout),
  `<sf_dir>/<sender_id>/`.
- **`sf_dir` unset** (memory-only mode): segments are allocated in process
  memory. Unacknowledged data is lost if the sender process dies. The
  reconnect loop still spans transient server outages such as rolling
  upgrades, but the RAM buffer caps how much data can accumulate during the
  outage.

Connect-string keys that control ingress failover are documented in the
[reconnect and failover](/docs/connect/clients/connect-string#reconnect-keys)
section of the connect string reference:

| Key                              | Default   | Description                               |
|----------------------------------|-----------|-------------------------------------------|
| `reconnect_max_duration_millis`  | `300000`  | Budget for the blocking sync initial connect only; the running loop retries indefinitely. |
| `reconnect_initial_backoff_millis` | `100`   | First post-failure sleep.                 |
| `reconnect_max_backoff_millis`   | `5000`    | Cap on per-attempt sleep.                 |
| `initial_connect_retry`          | `off`     | Retry on first connect (`on`, `sync`, `async`). |

Key behaviors:

- **Ingress is zone-blind.** It never reads `SERVER_INFO`, so
  every host's zone tier is equivalent and selection is based on health state
  only. The `zone=` connect-string key is accepted but silently ignored, so a
  connect string shared with egress clients works unchanged on ingress.
- **Authentication errors end the endpoint walk** at any host (`401`/`403`):
  after any eligible one-time token replacement, the client does not try the
  other hosts. A sender that has not connected yet stops, whatever its
  `initial_connect_retry` mode, but ending the walk does not necessarily stop
  a sender that has connected: it keeps retrying with backoff in Java, C/C++
  and Rust 7.3.0 or later, and Python 6.1.0 or later, including with fixed
  credentials. The native/Python clients retain unacknowledged rows and
  report `auth_failed` / `AuthFailed`. The Node.js client also retries when
  it uses store-and-forward or was started with `async`, as does a browser
  client using `sessionBootstrap` and `async`.
  A browser cannot see the status of a failed upgrade, so a credential sent
  with its `auth` option does not end the walk when QuestDB rejects it: it
  looks like an unreachable host, and a sender that has connected keeps
  retrying it whatever its mode. Java and native/Python clients with token
  providers can first retry the same host once after an eligible `401` if
  the provider supplies a different token; `403` does not trigger that retry.
  See
  [Authentication failures and token providers](/docs/connect/wire-protocols/qwp-client-behavior/#authentication-failures-and-token-providers).
- **`421 + X-QuestDB-Role`** is a role reject: transient if the role is
  `PRIMARY_CATCHUP`, topology-level otherwise.
- **An unconfirmed `owned_by` fails Java startup.** If a `101` response
  omits `X-QWP-Owned-By` or names a different recipient, Java rejects that
  endpoint and continues the same endpoint walk. If no endpoint confirms the
  requested name, the failure is terminal before the first successful
  connection, whatever the `initial_connect_retry` mode. With `async`, it
  reaches the error handler and stops the sender. A live sender that has
  connected before instead retries with backoff, without sending data until an
  endpoint confirms the requested name. An orphan drainer instead uses a
  [bounded capability-gap budget](/docs/connect/wire-protocols/qwp-client-behavior/#orphan-capability-gaps),
  then preserves the queued data but marks the directory `.failed` and stops
  replay. This also applies to reconnects after a successful orphan connection.
  See [Auto-create grants](/docs/connect/clients/connect-string/#owned-by) for
  configuration and [replay recovery](/docs/connect/clients/connect-string/#owned-by-replay).
- **Other upgrade errors are transient** in the Java, C, C++, Rust, and Python
  clients and feed into the reconnect loop, including `404`, `426`, `503`,
  generic 4xx/5xx, TCP/TLS failures, mid-stream send/recv errors, and an
  upgrade response that advertises a QWP version outside the client's
  supported range (per-endpoint, so a host on a rolling upgrade does not lock
  the client out of compatible peers). In the C, C++, Rust, and Python
  clients, a server that does not grant the requested
  [durable acknowledgement](#durable-acknowledgement) tiers is not transient:
  when every endpoint refuses them, the connection fails with
  `ProtocolVersionError`, and a sender stops even after it has connected.

:::note Enterprise

Multi-host failover with automatic reconnect requires QuestDB Enterprise.

Try it with a [free 30-day trial](https://questdb.com/enterprise/trial/).
:::

## Examples

### Single table with three columns

Table `sensors`, 2 rows, 3 columns: `id` (LONG), `value` (DOUBLE), `ts`
(TIMESTAMP). No nulls, no Gorilla compression, no delta symbol dictionary.

```text
# Header (12 bytes)
51 57 50 31              # Magic: "QWP1"
01                       # Version: 1
00                       # Flags: none
01 00                    # Table count: 1
XX XX XX XX              # Payload length

# Table Block
07                       # Table name length: 7
73 65 6E 73 6F 72 73     # "sensors" UTF-8
02                       # Row count: 2
03                       # Column count: 3

# Column 0: id (LONG)
02                       # Name length: 2
69 64                    # "id" UTF-8
05                       # Type: LONG

# Column 1: value (DOUBLE)
05                       # Name length: 5
76 61 6C 75 65           # "value" UTF-8
07                       # Type: DOUBLE

# Column 2: ts (TIMESTAMP, designated)
00                       # Name length: 0 (designated timestamp)
0A                       # Type: TIMESTAMP

# Column 0 data (LONG, 2 values)
00                       # null_flag: 0x00 (no bitmap)
01 00 00 00 00 00 00 00  # id = 1
02 00 00 00 00 00 00 00  # id = 2

# Column 1 data (DOUBLE, 2 values)
00                       # null_flag: 0x00 (no bitmap)
CD CC CC CC CC CC F4 3F  # value = 1.3
9A 99 99 99 99 99 01 40  # value = 2.2

# Column 2 data (TIMESTAMP, uncompressed, 2 values)
00                       # null_flag: 0x00 (no bitmap)
00 E4 0B 54 02 00 00 00  # ts = 10000000000 microseconds
80 1A 06 00 00 00 00 00  # ts = 400000 microseconds
```

### Nullable VARCHAR column

4 rows where row 1 is null:

```text
# Null flag + bitmap
01                       # null_flag: nonzero = bitmap follows
02                       # 0b00000010 (bit 1 set = row 1 is null)

# Offset array (3 non-null values = 4 offsets)
00 00 00 00              # offset[0] = 0  (start of "foo")
03 00 00 00              # offset[1] = 3  (end of "foo")
06 00 00 00              # offset[2] = 6  (end of "bar")
09 00 00 00              # offset[3] = 9  (end of "baz")

# String data (concatenated UTF-8)
66 6F 6F                 # "foo" (row 0)
62 61 72                 # "bar" (row 2)
62 61 7A                 # "baz" (row 3)
```

### Gorilla timestamps with delta symbol dictionary

Table `sensors`, 2 rows, 3 columns: `host` (SYMBOL), `temp` (DOUBLE),
designated TIMESTAMP. Both `FLAG_GORILLA` and `FLAG_DELTA_SYMBOL_DICT` are set.

```text
# Header (12 bytes)
51 57 50 31              # Magic: "QWP1"
01                       # Version: 1
0C                       # Flags: 0x04 (Gorilla) | 0x08 (Delta Symbol Dict)
01 00                    # Table count: 1
XX XX XX XX              # Payload length

# Delta Symbol Dictionary
00                       # delta_start = 0
02                       # delta_count = 2
07 73 65 72 76 65 72 31  # "server1" (length = 7)
07 73 65 72 76 65 72 32  # "server2" (length = 7)

# Table Block
07 73 65 6E 73 6F 72 73  # Table name "sensors" (length = 7)
02                       # row_count = 2
03                       # column_count = 3

# Schema (inline)
04 68 6F 73 74  09       # "host" : SYMBOL
04 74 65 6D 70  07       # "temp" : DOUBLE
00              0A       # "" : TIMESTAMP (designated)

# Column 0 (SYMBOL, global delta IDs)
00                       # null_flag: no nulls
00                       # Row 0: global ID 0
01                       # Row 1: global ID 1

# Column 1 (DOUBLE, 2 values)
00                       # null_flag: no nulls
66 66 66 66 66 E6 56 40  # 91.6
9A 99 99 99 99 19 57 40  # 92.4

# Column 2 (TIMESTAMP, Gorilla)
00                       # null_flag: no nulls
01                       # encoding = Gorilla
[8 bytes: first timestamp]
[8 bytes: second timestamp]
# (only 2 values, so no delta-of-delta bit stream follows)
```

## Reference implementation

The reference client implementation is
[`java-questdb-client`](https://github.com/questdb/java-questdb-client)
at commit
[`28c8483`](https://github.com/questdb/java-questdb-client/commit/28c84830b0cdab57256925482590aa6875ddae77).

The server-side protocol parser lives in the QuestDB server repository under
`core/src/main/java/io/questdb/cutlass/qwp/protocol/`.

## Version history

| Version    | Description                     |
|------------|---------------------------------|
| 1 (`0x01`) | Initial binary protocol release. Durable-ack tiers are negotiated with upgrade headers and do not change the version. |

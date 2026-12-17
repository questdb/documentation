---
slug: /connect/clients/connect-string
title: Connect string reference
description:
  Configuration knobs for QuestDB native clients (QWP over WebSocket).
  Drives ingress, egress, multi-host failover, and store-and-forward.
---

A single connect string configures the QuestDB native client. The same
string format drives QWP (QuestDB Wire Protocol) ingress, QWP egress,
multi-host failover, and the store-and-forward substrate. All language
implementations share one option vocabulary, so the same connect string can
configure both ingress and egress in any client. The
[browser client](/docs/connect/clients/browser/#options) is the exception: it
takes its settings as an options object, not a connect string. Where an
implementation deviates, the affected key section and client page call it out.

One `ws::` / `wss::` connect string serves both the ingress sender and the
egress query client. Each direction reads the keys relevant to it and
ignores keys meant only for the other direction, so the same string
configures both without edits. The *Applies to:* tag on each section below
marks which direction a key affects.

For legacy InfluxDB Line Protocol (ILP) transports (`http`, `https`, `tcp`,
`tcps`), see the [ILP overview](/docs/connect/compatibility/ilp/overview/).

**On this page:**

- [Syntax](#syntax)
- [Common patterns](#common-patterns)
- [Recipes](#recipes)
- [Protocols and transports](#protocols-and-transports)
- [Authentication](#auth)
- [TLS](#tls)
- [Auto-flushing](#auto-flush)
- [Buffer sizing](#buffer)
- [Multi-host failover](#failover-keys)
- [Store-and-forward](#sf-keys)
- [Reconnect and failover](#reconnect-keys)
- [Durable ACK](#durable-ack)
- [Query client keys](#egress-keys)
- [Error handling](#error-handling)
- [Key index](#key-index)

## Syntax {#syntax}

A connect string has the form:

```
schema::key1=value1;key2=value2;
```

The `schema` selects the wire protocol and transport. The remaining
`key=value` pairs configure it. The trailing semicolon is optional but
recommended.

For example:

```
ws::addr=localhost:9000;username=admin;password=secret;
```

This selects the QWP WebSocket transport, connects to `localhost:9000`, and
provides basic-auth credentials.

For the list of supported schemas, see
[Protocols and transports](#protocols-and-transports).

### Grammar

- **Schema** — alphanumeric ASCII characters and underscore. Terminated by
  `::`.
- **Key** — alphanumeric ASCII characters and underscore. Terminated by `=`.
  Keys are case-sensitive; the canonical form is lowercase `snake_case`.
- **Value** — any character except control characters
  (U+0000–U+001F, U+007F–U+009F). Terminated by `;`.
- **Escaping** — to include a literal `;` in a value, double it (`;;`).

Example with an escaped semicolon in a password (the actual password value
is `p;ssw;rd`):

```
ws::addr=localhost:9000;username=admin;password=p;;ssw;;rd;
```

### Loading a connect string

The Java client accepts a connect string in three ways:

- From a string literal:

  ```java
  Sender sender = Sender.fromConfig("ws::addr=localhost:9000;");
  ```

- From an environment variable (reads `QDB_CLIENT_CONF`):

  ```java
  Sender sender = Sender.fromEnv();
  ```

- From the builder, which accepts the same option keys programmatically:

  ```java
  Sender sender = Sender.builder(Transport.WS)
      .address("localhost:9000")
      .build();
  ```

Other language clients expose equivalent entry points; see each
[client library page](/docs/connect/overview/#client-libraries) for the
per-language syntax.

## Common patterns {#common-patterns}

Canonical shapes for typical deployments. Extend each with auth, failover,
or store-and-forward options from the sections below.

### Local development (no auth, no TLS)

```
ws::addr=localhost:9000;
```

### Production with basic auth (TLS)

```
wss::addr=questdb.example.com:443;username=admin;password=secret;
```

### Production with a custom trust store

```
wss::addr=questdb.example.com:443;username=admin;password=secret;tls_roots=/etc/questdb/ca-roots;tls_roots_password=changeit;
```

### Ingest with store-and-forward across multiple nodes

```
wss::addr=node-a:9000,node-b:9000;sf_dir=/var/lib/myapp/qdb-sf;sender_id=ingest-1;
```

### Query (egress) preferring a replica in your zone

```
wss::addr=node-a:443,node-b:443;target=replica;zone=eu-west-1a;
```

### Tolerate a slow or restarting server at startup

```
ws::addr=node-a:9000;initial_connect_retry=on;reconnect_max_duration_millis=120000;query_pool_min=0;
```

The 2-minute budget bounds the blocking initial **ingestion** connection.
Once connected, the sender retries transport outages indefinitely. Set
`initial_connect_retry` explicitly: `reconnect_*` keys alone do not enable
startup retry for C, C++, Rust, and Python pools.

`query_pool_min=0` stops a pool from prewarming a reader at startup. A
reader's first connection does not use the ingestion retry policy, so a
prewarmed reader fails pool construction while the server is down. Standalone
senders ignore the pool keys. For ingestion startup that does not block, use
`lazy_connect=true` instead, within the limits described under
[Connection pool](#pool-keys). See [Ingress reconnect](#reconnect-keys).

## Recipes {#recipes}

Goal-to-keys mapping. For complete connect-string templates, see
[Common patterns](#common-patterns). For per-key details (type, default,
caveats), follow the section links from the [Key index](#key-index).

| Goal                                              | Direction | Required keys                          | Optional / related                                                                          |
| ------------------------------------------------- | --------- | -------------------------------------- | ------------------------------------------------------------------------------------------- |
| Minimal connect string                            | both      | `addr`                                 | —                                                                                           |
| Enable TLS                                        | both      | `addr` with `wss` schema               | `tls_verify`, `tls_roots`, `tls_roots_password`                                             |
| Basic-auth credentials                            | both      | `username`, `password`                 | `auth_timeout_ms`                                                                           |
| Bearer-token credentials                          | both      | `token`                                | `auth_timeout_ms`                                                                           |
| Entra ID tokens that the client renews (Java)     | both      | `token_provider=azure`, `azure_resource` | `azure_credential`, `azure_client_id`                                                     |
| Auto-create tables and columns with OIDC (Java)   | ingress   | `owned_by`                             | [Group permissions](#owned-by) (QuestDB Enterprise)                                         |
| Multi-host failover                               | both      | `addr=h1,h2,…`                         | `target`, `zone`, `reconnect_*` (ingress), `failover_*` (egress)                            |
| Query only the primary (freshest data)            | egress    | `target=primary`                       | —                                                                                           |
| Query only replicas (offload primary)             | egress    | `target=replica`                       | —                                                                                           |
| Zone-aware routing with DR last-resort            | egress    | `zone=<id>`                            | `target`                                                                                    |
| Tune ingest batching                              | ingress   | —                                      | Clients with auto-flush: `auto_flush_rows`, `auto_flush_interval`, `auto_flush_bytes`       |
| Disable auto-flush (manual `flush()` only)        | ingress   | `auto_flush=off`                       | —                                                                                           |
| Memory-buffered ingest (no disk durability)       | ingress   | (omit `sf_dir`)                        | `init_buf_size`, `max_buf_size`                                                             |
| Durable store-and-forward ingest                  | ingress   | `sf_dir`                               | `sender_id`, `sf_max_segment_bytes`, `sf_max_total_bytes`, `sf_append_deadline_millis`              |
| Run multiple senders sharing one `sf_dir`         | ingress   | `sf_dir`, `sender_id`                  | unique `sender_id` per sender                                                               |
| Orphan recovery for crashed senders               | ingress   | `drain_orphans=on`                     | `max_background_drainers`                                                                   |
| Confirm rows are on the server's disk             | ingress   | `request_durable_ack=local`            | `durable_ack_keepalive_interval_millis`; the server needs adaptive durability mode              |
| Confirm rows reached replication storage          | ingress   | `request_durable_ack=replicated`       | `on` for QuestDB Enterprise 4.1.0 and earlier; `durable_ack_keepalive_interval_millis`      |
| Tune ingress reconnect backoff                    | ingress   | —                                      | `reconnect_initial_backoff_millis`, `reconnect_max_backoff_millis`, `reconnect_max_duration_millis`; set `initial_connect_retry` explicitly for portable startup behavior |
| Force fail-fast on initial connect                | ingress   | `initial_connect_retry=off`            | prevents implicit promotion in clients that apply it; C, C++, Rust, and Python pools never apply it |
| Retry initial connect in background               | ingress   | `initial_connect_retry=async`          | `reconnect_*`                                                                               |
| Fast `close()` without drain                      | ingress   | `close_flush_timeout_millis=0`         | —                                                                                           |
| Disable per-query egress failover                 | egress    | `failover=off`                         | —                                                                                           |
| Tune per-query egress failover                    | egress    | —                                      | `failover_max_attempts`, `failover_backoff_initial_ms`, `failover_backoff_max_ms`, `failover_max_duration_ms` |
| Configure async error inbox                       | both      | —                                      | `error_inbox_capacity`                                                                      |

## Protocols and transports {#protocols-and-transports}

*Applies to: ingress and egress.*

The schema prefix selects the QWP transport.

| Schema | Transport       | Default port | Notes                                                                                                                |
| ------ | --------------- | ------------ | -------------------------------------------------------------------------------------------------------------------- |
| `ws`   | WebSocket       | `9000`       | QWP over plain WebSocket. Use for development or trusted networks.                                                   |
| `wss`  | WebSocket + TLS | `9000`       | QWP over TLS-secured WebSocket. Recommended for production.                                                          |
| `udp`  | UDP             | `9007`       | Fire-and-forget metrics ingest, single table per datagram. |

The client applies the default port when `addr` omits `:port`. Note that
`wss` does **not** default to `443`: both `ws` and `wss` use `9000` unless
overridden.

QWP negotiates its protocol version during the WebSocket upgrade — clients
do not need to configure it.

## Authentication {#auth}

*Applies to: ingress and egress.*

QWP runs over WebSocket and uses HTTP-style credentials sent on the
WebSocket upgrade request.

- `username` — username for HTTP basic authentication. `user` is an accepted
  alias.
- `password` — password for HTTP basic authentication. `pass` is an accepted
  alias.
- `token` — bearer token sent as `Authorization: Bearer <token>`. Mutually
  exclusive with `username` / `password`. Token auth avoids the per-request
  overhead of basic auth and is the recommended path for Enterprise
  deployments.
- `auth_timeout_ms` — per-host upper bound on the upgrade response read.
  Does not cover the TLS handshake or reads after the WebSocket upgrade, which
  use OS or hard-coded defaults. Default: `15000` (15 s).
- `connect_timeout` — integer milliseconds, must be `> 0`. Applies to ingress
  and egress. Bounds the TCP connect phase for each endpoint, so a black-holed
  host in a multi-host `addr` no longer stalls the
  [endpoint walk](#failover-keys) until the OS connect timeout. Unset by
  default, except in the Node.js client, which defaults to `15000` and also
  applies it to the upgrade unless `auth_timeout_ms` is set.

**Mutual TLS (mTLS).** Not supported. The client validates the server's
certificate against a trust store but cannot present a client certificate;
the TLS handshake is server-authenticated only. `tls_roots` /
`tls_roots_password` configure server-cert trust, not client identity. Use
`token=<token>` or `username=` / `password=` for client authentication.

### Token providers {#token-providers}

*Applies to: ingress and egress.*

A fixed `token` does not follow credential rotation. A token provider supplies
a current bearer token for each connection, reconnect, and failover without
rebuilding the client. The C, C++, Rust, and Python clients accept providers
through their in-code APIs, not this configuration string:

- [C and C++](/docs/connect/clients/c-and-cpp/#rotating-bearer-tokens): native
  client 7.3.0 or later.
- [Rust](/docs/connect/clients/rust/#rotating-bearer-tokens): `questdb-rs` 7.3.0
  or later.
- [Python](/docs/connect/clients/python/#rotating-bearer-tokens): client 6.1.0
  or later.

These clients also support interactive
[OIDC device sign-in](/docs/security/oidc/#device-authorization-flow). A
provider cannot be combined with fixed `token`, `username`, or `password`
credentials, or with a second provider. The `token_provider`, `azure_resource`,
`azure_client_id`, and `azure_credential` keys below are rejected by these
clients on every connection-string scheme. Use `wss` for QWP or `https` for
ILP so the bearer token is encrypted in transit.

#### Java connection-string providers

The following provider keys are available in **Java client 1.3.11 or later
only**. Java can select an Azure provider from the connection string and
refresh its tokens in the background:

```
wss::addr=node-a:9000,node-b:9000;token_provider=azure;azure_resource=api://<application ID>;azure_credential=managed_identity;
```

- `token_provider` selects the provider. `azure` requests Microsoft Entra ID
  tokens through the Azure Identity library, and needs the
  `questdb-client-azure` artifact. Requires the `wss` schema. Cannot be
  combined with `token`, `username` / `password`, or a token provider that
  the application passes in code.
- `azure_resource` is required with `token_provider=azure`. It is the
  Application ID URI of the QuestDB application in Entra ID, such as
  `api://<application ID>`, or its application ID. The client requests tokens
  for the scope `<azure_resource>/.default`.
- `azure_credential` selects the Azure credential that requests the tokens:
  `default`, `managed_identity`, `workload_identity`, or `environment`, a
  service principal configured in environment variables. `default`, the
  default, is `DefaultAzureCredential`, a discovery chain meant for
  development. Name the credential in production.
- `azure_client_id` is the client ID of a user-assigned managed identity or of
  a workload identity. Cannot be combined with `azure_credential=environment`.

These keys contain no secret, so they are safe to log. Clients built from
equivalent connect strings share one provider in a process. See
[Token providers](/docs/connect/clients/java/#token-providers) in the Java
client reference.

### Grants on auto-created tables and columns {#owned-by}

*Applies to: ingress. The `owned_by` option is available in the Java client
1.3.13 or later only, with QuestDB Enterprise 4.2.2 or later.*

When ingestion creates a table or adds a column to an existing table, the
creator normally receives [all permissions on that table or column](/docs/security/rbac/#owner-grants)
with the `GRANT` option.
Set `owned_by` to direct those permissions to a user, group, or service
account instead, as with SQL [`OWNED BY`](/docs/query/sql/create-table/#owned-by).
QuestDB stores no owner: the entity named in `owned_by` receives ordinary
grants, which can be revoked like any other.

An [external (OIDC) user](/docs/security/oidc/#user-permissions) cannot
receive grants directly. To auto-create, it must name one of its mapped
QuestDB groups. It also needs `CREATE TABLE` for a new table or `ADD COLUMN`
on an existing table for a new column. Any of the user's groups can supply
that permission. For example, to direct the grants to `fxIngest`:

```
wss::addr=db.example.com:9000;token=<OIDC token>;owned_by=fxIngest;
```

A local user or service account may name itself or one of its groups. The
built-in admin may name any existing group, local user, or service account.

`owned_by` is unset by default. Java accepts it only on `ws` and `wss`.
For an external user on an older server or a client without `owned_by`, omit
the key. Create the tables and all required columns in advance and grant the
user's group `INSERT` on the tables. Writes to existing columns do not need
`owned_by`.

:::warning Upgrading to QuestDB Enterprise 4.2.2

This is a **server-side change affecting all QWP clients**, not only Java,
when authenticating as external (OIDC) users.

Before 4.2.2, QWP could add a column for an external user without issuing the
column grants. From 4.2.2, that write without `owned_by` fails with
`SECURITY_ERROR`. In Java, this stops the sender by default.

Create missing columns before
[upgrading](/docs/operations/upgrade/#upgrading-to-422).
Clients without `owned_by` support must continue using pre-created tables and
columns. Enable `owned_by` only after every node in `addr` runs Enterprise
4.2.2 or later.

:::

**At connect.** The Java sender requests `owned_by` on every WebSocket
upgrade, including reconnects and failovers. On a blocking initial connect:

- **Name refused (HTTP `403`).** Java stops trying endpoints and throws
  `QwpAuthFailedException`. When available, `getReason()` returns sanitized
  server text such as `owned_by refused: fxIngest does not exist`, also
  included as `[reason=…]` in the `auth-rejected:` message. The reason is
  best-effort: if a complete usable response body did not arrive with the
  headers, `getReason()` returns `null` and the suffix is absent. Servers that
  recognize the option but cannot issue grants (open source or Enterprise
  with access control disabled) also refuse it.
- **Name not confirmed (HTTP `101`).** Enterprise versions before 4.2.2
  ignore `owned_by`. If the `X-QWP-Owned-By` echo is missing or different and
  no other endpoint confirms it, Java throws `QwpOwnedByMismatchException`
  before sending data.

With `initial_connect_retry=async`, either startup failure reaches the
[Java error handler](/docs/connect/clients/java/#ingestion-errors) instead.
A live sender that has connected before keeps retrying these upgrade failures.
If it uses [store-and-forward](#sf-keys) and fails over to an older primary,
its backlog grows as the application appends rows. Orphan drainers instead
use a bounded retry policy for an unconfirmed name; see
[Store-and-forward replay](#owned-by-replay).

**At auto-create.** The server checks the name again before creating each
table or column. If the group was dropped or the principal may no longer
name it, that table or column is not created and the batch gets
`SECURITY_ERROR`. Java treats this batch error as `TERMINAL` by default:
the sender stops, not just the batch. An external user that omits `owned_by`
can connect, but its first auto-create fails the same way. The server message
includes `external users must name one of their groups as the owner of the tables and columns they auto-create, e.g. with the owned_by client option [user=<principal>]`.

For the request and response headers, see the
[QWP ingress protocol](/docs/connect/wire-protocols/qwp-ingress-websocket/#owner-of-auto-created-tables).

:::note QuestDB Enterprise

`owned_by` needs QuestDB Enterprise with access control. Try it with a
[free 30-day trial](https://questdb.com/enterprise/trial/).

:::

#### Store-and-forward replay {#owned-by-replay}

Replay uses the `owned_by` configured on the sender opening the replay
connection. Changing that setting on restart changes the recipient for tables
and columns first created during replay; it does not change existing grants.

With `drain_orphans=on`, the adopting sender uses **its own `owned_by`**, not
the original producer's value. For example, an adopter configured with
`owned_by=fxIngest` directs auto-create grants to `fxIngest` even when the
orphan came from a producer configured with a different recipient. Use the
same explicit recipient across senders that can adopt each other's
directories, or use separate `sf_dir` roots for different grant-recipient
policies. Distinct `sender_id` values prevent directory collisions but do not
preserve the original producer's grant policy during adoption.

An orphan drainer does not retry an unconfirmed name indefinitely, even if it
connected earlier. A missing or different `X-QWP-Owned-By` echo shares the
[capability-gap budget](/docs/connect/wire-protocols/qwp-client-behavior/#orphan-capability-gaps)
with unsupported durable acknowledgements. On exhaustion, the drainer retains
the queued data, writes `.failed` in the orphan directory, and stops replay.
Restoring server support alone does not resume that directory: fix the cause,
then [clear `.failed`](/docs/high-availability/store-and-forward/operating-and-tuning/#failed)
to make it eligible for the next orphan scan.

## TLS {#tls}

*Applies to: ingress and egress.*

Selecting the `wss` schema enables TLS.

- `tls_verify` — controls server certificate verification. Options: `on`,
  `unsafe_off`. Default: `on`. `unsafe_off` disables verification; **use
  only for testing** — bypassing verification makes the connection
  vulnerable to MITM attacks. **Mutually exclusive with `tls_roots`** — see
  below.
- `tls_roots` — path to a file of trusted root certificates, used instead
  of the system trust store. If omitted, the client uses the system default
  trust store. The accepted on-disk formats are client-specific:

  | Client | Formats accepted at `tls_roots` |
  |---|---|
  | Java | PEM (default, no password), JKS, PKCS#12 |
  | Rust, C, C++, Python | PEM (default), JKS, PKCS#12 |
  | .NET | PKCS#12 / PFX |
  | Node.js | PEM only; `tls_roots_password` is rejected |
  | Go | none — OS trust store only, both keys rejected at parse time |

- `tls_roots_password` — password for the `tls_roots` file. Required only for
  a JKS or PKCS#12 trust store; PEM needs no password. Setting it without
  `tls_roots` is an error.
- `tls_ca` — **Rust, C, C++, Python and Ruby only.** Selects the trust store
  when `tls_roots` is not set: `webpki_roots` (the bundled Mozilla roots),
  `os_roots` (the operating-system store), or `webpki_and_os_roots` (both).
  Default: `webpki_roots`; Python defaults to `webpki_and_os_roots`. In the
  Rust crate, `os_roots` needs the `tls-native-certs` feature. Setting
  `tls_roots` selects the file instead, so do not combine the two. Java, Go,
  .NET and Node.js reject `tls_ca` as an unknown key, and already start from
  the system or JVM trust store: leave it out of a connect string that other
  clients share.

:::caution `tls_roots` and `tls_verify=unsafe_off` cannot be combined

Supplying both is rejected at connect time:

```
tls_roots cannot be combined with tls_verify=unsafe_off; remove tls_verify to
use custom roots, or remove tls_roots to disable certificate validation
```

The two express opposite intents — one pins a private CA, the other switches
verification off entirely. Pick one. For a self-signed certificate in a test
environment, `tls_verify=unsafe_off` alone is enough; to actually validate
against your own CA, supply `tls_roots` and leave `tls_verify` at its default.

:::

PEM is the passwordless default path on Java, Rust, C, C++, Python, and
Node.js, so a private CA needs no `keytool` import:

```text
wss::addr=db.example.com:9000;tls_roots=/etc/ssl/ca.pem;
```

Existing JKS and PKCS#12 trust stores keep working through
`tls_roots_password`, and PKCS#12 now also loads on Java 8.

:::note Client support varies

The Go client verifies against the operating-system trust store only and
**rejects both keys at parse time**; to trust a private CA there, install it in
the host trust store. On Rust, C, C++ and Python, `tls_roots_password` switches
the file to a Java keystore and is QWP/WebSocket only: other transports keep
PEM as the sole format. The Node.js client accepts PEM only and rejects
`tls_roots_password`. Check the relevant
[client library page](/docs/connect/overview/#client-libraries) for
specifics.

QuestDB does not support mutual TLS (client certificates) — the server
does not negotiate client certificates regardless of client. See
[Authentication](#auth) for the supported credential paths.

:::

See also the [server-side TLS configuration](/docs/security/tls/).

## Auto-flushing {#auto-flush}

*Applies to: ingress.*

The client buffers rows in memory and flushes them to the server in batches.
For clients that implement auto-flushing, these keys control when the client
sends the buffer without an explicit `flush()` call. The three triggers below
act independently: whichever threshold trips first sends the batch.

- `auto_flush` — global enable. Options: `on`, `off`. Default where supported:
  `on`.
  When `off`, the application must call `flush()` explicitly to send
  buffered rows.
- `auto_flush_rows` — flush when the buffered row count reaches this
  threshold. Set to `off` to disable.
- `auto_flush_interval` — flush when this many milliseconds have elapsed
  since the first buffered row. The client evaluates the interval on the
  next `at()` / `flush()` call, not on a wall-clock timer. Set to `off` to
  disable.
- `auto_flush_bytes` — flush when the encode buffer reaches this byte
  size. Set to `off` to disable. Accepts
  [size suffixes](#size-suffixes).
  When set to a positive value, the
  client clamps the effective threshold down to 90% of the server-
  advertised `X-QWP-Max-Batch-Size` at handshake (one-way: the client
  keeps a configured value already below the advertised cap). The 10%
  margin absorbs encoding overhead such as schema and dict-delta bytes.
  Setting `off` opts out of byte-based auto-flush entirely — the
  handshake clamp does not re-enable it, and the application takes
  responsibility for not producing oversized batches. Older servers
  that do not advertise the header leave the configured value
  untouched.

**Defaults differ by client.** On `ws::` / `wss::`:

| Client | `auto_flush_rows` | `auto_flush_interval` | `auto_flush_bytes` |
| --- | --- | --- | --- |
| Java | `1000` | `100` ms | off (`0`) |
| Node.js, browser | `1000` | `100` ms | off (`0`) |
| Go | `1000` | `100` ms | `8m`, clamped as above |
| .NET | `1000` | `100` ms | `8m`, clamped as above |
| Python, Ruby: pooled client (`connect()`) | `1000` | `100` ms | 90% of the server-advertised batch size |
| Python: standalone `Sender` | `600` | `1000` ms | 90% of the server-advertised batch size |
| Ruby: standalone `Sender` | `600` | `1000` ms | off |
| Rust, C, C++ | not supported | not supported | not supported |

A Java application that assumes an 8 MiB byte trigger is active will size
batches expecting a flush that never fires.

On ILP over HTTP (`http::` / `https::`), clients that auto-flush default to
`75000` rows and `1000` ms. Java and Node.js reject `auto_flush_bytes` there,
Go rejects a nonzero value, and Python and .NET accept it (default off).

:::note Rust support

The Rust client currently does not implement auto-flushing. It accepts
`auto_flush=off` for compatibility and rejects `auto_flush=on`,
`auto_flush_rows`, `auto_flush_interval`, and `auto_flush_bytes`. Rust
applications must call `flush()` explicitly; see the
[Rust client page](/docs/connect/clients/rust/#sending-data-column-major).

:::

:::note Node.js support

The Node.js client rejects `off` for `auto_flush_rows` and
`auto_flush_interval`. Set either to `0` to disable that trigger.
`auto_flush_bytes=off` is accepted. See the
[Node.js client page](/docs/connect/clients/nodejs/#auto-flush).

:::

## Buffer sizing {#buffer}

*Applies to: ingress (encode buffer).*

These keys control the in-memory row buffer that the client uses before
flushing.

- `init_buf_size` — initial buffer size in bytes. Default: `65536`
  (64 KiB). Accepts [size suffixes](#size-suffixes).
- `max_buf_size` — maximum buffer size; the buffer grows up to this cap.
  Default: `104857600` (100 MiB). Accepts size suffixes.
- `max_name_len` — maximum allowed length of a table or column name in
  bytes. Default: `127`.
- `max_datagram_size` — UDP only. Maximum datagram size; defaults to a
  value below typical Ethernet MTU.

### Size suffixes {#size-suffixes}

Size-typed values (`init_buf_size`, `max_buf_size`, `sf_max_segment_bytes`,
`sf_max_total_bytes`) accept JVM-style unit suffixes. Suffixes are
case-insensitive and 1024-based, matching `-Xmx` conventions:

| Suffix         | Meaning           | Example      |
| -------------- | ----------------- | ------------ |
| *(none)*       | bytes             | `65536`      |
| `k` or `kb`    | KiB (× 1024)      | `64k`        |
| `m` or `mb`    | MiB (× 1024²)     | `4m`, `4mb`  |
| `g` or `gb`    | GiB (× 1024³)     | `1g`, `10gb` |
| `t` or `tb`    | TiB (× 1024⁴)     | `1t`         |

The Node.js client accepts the single-letter suffixes only: `4m` works,
`4mb` is rejected.

## Multi-host failover {#failover-keys}

*Applies to: ingress and egress. The [Role filter and zone preference](#role-filter-and-zone-preference)
sub-section is egress only.*

:::note QuestDB Enterprise

Multi-host failover requires QuestDB Enterprise. OSS is single-node — there
is no secondary server to fail over to.

Try it with a [free 30-day trial](https://questdb.com/enterprise/trial/).
:::

The connect string accepts multiple `host:port` pairs in `addr`. The
parser accepts two syntaxes and accumulates entries across both:

```
wss::addr=node-a:9000,node-b:9000,node-c:9000;
```

```
ws::addr=node-a:9000;addr=node-b:9000;addr=node-c:9000;
```

The parser rejects empty entries (`,,`, or leading / trailing commas), and
also rejects a **duplicate** `host:port` — listing the same endpoint twice
fails at connect time with `duplicate addr entry: <host:port>`. This catches
the common case of templating an address list that collapses to the same node,
which would otherwise silently halve your effective failover breadth.

The I/O loop rotates through the endpoints on every reconnect attempt
within a single outage budget. When the server rejects the connection
because the current host is in the wrong role, the client treats it as
failover input and immediately tries the next endpoint without waiting for
backoff.

### Role filter and zone preference

Both `target` and `zone` apply to **egress only**. QuestDB is currently a
single-primary cluster: ingress automatically follows the primary across
the host list and adapts when the primary moves to another node. Ingress
silently accepts these keys and ignores them.

- `target` — server-role filter applied per endpoint after the upgrade
  reads `SERVER_INFO`. Options:
  - `any` (default) — no preference; route to any healthy endpoint.
  - `primary` — route only to the writer. Use when queries must see the
    most recent data; replicas are eventually consistent and may lag the
    primary.
  - `replica` — route only to replicas. Use for historical or analytical
    queries to avoid contending with the ingest traffic the primary is
    handling.

  The client skips endpoints whose role does not match the filter.

- `zone` — client zone identifier (opaque, case-insensitive — e.g.
  `eu-west-1a`, `dc-amsterdam`). When set, egress prefers endpoints whose
  server-advertised `zone_id` matches the client's. Mismatched-zone
  endpoints — typically a remote DR replica — drop to a lower priority
  tier; the client routes to them only as a last resort, when every
  same-zone endpoint is unhealthy. With `target=primary`, zone preference
  collapses: the writer is followed regardless of zone.

[Client failover](/docs/high-availability/client-failover/concepts/)
documents the full behavioural model — host picker policy, host-health
states, error classification, and backoff schedule. The
[High Availability section](/docs/high-availability/overview/) covers
server-side HA separately.

Related: [Reconnect and failover](#reconnect-keys),
[Store-and-forward](#sf-keys).

:::warning Enable DEDUP on tables ingested through failover

On unplanned failover — when the primary dies before issuing a durable
ACK — the client replays unacknowledged rows against the new primary.
Without [DEDUP](/docs/concepts/deduplication/) on the target table, those
replays can produce duplicate rows. Tables ingested through a multi-host
failover connect string **must** declare `DEDUP UPSERT KEYS(...)` or
`DEDUP SKIP KEYS(...)` covering row identity. See [Delivery semantics](/docs/concepts/delivery-semantics/)
for the full at-least-once / exactly-once model.

:::

## Store-and-forward {#sf-keys}

*Applies to: ingress.*

Store-and-forward (SF) keeps rows the server hasn't acknowledged yet on disk,
so they survive a lost connection and a client restart. It is available on
QWP / WebSocket and is off by default. A flush sends its rows to the server as
one batch. A flush too large for one batch is split into several or rejected,
depending on the client and the API. With SF, the client first writes each
batch to a segment file on disk, and deletes a segment once the server has
acknowledged every batch in it. If the connection drops, the client
reconnects on its own and replays what is still on disk. After a process
restart, a new sender with the same `sf_dir` and `sender_id` replays it; see
[Sender restart and replay](#sender-restart-and-replay).

To enable SF mode, set `sf_dir`. Without it, the client runs in memory-only
mode: unacknowledged rows stay in RAM, so they survive a lost connection but
not a process restart.

Clients differ in which of these keys and values they accept, and in what
they do with a key that has no effect without `sf_dir`. Your
[client's page](/docs/connect/overview/#client-libraries) lists the
differences.

### Storage

- `sf_dir` — parent directory for sender directories. Each sender keeps its
  store-and-forward data in its own sender directory, `<sf_dir>/<sender_id>/`.
  Required for SF mode; omit for memory-only mode. Path handling:
  - Taken verbatim. Absolute paths recommended for production; relative
    paths resolve against the process working directory.
  - The client does **not** expand shell-style syntax such as `~`.
  - The client creates the leaf directory if it is missing, but the parent
    must already exist — it does not create paths recursively.
- `sender_id` — name of the sender directory, used verbatim. Allowed
  characters: letters, digits, `_`, `-`. No path separators, no `.`, no
  spaces. Only one sender can use a sender directory at a time: a second
  sender with the same `sf_dir` and `sender_id` fails immediately with an
  in-use error. Default: `default`.
  For pooled senders, `sender_id` is a name prefix: the pool gives each pooled
  sender its own directory, named after `sender_id`, and your client's page
  gives the exact name. Pools that share an `sf_dir` need distinct
  `sender_id` values.
- `sf_durability` — when the client should force store-and-forward data to
  stable storage. Not every client accepts every value; see your client's
  page. Values:

  - `memory` (default) — the client writes queued rows to segment files under
    `sf_dir` but doesn't force each write to disk. Queued rows survive a
    process crash, but a host crash can lose rows that hadn't reached the disk
    yet. Some clients force data to disk at certain points, which narrows that
    loss; their pages give the details. `memory` doesn't mean memory-only
    mode; for that, omit `sf_dir`.
  - `periodic` — the client also forces the segment files to stable storage in
    the background every `sf_sync_interval_millis`. Reach for it when you must
    survive host loss. Requires `sf_dir`.
  - `append` — the client forces each flush's rows to stable storage before
    the flush completes.
  - `flush` — reserved; clients reject it.
- `sf_sync_interval_millis` — how often `sf_durability=periodic` forces the
  segment files to stable storage. Default: `5000`. Requires
  `sf_durability=periodic`; rejected otherwise. The configured interval is a
  floor, since scheduler and storage latency add to it.
- `sf_max_segment_bytes` — size of each segment file; the client starts a new
  segment when the current one is full. Each batch must fit in one segment.
  Default: `4 MiB` (`4m`). Accepts [size suffixes](#size-suffixes).
- `sf_max_total_bytes` — cap on the unacknowledged data the client holds: on
  disk in SF mode, in RAM in memory-only mode. When the cap is reached, a
  flush, including an automatic flush during a row call, waits until server
  acknowledgements free space; see `sf_append_deadline_millis`. Defaults:
  `10 GiB` (`10g`) in SF mode, `128 MiB` (`128m`) in memory-only mode.
  Accepts size suffixes.

### Sender restart and replay

SF keeps unacknowledged rows in the sender directory, `<sf_dir>/<sender_id>/`,
along with the ack watermark, which records how far the server has
acknowledged them.

**Sender creation triggers recovery.** When the application creates a
sender, the client reads the on-disk state under `sf_dir` before returning
the sender. No separate process is involved: recovery is part of creating
the sender.

To resume from the previous session's buffer after a restart — clean
exit, SIGKILL, host crash, or reboot — create a new sender with the
**same** `sf_dir` and `sender_id`:

1. The new sender locks the sender directory. If the previous process is
   still running, creating the new sender fails immediately with an in-use
   error. Whether a crashed process leaves its lock behind depends on the
   client; see
   [Lock collisions in practice](/docs/high-availability/store-and-forward/operating-and-tuning/#lock-collisions-in-practice)
   and your client's page.
2. Recovery reads the persisted ack watermark and replays every on-disk
   segment past it against the server. Replay runs in the background while
   the application keeps adding rows; it doesn't block the application.

If `sf_dir` is a relative path, ensure the process resolves it the same
way after restart (typically: use an absolute path).

For a *different* sender to pick up an **abandoned** sender directory — the
original is never coming back — see [Orphan recovery](#orphan-recovery) below.

**At-least-once delivery.** Replay can re-send rows the server already
accepted if their acknowledgement hadn't reached the previous sender before
it stopped.
To prevent duplicate rows in the target table, declare
[DEDUP](/docs/concepts/deduplication/) `UPSERT KEYS(...)` or `SKIP KEYS(...)`
covering row identity. See [Delivery semantics](/docs/concepts/delivery-semantics/) for
the full model and recipe.

### Backpressure

- `sf_append_deadline_millis` — maximum time a flush waits for space when
  `sf_max_total_bytes` is reached. If the deadline passes, the call fails with
  an error. Default: `30000` (30 s).

### Orphan recovery

When `drain_orphans=on`, the new sender scans `<sf_dir>/*` at startup for
other sender directories that are unlocked and still contain unacknowledged
rows (orphans). The scan runs as part of creating the sender, alongside the
recovery of its own directory above. The sender locks each orphan, sends its
rows on a separate connection, and releases it. **Several orphans drain in
parallel**, up to `max_background_drainers` at a time.

In Java, orphan replay uses the adopting sender's `owned_by`, not the original
producer's value. See [Store-and-forward replay](#owned-by-replay) before
sharing a root between producers with different grant recipients.

- `drain_orphans` — `on` sends the rows of orphans in the background.
  Default: `off`.
- `max_background_drainers` — maximum number of orphans drained at the same
  time. Default: `4`.

For delivery guarantees, DEDUP requirements, how disk space is freed, and
other tradeoffs, see
[Store-and-forward concepts](/docs/high-availability/store-and-forward/concepts/).

## Reconnect and failover {#reconnect-keys}

*Applies to: ingress and egress (separate key families).*

QWP / WebSocket has two distinct recovery loops, each with its own knob
family. The **ingress** cursor-engine reconnect loop runs continuously for
the lifetime of the sender. The **egress** per-`Execute()` failover loop
runs once per query.

### Ingress reconnect

These keys control the cursor-engine reconnect loop used by QWP ingest.
SF mode and memory-only mode share the same loop. A **running** sender
retries a transport outage indefinitely with capped exponential backoff —
there is no wall-clock give-up: the whole point of the buffering
architecture is that a producer survives an arbitrarily long outage.

- `reconnect_initial_backoff_millis` — initial wait between reconnect
  attempts. Backoff grows exponentially up to `reconnect_max_backoff_millis`.
  Default: `100`.
- `reconnect_max_backoff_millis` — cap on per-attempt backoff.
  Default: `5000` (5 s).
- `reconnect_max_duration_millis` — time budget for the **blocking sync
  initial connect** (`initial_connect_retry=on`): once exceeded, the
  constructor gives up and returns the error. The running loop and the
  `async` initial connect never consult it. Default: `300000` (5 min).
- `initial_connect_retry` — whether the client retries the initial connect
  attempt on failure.
  - `off` (default, alias `false`) — fail fast on initial connect failure.
  - `on` (aliases `sync`, `true`) — retry synchronously on the user
    thread, up to `reconnect_max_duration_millis`.
  - `async` — return the `Sender` immediately; the I/O thread retries in
    the background indefinitely. Terminal startup failures reach the error
    inbox, including authentication rejections, durable-ack mismatches, and,
    in Java, a refused or unconfirmed [`owned_by`](#owned-by).

  **Implicit promotion is client-specific.** Some clients, including Java
  and standalone C, C++, Rust, and Python senders, promote the mode to `on`
  when an explicit `reconnect_*` key is set without an
  `initial_connect_retry` mode. C, C++, Rust, and Python pools do **not**
  apply that promotion: they honor only an explicitly set mode and otherwise
  fail fast. Set `initial_connect_retry=on` explicitly for blocking ingestion
  startup retry, or `off` to retain fail-fast behavior while tuning backoff.
  A pool with `lazy_connect` on accepts only `async` or no mode. Neither `on`
  nor `async` changes reader prewarming: a nonzero `query_pool_min` still
  creates readers synchronously and can fail pool construction.
- `close_flush_timeout_millis` — `close()` blocks up to this many
  milliseconds waiting for buffered rows to drain. Set to `0` or `-1` for
  fast close (skip the drain). **The default differs by client**: `60000`
  (60 s) on Java and .NET, `5000` (5 s) on Rust, C, C++ and Python, which
  share the same Rust core, and `5000` on Node.js.

  This is the shutdown data-loss window. Setting it to `0` skips the drain
  entirely: in memory-only mode, un-ACKed batches are lost on every clean
  shutdown; in SF mode they stay in the sender directory for the next sender.

Upgrade rejections have client- and phase-specific retry policies:

- In C, C++, and Rust **7.3.0 or later**, and Python **6.1.0 or later**, an
  HTTP `401` / `403` stops a sender that has not connected yet, in every
  `initial_connect_retry` mode, including `async` and pools with
  `lazy_connect` on. A sender that has connected keeps retrying those
  rejections with capped backoff, even with fixed credentials, retaining
  unacknowledged rows. Each rejection ends the current endpoint walk, not the
  sender's reconnect loop, and is reported as `auth_failed` / `AuthFailed`.
  Like Java, these clients treat an upgrade response with an unsupported QWP
  version as a transport failure of that endpoint. A durable-ack capability
  mismatch (`ProtocolVersionError`) stays terminal, even for a sender that
  has connected, once every endpoint refuses the requested tiers.
- Java treats a version mismatch like a transport failure to ride out a
  rolling upgrade. Authentication rejections, an HTTP `403` refusing
  `owned_by`, a missing or different `owned_by` echo, a durable-ack mismatch,
  and a non-101 upgrade without a role hint are terminal only before the
  sender first connects. Once connected, it retries all of them and reports
  each failed attempt in its connection health; rejections other than a
  version mismatch also reach its error handler.
- A Node.js sender using store-and-forward or `initial_connect_retry=async`
  also retries upgrade rejections once it has connected, reporting each
  failed attempt as a connection event.

Do not assume that an authentication exception makes all upgrade failures
retryable. For the full phase table, browser behavior, and orphan drainers,
see
[Authentication failures and token providers](/docs/connect/wire-protocols/qwp-client-behavior/#authentication-failures-and-token-providers).
For Java, see also
[How the client handles token failures](/docs/connect/clients/java/#how-the-client-handles-token-failures).

### Egress failover {#egress-failover}

These keys control the per-`Execute()` reconnect loop on the QWP query
client. Each query has its own budget; the loop resets between queries.
Requires QuestDB Enterprise (multi-host).

- `failover` — master switch. `on` (default) or `off`. When `off`,
  transport errors surface directly through `onError` without retry.
- `failover_max_attempts` — cap on reconnects per `Execute()` (initial
  attempt + `N − 1` failovers). Default: `8`.
- `failover_backoff_initial_ms` — first post-failure sleep. Default: `50`.
- `failover_backoff_max_ms` — cap on per-attempt sleep. Default: `1000`
  (1 s).
- `failover_max_duration_ms` — total wall-clock budget per `Execute()`.
  Default: `30000` (30 s). Set to `0` for unbounded.

## Durable ACK {#durable-ack}

*Applies to: ingress. The values `local`, `replicated`, and `local,replicated`
need the Java client after 1.3.11, or the C, C++, and Rust clients after
7.2.1. Other clients accept `on` and `off`.*

By default, a sender releases its copy of each batch once the server's OK
response confirms the commit. An OK does not by itself mean that the commit is
on the disk: that depends on the server's
[commit mode](/docs/concepts/durability/#commit-modes). With `request_durable_ack`, the
sender keeps each batch until the server confirms that it reached the requested
durability, and sends it again after a reconnect if the server lost it.

- `local`: the commit is on the server's disk. Needs a server in adaptive commit
  mode.
- `replicated`: the commit reached the replication object store. Needs a
  QuestDB Enterprise primary with replication.
- `local,replicated`: both. Needs a QuestDB Enterprise primary with replication
  in adaptive durability mode.
- `on`: the original name of `replicated`, and the only value QuestDB
  Enterprise 4.1.0 and earlier accept.
- `off` (default): no durable confirmation.

What each tier protects against, and what the server needs, is in
[Durable acknowledgements](/docs/concepts/durability/#durable-acknowledgements).

The server grants every requested tier or none. When it cannot, for example when
a server that is not in adaptive durability mode is asked for `local`, the
connection fails at once with a durable-ack mismatch, instead of leaving the
sender waiting for confirmations that never come. Durable acknowledgements work
only on WebSocket transports.

:::note QuestDB Enterprise

`replicated`, `local,replicated`, and `on` need QuestDB Enterprise with
replication. Try it with a [free 30-day trial](https://questdb.com/enterprise/trial/).

:::

- `durable_ack_keepalive_interval_millis`: how often the sender sends a
  WebSocket PING while confirmations are pending and it has nothing else to
  send. The server sends confirmations only while it handles inbound traffic,
  so the ping keeps them coming. Default: `200` (ms). Set to `0` or a negative
  value to disable.

See [Durability and commit modes](/docs/concepts/durability/#durable-acknowledgements)
for what each tier protects, and the
[QWP ingress protocol](/docs/connect/wire-protocols/qwp-ingress-websocket/#durable-acknowledgement)
for the wire format.

## Query client keys {#egress-keys}

*Applies to: egress (query client).*

The QWP query client's connect string (the egress / `QwpQueryClient`
path) accepts these keys. The Sender (ingress) silently consumes the same
keys so that the Sender and the `QwpQueryClient` can share a single
connect string without an "unknown configuration key" error — the Sender
does not interpret the values. Range, enum, and type checks happen on the
egress side; the Sender silently accepts even a value the
`QwpQueryClient` parser would reject.

- `compression` — result-batch compression the client advertises. Options:
  `raw` (default — no compression; the client omits the accept-encoding
  header, so pre-compression servers see an unchanged handshake), `zstd`
  (demand zstd), `auto` (accept zstd if the server offers it).
- `compression_level` — zstd level hint. Range `1`–`22` (server clamps to
  `1`–`9`). Default `1` — the cheapest server-side CPU; raise it if you
  measure a meaningful ratio improvement on your payload and the server has
  the headroom. Ignored when `compression=raw`.
- `initial_credit` — byte-credit flow-control budget. `0` (default) means
  unbounded: the server streams as fast as the network allows. Set a
  non-zero budget to bound server push on a memory-constrained client.
- `max_batch_rows` — upper bound on rows per result batch. Range
  `1`-`1048576`; out-of-range values fail at parse time. Defaults to the
  server's own limit when unset.
- `client_id` — free-form client identifier sent on the upgrade as
  `X-QWP-Client-Id`, for example `java/1.0.2`. Default is client-specific.
- `query_close_timeout_ms` — bounds the close-path cleanup drain (closing a
  cursor mid-result-set, breaking out of iteration) before the client
  declares the connection desynced and discards it. Positive integer
  milliseconds; default `5000` (5 s).
- `query_timeout_ms` — default per-query server timeout in milliseconds,
  overriding `query.timeout` via `QUERY_FLAG_TIMEOUT` when the server
  advertises `CAP_QUERY_TIMEOUT`. Non-negative 64-bit signed integer
  milliseconds (`0` to `2^63 - 1`); default `0` (use the server's default).
  Individual queries can override or clear (`0`) it via the per-query timeout
  API. Not yet supported by the Go or .NET clients. The Node.js client applies
  it as a client-side cancel timer (capped at `2,147,483,647` ms); see
  [Node.js cancellation and timeouts](/docs/connect/clients/nodejs/#cancellation-and-timeouts).
  See [Per-query timeout](/docs/connect/wire-protocols/qwp-egress-websocket/#per-query-timeout)
  and
  [Per-query timeout behaviour](/docs/connect/wire-protocols/qwp-client-behavior/#per-query-timeout).
- `server_info_timeout_ms` — **Go client only; other clients reject it,** so
  leave it out of a connect string shared with them. How long the client waits
  for the server's `SERVER_INFO` message after the WebSocket upgrade. Positive
  integer milliseconds; default `5000` (5 s).
- `replay_exec` — **Go client only; other clients reject it,** so leave it out
  of a connect string shared with them. Whether `Exec` runs a statement again
  after the connection fails mid-statement. `off` (default) returns the error
  instead, because the server may already have applied the statement. Set it
  to `on` only if your statements are safe to run twice. It doesn't affect
  `Query`, which always resends; see
  [Go query failover](/docs/connect/clients/go/#query-failover).
- `buffer_pool_size` — number of decoded result-batch buffers the I/O
  thread keeps in rotation. Sets the in-flight window between the
  receive/decode loop and the user's `onBatch` callback: the I/O thread
  decodes at most this many batches ahead of the consumer. Default: `4`.
  Minimum: `1`
  (no read-ahead — the I/O thread waits for each `releaseBuffer()` call
  before decoding the next batch). Each buffer reserves about 64 KiB of
  native scratch, so raising the value grows pinned memory linearly. When
  the pool drains, the I/O thread parks and the TCP receive window closes,
  applying back-pressure to the server. Set it before `connect()`.

Equivalent options exist on the query client's builder API (for example,
`WithQwpQueryCompression`, `WithQwpQueryCompressionLevel`,
`WithQwpQueryInitialCredit` in the Go client). See the
[client library page](/docs/connect/overview/#client-libraries) for the
per-language names.

## Connection pool {#pool-keys}

*Applies to: the pooled facade (`QuestDB.connect`, `questdb::pool`,
`QuestDb::connect`, `questdb.connect`, `qdb.NewQuestDB`,
`QuestDBClient.Connect`, `connectQwpNodeClient`).*

Every client now leads with a pooled facade, so these keys are a first-contact
concern. The `Sender` and query-client parsers accept and ignore them; the
facade reads them off the string. Each has an equivalent builder setter, and an
explicit setter always wins over the string.

- `sender_pool_min` — senders kept open even when idle. `0` lets the pool close
  them all. Default: `1`.
- `sender_pool_max` — maximum senders the pool opens. Default: `4`.
- `query_pool_min` — query clients kept open even when idle. Default: `1`,
  or `0` when `lazy_connect` is on.
- `query_pool_max` — maximum query clients the pool opens, which also caps
  total in-flight queries. Default: `4`.
- `acquire_timeout_ms` — how long a borrow waits for a free connection once the
  pool is at `max`, before throwing. Default: `5000`.
- `idle_timeout_ms` — how long an unused connection stays open before the
  housekeeper closes it, never going below `min`. `0` keeps idle connections
  forever. Default: `60000`.
- `max_lifetime_ms` — maximum age of a connection; the housekeeper closes and
  reopens older ones once idle. `0` means no age limit. Default: `1800000`
  (30 min). The Node.js client applies it only to idle connections above
  `sender_pool_min` and `query_pool_min`, and closes them without opening
  replacements.
- `housekeeper_interval_ms` — how often the housekeeper checks for idle and
  over-age connections. Default: `5000`.
- `lazy_connect` — when `on`, building the pool opens no connection, so it
  succeeds against a server that is down. Depending on the client, senders
  connect in the background or on first use, and query clients connect on
  first use. It also defaults `query_pool_min` to `0`. Leave
  `initial_connect_retry` unset or set it to `async`, and leave
  `query_pool_min` unset or set it to `0`: the Java, Go, .NET, Node.js, C,
  C++, Rust, and Python clients reject other values as a configuration
  conflict. To block until the server is reachable instead, set
  `initial_connect_retry=on`; see
  [Tolerate a slow or restarting server at startup](#tolerate-a-slow-or-restarting-server-at-startup).
  Default: `off`.

## Error handling {#error-handling}

*Applies to: ingress and egress.*

The QWP / WebSocket I/O loop reports errors via an asynchronous inbox
consumed by the application.

- `error_inbox_capacity` — bounded capacity for async error notifications.
  Must be ≥ `16`. Overflow drops the oldest entry and bumps a
  `droppedErrorNotifications` counter. Default: `256`.

:::caution Accepted, but not applied by every client

Every client's parser accepts the six `on_*_error` keys below, but only
clients that implement the policy layer act on them. **In the Java reference
client and the Node.js client they are currently accepted no-ops** — setting
`on_write_error=retriable_other` parses cleanly and changes nothing. .NET does
implement them, via `SenderErrorPolicy` and `SenderErrorCategory`. The
category table and precedence model below describe the target contract.

:::

The following per-category keys select the **error policy** for each class
of server rejection. There is **no drop policy**: the client never silently
discards data. The client either replays a rejected batch — `retriable`
recycles the connection and replays from the acknowledged watermark;
`retriable_other` does the same but rotates to the next endpoint (the node
cannot serve writes at all) — or halts loudly with the bytes preserved in
the store-and-forward log (`terminal`). If the server keeps rejecting the same
[batch](#sf-keys) with no ack progress, the sender records a terminal error
after `max_frame_rejections` rejections (default `4`). The protocol calls a
batch a *frame*, hence the key's name.

- `on_server_error` — global default for server rejections.
  Accepts `auto` \| `terminal` \| `retriable` \| `retriable_other`.
  Default: `auto` (applies the built-in per-category defaults listed below).
- `on_schema_error` — schema-validation errors. Default: `terminal`
  (deterministic under byte-identical replay).
- `on_parse_error` — malformed-payload errors. Default: `terminal`.
- `on_internal_error` — unexpected server-side faults. Default: `retriable`.
- `on_security_error` — ACL denial on a writable node. Default: `terminal`.
- `on_write_error` — transient write failures (disk pressure, suspended
  table). Default: `retriable`.
- `max_frame_rejections` — number of consecutive server rejections
  (retriable NACK, or non-orderly close after a send) of the same batch, the
  oldest one the server hasn't accepted yet, with no OK acknowledgement in
  between, before the sender records a terminal error instead of replaying
  forever. Integer ≥ 1; default `4`.
- `poison_min_escalation_window_millis` — minimum time the same batch must
  keep being rejected before `max_frame_rejections` makes the error terminal,
  so a brief outage that rejects a few batches can clear first. An OK
  acknowledgement for that batch resets the count. `0` escalates as soon as
  `max_frame_rejections` is reached. Default `5000`. The Go client doesn't
  accept this key.

**Resolution precedence**, from highest to lowest (as documented on
`SenderError.Policy`):

1. Builder error-policy resolver — full programmatic control.
2. Builder per-category policy override.
3. The connect-string per-category key (e.g. `on_schema_error`) — overrides
   the global default when set.
4. `on_server_error` — the global default; when left at `auto` the built-in
   per-category defaults above apply.

`PROTOCOL_VIOLATION` is always terminal and `UNKNOWN` always retriable (fail
open: a status byte from a newer server degrades to retry, not to a dead
sender); neither can be overridden. Per-client wiring of the override surface
may lag the spec — check your client's documentation for which of the
resolver / per-category / connect-string layers it exposes. For the full
model see the
[NACK policy design](https://github.com/questdb/java-questdb-client/blob/main/design/qwp-nack-policy-v2.md)
and the `SenderError.Policy` docs in the client source.

## Key index {#key-index}

Alphabetical list of every option. The Section column links to the full
description and behaviour notes.

| Key                                     | Type                          | Default                       | Section                                                       |
| --------------------------------------- | ----------------------------- | ----------------------------- | ------------------------------------------------------------- |
| `acquire_timeout_ms`                    | int (ms)                      | `5000`                        | [Connection pool](#pool-keys)                                 |
| `addr`                                  | `host:port[,host:port…]`      | required                      | [Multi-host failover](#failover-keys)                         |
| `auth_timeout_ms`                       | int (ms)                      | `15000`                       | [Authentication](#auth)                                       |
| `auto_flush`                            | enum (`on` / `off`)           | `on` (Rust: only `off`)       | [Auto-flushing](#auto-flush)                                  |
| `auto_flush_bytes`                      | size                          | varies by client (Rust: rejected) | [Auto-flushing](#auto-flush)                              |
| `auto_flush_interval`                   | int (ms) / `off`              | varies by client (Rust: rejected) | [Auto-flushing](#auto-flush)                              |
| `auto_flush_rows`                       | int / `off`                   | varies by client (Rust: rejected) | [Auto-flushing](#auto-flush)                              |
| `azure_client_id`                       | string                        | unset                         | [Token providers](#token-providers) (Java only)               |
| `azure_credential`                      | enum (`default` / `managed_identity` / `workload_identity` / `environment`) | `default` | [Token providers](#token-providers) (Java only) |
| `azure_resource`                        | string                        | unset (required with `token_provider=azure`) | [Token providers](#token-providers) (Java only) |
| `buffer_pool_size`                      | int (≥ 1)                     | `4`                           | [Query client keys](#egress-keys)                             |
| `catch_up_cap_gap_min_escalation_window_millis` | int (ms)              | `300000` (5 min)              | [Store-and-forward](#sf-keys)                                 |
| `client_id`                             | string                        | client-specific               | [Query client keys](#egress-keys)                             |
| `close_flush_timeout_millis`            | int (ms)                      | Java/.NET `60000` / Rust, C, C++, Python, Node.js `5000` | [Ingress reconnect](#reconnect-keys) |
| `compression`                           | enum (`raw` / `zstd` / `auto`) | `raw`                        | [Query client keys](#egress-keys)                             |
| `compression_level`                     | int (`1`–`22`)                | `1`                           | [Query client keys](#egress-keys)                             |
| `connect_timeout`                       | int (ms, `> 0`)               | unset (Node.js: `15000`)      | [Authentication](#auth)                                       |
| `connection_listener_inbox_capacity`    | int (≥ 1)                     | `64` (Java, Node.js) · `256` (Go, .NET) · not supported by Rust, C/C++, Python | [Error handling](#error-handling) |
| `drain_orphans`                         | enum (`on` / `off`)           | `off`                         | [Store-and-forward](#sf-keys)                                 |
| `durable_ack_keepalive_interval_millis` | int (ms)                      | `200`                         | [Durable ACK](#durable-ack)                                   |
| `error_inbox_capacity`                  | int (≥ 16)                    | `256`                         | [Error handling](#error-handling)                             |
| `failover`                              | enum (`on` / `off`)           | `on`                          | [Egress failover](#reconnect-keys)                            |
| `failover_backoff_initial_ms`           | int (ms)                      | `50`                          | [Egress failover](#reconnect-keys)                            |
| `failover_backoff_max_ms`               | int (ms)                      | `1000`                        | [Egress failover](#reconnect-keys)                            |
| `failover_max_attempts`                 | int                           | `8`                           | [Egress failover](#reconnect-keys)                            |
| `failover_max_duration_ms`              | int (ms)                      | `30000`                       | [Egress failover](#reconnect-keys)                            |
| `init_buf_size`                         | size                          | `65536` (64 KiB)              | [Buffer sizing](#buffer)                                      |
| `initial_connect_retry`                 | enum (`off` / `on` / `async`) | `off`; implicit promotion is client-specific and never applies to C, C++, Rust, or Python pools | [Ingress reconnect](#reconnect-keys)                          |
| `initial_credit`                        | int (bytes)                   | `0` (unbounded)               | [Query client keys](#egress-keys)                             |
| `housekeeper_interval_ms`               | int (ms)                      | `5000`                        | [Connection pool](#pool-keys)                                 |
| `idle_timeout_ms`                       | int (ms)                      | `60000` (`0` ⇒ infinite)      | [Connection pool](#pool-keys)                                 |
| `lazy_connect`                          | enum (`on` / `off`)           | `off`                         | [Connection pool](#pool-keys)                                 |
| `max_background_drainers`               | int                           | `4`                           | [Store-and-forward](#sf-keys)                                 |
| `max_batch_rows`                        | int (`1`–`1048576`)           | server default                | [Query client keys](#egress-keys)                             |
| `max_lifetime_ms`                       | int (ms)                      | `1800000` (`0` ⇒ infinite)    | [Connection pool](#pool-keys)                                 |
| `max_buf_size`                          | size                          | `104857600` (100 MiB)         | [Buffer sizing](#buffer)                                      |
| `max_datagram_size`                     | size                          | (UDP) below typical MTU       | [Buffer sizing](#buffer)                                      |
| `max_name_len`                          | int                           | `127`                         | [Buffer sizing](#buffer)                                      |
| `max_frame_rejections`                  | int (≥ 1)                     | `4`                           | [Error handling](#error-handling)                             |
| `on_internal_error`                     | enum                          | `retriable`                   | [Error handling](#error-handling)                             |
| `on_parse_error`                        | enum                          | `terminal`                    | [Error handling](#error-handling)                             |
| `on_schema_error`                       | enum                          | `terminal`                    | [Error handling](#error-handling)                             |
| `on_security_error`                     | enum                          | `terminal`                    | [Error handling](#error-handling)                             |
| `on_server_error`                       | enum                          | `auto`                        | [Error handling](#error-handling)                             |
| `on_write_error`                        | enum                          | `retriable`                   | [Error handling](#error-handling)                             |
| `owned_by`                              | string                        | unset                         | [Auto-create grants](#owned-by) (Java only)                   |
| `pass`                                  | string                        | unset                         | [Authentication](#auth) (alias of `password`)                 |
| `password`                              | string                        | unset                         | [Authentication](#auth)                                       |
| `poison_min_escalation_window_millis`   | int (ms)                      | `5000`                        | [Error handling](#error-handling)                             |
| `query_close_timeout_ms`                | int (ms)                      | `5000`                        | [Query client keys](#egress-keys)                             |
| `query_pool_max`                        | int                           | `4`                           | [Connection pool](#pool-keys)                                 |
| `query_pool_min`                        | int                           | `1` (`0` with `lazy_connect`) | [Connection pool](#pool-keys)                                 |
| `query_timeout_ms`                      | int (ms, `0`–`2^63 - 1`)      | `0` (server default; Go, .NET: unsupported) | [Query client keys](#egress-keys)               |
| `reconnect_initial_backoff_millis`      | int (ms)                      | `100`                         | [Ingress reconnect](#reconnect-keys)                          |
| `reconnect_max_backoff_millis`          | int (ms)                      | `5000`                        | [Ingress reconnect](#reconnect-keys)                          |
| `reconnect_max_duration_millis`         | int (ms)                      | `300000` (5 min)              | [Ingress reconnect](#reconnect-keys)                          |
| `replay_exec`                           | enum (`on` / `off`)           | `off` (Go only)               | [Query client keys](#egress-keys)                             |
| `request_durable_ack`                   | enum (`off` / `on` / `local` / `replicated` / `local,replicated`) | `off` | [Durable ACK](#durable-ack) |
| `sender_id`                             | string                        | `default`                     | [Store-and-forward](#sf-keys)                                 |
| `sender_pool_max`                       | int                           | `4`                           | [Connection pool](#pool-keys)                                 |
| `sender_pool_min`                       | int                           | `1`                           | [Connection pool](#pool-keys)                                 |
| `server_info_timeout_ms`                | int (ms)                      | `5000` (Go only)              | [Query client keys](#egress-keys)                             |
| `sf_append_deadline_millis`             | int (ms)                      | `30000` (30 s)                | [Store-and-forward](#sf-keys)                                 |
| `sf_dir`                                | path                          | unset (memory-only mode)      | [Store-and-forward](#sf-keys)                                 |
| `sf_durability`                         | enum (`memory` / `periodic`)  | `memory` (.NET: `memory` only; Node.js: also `append`) | [Store-and-forward](#sf-keys)       |
| `sf_max_segment_bytes`                  | size                          | `4 MiB`                       | [Store-and-forward](#sf-keys)                                 |
| `sf_max_total_bytes`                    | size                          | `128 MiB` memory-only / `10 GiB` SF | [Store-and-forward](#sf-keys)                                 |
| `sf_sync_interval_millis`               | int (ms)                      | `5000`                        | [Store-and-forward](#sf-keys)                                 |
| `target`                                | enum (`any` / `primary` / `replica`) | `any`                  | [Multi-host failover](#failover-keys)                         |
| `tls_ca`                                | enum (`webpki_roots` / `os_roots` / `webpki_and_os_roots`) | `webpki_roots` (Python: `webpki_and_os_roots`; Java, Go, .NET, Node.js: rejected) | [TLS](#tls) |
| `tls_roots`                             | path                          | system trust store            | [TLS](#tls)                                                   |
| `tls_roots_password`                    | string                        | unset (JKS / PKCS#12 only; Node.js: rejected) | [TLS](#tls)                                   |
| `tls_verify`                            | enum (`on` / `unsafe_off`)    | `on`                          | [TLS](#tls)                                                   |
| `token`                                 | string                        | unset                         | [Authentication](#auth)                                       |
| `token_provider`                        | enum (`azure`)                | unset                         | [Token providers](#token-providers) (Java only)               |
| `transaction`                           | enum (`on` / `off`)           | `off`                         | [Store-and-forward](#sf-keys)                                 |
| `user`                                  | string                        | unset                         | [Authentication](#auth) (alias of `username`)                 |
| `username`                              | string                        | unset                         | [Authentication](#auth)                                       |
| `zone`                                  | string                        | unset                         | [Multi-host failover](#failover-keys)                         |

:::note Per-client divergence

All clients share one option *vocabulary*, not one set of *defaults*. Where a
default differs it is split above; `auto_flush_bytes`,
`close_flush_timeout_millis` and `sf_durability` are the ones that bite most
often. Do not assume a value read here applies to your language without
checking its [client page](/docs/connect/overview/#client-libraries).

:::


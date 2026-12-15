---
title: HTTP server
description: Configuration settings for the Web Console and REST API in QuestDB.
---

The HTTP server hosts the [Web Console](/docs/getting-started/web-console/overview/),
the REST API, and ILP-over-HTTP ingestion, all on the same port (default 9000).
These settings control networking, authentication, query result formatting,
text import parsing, and context paths.

## Server

### http.bind.to

- **Default**: `0.0.0.0:9000`
- **Reloadable**: no

IP address and port of the HTTP server. `0.0.0.0` binds to all network
interfaces. You can specify the IP address of any individual network interface.

### http.enabled

- **Default**: `true`
- **Reloadable**: no

Enable or disable the HTTP server.

### http.frozen.clock

- **Default**: `false`
- **Reloadable**: no

Sets the clock to always return zero. Used for internal testing.

### http.recv.time.slice

- **Default**: `10ms`
- **Reloadable**: yes

How long a network worker keeps receiving and processing data from one
connection before it moves on to serve other connections. It applies to HTTP
request bodies, such as ILP over HTTP, and to QWP ingestion over WebSocket.
Because the limit is measured in time, connections get the same share of the
network workers whatever their protocol, encoding or compression.

The value is a duration with a unit, such as `5ms` or `1s`. A plain number
without a unit is implicitly in milliseconds. The value has millisecond
precision, so `500us` is read as `0`. A value of `0` or less still lets the
worker receive once from the connection before it moves on. A reloaded value
applies to connections opened after the reload.

### http.server.keep.alive

- **Default**: `true`
- **Reloadable**: no

If set to `false`, the server will disconnect the client after completion of
each request.

### http.version

- **Default**: `HTTP/1.1`
- **Reloadable**: no

Protocol version. Other supported value is `HTTP/1.0`.

### http.worker.affinity

- **Default**: none
- **Reloadable**: no

Comma-separated list of CPU core indexes. The number of items must equal the
worker count. Setting it stops QuestDB from confining the pool's worker groups
to CPU sockets. See
[CPU socket placement](/docs/configuration/shared-workers/#placement).

### http.worker.count

- **Default**: `0`
- **Reloadable**: no

Number of threads in the private HTTP worker pool. When `0`, the HTTP server
uses the shared worker pool. Values above `0` enable a private pool.

### http.worker.fiber.enabled

- **Default**: `true`
- **Reloadable**: no

Runs the private HTTP worker pool in Fiber mode, where a query can suspend and
release its worker instead of holding it until it finishes. Setting this to
`false` puts the pool in legacy mode.

This applies only when `http.worker.count` is above `0`. With the default of
`0`, HTTP runs on the shared network pool and
[`shared.network.worker.fiber.enabled`](/docs/configuration/shared-workers/#sharednetworkworkerfiberenabled)
is the setting that governs it instead. QuestDB Enterprise
[resource groups](/docs/concepts/resource-groups/) require Fiber mode on
whichever pool actually serves HTTP.

### http.worker.groups

- **Default**: `1`
- **Reloadable**: no

Linux only. The number of worker groups the private HTTP worker pool splits
into when `http.worker.count` is above `0`, each group with its own IO
dispatcher. QWP over WebSocket, the REST API and the web console run on this
pool too. See
[Network worker groups](/docs/configuration/shared-workers/#network-worker-groups).

### http.worker.haltOnError

- **Default**: `false`
- **Reloadable**: no

Flag that indicates if the worker thread must stop when an unexpected error
occurs. Changing the default value is strongly discouraged.

## Authentication

### http.password

- **Default**: N/A
- **Reloadable**: no

Password for HTTP Basic Authentication in QuestDB Open Source. QuestDB
Enterprise supports more advanced authentication via RBAC.

### http.session.timeout

- **Default**: `30m`
- **Reloadable**: no

How long an HTTP session stays valid without a request. A client opens a
session, identified by the `qdb_session` cookie, by sending `session=true`, as
the Web Console does at login. Every request that QuestDB authorizes restarts
the timer, so a session in use does not expire. QuestDB Open Source opens
sessions only when `http.user` and `http.password` are set. See
[HTTP sessions](/docs/connect/compatibility/rest-api/#http-sessions).

The value is a duration with a unit suffix, such as `90s`, `30m`, or `1h`. A
number without a suffix is read as microseconds, so `1800000` is 1.8 seconds,
not 30 minutes.

### http.user

- **Default**: N/A
- **Reloadable**: no

Username for HTTP Basic Authentication in QuestDB Open Source. QuestDB
Enterprise supports more advanced authentication via RBAC.

:::warning QuestDB Enterprise rejects these settings

Since QuestDB Enterprise 4.0.0, an instance that sets `http.user`,
`http.password` or `http.password.file`, or the equivalent `QDB_HTTP_USER`,
`QDB_HTTP_PASSWORD` and `QDB_HTTP_PASSWORD_FILE` environment variables, **fails
to start**. These are Open Source basic-auth settings that Enterprise has never
enforced, so carrying them gave the false impression the endpoint was
protected. Remove them and use [RBAC](/docs/security/rbac/) instead.

:::

## Connections

### http.connection.pool.initial.capacity

- **Default**: `4`
- **Reloadable**: no

Initial size of the pool of reusable objects that hold connection state.
Should be configured to the maximum realistic load to avoid runtime resizes.

### http.connection.string.pool.capacity

- **Default**: `128`
- **Reloadable**: no

Initial size of the string pool shared by the HTTP header and multipart
content parsers.

### http.export.connection.limit

- **Default**: a quarter of `http.net.connection.limit` (at least `1`) or the
  number of available CPUs, whichever is smaller
- **Reloadable**: yes

Soft limit for simultaneous HTTP export connections (`/exp`, CSV and Parquet).
When breached, new connections are rejected but existing connections remain
open as long as `http.net.connection.limit` is not exceeded. The default keeps
exports from taking all connections away from queries.

### http.ilp.connection.limit

- **Default**: none
- **Reloadable**: yes

Soft limit for simultaneous ILP connections. When breached, new connections
are rejected but existing connections remain open as long as
`http.net.connection.limit` is not exceeded.

### http.json.query.connection.limit

- **Default**: none
- **Reloadable**: yes

Soft limit for simultaneous HTTP query connections (`/exec`). When breached,
new connections are rejected but existing connections remain open as long as
`http.net.connection.limit` is not exceeded.

### http.keep-alive.max

- **Default**: `10000`
- **Reloadable**: no

See `http.keep-alive.timeout`. Must be `0` when `http.version` is set to
`HTTP/1.0`.

### http.keep-alive.timeout

- **Default**: `5`
- **Reloadable**: no

Used together with `http.keep-alive.max` to set the value of the HTTP
`Keep-Alive` response header, instructing the browser to keep the TCP
connection open. Must be `0` when `http.version` is set to `HTTP/1.0`.

### http.net.bind.to

- **Default**: `0.0.0.0:9000`
- **Reloadable**: no

IP address and port of the HTTP server.

### http.net.connection.hint

- **Default**: `false`
- **Reloadable**: no

Windows-specific flag to overcome OS limitations on TCP backlog size.

### http.net.connection.limit

- **Default**: `256`
- **Reloadable**: yes

Maximum number of simultaneous TCP connections to the HTTP server. Controls
server memory consumption. On a pool split into worker groups, each group
applies this limit, so the server can hold up to the limit times the group
count. See
[Connections on a split pool](/docs/configuration/shared-workers/#connections-on-a-split-pool).

### http.net.connection.queue.timeout

- **Default**: `5000`
- **Reloadable**: no

Time in milliseconds the server waits, after reaching
`http.net.connection.limit`, before it closes its listener. Meanwhile, new
connections wait in the listen backlog. If a connection closes first, the
server accepts them. Otherwise, closing the listener refuses them, and the
server reopens the listener once its connection count drops below the limit.
On a pool split into worker groups, each group does this on its own. See
[Connections on a split pool](/docs/configuration/shared-workers/#connections-on-a-split-pool).

### http.net.connection.rcvbuf

- **Default**: `2M`
- **Reloadable**: no

Maximum receive buffer size on each TCP socket. If set to `-1`, the socket
receive buffer size remains unchanged from OS defaults.

### http.net.connection.sndbuf

- **Default**: `2M`
- **Reloadable**: no

Maximum send buffer size on each TCP socket. If set to `-1`, the socket send
buffer size remains unchanged from OS defaults.

### http.net.connection.timeout

- **Default**: `300000`
- **Reloadable**: no

TCP connection idle timeout in milliseconds. The connection is closed by the
HTTP server when this timeout lapses.

## Buffers

### http.allow.deflate.before.send

- **Default**: `false`
- **Reloadable**: no

Flag that indicates if Gzip compression of outgoing data is allowed.

### http.multipart.header.buffer.size

- **Default**: `512`
- **Reloadable**: yes

Buffer size in bytes used by the HTTP multipart content parser.

### http.multipart.idle.spin.count

- **Default**: `10000`
- **Reloadable**: no

How long the code accumulates incoming data chunks for column and delimiter
analysis.

### http.receive.buffer.size

- **Default**: `1M`
- **Reloadable**: yes

Size of the receive buffer.

### http.request.header.buffer.size

- **Default**: `64K`
- **Reloadable**: yes

Size of the internal buffer allocated for HTTP request headers. The value is
rounded up to the nearest power of 2. When HTTP requests contain headers that
exceed the buffer size, the server will disconnect the client with an HTTP
error in the server log.

### http.send.buffer.size

- **Default**: `2M`
- **Reloadable**: yes

Size of the internal send buffer. Larger buffers result in fewer I/O
interruptions at the expense of memory usage per connection. 2 MB is the
optimal value for most workloads.

## Security

[`http.allowed.hosts`](#httpallowedhosts) and
[`http.browser.allowed.origins`](#httpbrowserallowedorigins) protect against
DNS rebinding and requests sent by other websites through a visitor's browser.
QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 introduced these checks on the
main and [minimal HTTP server](/docs/configuration/http-min-server/). Neither
replaces authentication or network access controls. Before upgrading from an
earlier release, see
[Upgrading to 10.3.0](/docs/operations/upgrade/#upgrading-to-1030).

To change either allowlist:

- If the value comes from `server.conf`, edit the file and run
  [`SELECT reload_config();`](/docs/configuration/overview/#reloadable-settings).
- If an environment variable sets the value, it overrides `server.conf`.
  Change the variable and restart QuestDB with the updated environment, or
  recreate the container.

An invalid list prevents startup. On reload, an invalid edit leaves the
previous list in effect, but `reload_config()` can still return `true`.
Check the server log for errors and verify the active values and their
sources with [`SHOW PARAMETERS`](/docs/query/sql/show/#show-parameters):

```questdb-sql title="Verify the active HTTP allowlists"
SELECT property_path, value, value_source
FROM (SHOW PARAMETERS)
WHERE property_path IN ('http.allowed.hosts', 'http.browser.allowed.origins');
```

### browser.tls.termination.enabled

- **Default**: `false`
- **Reloadable**: no

Available in QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 and later.

Use `true` only when a trusted TLS-terminating proxy is the sole route to
every enabled HTTP listener, including the minimal listener (port 9003 by
default). The proxy must forward the browser's original `Host` header,
including its port. Restart QuestDB after changing the setting. The
environment variable is `QDB_BROWSER_TLS_TERMINATION_ENABLED`.

On the plain HTTP connection from the proxy, QuestDB then treats the HTTPS
origin of `Host`, not its HTTP origin, as same-origin. This applies to QWP
WebSocket upgrades and to the [HTTP browser check](#httpbrowserallowedorigins)
when `Sec-Fetch-Site` is absent. The setting does not enable TLS.

This setting replaces
[`qwp.browser.tls.termination.enabled`](/docs/configuration/qwp/#qwpbrowsertlsterminationenabled),
which earlier releases apply to QWP WebSocket upgrades only. The old name is
a deprecated alias with the same effect. If both names are set,
`browser.tls.termination.enabled` takes precedence.

### circuit.breaker.buffer.size

- **Default**: `32`
- **Reloadable**: no

:::caution Not supported since QuestDB 10.0.0

This property is obsolete and no longer has any effect. A configuration that
still sets it logs an advisory at startup, and fails to start when
`config.validation.strict` is enabled. Remove it from `server.conf`.

:::

Size of buffer to read from the HTTP connection. If this buffer returns zero
and the HTTP client is no longer sending data, SQL processing will be
terminated.

### circuit.breaker.throttle

- **Default**: `2000000`
- **Reloadable**: no

Number of internal iterations (such as loops over data) before checking if
the HTTP connection is still open.

### http.allowed.hosts

- **Default**: `""` (empty)
- **Reloadable**: yes

Available in QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 and later.

Comma-separated list of additional host names that QuestDB serves when HTTP
authentication is disabled. The environment variable is
`QDB_HTTP_ALLOWED_HOSTS`. This prevents DNS rebinding, where a website's owner
points its host name at QuestDB so the browser treats the database as part of
that website.

Without authentication, QuestDB checks the `Host` header of every HTTP
request, including requests for static files and QWP WebSocket upgrades. By
default, it accepts:

- IP addresses.
- Single-label names, such as `localhost` or the Docker service name `questdb`.
- The special-use domains `.localhost`, `.local`, `.internal`, `.home.arpa`,
  and `.test`, including their subdomains. For example,
  `questdb.monitoring.svc.cluster.local` and `host.docker.internal` work
  without configuration.

Other host names return `403 Forbidden` with a message starting with
`host name rejected`. This affects all clients, not only browsers. For
example, a Prometheus scrape or an ILP-over-HTTP sender using
`questdb.monitoring` needs that name listed, even though the fully qualified
`.svc.cluster.local` name does not.

```ini title="server.conf"
http.allowed.hosts=questdb.example.com,.corp.example.com
```

List host names without schemes, ports, or paths. A leading dot, as in
`.corp.example.com`, allows both `corp.example.com` and all its subdomains.
Names are matched case-insensitively, ignoring the request's port and a
trailing dot. Use `.example.com`, not `*.example.com`.

Behind a reverse proxy, QuestDB checks only the `Host` it receives. Forward
the original `Host` and list any client-facing names not accepted by default.
If the proxy rewrites `Host`, it must reject unexpected client-facing names
before forwarding. Listing a browser origin does not validate the host name.

With HTTP authentication enabled, QuestDB accepts any host name and does not
apply this list. Enable authentication with `http.user` and `http.password`
in QuestDB Open Source, or `acl.enabled=true` in Enterprise, where access
control is enabled by default.

:::warning

Setting `http.allowed.hosts=*` accepts any host name and disables the DNS
rebinding check. Prefer listing only the names your clients use. The list adds
to the built-in accepted names; it cannot restrict access to only those listed.

:::

### http.browser.allowed.origins

- **Default**: `""` (empty)
- **Reloadable**: yes

Available in QuestDB 10.3.0 and QuestDB Enterprise 4.2.2 and later.

Comma-separated list of trusted browser origins, besides QuestDB's own, that
may call HTTP endpoints. The environment variable is
`QDB_HTTP_BROWSER_ALLOWED_ORIGINS`. An origin consists of a scheme, host, and
port, so another subdomain or port is a different origin.

```ini title="server.conf"
http.browser.allowed.origins=https://app.example.com,https://desk.example.com:8443
```

Write each origin exactly as a browser sends it in the `Origin` header:
lowercase `http` or `https` scheme and host, a port only when it is not the
default for the scheme, and no path, trailing slash, or wildcard. IP addresses
must use their canonical form, such as `127.0.0.1` or `[::1]`. Matching is
exact; `null` is not an allowed origin.

QuestDB checks browser requests in this order:

1. If `Sec-Fetch-Site` is present, `same-origin` and `none` pass. Any other
   value, including `same-site` and `cross-site`, requires an `Origin` listed
   here. This header takes precedence over `Origin`.
2. Without `Sec-Fetch-Site`, an `Origin` must match the request's `Host` and
   effective scheme, or be listed here. The scheme is HTTPS if QuestDB serves
   TLS or [`browser.tls.termination.enabled`](#browsertlsterminationenabled)
   is `true`; otherwise it is HTTP.
3. Requests with neither header pass this check. Non-browser clients normally
   send neither header.

Rejected requests return `403 Forbidden` even with valid credentials. An
endpoint that requires authentication still returns `401 Unauthorized` when
the request lacks valid credentials. The Web Console's static files are
exempt from the browser check. QWP WebSockets on `/write/v4` and `/read/v1`
follow [`qwp.browser.allowed.origins`](/docs/configuration/qwp/#qwpbrowserallowedorigins)
instead. Neither exception bypasses [`http.allowed.hosts`](#httpallowedhosts).

:::warning

List only trusted applications. A page from a listed origin can send requests
with credentials its visitors' browsers hold for QuestDB. This setting does
not add CORS response headers or handle CORS preflight requests.

:::

See [Browser requests and reverse proxies](/docs/connect/compatibility/rest-api/#browser-requests-and-reverse-proxies)
for proxy configuration, links to API URLs, and the limits of these checks
over plain HTTP.

### http.pessimistic.health.check.enabled

- **Default**: `false`
- **Reloadable**: no

When enabled, the health check returns HTTP 500 for any unhandled errors
since the server started. Unhandled errors are counted when
[`metrics.enabled`](/docs/configuration/logging-metrics/#metricsenabled) or
[`metrics.persist.enabled`](/docs/configuration/logging-metrics/#metricspersistenabled)
is `true`. `metrics.persist.enabled` is `true` by default. With both set to
`false`, the health check always returns HTTP 200.

### http.security.interrupt.on.closed.connection

- **Default**: `true`
- **Reloadable**: no

Enables termination of SQL processing if the HTTP connection is closed. The
connection is checked after `circuit.breaker.throttle` iterations. The
mechanism also reads from the input stream and discards data, since some HTTP
clients send keep-alive data between requests. The buffer size for this was
controlled by `circuit.breaker.buffer.size`, which is
[not supported since QuestDB 10.0.0](#circuitbreakerbuffersize).

### http.security.max.response.rows

- **Default**: `2^63-1`
- **Reloadable**: no

Limit the number of response rows over HTTP.

### http.security.readonly

- **Default**: `false`
- **Reloadable**: no

Forces HTTP read-only mode when `true`, disabling commands which modify data
or data structure (e.g. INSERT, UPDATE, CREATE TABLE).

Read-only mode is a data boundary, not an administrative lockdown. With access
control disabled, functions such as `reload_config()` and, in QuestDB
Enterprise, the [role switch](/docs/high-availability/failover/) statements and
endpoint stay available on a read-only interface.

## Query cache

### http.query.cache.block.count

- **Default**: `4`
- **Reloadable**: no

Number of blocks for the query cache.

### http.query.cache.enabled

- **Default**: `true`
- **Reloadable**: no

Enable or disable the query cache. Cache capacity is
`number_of_blocks * number_of_rows`.

### http.query.cache.row.count

- **Default**: `16`
- **Reloadable**: no

Number of rows for the query cache.

## JSON query output

### http.json.query.connection.check.frequency

- **Default**: `1000000`
- **Reloadable**: no

The value to throttle checking if the client socket has been disconnected.
Changing the default value is strongly discouraged.

### http.json.query.double.scale

- **Default**: `12`
- **Reloadable**: no

The scale of string representation of `DOUBLE` values.

### http.json.query.float.scale

- **Default**: `4`
- **Reloadable**: no

The scale of string representation of `FLOAT` values.

## Text import parsing

These settings control the heuristic text parser used for CSV import via the
`/imp` endpoint.

### http.text.analysis.max.lines

- **Default**: `1000`
- **Reloadable**: no

Number of lines to read on CSV import for heuristics which determine column
names and types. Lower values detect schemas quicker but possibly with less
accuracy. 1000 is the maximum.

### http.text.date.adapter.pool.capacity

- **Default**: `16`
- **Reloadable**: no

Size of the date adapter pool. Should be set to the anticipated maximum
number of `DATE` fields a text input can have.

### http.text.json.cache.limit

- **Default**: `16384`
- **Reloadable**: no

JSON parser cache limit. The cache is used to compose JSON elements broken up
by TCP. This value limits the maximum length of individual tags or tag values.

### http.text.json.cache.size

- **Default**: `8192`
- **Reloadable**: no

Initial size of the JSON parser cache. Must not exceed
`http.text.json.cache.limit`. Should be set to avoid runtime resizes.

### http.text.lexer.string.pool.capacity

- **Default**: `64`
- **Reloadable**: no

Initial capacity of the string pool which wraps `STRING` column types in text
input. Should correspond to the maximum anticipated number of STRING columns.

### http.text.max.required.delimiter.stddev

- **Default**: `0.1222d`
- **Reloadable**: no

Maximum standard deviation for the algorithm that calculates text file
delimiters. When the parser cannot recognise a delimiter, it logs the
calculated and maximum standard deviation for the delimiter candidate.

### http.text.max.required.line.length.stddev

- **Default**: `0.8`
- **Reloadable**: no

Maximum standard deviation for the algorithm that classifies input as text
or binary. Values above this threshold cause input to be considered binary.

### http.text.metadata.string.pool.capacity

- **Default**: `128`
- **Reloadable**: no

Initial size of the pool for objects that wrap individual elements of metadata
JSON, such as column names, date pattern strings, and locale values.

### http.text.roll.buffer.limit

- **Default**: `4M`
- **Reloadable**: no

The limit of the text roll buffer. See `http.text.roll.buffer.size`.

### http.text.roll.buffer.size

- **Default**: `1024`
- **Reloadable**: no

The roll buffer holds a copy of a line that has been broken up by TCP. Should
be set to the maximum length of a text line in the input.

### http.text.timestamp.adapter.pool.capacity

- **Default**: `64`
- **Reloadable**: no

Size of the timestamp adapter pool. Should be set to the anticipated maximum
number of `TIMESTAMP` fields a text input can have.

### http.text.utf8.sink.size

- **Default**: `4096`
- **Reloadable**: no

Initial size of the UTF-8 adapter sink. Should correspond to the maximum
individual field value length in text input.

## Context paths

### http.context.execute

- **Default**: `/exec`, `/api/v1/sql/execute`
- **Reloadable**: no

Context paths for the SQL execution service. Both paths serve the same handler.

### http.context.export

- **Default**: `/exp`
- **Reloadable**: no

Context path for the SQL result CSV export service.

### http.context.ilp

- **Default**: `/write,/api/v2/write`
- **Reloadable**: no

Context paths for the InfluxDB Line Protocol (ILP) HTTP services. Not used
by the Web Console.

### http.context.ilp.ping

- **Default**: `/ping`
- **Reloadable**: no

Context path for the ILP ping endpoint.

### http.context.import

- **Default**: `/imp`
- **Reloadable**: no

Context path for the file import service.

### http.context.settings

- **Default**: `/settings`
- **Reloadable**: no

Context path for the service which provides server-side settings to the Web
Console.

### http.context.table.status

- **Default**: `/chk`
- **Reloadable**: no

Context path for the table status service used by the Import UI in the Web
Console.

### http.context.warnings

- **Default**: `/warnings`
- **Reloadable**: no

Context path for the Web Console warnings service.

### http.context.web.console

- **Default**: `/`
- **Reloadable**: no

Context path for the Web Console. If other REST services remain on the
default context paths, they will move to the same context path as the Web
Console. ILP HTTP services are not affected. When default context paths are
changed, QuestDB creates copies of services on the Web Console paths so that
both the Web Console and custom services remain operational.

## Redirects

### http.redirect.1

- **Default**: `/ -> /index.html`
- **Reloadable**: no

Redirect configuration. Format is `source -> destination`.

### http.redirect.count

- **Default**: `1`
- **Reloadable**: no

Number of HTTP redirects. All redirects are 301 (Moved Permanently).

## Static content

### http.static.index.file.name

- **Default**: `index.html`
- **Reloadable**: no

Name of the index file for the Web Console.

### http.static.public.directory

- **Default**: `public`
- **Reloadable**: no

The name of the directory for the public web site.

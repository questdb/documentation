---
title: TLS Encryption
description:
  Details and resources which describe how to configure TLS encryption for
  available network interfaces.
---

import { EnterpriseNote } from "@site/src/components/EnterpriseNote"

<EnterpriseNote>
  TLS encryption secures all network interfaces and protocols.
</EnterpriseNote>

Transport Layer Security (TLS) encryption is available on all supported network
interfaces and protocols:

- [InfluxDB Line Protocol over TCP](/docs/connect/compatibility/ilp/overview/)
- [PGWire](/docs/connect/compatibility/pgwire/overview/)
- [HTTP](/docs/connect/compatibility/rest-api/) (REST API, Web Console, QWP, and ILP over HTTP)

It's possible to configure encryption on all interfaces at once or individually.

QuestDB supports TLS 1.2 and TLS 1.3. From QuestDB Enterprise 5.0.0, TLS 1.3
connections negotiate the hybrid
[post-quantum key exchange](#post-quantum-key-exchange) `X25519MLKEM768`
automatically with clients that prefer it.

## Enabling TLS

To enable TLS on all interfaces, set the following configuration
[configuration](/docs/configuration/overview/) options:

```ini title=server.conf
tls.enabled=true
tls.cert.path=/path/to/certificate.pem
tls.private.key.path=/path/to/private_key
```

The certificate `.pem` file should contain a DER-encoded server certificate. The
file must include the full certificate chain, which consists of the server's own
certificate followed by any intermediate certificates necessary to establish a
trust path to a trusted root certificate.

Example:

```
-----BEGIN CERTIFICATE-----
encoded server cert
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
encoded intermediate cert
-----END CERTIFICATE-----
```

The private key file must contain an RSA, ECDSA (P-256, P-384, or, from QuestDB
Enterprise 5.0.0, P-521), or Ed25519 key in one of the following PEM formats:

- A DER-encoded plaintext RSA private key, as specified in PKCS#1 (RFC 3447)
- A DER-encoded plaintext private key, as specified in PKCS#8 (RFC 5958)
- A SEC1-encoded plaintext EC private key, as specified in RFC 5915

From QuestDB Enterprise 5.0.0, RSA keys up to 8192 bits are supported.

If you need to create a quick `.pem` file for testing, see the
[below steps](/docs/security/tls/#generating-a-test-pem-certificate-manually).

### Enabling TLS for InfluxDB Line Protocol

To enable TLS for InfluxDB Line Protocol, apply the following configuration:

```ini title=server.conf
line.tcp.tls.enabled=true
line.tcp.tls.cert.path=/path/to/certificate_ilp.pem
line.tcp.tls.private.key.path=/path/to/private_key_ilp
```

### Enabling TLS for PGWire

To enable TLS for PGWire protocol, apply the following configuration:

```ini title=server.conf
pg.tls.enabled=true
pg.tls.cert.path=/path/to/certificate_pgwire.pem
pg.tls.private.key.path=/path/to/private_key_pgwire
```

### Enabling TLS for HTTP server (REST API)

To enable TLS for the REST API, apply the following configuration:

```ini title=server.conf
http.tls.enabled=true
http.tls.cert.path=/path/to/certificate_http.pem
http.tls.private.key.path=/path/to/private_key_http
```

### Enabling TLS for minimal HTTP server

To enable TLS for the
[minimal HTTP server](/docs/operations/logging-metrics/#minimal-http-server),
apply the following configuration:

```ini title=server.conf
http.min.tls.enabled=true
http.min.tls.cert.path=/path/to/certificate_http_min.pem
http.min.tls.private.key.path=/path/to/private_key_http_min
```

## Post-quantum key exchange

From QuestDB Enterprise 5.0.0, incoming TLS 1.3 connections on the HTTP, minimal
HTTP, PGWire, and ILP over TCP endpoints support the hybrid post-quantum key
exchange `X25519MLKEM768` (ML-KEM-768 combined with X25519), protecting recorded
traffic from later decryption by a quantum computer. No server configuration
change is required, and there is no server-side toggle to disable
`X25519MLKEM768` or require it exclusively: the server follows each client's
group preference, so clients that do not offer `X25519MLKEM768` continue to use
classical key exchange.

- **Automatic negotiation.** Clients that prefer `X25519MLKEM768`, such as modern
  browsers, OpenSSL 3.5+, Go 1.24+, and JDK 27+, negotiate it automatically.
- **Node.js.** Official Node.js builds bundle their own OpenSSL, so support
  depends on the Node.js version. Node.js 24.5.0 and later, and 22.20.0 and
  later in the 22.x line, bundle OpenSSL 3.5 or later and negotiate
  `X25519MLKEM768` automatically. Node.js 20 and earlier 22.x and 24.x releases
  bundle OpenSSL 3.0 and use classical key exchange.
- **.NET.** .NET uses the operating system's TLS stack, so support depends on
  the operating system. On Linux, .NET uses the system OpenSSL and negotiates
  `X25519MLKEM768` automatically with OpenSSL 3.5 or later. On Windows, Schannel
  supports it on Windows 11 24H2 and 25H2 from update KB5089573, Windows 11 26H1
  from KB5095091, and Windows Server 2025 from KB5099536, but disables it by
  default. Until an administrator puts `X25519_MLKEM768` first in the group
  order with the ECC Curve Order Group Policy setting or
  `Enable-TlsEccCurve -Name "X25519_MLKEM768" -Position 0`, .NET on Windows uses
  classical key exchange.
- **Classical fallback.** TLS 1.2, TLS 1.3, existing cipher suites, and the
  classical key exchange groups (`X25519`, `secp256r1`, and `secp384r1`) remain
  available for all other clients. Because the server follows the client's group
  preference, a TLS 1.3 handshake can take one extra round trip if the client
  does not send a key share for its preferred group.
- **QuestDB native clients.** The Java, Go, Node.js, and .NET clients use their
  runtime's TLS stack, so the conditions above apply. The Rust client
  (`c-questdb-client`) and the C, C++, Python, and Ruby clients built on it
  currently connect using classical key exchange. The next releases of the Rust,
  C, C++, and Python clients will prefer `X25519MLKEM768` by default and
  negotiate it automatically.

### Outbound object-store connections

From QuestDB Enterprise 5.0.0, outbound HTTPS connections to S3, Azure Blob, and
Google Cloud Storage object stores also offer `X25519MLKEM768` by default. For
compatibility details and the `tls_post_quantum=false` opt-out for proxies or
load balancers that mishandle larger ClientHello messages, see
[TLS post-quantum key exchange](/docs/high-availability/setup/#tls-post-quantum-key-exchange).

## Long-lived connections

From QuestDB Enterprise 5.0.0, incoming TLS connections handle high-volume
traffic as follows:

- **TLS 1.3 key rotation.** The server rotates traffic keys every 64 GiB sent by
  the server (for example, over a long-running query or export stream) so
  clients do not hit their own per-key byte limits. Rotation pauses after 30
  updates without application data from the client and resumes once client data
  arrives. For a JDK client reading a single continuous response without sending
  data back, the client still reaches its default 128 GiB `jdk.tls.keyLimits`
  after about 2 TiB of that response and requests key updates until the server
  drops the connection.
- **TLS 1.2.** TLS 1.2 connections stay open without a record-count disconnect
  limit. Because TLS 1.2 does not support traffic key updates, prefer TLS 1.3
  for high-volume long-lived connections.

## Rotating certificate and key

In case if you want to rotate the certificate and the private key periodically,
QuestDB supports hot reload for the TLS files. To do that, first you need to
replace the certificate and key files on disk with the new ones. Next, you need
to call the `reload_tls()` SQL function like the following:

```questdb-sql
SELECT reload_tls();
```

The function returns `true` if the reload is successful; otherwise, it returns
`false`. In case of unsuccessful reload, you should check error messages in the
[server logs](/docs/operations/logging-metrics/) for more details.

When Role-based Access Control (RBAC) is enabled, the `reload_tls()` SQL
function is only available to the admin user, i.e. to the built-in user account
configured with the `acl.admin.user.enabled` property.

## Demo certificates

The QuestDB server can generate a demo certificate and private key for testing
purposes upon startup. This feature is useful for quickly testing TLS
connections without the need to manually create a certificate and private key.

To enable this feature, set the following configuration options in server.conf:

```ini title=server.conf
tls.enabled=true
tls.demo.mode=true
```

:::note

This method is suitable for testing purposes only and should never be used in a
production environment.

:::

The certificate and private key are generated when the server starts and are
stored on disk in the `$dbroot/conf` directory. It is not possible to customize
the generated demo certificate in any way.

The certificate is self-signed and is not recognized as trusted by any
certificate authority.

## Generating a test .pem certificate manually

:::note

Remember to use securely crafted certificates for production cases.

:::

There are many ways that a valid `.pem` certificate can be created.

For a quick .pem certificate to use for testing, conduct the following steps.

1. Create a `.csr` and `.key` file:

```shell title=OpenSSL
openssl req -new -newkey rsa:4096 -nodes -keyout questdb_test.key -out questdb_test.csr
```

2. Combine the `.csr` and `.key` files into a new `.pem` file:

```shell title=OpenSSL
openssl x509 -req -sha256 -days 365 -in questdb_test.csr -signkey questdb_test.key -out questdb_test.pem
```

Finally, you can configure QuestDB server to use the newly generated certificate
and key, e.g. with the following configuration:

```ini title=server.conf
tls.enabled=true
tls.cert.path=/path/to/questdb_test.pem
tls.private.key.path=/path/to/questdb_test.key
```

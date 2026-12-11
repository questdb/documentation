---
title: QuestDB Enterprise quick start
description:
  "Get started with QuestDB Enterprise, as quickly as possible. Instructions
  follow a happy path, and will get you running with all the latest and greatest
  features."
---

import Screenshot from "@theme/Screenshot"

import Button from "@theme/Button"

QuestDB Enterprise offers the entire feature set of QuestDB open source, with
premium additions.

This guide will walk you through a basic Enterprise setup.

Each production configuration will be unique, however these examples will help
inform your own unique choices.

---

[Requirements](#requirements)\
[0. Secure the built in admin](#0-secure-the-built-in-admin)\
[1. Setup TLS](#1-setup-tls)\
[2. Setup a database administrator](#2-setup-a-database-administrator)\
[3. Create interactive user accounts](#3-create-interactive-user-accounts)\
[4. Ingest data, QuestDB client libraries](#4-ingest-data-questdb-client-libraries)\
[5. Ingest data, Kafka Connect (optional)](#5-ingest-data-kafka-connect-optional)\
[6. Query data, PostgreSQL query](#6-query-data-postgresql-query)\
[7. Setup replication](#7-setup-replication)\
[8. Compress and tier data with storage policies](#8-compress-and-tier-data-with-storage-policies)\
[9. Double-check kernel limits](#9-double-check-kernel-limits)\
[Next steps](#next-steps)\
[FAQ](#faq)

---

## Requirements

The following are required prior to following this guide:

- QuestDB Enterprise binary with an active license
  - No license? [Contact us](/enterprise/contact/) for more information.
  - Buying through Azure? QuestDB Enterprise is also available via
    [Azure Marketplace](/docs/deployment/azure/#buy-through-azure-marketplace).
- Use of a [supported file system](/docs/getting-started/capacity-planning/#supported-filesystems)

## Installation guide

Changes take place in your `conf/server.conf` file, the QuestDB [Web Console](/docs/getting-started/web-console/overview/),
your app code or third-party tool.

Check the code snippet's title to see where the command is to be invoked.

If you run into any trouble, please [contact us](mailto:support@questdb.io) by
email or visit the [Community Forum](https://community.questdb.com/).

## 0. Secure the built in admin

QuestDB Enterprise provides a built-in administrator account.

By default, it has the login `admin` and the password `quest`.

Before you go any further, please **change the default password**!

Consider changing the name, too.

To change these values, swap your own in place of `myadmin` and
`my_very_secure_pwd`:

```bash title="server.conf - Securing built-in admin account"
# the built-in admin's user name and password
acl.admin.user=myadmin
acl.admin.password=my_very_secure_pwd
```

:::tip Kubernetes deployments

In Kubernetes, you can read the password from a mounted secret file instead of
hardcoding it. Set `QDB_ACL_ADMIN_PASSWORD_FILE` to the path of the mounted
secret. See [Secrets from files](/docs/configuration/overview/#secrets-from-files)
for details.

:::

We will optionally disable this built-in administrator account later.

For more on access control, see [Role-Based Access Control](/docs/security/rbac/).

## 1. Setup TLS

QuestDB supports TLS versions 1.2 and 1.3.

To configure TLS on all interfaces, set the following:

```bash title="server.conf - Changing cert paths"
tls.enabled=true
tls.cert.path=/path/to/certificate.pem
tls.private.key.path=/path/to/private_key
```

To hot-reload the certificate and private key and update the files on disk,
login to your QuestDB [Web Console](/docs/getting-started/web-console/overview/). This is accessible by default at
`http://localhost:9000`. Login using the built-in administrator
credential.

Then, execute:

```questdb-sql title="Web Console - Reloading TLS"
SELECT reload_tls();
```

TLS is now active.

For more details on TLS see the
[TLS operations documentation](/docs/security/tls/).

## 2. Setup a database administrator

The built-in admin aids in the first mile, and as needed on a recovery basis.

A helpful practice is to have one created admin through which to setup other
accounts.

Create a new database admin:

```questdb-sql title="Web Console - Creating an admin; use your own, secure password!"
CREATE USER myadmin WITH PASSWORD 'xyz';
GRANT all TO myadmin WITH GRANT OPTION;
```

For emphasis: Please choose a secure password!

After admin creation, we can now disable the built-in `admin`:

```shell title="server.conf - Disabling service account"
acl.admin.user.enabled=false
```

Can you keep it? If it's secured, it's up to you. Consider different roles. You
may be setting up an Enterprise cluster as the infrastructure admin. In this
case, the built-in admin is your tool to do infrastructure tasks. The admin we
just created may be of a different persona, the one who sets up users, groups,
dictates how data can enter and be queried.

However you break it down, remember that it can always be reactivated.

## 3. Create interactive user accounts

Now that you have an admin account, create interactive users.

Interactive users are those who will ingest into and query your database, and
manipulate its data. These are different than administrators, like you, who
delegate permissions.

Create and govern users through **role-based access control** and the curation
of your **access control list**.

Interactive users may utilize the [Web Console](/docs/getting-started/web-console/overview/) and/or the Postgres querying
clients. It is common practice to set them up as `readonly`. But how you setup
these users or groups is up to you.

For ingestion, we'll cover that in the next section. Consider this first wave of
users your "database consumers".

For permissions, the [Web Console](/docs/getting-started/web-console/overview/) requires `HTTP`, and the PostgreSQL interface
requires `PGWIRE`:

```questdb-sql title="Web Console - Creating multiple users with differing permissions."
-- Read only user, can read all tables:
CREATE USER readonly WITH PASSWORD 'xyz';
GRANT HTTP, PGWIRE TO readonly;
GRANT SELECT ON ALL TABLES TO readonly;

-- User with all permissions on a specific table:
CREATE USER user1 WITH PASSWORD 'abc';
GRANT HTTP, PGWIRE TO user1;
GRANT ALL ON table1 TO user1;

-- User who can manage access to a specific table:
CREATE USER user2 WITH PASSWORD 'abc';
GRANT HTTP, PGWIRE TO user2;
GRANT ALL ON table2 TO user2 WITH GRANT OPTION;
```

Permission grants can be specific and fine-tuned.

To check the grants, query
[`active_grants()`](/docs/query/functions/access-control/#active_grants),
which lists the direct grants of every user, group, and service account. It is
available since QuestDB Enterprise 4.1.0:

```questdb-sql
SELECT * FROM active_grants()
WHERE entity_name IN ('readonly', 'user1', 'user2');
```

- For the full role-based access control docs, including group management, see
  the [RBAC operations guide](/docs/security/rbac/).

- For a full list of available permissions, see the
  [permissions sub-section in the RBAC operations guide](/docs/security/rbac/#permissions).

## 4. Ingest data, QuestDB client libraries

The recommended way to ingest data is with a QuestDB
[client library](/docs/connect/overview/#client-libraries). The clients speak
the QuestDB Wire Protocol (QWP) over WebSocket, and the same connection also
runs queries. QWP requires QuestDB Enterprise 4.0.0 or later.

We recommend using a service account for programmatic ingestion. Service accounts apply a cleaner set of access
permissions and are less likely to be affected by day-to-day user management.

The process is:

1. Create a service account and grant it permissions.
2. Generate a **REST token** for the service account.
3. Use this token in your client's connect string.

### Step 1: Create the Service Account

First, run the following SQL in the web console. This creates a service account named `ingest` and grants it the
necessary permissions to use HTTP endpoints and manage data.

```questdb-sql title="Web Console - Setup a service account"
CREATE SERVICE ACCOUNT ingest;
-- Grant permission to create tables and use HTTP endpoints
GRANT HTTP, CREATE TABLE TO ingest;
-- Grant permission to add columns and insert data
GRANT ADD COLUMN, INSERT ON ALL TABLES TO ingest;

-- OR, for more granular control:
-- GRANT ADD COLUMN, INSERT ON table1, table2 TO ingest;
```

### Step 2: Generate an Authentication Token

Next, generate a REST API token for the service account. This token acts as a password, so you must store it securely.

```questdb-sql title="Web Console - Generate a token for the ingest client"
ALTER SERVICE ACCOUNT ingest CREATE TOKEN TYPE REST WITH TTL '3000d' REFRESH;
```

This command returns a token. **Copy it immediately**, as it's shown only once.

| name   | token                                          | expires_at                  | refresh |
| ------ | ---------------------------------------------- | --------------------------- | ------- |
| ingest | qt1KAsf1U9YbUVAX1H2IahXEE3-4qBcK-zx_jsZUzV9bLY | 2033-09-19T15:32:51.628453Z | true    |

### Step 3: Use the Token in Your Client

You can now use this token to authenticate your application. The following Java example passes it in the
[connect string](/docs/connect/clients/connect-string/), which is the recommended approach.

```java title="Java - Ingesting data via QWP"
import io.questdb.client.QuestDB;
import io.questdb.client.Sender;

public class Ingest {
    public static void main(String[] args) {
        try (QuestDB db = QuestDB.connect(
                "wss::addr=localhost:9000;"
                + "token=qt1KAsf1U9YbUVAX1H2IahXEE3-4qBcK-zx_jsZUzV9bLY;")) {
            try (Sender sender = db.borrowSender()) {
                sender.table("trades")
                      .symbol("symbol", "ETH-USDT")
                      .symbol("side", "buy")
                      .doubleColumn("price", 2615.54)
                      .doubleColumn("amount", 0.5)
                      .atNow();
            }
        }
    }
}
```

:::note A Note on TLS
The `wss::` prefix in the connect string tells the client to connect using TLS. By default, the client will verify
the server's certificate. For local testing with self-signed certificates, you can disable this validation by adding
`tls_verify=unsafe_off;` to the connect string. **This is not recommended for production.**
:::

Clients for Python, Go, Rust, Node.js, C and C++, .NET and Ruby take the same
connect string. If you have existing tooling that emits InfluxDB Line Protocol,
it remains supported; see the [ILP overview](/docs/connect/compatibility/ilp/overview/).

For more on ingestion, see:
- [Connect overview](/docs/connect/overview/): Client libraries and ingestion methods
- [Java client](/docs/connect/clients/java/): Authentication, failover, and store-and-forward

## 5. Ingest data, Kafka Connect (optional)

_If you're not using Kafka, you can skip to section 6._

Use the **QuestDB Kafka connector** to stream messages from Kafka topics into
QuestDB. The configuration below requires QuestDB 10.0 or newer and connector
0.24 or newer.

1. Create a dedicated service account in QuestDB.
2. Generate an authentication token for the account.
3. Configure the Kafka sink connector with your QuestDB address and the token.

### **Step 1: Create the Service Account**

In the QuestDB web console, create a service account named `kafka` and grant it the permissions required to connect and
write data.

```questdb-sql title="Web Console - Create a Kafka service account"
CREATE SERVICE ACCOUNT kafka;

-- Grant permissions to use HTTP, create tables, add new columns and insert data
GRANT HTTP, CREATE TABLE TO kafka;
GRANT ADD COLUMN, INSERT ON ALL TABLES TO kafka;

-- OR, for more granular control:
-- GRANT ADD COLUMN, INSERT ON table1, table2 TO kafka;
```

### **Step 2: Generate an Authentication Token**

Next, generate a REST API token for the `kafka` service account. This token is a secret credential and should be treated like a
password.

```questdb-sql title="Web Console - Generate a token for the service account"
-- Creates a token that is valid for 1 year (365 days)
ALTER SERVICE ACCOUNT kafka CREATE TOKEN TYPE REST WITH TTL '365d';
```

The command returns a token. **Copy it immediately**, as it will not be shown again.

| name  | token                                            | expires\_at                   |
| ----- | ------------------------------------------------ | ----------------------------- |
| kafka | `qt1KAsf1U9YbUVAX1H2IahXEE3-4qBcK-zx_jsZUzV9bLY` | `2026-07-03T18:05:00.000000Z` |

Save the private key in a secure location!

### **Step 3: Configure the Kafka Connect Sink**

Create a configuration file for the QuestDB sink connector. In the `client.conf.string` property, provide your QuestDB
server address and paste the token you just generated.

```properties title="questdb-sink.properties"
# --- Connector Identity ---
name=QuestDBSinkConnector
connector.class=io.questdb.kafka.QuestDBSinkConnector
tasks.max=1

# --- Source Kafka Topic ---
topics=your_kafka_topic

# --- QuestDB Connection ---
# Use ws:: if your QuestDB server does not have TLS enabled.
# Replace YOUR_TOKEN with the token you generated.
client.conf.string=wss::addr=localhost:9000;token=YOUR_TOKEN;

# --- Optional: Data Mapping ---
# Use a field from the Kafka message key or value as a QuestDB symbol.
# symbols=device_id
```

Once you deploy this configuration, the connector will start sending data from your Kafka topic to QuestDB. If you
encounter any issues, check the logs for both your Kafka Connect worker and your QuestDB server for more details.

See the [QuestDB Kafka Connector documentation](/docs/connect/message-brokers/kafka/#questdb-kafka-connect-connector) for more details
on the configuration options and how to set up the connector.

## 6. Query data, PostgreSQL query

Now onto querying.

We will demonstrate programmatic querying via the PostgreSQL interface.

Again, in this case we recommend a unique user or a service account.

We will create a service account named "dashboard".

We'd assume that this is Grafana or a similar visual data representation
application.

To setup the service account:

```questdb-sql title="Web Console - Create a service account called 'dashboard' and grant permissions"
CREATE SERVICE ACCOUNT dashboard WITH password 'pwd';
GRANT pgwire TO dashboard;
GRANT select on all tables TO dashboard;
```

Applying Java & jdbc, we can setup a client to query.

We're providing a username and password instead of a token:

```java title="Java - Querying via JDBC"
import java.sql.*;
import java.util.Properties;

public class App {
    public static void main(String[] args) throws SQLException {
        Properties properties = new Properties();
        properties.setProperty("user", "dashboard");
        properties.setProperty("password", "pwd");
        properties.setProperty("sslmode", "require");

        final Connection connection = DriverManager.getConnection(
            "jdbc:postgresql://localhost:8812/qdb", properties);
        try (PreparedStatement preparedStatement = connection.prepareStatement(
                "SELECT x, timestamp_sequence('2023-07-20', 1000000) FROM long_sequence(5);")) {
            try (ResultSet rs = preparedStatement.executeQuery()) {
                while (rs.next()) {
                    System.out.println(rs.getLong(1));
                    System.out.println(rs.getTimestamp(2));
                }
            }
        }
        connection.close();
    }
}
```

This covers the very basics of user creation and service accounts.

We have an `ingest` service account and a `dashboard` service account.

For more on querying, see:
- [PostgreSQL Wire Protocol](/docs/connect/compatibility/pgwire/overview/) — Connection details and compatibility
- [Query & SQL Overview](/docs/query/overview/) — SQL syntax and functions

> For the full role-based access control docs, including group management, see
> the [RBAC operations guide](/docs/security/rbac/).

Next, we will enable Enterprise-specific features.

## 7. Setup replication

[Replication](/docs/high-availability/overview/) consists of:

- a primary database instance
- an object storage
- any number of replica instances

The primary instance uploads its Write Ahead Log (WAL) to the object storage,
and the replica instances apply the same data to their tables by downloading and
processing the WAL.

Full instructions can be found within the
[replication page](/docs/high-availability/setup/), however the key parts are:

1. _Setup the object storage_: Supported options are Azure Blob Storage, Amazon
   S3 or Network File Storage (NFS).
1. _Set up a primary node_: Alter the `server.conf` within the primary-to-be and
   create a snapshot of the database.
1. _Setting up a replica node_: Alter the `server.conf` in the replica(s)-to-be
   and perform "recovery" from the snapshot of the primary database. The
   snapshot provides a starting point for the instance, which will soon catch up
   with the primary node.

## 8. Compress and tier data with storage policies

[Storage policies](/docs/concepts/storage-policy/) automate what happens to
partitions as they age. They are not only for moving data to cold storage: the
`TO PARQUET` stage is also how QuestDB Enterprise compresses data on local
volumes. It converts partitions to
[Parquet](/docs/concepts/parquet/#data-compression), compressed with `lz4_raw`
by default, and removes the native files. Converted partitions stay on local
disk, remain fully queryable, and still accept late writes.

A policy has up to four stages, each with its own delay:

- `TO PARQUET` converts the partition to compressed Parquet on local disk.
- `TO REMOTE` uploads a Parquet copy of the partition to object storage.
- `DROP LOCAL` removes the local copy. With `TO REMOTE` set, queries switch to
  the remote copy. Without it, the data is deleted.
- `DROP REMOTE` deletes the remote copy.

Storage policies replace plain TTL in Enterprise, where `ALTER TABLE SET TTL`
with a non-zero value is rejected.

:::note ZFS compression
File-system compression with ZFS is no longer the recommended way to compress
QuestDB data. It works outside the database, while Parquet compression is
managed by QuestDB per partition. If you already run on ZFS, see
[ZFS compression](/docs/deployment/compression-zfs/).
:::

### Compress partitions on local disk

A policy with only a `TO PARQUET` stage compresses older partitions and keeps
all data on local disk. Attach it at table creation:

```questdb-sql title="Web Console - Create a table with a storage policy"
CREATE TABLE trades (
    ts TIMESTAMP,
    symbol SYMBOL,
    price DOUBLE
) TIMESTAMP(ts) PARTITION BY DAY
  STORAGE POLICY(TO PARQUET 3d);
```

Or attach it to an existing table:

```questdb-sql title="Web Console - Set a storage policy on an existing table"
ALTER TABLE trades SET STORAGE POLICY(TO PARQUET 3 DAYS);
```

Set the `TO PARQUET` delay beyond the window in which late or out-of-order rows
usually arrive. Rows that land on a Parquet partition cause QuestDB to rewrite
it. To trade CPU for a higher compression ratio, change the codec, for example
to `ZSTD`, as described in
[Parquet data compression](/docs/concepts/parquet/#data-compression).

To also delete partitions after a retention window, add a `DROP LOCAL` stage,
for example `STORAGE POLICY(TO PARQUET 3d, DROP LOCAL 1M)`.

Check active policies via the `storage_policies` system view, and track
conversion with `SHOW PARTITIONS`, where converted partitions have `isParquet`
set to `true` and report their size in `parquetFileSize`:

```questdb-sql title="Web Console - Check policies and conversion progress"
SELECT * FROM storage_policies;
SHOW PARTITIONS FROM trades;
```

### Tier partitions to object storage

To keep historical partitions queryable without keeping them on local disk, add
the `TO REMOTE` stage. It uploads a Parquet copy to S3, Google Cloud Storage,
Azure Blob Storage, or a filesystem store, and `DROP LOCAL` then evicts the
local copy while queries keep working:

```questdb-sql title="Web Console - Tier partitions to object storage"
ALTER TABLE trades SET STORAGE POLICY(
    TO PARQUET 7 DAYS,
    TO REMOTE 14 DAYS,
    DROP LOCAL 30 DAYS
);
```

Tiering saves more storage on top of Parquet compression:

- Object storage usually costs less than the block storage behind local
  volumes.
- The cluster keeps a single copy of each remote partition. The primary and
  every replica read the same object instead of each holding its own copy.
- History is no longer limited by the size of a single volume.

By default, `DROP LOCAL` makes a partition read-only, so set it beyond the
longest window in which late rows or corrections can arrive. To keep rows that
arrive later, enable
[late rows in cold storage](/docs/concepts/cold-storage-late-rows/). See
[What happens to late rows](/docs/concepts/cold-storage/#what-happens-to-late-rows).

Tiering requires [cold storage](/docs/concepts/cold-storage/) to be enabled and
an object store root to be configured first. See
[Operating cold storage](/docs/operations/cold-storage/) for the setup
procedure.

For the full concept, including the stage model, timing, and replication
behavior, see [Storage Policy](/docs/concepts/storage-policy/) and
[ALTER TABLE SET STORAGE POLICY](/docs/query/sql/alter-table-set-storage-policy/).

### Migrating from TTL when upgrading from OSS

Tables that were created in OSS keep their existing `TTL` setting after you
upgrade to Enterprise, so no data is lost at upgrade time. On an existing table,
`ALTER TABLE SET TTL` with a non-zero value is then rejected with:

```
TTL is not supported on Enterprise tables; use a storage policy instead
```

(`CREATE TABLE ... TTL` is still accepted for backward compatibility: Enterprise
translates it into a `STORAGE POLICY(DROP LOCAL ...)`.) Materialized views are
not affected: they continue to use `TTL` for retention in Enterprise.

Before clearing the TTL, choose the replacement policy. Storage policies measure
age from the [partition's start](/docs/concepts/storage-policy/#ttl-evaluation),
while table TTL measures from its end. Reusing the same duration can delete data
up to one partition interval earlier.

The following example migrates a daily-partitioned `trades` table with
`TTL 30 DAYS`. It uses `DROP LOCAL 31 DAYS` to preserve a minimum 30-day window
based on the designated timestamp:

1. **Clear the existing TTL** by setting it to `0`. This is the only `SET TTL`
   value Enterprise accepts on a user table, and it is required before a
   storage policy can be attached:

   ```questdb-sql title="Clear the legacy TTL"
   ALTER TABLE trades SET TTL 0 HOURS;
   ```

2. **Attach the replacement policy.** `TO PARQUET` compresses older partitions
   without deleting their rows; `DROP LOCAL` provides retention:

   ```questdb-sql title="Preserve 30-day retention with daily partitions"
   ALTER TABLE trades SET STORAGE POLICY(
       TO PARQUET 3 DAYS,
       DROP LOCAL 31 DAYS
   );
   ```

   For retention without Parquet conversion, use
   `STORAGE POLICY(DROP LOCAL 31 DAYS)` on this daily-partitioned table. For other
   partition intervals or calendar-month/year durations, calculate the threshold
   from the partition-start rule rather than copying the old TTL value.

Do this for every table you want to keep managed automatically. Tables without
a storage policy retain their data indefinitely once their legacy TTL has been
cleared.

## 9. Double-check kernel limits

QuestDB works together with your server operating system to achieve maximum
performance. Prior to putting your server under heavy loads, consider checking
your
[kernel-based limitations](/docs/getting-started/capacity-planning/#os-configuration).

Specifically, increase the limits for how many files can be opened by your OS
and its users, and the maximum amount of virtual memory allowed. This helps
QuestDB operate most effectively.

## Next steps

This guide has prepared you for reliable, production-ready usage of QuestDB
Enterprise.

If you're new to QuestDB, consider checking out:

- [Ingestion overview](/docs/connect/overview/): Learn the various ingestion
  methods and their benefits and tradeoffs, and pick a language client.
- [Query & SQL overview](/docs/query/overview/): Learn how to query
  QuestDB.

Otherwise, enjoy!

## FAQ

### General Setup and Configuration

**Q: How do I change the default administrator password?**

A: To change the default administrator password, update your `server.conf` file
with the following lines, replacing `myadmin` and `my_very_secure_pwd` with your
chosen administrator username and a secure password:

```bash
acl.admin.user=myadmin
acl.admin.password=my_very_secure_pwd
```

**Q: What should I do if I encounter errors during the TLS setup process?**

A: If you encounter errors during the TLS setup, ensure that the certificate and
private key paths are correctly specified in your `server.conf` file. Also,
verify that your certificates are valid and not expired. For further
troubleshooting, consult the [TLS operations](/docs/security/tls/)
documentation.

### Security and Access Control

**Q: Can I recover a lost private key for a service account?**

A: No, once a private key for a service account is generated, it cannot be
retrieved again. It is crucial to store it securely immediately upon creation.
If lost, you will need to generate a new token for the service account.

**Q: How do I securely manage service account tokens?**

A: Securely managing service account tokens involves storing them in a safe
location, such as a secure secrets management tool. Limit the distribution of
these tokens and regularly rotate them to enhance security.

### Ingestion and Querying

**Q: What should I do if data ingestion via Kafka Connect fails?**

A: If data ingestion via Kafka Connect fails, check your service account
permissions and ensure the private key used in Kafka's configuration matches the
one generated for your service account. Also, verify your network settings and
ensure there are no connectivity issues between Kafka and QuestDB.

**Q: How can I troubleshoot issues with querying data using the PostgreSQL
interface?**

A: Ensure the service account or user has the correct permissions to query the
tables of interest. Verify the connection string and authentication details used
in your client application. For issues related to SSL, make sure the SSL mode is
appropriately configured in your client connection settings.

### Replication and Compression

**Q: What steps should I take if replication is not working as expected?**

A: Verify that the object storage is correctly set up and accessible by the
primary instance. Ensure the `server.conf` settings for replication are
correctly configured on both the primary and replica nodes. Check the logs for
any errors related to replication and ensure there's network connectivity
between all involved parties.

**Q: I set a storage policy with `TO PARQUET`, but I'm not observing reduced
storage usage. What could be the issue?**

A: An inactive partition becomes eligible for conversion when the
[reference time](/docs/concepts/storage-policy/#ttl-evaluation) is at least the
`TO PARQUET` delay after the partition's start, not its end. By default, the
reference time is the earlier of the latest table timestamp and the wall clock,
so a quiet table can delay conversion. The active partition never converts.
Policies are checked every 5 minutes by default, and eligible conversions run
asynchronously. Use `SHOW PARTITIONS FROM tableName` to confirm which partitions
have `isParquet` set to `true` and compare `parquetFileSize` with `diskSize`.
The compression ratio varies with the nature of your data, and some data does
not compress well. To trade CPU for a higher ratio, switch the codec to `ZSTD`, as described
in [Parquet data compression](/docs/concepts/parquet/#data-compression). If the
ratio still seems out of the expected range, please contact us.

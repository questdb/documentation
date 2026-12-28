---
title: High availability overview
sidebar_label: Overview
description:
  How QuestDB delivers high availability — server-side primary-replica
  replication, plus client-side failover and store-and-forward.
---

import { EnterpriseNote } from "@site/src/components/EnterpriseNote"

<EnterpriseNote>
  Primary-replica replication is a QuestDB Enterprise feature. Client failover
  and store-and-forward are available to all native clients.
</EnterpriseNote>

QuestDB approaches high availability in two layers, and a resilient deployment
usually needs both:

- **Server-side replication** keeps a hot copy of your data on one or more
  replica nodes, so the cluster survives the loss of a node. This is a QuestDB
  Enterprise feature, and it is the main subject of this page.
- **Client-side resilience** keeps your applications connected across the
  failover that replication makes possible.
  [Client failover](/docs/high-availability/client-failover/concepts/) lets a
  client walk a list of hosts when its connection breaks, and
  [store-and-forward](/docs/high-availability/store-and-forward/concepts/)
  buffers unacknowledged data locally so a producer never loses writes during
  the gap.

Replication moves the data; the client-side features make sure your
applications follow it. The rest of this page covers replication — see the
**Client Failover** and **Store-and-Forward** sections for the client side.

## Why use replication?

- **High availability** - Replicas can take over if the primary fails
- **Read scaling** - Distribute query load across multiple replicas
- **Disaster recovery** -
  [Recover to an arbitrary instant](/docs/operations/point-in-time-recovery/)
  using stored WAL files
- **Geographic distribution** - Place replicas closer to users in different regions
- **Zero performance impact** - Replicas don't affect primary performance

## How it works

The **primary** instance writes data to a
[Write Ahead Log (WAL)](/docs/concepts/write-ahead-log/) and uploads these files
to an object store (AWS S3, Azure Blob Storage, GCS, or NFS). **Replica**
instances download and apply these files to stay in sync.

```mermaid
graph TD
    primary[Primary]
    objectStore[Object Store]
    replica1[Replica 1]
    replica2[Replica 2]
    replicaN[Replica ..N]

    primary --> objectStore
    objectStore --> replica1
    objectStore --> replica2
    objectStore --> replicaN
```

This decoupled architecture means:
- Add or remove replicas without touching the primary
- Replicas can be in different regions or availability zones
- Object store provides durability and point-in-time recovery
- The primary role moves between nodes at runtime, see
  [Failover and role switch](/docs/high-availability/failover/)

By default every WAL table replicates to one object store, which provides
high availability. With
[replication destinations](/docs/high-availability/replication-destinations/),
a table can also replicate to other object stores, for archiving or for another
QuestDB to read, or not replicate at all, and a cluster can follow tables that
another QuestDB writes, as
[remote tables](/docs/query/sql/create-remote-table/). High availability still
depends only on the replication store.

## Availability strategies

**Hot availability** - Run replicas continuously alongside the primary for
instant failover. Faster recovery, higher cost. A replica is promoted in place
with [`SWITCH ROLE`](/docs/query/sql/switch-role/), without restarting either
node.

**Cold availability** - Reconstruct a new primary from the latest snapshot and
WAL files when needed. Slower recovery, lower cost.

## Supported object stores

| Store                | Status    |
| -------------------- | --------- |
| AWS S3               | Supported |
| Azure Blob Storage   | Supported |
| Google Cloud Storage | Supported |
| NFS filesystem       | Supported |
| HDFS                 | Planned   |

Need something else? [Contact us](/enterprise/contact/).

## Requirements

Replication works with **WAL-enabled tables** - tables that have a
[designated timestamp](/docs/concepts/designated-timestamp/) and are
[partitioned](/docs/concepts/partitions/). This covers most time-series use
cases.

Tables without timestamps (typically used for reference/lookup data) are not
replicated automatically and should be populated separately on each instance.

The audit trail of [audited views](/docs/security/audited-views/),
`sys.view_audit`, is a WAL table whose definition and storage policy replicate,
but whose rows do not: each node records the reads it serves. See
[Replication, backups, and read-only instances](/docs/security/audited-views/#replication-backups-and-read-only-instances).

The [ACL audit log](/docs/security/acl-audit-log/), `sys.acl_audit_log`, is
available in QuestDB Enterprise 4.2.1 and later. Unlike the view audit trail,
both its definition and rows replicate.
A replica promoted before receiving the table creates it using its own
[`acl.audit.storage.policy`](/docs/configuration/iam/#aclauditstoragepolicy)
setting, so configure that property on every node before upgrading.

## Storage policies in a replicated cluster

[Storage policy](/docs/concepts/storage-policy/) definitions are stored in
WAL-backed system tables, so the policy itself — the `TO PARQUET` and
`DROP LOCAL` TTLs and the active/disabled status — is replicated to every
instance through the same WAL pipeline as user data.

Enforcement, however, runs **independently on each instance**. Parquet files
are produced locally and are not replicated; each node's storage policy job
schedules its own `PARQUET_CONVERSION`, `PARQUET_COMMIT`, and `DROP_LOCAL`
work against its local data. As a result:

- At any given moment a partition may be in different states across the
  primary and its replicas (e.g. already converted on the primary but still
  native on a replica that hasn't yet hit its check interval).
- These differences are temporary. Once each instance's check job runs and
  processes the partition, the cluster converges to the same logical state.
- Tuning the [check interval](/docs/concepts/storage-policy/#configuration)
  (`storage.policy.check.interval`) or worker count
  (`storage.policy.worker.count`) per instance lets you trade conversion
  latency against background load on that node.

### Cold storage in a replicated cluster

The remote stages behave differently from the local ones. [Cold storage](/docs/concepts/cold-storage/) designates a single **manager** instance that uploads partitions, writes manifests, and runs remote garbage collection. Every other instance is a **refresher** and mirrors that state read-only.

- The manager role is **independent of the primary and replica roles**. All four combinations are valid, and running the manager on a replica moves upload and garbage-collection work off the primary.
- Promoting a replica to primary does not move the manager role, and moving the manager role does not affect replication. Each is switched separately, with [`SWITCH COLD STORAGE ROLE`](/docs/query/sql/switch-cold-storage-role/) for the manager.
- **Partition bytes never travel through the replication stream.** The `DROP LOCAL` event, which seals a partition or switches it to keep [late rows](/docs/concepts/cold-storage-late-rows/), replicates as a WAL event, and each instance then reads the shared object itself and installs its own local metadata. Every replica therefore needs read access to the object store.
- **Late rows stay on each instance** until the manager [compacts](/docs/concepts/cold-storage-late-rows/#compaction) them into new Parquet objects.
- **One root per database.** Every instance of the database shares one cold storage root, and no other database may use it ([`ER010`](/docs/troubleshooting/error-codes/#er010)). A replica behind what the root has published cannot be promoted to primary ([`ER011`](/docs/troubleshooting/error-codes/#er011)).
- **Upgrade the manager last.** A cold storage manager of QuestDB Enterprise 5.0 or later writes the root in a format that earlier releases cannot read. Open source nodes suspend WAL apply on cold storage events, and earlier releases on the event that switches a partition to keep late rows. See [Upgrade](/docs/operations/upgrade/#upgrading-to-50).

See [Operating cold storage](/docs/operations/cold-storage/) for the manager handoff procedure and its preconditions.

## Resource groups in a replicated cluster

[Resource group](/docs/concepts/resource-groups/) policies and their principal
mappings live in a WAL-backed system catalog, so they replicate to every
instance through the same pipeline as user data. Enforcement then runs locally
on each instance, against the catalog snapshot that instance holds.

What that means while a replica is behind, including why a lagging replica
cannot be promoted, is covered in
[Replication and catalog lag](/docs/concepts/resource-groups/#behaviour-under-failure-and-on-replicas).

## Bring Your Own Cloud (BYOC)

QuestDB Enterprise can be self-managed or operated by QuestDB's team under the
[BYOC model](https://questdb.com/byoc/).

With BYOC, QuestDB handles operations of all primary and replica instances on
your infrastructure. Managed infrastructure uses standard cloud provider tools
(CloudFormation for AWS, Lighthouse for Azure) and is fully owned and auditable
by you.

## Next steps

- [Setup Guide](/docs/high-availability/setup/) — configure object storage, the
  primary, and replica nodes.
- [Replication destinations](/docs/high-availability/replication-destinations/):
  choose per table which object stores it replicates to, and follow tables
  another QuestDB writes.
- [Failover and role switch](/docs/high-availability/failover/) — switch roles
  in place, promote a replica, and recover from a refused switch.
- [Disaster recovery](/docs/high-availability/disaster-recovery/) — failure
  scenarios and the migration procedures that recover from them.
- [Client failover](/docs/high-availability/client-failover/concepts/) —
  configure your applications to follow a primary promotion automatically.
- [Store-and-forward](/docs/high-availability/store-and-forward/concepts/) —
  buffer unacknowledged writes on the client so a producer survives an outage
  without data loss.

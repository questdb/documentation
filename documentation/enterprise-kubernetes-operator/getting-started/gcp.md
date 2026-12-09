---
title: Deploy QuestDB on Google Kubernetes Engine
description: Run QuestDB Enterprise on GKE Standard with Persistent Disk and keyless access to Cloud Storage.
---

Run QuestDB Enterprise on GKE Standard and store backups in an existing Google
Cloud Storage bucket without creating a service-account key. Use Operator
v0.4.2 or later. QuestDB pods access the bucket through Workload Identity
Federation for GKE. The operator does not need a Google Cloud identity and does
not create or access the bucket.

Check the [tested versions](/docs/enterprise-kubernetes-operator/known-limitations/#supported-platforms-and-versions)
and [installation requirements](/docs/enterprise-kubernetes-operator/installation/)
before starting. You need `gcloud`, `gke-gcloud-auth-plugin`, `kubectl`, and Helm,
and permission to install the operator and configure IAM on the bucket and a
Google service account.

## 1. Check your cluster and storage

Use a GKE Standard cluster with the Compute Engine Persistent Disk CSI driver
and Workload Identity Federation for GKE enabled. Every node pool where QuestDB
may run must use the GKE metadata server (`GKE_METADATA`). See Google's
[Workload Identity Federation setup](https://cloud.google.com/kubernetes-engine/docs/how-to/workload-identity)
and [Persistent Disk CSI driver setup](https://cloud.google.com/kubernetes-engine/docs/how-to/persistent-volumes/gce-pd-csi-driver).

After pointing `kubectl` at the cluster, check the CSI driver and StorageClass:

```sh
kubectl get csidriver pd.csi.storage.gke.io
kubectl get storageclass standard-rwo -o yaml
```

GKE's `standard-rwo` StorageClass uses `pd-balanced`. Use it or an equivalent
CSI StorageClass with `WaitForFirstConsumer` and `allowVolumeExpansion: true`.
QuestDB data claims must use `ReadWriteOnce`, not `ReadWriteOncePod`, so the
kubelet applies `fsGroup` for the non-root QuestDB process. A zonal disk must be
attached to a node in its zone; leave capacity for rescheduling there.

## 2. Give the QuestDB pods bucket access

Use an existing private bucket with uniform bucket-level access. The example
uses a dedicated tenant namespace and a dedicated Google service account in the
GKE project's workload identity pool. Replace the example project and bucket
names before running these commands. The bucket can be in another project if
you have permission to grant the service account access to it.

```sh
GKE_PROJECT_ID='your-gke-project'
QDB_NAMESPACE='qdb-tenant'
GCS_BUCKET='your-existing-questdb-bucket'
GSA_NAME='questdb-gcs'
GSA_EMAIL="$GSA_NAME@$GKE_PROJECT_ID.iam.gserviceaccount.com"

kubectl create namespace "$QDB_NAMESPACE"
kubectl -n "$QDB_NAMESPACE" get serviceaccount default

gcloud iam service-accounts create "$GSA_NAME" --project "$GKE_PROJECT_ID"
gcloud storage buckets add-iam-policy-binding "gs://$GCS_BUCKET" \
  --member="serviceAccount:$GSA_EMAIL" --role=roles/storage.objectAdmin

gcloud iam service-accounts add-iam-policy-binding "$GSA_EMAIL" \
  --project "$GKE_PROJECT_ID" \
  --member="serviceAccount:$GKE_PROJECT_ID.svc.id.goog[$QDB_NAMESPACE/default]" \
  --role=roles/iam.workloadIdentityUser

kubectl -n "$QDB_NAMESPACE" annotate serviceaccount default \
  "iam.gke.io/gcp-service-account=$GSA_EMAIL"
```

The bucket role allows QuestDB to read, write, and remove objects, including
backup retention cleanup. Do not grant it at project scope. No service-account
key or `credentialsSecret` is needed.

:::warning
Use this namespace only for QuestDB. Any pod using its `default` Kubernetes
ServiceAccount can inherit the bucket permissions. Do not reuse that namespace
and ServiceAccount combination in unrelated clusters in the same workload
identity pool.
:::

## 3. Install the operator and configure image pulls

Follow the [canonical Helm install](/docs/enterprise-kubernetes-operator/installation/#canonical-helm-install)
with the operator image pull Secret in `questdb-operator-system`. If you manage
CRDs separately, install the CRDs for your operator release before creating a
GCS store. Check that the operator rollout has completed.

Workload Identity Federation grants access to GCS from running database pods;
it does not let kubelets pull the private database image. Create a separate
pull Secret in the tenant namespace with the registry credentials supplied by
QuestDB:

```bash
REGISTRY_USER='your-registry-user'
read -r -s -p 'Registry password: ' REGISTRY_PASSWORD; echo
kubectl create secret docker-registry questdb-registry \
  --namespace "$QDB_NAMESPACE" \
  --docker-server=registry.distribution.questdb.io \
  --docker-username="$REGISTRY_USER" \
  --docker-password="$REGISTRY_PASSWORD"
unset REGISTRY_PASSWORD
```

If kubelets already have pull access to an entitled image in a private registry,
use that image reference and omit `spec.imagePullSecrets` only if no Secret is
needed.

## 4. Create QuestDB and verify a backup

The manifest starts one instance with scheduled backups. Choose a distinct
backup root for each cluster that uses the bucket. Decide whether to enable
[PGWire TLS](/docs/enterprise-kubernetes-operator/configuration/#pgwire-tls)
before creating a production cluster; this example leaves it off.

```sh
cat <<EOF | kubectl apply -f -
apiVersion: questdb.io/v1alpha1
kind: QuestDBObjectStore
metadata:
  name: questdb-store
  namespace: $QDB_NAMESPACE
spec:
  provider: GCS
  gcs:
    bucket: $GCS_BUCKET
---
apiVersion: questdb.io/v1alpha1
kind: QuestDBCluster
metadata:
  name: questdb
  namespace: $QDB_NAMESPACE
spec:
  image: registry.distribution.questdb.io/questdb:4.2.1-enterprise
  imagePullSecrets:
    - name: questdb-registry
  instances: 1
  storage:
    storageClassName: standard-rwo
    size: 20Gi
  resources:
    requests:
      cpu: "1"
      memory: 2Gi
    limits:
      cpu: "1"
      memory: 2Gi
  objectStoreRef:
    name: questdb-store
  backup:
    enabled: true
    schedule: "*/5 * * * *"
    root: backup/$QDB_NAMESPACE/questdb/
EOF
```

Inspect the cluster and wait for a successful backup. An empty backup status
means the operator has not observed a backup yet. A healthy primary alone does
not prove that GCS access works.

```sh
kubectl -n "$QDB_NAMESPACE" describe questdbcluster questdb
kubectl -n "$QDB_NAMESPACE" get questdbcluster questdb \
  -o jsonpath='{.status.backup.lastBackup.status}{"\t"}{.status.backup.lastBackup.endTime}{"\n"}'
```

Continue when backup status is `completed`. If the backup fails with a GCS
permission error, check the bucket binding, namespace ServiceAccount
annotation, and workload metadata mode on the node pool running the pod. See
[Backup and restore](/docs/enterprise-kubernetes-operator/operations/backup-restore/)
for recovery procedures and
[High availability](/docs/enterprise-kubernetes-operator/high-availability/)
for adding replicas. If you enable
[cold storage](/docs/enterprise-kubernetes-operator/configuration/#cold-storage),
use an independent cold prefix (or a dedicated bucket) and retain it with the
corresponding backups.

module.exports = {
  docs: [
    "introduction",
    "schema-design-essentials",

    // ===================
    // GETTING STARTED
    // ===================
    {
      type: "category",
      label: "Getting Started",
      collapsed: true,
      items: [
        "getting-started/quick-start",
        "getting-started/ai-coding-agents",
        "getting-started/capacity-planning",
        "getting-started/create-database",
        {
          id: "getting-started/migrate-to-enterprise",
          type: "doc",
          label: "Upgrade to QuestDB Enterprise",
        },
        {
          id: "getting-started/enterprise-quick-start",
          type: "doc",
          label: "QuestDB Enterprise Quick Start",
        },
        {
          type: "link",
          label: "Web Console overview",
          href: "/docs/getting-started/web-console/overview/",
        },
      ],
    },
    // ===================
    // CONNECT
    // ===================
    {
      type: "category",
      label: "Connect",
      items: [
        {
          id: "connect/overview",
          type: "doc",
          label: "Overview",
        },
        {
          type: "category",
          label: "Client Libraries",
          items: [
            {
              id: "connect/clients/connect-string",
              type: "doc",
              label: "Connect string",
            },
            {
              id: "connect/clients/java",
              type: "doc",
              label: "Java",
            },
            {
              id: "connect/clients/python",
              type: "doc",
              label: "Python",
            },
            {
              id: "connect/clients/go",
              type: "doc",
              label: "Go",
            },
            {
              id: "connect/clients/rust",
              type: "doc",
              label: "Rust",
            },
            {
              id: "connect/clients/nodejs",
              type: "doc",
              label: "Node.js",
            },
            {
              id: "connect/clients/browser",
              type: "doc",
              label: "Browser (JavaScript)",
            },
            {
              id: "connect/clients/c-and-cpp",
              type: "doc",
              label: "C & C++",
            },
            {
              id: "connect/clients/dotnet",
              type: "doc",
              label: ".NET",
            },
            {
              id: "connect/clients/ruby",
              type: "doc",
              label: "Ruby",
            },
            {
              id: "connect/clients/date-to-timestamp-conversion",
              type: "doc",
              label: "Date to Timestamp",
            },
          ],
        },
        {
          id: "connect/agents",
          type: "doc",
          label: "Agents",
        },
        {
          type: "category",
          label: "Connectors",
          collapsed: true,
          items: [
            "connect/message-brokers/kafka",
            "connect/message-brokers/telegraf",
            "connect/message-brokers/redpanda",
            "connect/message-brokers/flink",
            "connect/message-brokers/iggy",
            "connect/connectors/databento",
            "connect/connectors/dbt",
          ],
        },
        {
          type: "category",
          label: "REST API",
          collapsed: true,
          items: [
            "connect/compatibility/rest-api",
            "connect/compatibility/import-csv",
            {
              label: "Parquet Export",
              type: "link",
              href: "/docs/concepts/parquet/#export",
            },
          ],
        },
        {
          type: "category",
          label: "Compatibility Protocols",
          items: [
            {
              type: "category",
              label: "InfluxDB Line Protocol (ILP)",
              collapsed: true,
              items: [
                {
                  id: "connect/compatibility/ilp/overview",
                  type: "doc",
                  label: "Overview",
                },
                {
                  id: "connect/compatibility/ilp/columnset-types",
                  type: "doc",
                  label: "Columnset Types",
                },
                {
                  id: "connect/compatibility/ilp/advanced-settings",
                  type: "doc",
                  label: "Advanced Settings",
                },
              ],
            },
            {
              type: "category",
              label: "PostgreSQL Wire Protocol (PGWire)",
              collapsed: true,
              items: [
                {
                  id: "connect/compatibility/pgwire/overview",
                  type: "doc",
                  label: "Overview",
                },
                {
                  id: "connect/compatibility/pgwire/large-result-sets",
                  type: "doc",
                  label: "Large Result Sets",
                },
                {
                  id: "connect/compatibility/pgwire/python",
                  type: "doc",
                  label: "Python",
                },
                {
                  id: "connect/compatibility/pgwire/go",
                  type: "doc",
                  label: "Go",
                },
                {
                  id: "connect/compatibility/pgwire/java",
                  type: "doc",
                  label: "Java",
                },
                {
                  id: "connect/compatibility/pgwire/rust",
                  type: "doc",
                  label: "Rust",
                },
                {
                  id: "connect/compatibility/pgwire/nodejs",
                  type: "doc",
                  label: "Node.js",
                },
                {
                  id: "connect/compatibility/pgwire/dotnet",
                  type: "doc",
                  label: ".NET",
                },
                {
                  id: "connect/compatibility/pgwire/php",
                  type: "doc",
                  label: "PHP",
                },
                {
                  id: "connect/compatibility/pgwire/r",
                  type: "doc",
                  label: "R",
                },
                {
                  id: "connect/compatibility/pgwire/c-and-cpp",
                  type: "doc",
                  label: "C/C++",
                },
              ],
            },
          ],
        },
        {
          id: "connect/java-embedded",
          type: "doc",
          label: "Java Embedded",
        },
        {
          label: "Wire Protocols",
          type: "category",
          collapsed: true,
          items: [
            {
              id: "connect/wire-protocols/overview",
              type: "doc",
              label: "Overview",
            },
            {
              id: "connect/wire-protocols/qwp-ingress-websocket",
              type: "doc",
              label: "QWP Ingress (WebSocket)",
            },
            {
              id: "connect/wire-protocols/qwp-egress-websocket",
              type: "doc",
              label: "QWP Egress (WebSocket)",
            },
            {
              id: "connect/wire-protocols/qwp-client-behavior",
              type: "doc",
              label: "QWP Client Behaviour",
            },
          ],
        },
      ],
    },

    // ===================
    // SQL REFERENCE
    // ===================
    {
      type: "category",
      label: "SQL Reference",
      items: [
        "query/overview",
        "concepts/deep-dive/sql-extensions",
        {
          type: "category",
          label: "Data Types",
          collapsed: true,
          items: [
            {
              id: "query/datatypes/overview",
              type: "doc",
              label: "Overview",
            },
            "query/datatypes/array",
            "query/datatypes/decimal",
            "query/datatypes/geohashes",
          ],
        },
        {
          type: "category",
          label: "SQL Syntax",
          collapsed: true,
          items: [
            {
              id: "query/sql/acl/add-user",
              type: "doc",
            },
            {
              type: "category",
              label: "ALTER",
              items: [
                {
                  type: "category",
                  label: "ALTER GROUP",
                  // Ordered by the label the sidebar renders, not the doc id
                  items: [
                    "query/sql/acl/alter-group-drop-external-alias", // DROP EXTERNAL ALIAS
                    "query/sql/acl/alter-group-set-memory-limit", // SET MEMORY LIMIT
                    "query/sql/acl/alter-group-set-resource-group", // SET RESOURCE GROUP
                    "query/sql/acl/alter-group-unset-resource-group", // UNSET RESOURCE GROUP
                    "query/sql/acl/alter-group-with-external-alias", // WITH EXTERNAL ALIAS
                  ],
                },
                {
                  id: "query/sql/acl/alter-resource-group",
                  type: "doc",
                },
                {
                  type: "category",
                  label: "ALTER SERVICE ACCOUNT",
                  // Ordered by the label the sidebar renders, not the doc id
                  items: [
                    "query/sql/acl/alter-service-account-create-token", // CREATE TOKEN
                    "query/sql/acl/alter-service-account-disable", // DISABLE
                    "query/sql/acl/alter-service-account-drop-token", // DROP TOKEN
                    "query/sql/acl/alter-service-account-enable", // ENABLE
                    "query/sql/acl/alter-service-account-set-memory-limit", // SET MEMORY LIMIT
                    "query/sql/acl/alter-service-account-set-resource-group", // SET RESOURCE GROUP
                    "query/sql/acl/alter-service-account-unset-resource-group", // UNSET RESOURCE GROUP
                    "query/sql/acl/alter-service-account-with-no-password", // WITH NO PASSWORD
                    "query/sql/acl/alter-service-account-with-password", // WITH PASSWORD
                  ],
                },
                {
                  type: "category",
                  label: "ALTER TABLE",
                  items: [
                    "query/sql/alter-table-add-column",
                    {
                      type: "category",
                      label: "ALTER COLUMN",
                      items: [
                        "query/sql/alter-table-alter-column-add-index",
                        "query/sql/alter-table-alter-column-cache",
                        "query/sql/alter-table-change-column-type",
                        "query/sql/alter-table-alter-column-drop-index",
                        "query/sql/alter-table-alter-column-set-parquet",
                        "query/sql/alter-table-change-symbol-capacity",
                      ],
                    },
                    // Ordered by the label the sidebar renders, not the doc id
                    "query/sql/alter-table-change-column-type", // COLUMN TYPE
                    "query/sql/alter-table-compact", // COMPACT
                    "query/sql/alter-table-disable-deduplication", // DEDUP DISABLE
                    "query/sql/alter-table-enable-deduplication", // DEDUP ENABLE
                    "query/sql/alter-table-drop-column", // DROP COLUMN
                    "query/sql/alter-table-drop-partition", // DROP PARTITION
                    "query/sql/alter-table-force-reindex-parquet", // FORCE REINDEX PARQUET
                    "query/sql/alter-table-rebase-wal", // REBASE WAL
                    "query/sql/alter-table-rename-column", // RENAME COLUMN
                    "query/sql/alter-table-resume-remote", // RESUME REMOTE
                    "query/sql/alter-table-resume-wal", // RESUME WAL
                    "query/sql/alter-table-set-format", // SET FORMAT
                    "query/sql/alter-table-set-param", // SET PARAM
                    "query/sql/alter-table-set-replication", // SET REPLICATION
                    "query/sql/alter-table-set-storage-policy", // SET STORAGE POLICY
                    "query/sql/alter-table-set-ttl", // SET TTL
                    "query/sql/alter-table-set-type", // SET TYPE
                    "query/sql/alter-table-squash-partitions", // SQUASH PARTITIONS
                    "query/sql/alter-table-suspend-wal", // SUSPEND WAL
                    "query/sql/alter-table-change-symbol-capacity", // SYMBOL CAPACITY
                  ],
                },
                {
                  type: "category",
                  label: "ALTER LIVE VIEW",
                  items: [
                    "query/sql/alter-live-view-resume-wal",
                    "query/sql/alter-live-view-suspend-wal",
                  ],
                },
                {
                  type: "category",
                  label: "ALTER MATERIALIZED VIEW",
                  items: [
                    {
                      type: "category",
                      label: "ALTER COLUMN",
                      items: [
                        "query/sql/alter-mat-view-alter-column-add-index",
                        "query/sql/alter-mat-view-alter-column-drop-index",
                      ],
                    },
                    "query/sql/alter-mat-view-add-column",
                    "query/sql/alter-mat-view-as",
                    "query/sql/alter-mat-view-drop-column",
                    "query/sql/alter-mat-view-drop-partition",
                    "query/sql/alter-mat-view-resume-wal",
                    "query/sql/alter-mat-view-set-refresh",
                    "query/sql/alter-mat-view-set-refresh-limit",
                    "query/sql/alter-mat-view-set-replication",
                    "query/sql/alter-mat-view-set-ttl",
                    "query/sql/alter-mat-view-set-expire",
                  ],
                },
                {
                  type: "category",
                  label: "ALTER USER",
                  // Ordered by the label the sidebar renders, not the doc id
                  items: [
                    "query/sql/acl/alter-user-create-token", // CREATE TOKEN
                    "query/sql/acl/alter-user-disable", // DISABLE
                    "query/sql/acl/alter-user-drop-token", // DROP TOKEN
                    "query/sql/acl/alter-user-enable", // ENABLE
                    "query/sql/acl/alter-user-set-memory-limit", // SET MEMORY LIMIT
                    "query/sql/acl/alter-user-set-resource-group", // SET RESOURCE GROUP
                    "query/sql/acl/alter-user-unset-resource-group", // UNSET RESOURCE GROUP
                    "query/sql/acl/alter-user-with-no-password", // WITH NO PASSWORD
                    "query/sql/acl/alter-user-with-password", // WITH PASSWORD
                  ],
                },
                "query/sql/alter-view",
              ],
            },
            "query/sql/acl/assume-service-account",
            "query/sql/backup",
            "query/sql/cancel-query",
            "query/sql/checkpoint",
            "query/sql/compile-view",
            "query/sql/copy",
            {
              type: "category",
              label: "CREATE",
              items: [
                {
                  id: "query/sql/acl/create-group",
                  type: "doc",
                },
                "query/sql/create-live-view",
                "query/sql/create-mat-view",
                "query/sql/create-remote-table",
                {
                  id: "query/sql/acl/create-resource-group",
                  type: "doc",
                },
                {
                  id: "query/sql/acl/create-service-account",
                  type: "doc",
                },
                "query/sql/create-table",
                {
                  id: "query/sql/acl/create-user",
                  type: "doc",
                },
                "query/sql/create-view",
              ],
            },
            {
              type: "category",
              label: "DROP",
              items: [
                {
                  id: "query/sql/acl/drop-group",
                  type: "doc",
                },
                "query/sql/drop-live-view",
                "query/sql/drop-mat-view",
                {
                  id: "query/sql/acl/drop-resource-group",
                  type: "doc",
                },
                {
                  id: "query/sql/acl/drop-service-account",
                  type: "doc",
                },
                "query/sql/drop",
                {
                  id: "query/sql/acl/drop-user",
                  type: "doc",
                },
                "query/sql/drop-view",
              ],
            },
            {
              id: "query/sql/acl/exit-service-account",
              type: "doc",
            },
            "query/sql/explain",
            {
              type: "category",
              label: "GRANT",
              items: [
                {
                  id: "query/sql/acl/grant",
                  type: "doc",
                },
                {
                  id: "query/sql/acl/grant-assume-service-account",
                  type: "doc",
                },
              ],
            },
            "query/sql/insert",
            "query/sql/refresh-mat-view",
            "query/sql/reindex",
            {
              id: "query/sql/acl/remove-user",
              type: "doc",
            },
            "query/sql/rename",
            "query/sql/restore-table",
            {
              type: "category",
              label: "REVOKE",
              items: [
                {
                  id: "query/sql/acl/revoke",
                  type: "doc",
                },
                {
                  id: "query/sql/acl/revoke-assume-service-account",
                  type: "doc",
                },
              ],
            },
            {
              type: "category",
              label: "SELECT",
              items: [
                "query/sql/select",
                "query/sql/asof-join",
                "query/sql/case",
                "query/sql/cast",
                "query/sql/cube",
                "query/sql/declare",
                "query/sql/distinct",
                "query/sql/fill",
                "query/sql/group-by",
                "query/sql/grouping-sets",
                "query/sql/horizon-join",
                "query/sql/join",
                "query/sql/lateral-join",
                "query/sql/latest-on",
                "query/sql/limit",
                "query/sql/order-by",
                "query/sql/pivot",
                "query/sql/rollup",
                "query/sql/sample-by",
                "query/sql/subsample",
                "query/sql/unnest",
                "query/sql/where",
                "query/sql/window-join",
                "query/sql/with",
              ],
            },
            "query/sql/show",
            "query/sql/snapshot",
            "query/sql/switch-cold-storage-role",
            "query/sql/switch-role",
            "query/sql/truncate",
            "query/sql/union-except-intersect",
            "query/sql/update",
            "query/sql/vacuum-table",
          ],
        },
        "query/sql-execution-order",
        {
          type: "category",
          label: "Functions",
          items: [
            "query/functions/access-control",
            "query/functions/aggregation",
            "query/functions/array",
            "query/functions/binary",
            "query/functions/boolean",
            "query/functions/conditional",
            "query/functions/date-time",
            "query/functions/finance",
            "query/functions/hash",
            "query/functions/json",
            "query/functions/meta",
            "query/functions/numeric",
            "query/functions/parquet",
            "query/functions/pattern-matching",
            "query/functions/random-value-generator",
            "query/functions/row-generator",
            "query/functions/spatial",
            "query/functions/text",
            "query/functions/timestamp",
            "query/functions/touch",
            "query/functions/trigonometric",
            "query/functions/uuid",
            "query/functions/visualization",
            {
              type: "category",
              label: "Window Functions",
              items: [
                "query/functions/window-functions/overview",
                "query/functions/window-functions/reference",
                "query/functions/window-functions/syntax",
              ],
            },
          ],
        },
        {
          type: "category",
          label: "Operators",
          items: [
            "query/operators/bitwise",
            "query/operators/comparison",
            "query/operators/date-time",
            {
              id: "query/operators/tick",
              type: "doc",
              label: "Time Intervals (TICK)",
            },
            "query/operators/exchange-calendars",
            "query/operators/ipv4",
            "query/operators/logical",
            "query/operators/misc",
            "query/operators/numeric",
            "query/operators/precedence",
            "query/operators/spatial",
            "query/operators/text",
          ],
        },
      ],
    },

    // ===================
    // WEB CONSOLE
    // ===================
    {
      type: "category",
      label: "Web Console",
      collapsed: true,
      link: {
        type: "doc",
        id: "getting-started/web-console/overview",
      },
      items: [
        "getting-started/web-console/code-editor",
        {
          type: "category",
          label: "Notebooks",
          collapsed: true,
          link: {
            type: "doc",
            id: "getting-started/web-console/notebooks/overview",
          },
          items: [
            {
              type: "doc",
              id: "getting-started/web-console/notebooks/overview",
              label: "Overview",
            },
            "getting-started/web-console/notebooks/cells",
            "getting-started/web-console/notebooks/charts",
            "getting-started/web-console/notebooks/tables",
            "getting-started/web-console/notebooks/variables",
            "getting-started/web-console/notebooks/live-dashboards",
            "getting-started/web-console/notebooks/manage-share",
          ],
        },
        "getting-started/web-console/mcp-server",
        "getting-started/web-console/questdb-ai",
        "getting-started/web-console/metrics-view",
        "getting-started/web-console/schema-explorer",
        "getting-started/web-console/table-details",
        "getting-started/web-console/result-grid",
        "getting-started/web-console/query-log",
        "getting-started/web-console/query-activity",
        "getting-started/web-console/import-csv",
      ],
    },

    // ===================
    // CONCEPTS
    // ===================
    {
      label: "Concepts",
      type: "category",
      items: [
        {
          type: "category",
          label: "Core Concepts",
          collapsed: false,
          items: [
            "concepts/designated-timestamp",
            "concepts/out-of-order-data",
            "concepts/timestamps-timezones",
            "concepts/partitions",
            "concepts/merge-append-partitions",
            {
              id: "concepts/parquet",
              type: "doc",
              label: "Parquet",
            },
            "concepts/symbol",
            {
              id: "concepts/views",
              type: "doc",
              label: "Views",
            },
            {
              id: "concepts/materialized-views",
              type: "doc",
              label: "Materialized Views",
            },
            {
              id: "concepts/live-views",
              type: "doc",
              label: "Live Views",
            },
            "concepts/deduplication",
            "concepts/delivery-semantics",
            "concepts/ttl",
            "concepts/expire-rows",
            "concepts/storage-policy",
            {
              type: "category",
              label: "Cold Storage",
              collapsed: false,
              // Labels come from each page's sidebar_label: Overview, Late rows
              items: ["concepts/cold-storage", "concepts/cold-storage-late-rows"],
            },
            {
              id: "concepts/resource-groups",
              type: "doc",
              label: "Resource Groups",
            },
            "concepts/write-ahead-log",
            "concepts/durability",
          ],
        },
        {
          type: "category",
          label: "Deep Dive",
          collapsed: true,
          items: [
            "concepts/deep-dive/indexes",
            "concepts/deep-dive/posting-index",
            "concepts/deep-dive/interval-scan",
            "concepts/deep-dive/jit-compiler",
            "concepts/deep-dive/query-tracing",
            "concepts/deep-dive/sql-optimizer-hints",
            "concepts/deep-dive/root-directory-structure",
          ],
        },
      ],
    },

    // ===================
    // ARCHITECTURE
    // ===================
    {
      label: "Architecture",
      type: "category",
      items: [
        "architecture/overview",
        "architecture/storage-engine",
        "architecture/memory-management",
        "architecture/query-engine",
        "architecture/time-series-optimizations",
        "architecture/observability",
      ],
    },

    // ===================
    // CONFIGURATION
    // ===================
    {
      label: "Configuration",
      type: "category",
      items: [
        {
          id: "configuration/overview",
          type: "doc",
          label: "Overview",
        },
        "configuration/audited-views",
        "configuration/cairo-engine",
        "configuration/cold-storage",
        "configuration/copy-settings",
        "configuration/http-server",
        "configuration/iam",
        "configuration/ingestion",
        "configuration/live-views",
        "configuration/logging-metrics",
        "configuration/materialized-views",
        "configuration/http-min-server",
        "configuration/oidc",
        "configuration/parallel-sql-execution",
        "configuration/postgres-wire-protocol",
        "configuration/qwp",
        "configuration/database-replication",
        {
          id: "configuration/resource-groups",
          type: "doc",
          label: "Resource groups",
        },
        "configuration/shared-workers",
        "configuration/storage-policy",
        "configuration/telemetry",
        "configuration/tls",
        "configuration/wal",
      ],
    },

    // ===================
    // SECURITY
    // ===================
    {
      label: "Security",
      type: "category",
      items: [
        {
          id: "security/governance",
          type: "doc",
          label: "Governance and auditing",
        },
        {
          id: "security/rbac",
          type: "doc",
          label: "Role-Based Access Control (RBAC)",
        },
        {
          id: "security/oidc",
          type: "doc",
          label: "OpenID Connect (OIDC)",
        },
        {
          id: "security/acl-audit-log",
          type: "doc",
          label: "ACL audit log",
        },
        {
          id: "security/audited-views",
          type: "doc",
          label: "Audited views",
        },
        {
          type: "doc",
          id: "security/tls",
        },
        {
          id: "security/vulnerabilities",
          type: "doc",
          label: "Vulnerabilities (CVEs)",
        },
      ],
    },

    // ===================
    // HIGH AVAILABILITY
    // ===================
    {
      label: "High Availability",
      type: "category",
      items: [
        {
          id: "high-availability/overview",
          type: "doc",
          label: "Overview",
        },
        {
          type: "category",
          label: "Replication",
          items: [
            "high-availability/setup",
            "high-availability/replication-destinations",
            "high-availability/failover",
            "high-availability/disaster-recovery",
            "high-availability/tuning",
            "high-availability/wal-cleanup",
          ],
        },
        {
          type: "category",
          label: "Client Failover",
          items: [
            "high-availability/client-failover/concepts",
            "high-availability/client-failover/configuration",
          ],
        },
        {
          type: "category",
          label: "Store-and-Forward",
          items: [
            "high-availability/store-and-forward/concepts",
            "high-availability/store-and-forward/when-to-use",
            "high-availability/store-and-forward/operating-and-tuning",
            "high-availability/store-and-forward/configuration",
          ],
        },
      ],
    },

    // ===================
    // OPERATIONS
    // ===================
    {
      label: "Operations",
      type: "category",
      items: [
        "operations/upgrade",
        "operations/backup",
        "operations/point-in-time-recovery",
        {
          id: "operations/cold-storage",
          type: "doc",
          label: "Cold storage",
        },
        {
          id: "operations/resource-groups",
          type: "doc",
          label: "Resource groups",
        },
        "operations/logging-metrics",
        "operations/monitoring-alerting",
        "operations/data-retention",
        "operations/updating-data",
        "operations/modifying-data",
        "operations/task-automation",
      ],
    },

    // ===================
    // DEPLOYMENT
    // ===================
    {
      label: "Deployment",
      type: "category",
      items: [
        "deployment/docker",
        "deployment/kubernetes",
        {
          type: "category",
          label: "Enterprise Kubernetes Operator",
          collapsed: true,
          link: {
            type: "doc",
            id: "enterprise-kubernetes-operator/index",
          },
          items: [
            {
              type: "doc",
              id: "enterprise-kubernetes-operator/index",
              label: "Overview",
            },
            "enterprise-kubernetes-operator/installation",
            {
              type: "category",
              label: "Getting Started",
              collapsed: true,
              items: [
                {
                  type: "doc",
                  id: "enterprise-kubernetes-operator/getting-started/aws",
                  label: "Amazon EKS",
                },
                {
                  type: "doc",
                  id: "enterprise-kubernetes-operator/getting-started/azure",
                  label: "Azure AKS",
                },
                {
                  type: "doc",
                  id: "enterprise-kubernetes-operator/getting-started/gcp",
                  label: "Google Kubernetes Engine",
                },
                {
                  type: "doc",
                  id: "enterprise-kubernetes-operator/getting-started/migrate",
                  label: "Migrate existing QuestDB",
                },
              ],
            },
            "enterprise-kubernetes-operator/configuration",
            {
              type: "category",
              label: "Day 2 operations",
              items: [
                "enterprise-kubernetes-operator/operations/operator",
                "enterprise-kubernetes-operator/operations/database",
                "enterprise-kubernetes-operator/operations/backup-restore",
                "enterprise-kubernetes-operator/high-availability",
                "enterprise-kubernetes-operator/troubleshooting",
              ],
            },
            {
              type: "category",
              label: "Reference",
              items: [
                "enterprise-kubernetes-operator/known-limitations",
                "enterprise-kubernetes-operator/support",
                "enterprise-kubernetes-operator/releases",
                "enterprise-kubernetes-operator/reference/api",
              ],
            },
          ],
        },
        "deployment/systemd",
        "deployment/aws",
        "deployment/azure",
        "deployment/gcp",
        "deployment/digital-ocean",
        "deployment/hetzner",
        "deployment/compression-zfs",
      ],
    },

    // ===================
    // INTEGRATIONS
    // ===================
    {
      label: "Integrations",
      type: "category",
      items: [
        {
          type: "doc",
          id: "integrations/overview",
        },
        {
          type: "category",
          label: "Visualization",
          collapsed: true,
          items: [
            "integrations/visualization/grafana",
            "integrations/visualization/qstudio",
            "integrations/visualization/superset",
            "integrations/visualization/powerbi",
            "integrations/visualization/embeddable",
          ],
        },
        {
          // Connector guides live under Connect. This is a cross-reference to
          // the overview section that lists them. The fragment is deliberate:
          // Docusaurus decides sidebar activeness by comparing normalized
          // paths without stripping it, so this link never highlights and
          // never auto-expands a second category.
          type: "link",
          label: "Data Ingestion",
          href: "/docs/integrations/overview/#data-ingestion-and-streaming",
        },
        {
          type: "category",
          label: "Data Processing",
          collapsed: true,
          items: [
            "integrations/data-processing/pandas",
            "integrations/data-processing/polars",
            "integrations/data-processing/spark",
          ],
        },
        {
          type: "category",
          label: "Orchestration",
          collapsed: true,
          items: [
            "integrations/orchestration/airflow",
            "integrations/orchestration/dagster",
          ],
        },
        {
          type: "category",
          label: "Other Tools",
          collapsed: true,
          items: [
            "integrations/other/prometheus",
            "integrations/other/sqlalchemy",
            "integrations/other/mindsdb",
            "integrations/other/cube",
            "integrations/other/ignition",
            "integrations/other/airbyte",
            "integrations/other/databento",
            "integrations/other/adbcbridge",
          ],
        },
      ],
    },

    // ===================
    // TUTORIALS & COOKBOOK
    // ===================
    {
      label: "Tutorials & Cookbook",
      type: "category",
      items: [
        {
          type: "category",
          label: "Post-Trade Analysis",
          collapsed: false,
          link: {
            type: "doc",
            id: "cookbook/sql/finance/post-trade-overview",
          },
          items: [
            {
              type: "doc",
              id: "cookbook/sql/finance/post-trade-overview",
              label: "Overview",
            },
            "cookbook/sql/finance/slippage",
            "cookbook/sql/finance/slippage-aggregated",
            "cookbook/sql/finance/markout",
            "cookbook/sql/finance/last-look",
            "cookbook/sql/finance/implementation-shortfall",
            "cookbook/sql/finance/implementation-shortfall-order",
            "cookbook/sql/finance/ecn-scorecard",
            "cookbook/sql/finance/vpin",
          ],
        },
        {
          type: "category",
          label: "Cookbook",
          collapsed: false,
          items: [
            "cookbook/index",
            "cookbook/demo-data-schema",
            {
              type: "category",
              label: "SQL Recipes",
              collapsed: true,
              items: [
                {
                  type: "category",
                  label: "Capital Markets",
                  collapsed: true,
                  link: {
                    type: "doc",
                    id: "cookbook/sql/finance/index",
                  },
                  items: [
                    {
                      type: "category",
                      label: "Price-Based Indicators",
                      collapsed: true,
                      items: [
                        "cookbook/sql/finance/ohlc",
                        "cookbook/sql/finance/vwap",
                        "cookbook/sql/finance/twap",
                        "cookbook/sql/finance/bollinger-bands",
                        "cookbook/sql/finance/bollinger-bandwidth",
                        "cookbook/sql/finance/significant-price-moves",
                      ],
                    },
                    {
                      type: "category",
                      label: "Momentum Indicators",
                      collapsed: true,
                      items: [
                        "cookbook/sql/finance/rsi",
                        "cookbook/sql/finance/macd",
                        "cookbook/sql/finance/stochastic",
                        "cookbook/sql/finance/rate-of-change",
                      ],
                    },
                    {
                      type: "category",
                      label: "Volatility Indicators",
                      collapsed: true,
                      items: [
                        "cookbook/sql/finance/atr",
                        "cookbook/sql/finance/rolling-stddev",
                        "cookbook/sql/finance/donchian-channels",
                        "cookbook/sql/finance/keltner-channels",
                        "cookbook/sql/finance/realized-volatility",
                      ],
                    },
                    {
                      type: "category",
                      label: "Volume & Order Flow",
                      collapsed: true,
                      items: [
                        "cookbook/sql/finance/obv",
                        "cookbook/sql/finance/volume-profile",
                        "cookbook/sql/finance/volume-spike",
                        "cookbook/sql/finance/aggressor-volume-imbalance",
                        "cookbook/sql/finance/order-flow-imbalance",
                        "cookbook/sql/finance/vpin",
                      ],
                    },
                    {
                      type: "category",
                      label: "Risk Metrics",
                      collapsed: true,
                      items: ["cookbook/sql/finance/maximum-drawdown"],
                    },
                    {
                      type: "category",
                      label: "Market Microstructure",
                      collapsed: true,
                      items: [
                        "cookbook/sql/finance/bid-ask-spread",
                        "cookbook/sql/finance/gamma-scalping-signal",
                        "cookbook/sql/finance/liquidity-comparison",
                      ],
                    },
                    {
                      type: "category",
                      label: "Market Breadth",
                      collapsed: true,
                      items: ["cookbook/sql/finance/tick-trin"],
                    },
                    {
                      type: "category",
                      label: "Math Utilities",
                      collapsed: true,
                      items: [
                        "cookbook/sql/finance/compound-interest",
                        "cookbook/sql/finance/cumulative-product",
                        "cookbook/sql/finance/log-returns",
                      ],
                    },
                  ],
                },
                {
                  type: "category",
                  label: "Time-Series Patterns",
                  collapsed: true,
                  items: [
                    "cookbook/sql/time-series/elapsed-time",
                    "cookbook/sql/time-series/force-designated-timestamp",
                    "cookbook/sql/time-series/check-timestamp-order",
                    "cookbook/sql/time-series/latest-n-per-partition",
                    "cookbook/sql/time-series/session-windows",
                    "cookbook/sql/time-series/latest-activity-window",
                    "cookbook/sql/time-series/filter-by-week",
                    "cookbook/sql/time-series/distribute-discrete-values",
                    "cookbook/sql/time-series/epoch-timestamps",
                    "cookbook/sql/time-series/sample-by-interval-bounds",
                    "cookbook/sql/time-series/remove-outliers",
                    "cookbook/sql/time-series/fill-from-one-column",
                    "cookbook/sql/time-series/fill-prev-with-history",
                    "cookbook/sql/time-series/fill-keyed-arbitrary-interval",
                    "cookbook/sql/time-series/sparse-sensor-data",
                    "cookbook/sql/time-series/downsample-gps-tracks",
                  ],
                },
                {
                  type: "category",
                  label: "Advanced SQL",
                  collapsed: true,
                  items: [
                    "cookbook/sql/advanced/rows-before-after-value-match",
                    "cookbook/sql/advanced/local-min-max",
                    "cookbook/sql/advanced/check-column-sort-order",
                    "cookbook/sql/advanced/top-n-plus-others",
                    "cookbook/sql/advanced/pivot-with-others",
                    "cookbook/sql/advanced/subtotals-and-grand-totals",
                    "cookbook/sql/advanced/unpivot-table",
                    "cookbook/sql/advanced/sankey-funnel",
                    "cookbook/sql/advanced/conditional-aggregates",
                    "cookbook/sql/advanced/general-and-sampled-aggregates",
                    "cookbook/sql/advanced/consistent-histogram-buckets",
                    "cookbook/sql/advanced/array-from-string",
                    "cookbook/sql/advanced/row-level-security",
                  ],
                },
              ],
            },
            {
              type: "category",
              label: "Integrations",
              collapsed: true,
              items: [
                "cookbook/integrations/opcua-dense-format",
                {
                  type: "category",
                  label: "Grafana",
                  collapsed: true,
                  items: [
                    "cookbook/integrations/grafana/declare-time-range",
                    "cookbook/integrations/grafana/dynamic-table-queries",
                    "cookbook/integrations/grafana/read-only-user",
                    "cookbook/integrations/grafana/variable-dropdown",
                    "cookbook/integrations/grafana/overlay-timeshift",
                  ],
                },
              ],
            },
            {
              type: "category",
              label: "Programmatic",
              collapsed: true,
              items: [
                "cookbook/programmatic/tls-ca-configuration",
                {
                  type: "category",
                  label: "PHP",
                  items: ["cookbook/programmatic/php/inserting-ilp"],
                },
                {
                  type: "category",
                  label: "Ruby",
                  items: ["cookbook/programmatic/ruby/inserting-ilp"],
                },
                {
                  type: "category",
                  label: "C++",
                  items: ["cookbook/programmatic/cpp/missing-columns"],
                },
              ],
            },
            {
              type: "category",
              label: "Operations",
              collapsed: true,
              items: [
                "cookbook/operations/docker-compose-config",
                "cookbook/operations/store-questdb-metrics",
                "cookbook/operations/csv-import-milliseconds",
                "cookbook/operations/tls-pgbouncer",
                "cookbook/operations/copy-data-between-instances",
                "cookbook/operations/copy-schema-between-instances",
                "cookbook/operations/query-times-histogram",
                "cookbook/operations/optimize-many-tables",
                "cookbook/operations/check-transaction-applied",
                "cookbook/operations/show-non-default-params",
              ],
            },
          ],
        },
        {
          id: "tutorials/order-book",
          label: "Order Book Analytics",
          type: "doc",
        },
        {
          id: "tutorials/questdb-to-iceberg",
          label: "QuestDB to Iceberg",
          type: "doc",
        },
        {
          label: "Ingest L2 order book data",
          type: "link",
          href: "https://questdb.com/blog/level-2-order-book-data-into-questdb-arrays/",
        },
        {
          label: "OHLC with materialized views",
          type: "link",
          href: "https://questdb.com/blog/how-to-create-a-materialized-view/",
        },
        "tutorials/influxdb-migration",
        {
          label: "Blog Tutorials",
          type: "link",
          href: "https://questdb.com/blog/?tag=tutorial",
        },
      ],
    },

    // ===================
    // TROUBLESHOOTING
    // ===================
    {
      label: "Troubleshooting",
      type: "category",
      items: [
        "troubleshooting/faq",
        "troubleshooting/profiling",
        "troubleshooting/os-error-codes",
        "troubleshooting/error-codes",
      ],
    },

    // ===================
    // CHANGELOG & RELEASE NOTES
    // ===================
    "changelog",
    {
      label: "Release Notes",
      type: "link",
      href: "https://questdb.com/release-notes",
    },
  ].filter(Boolean),
}

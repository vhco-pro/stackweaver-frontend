---
title: "Environment variables"
description: "Comprehensive reference for all environment variables across every service"
covers:
  - "backend/cmd/api/**"
  - "backend/cmd/launcher/**"
  - "backend/cmd/orchestrator/**"
  - "backend/internal/launcher/**"
  - "backend/internal/api/middleware/runner_rate_limit.go"
  - "core/settings/**"
  - "core/dbconn/**"
  - "core/security/runenv/**"
  - "scripts/zitadel-init/**"
  - "deploy/sso.env.example"
  - "deploy/vcs.env.example"
  - "deploy/oidc.env.example"
---

# Environment Variables Reference

Use this reference to place deployment settings and check which service reads them. It covers
the main service settings; workspace variables and job credentials belong in their resource
guides. Defaults can come from application configuration, Compose or Helm, so read the scope
beside each value rather than assuming one default applies to every deployment.

## Choose where to configure it

| Task | Configuration source |
|---|---|
| SSO or sign-in email in Compose | Persistent `sso.env`. |
| GitHub or Azure DevOps credentials in Compose | Persistent `vcs.env`. |
| Workload identity signing in Compose | Persistent `oidc.env`. |
| Database, public URLs and initial bootstrap inputs in the standalone Compose example | Follow the [Compose guide](./docker-compose/README.md); distinguish operator inputs from generated identity values. |
| Kubernetes deployment | Chart values and referenced Secrets in the [Helm guide](./kubernetes/README.md). |
| Variables a run should receive | Workspace variables, Ansible credentials or the explicit [launcher passthrough](#launcher-variables-that-reach-runs). |

Do not put persistent integration settings into generated identity output. After changing a
value, update the service that consumes it and verify the effective behavior. Merely editing
an env file does not change a process that is already running.

## API

The API is the primary Go backend serving the REST API, managing authentication, and running background schedulers.

### Server

| Variable | Description | Default |
|---|---|---|
| `CONFIG_PATH` | Path to `config.yaml`. When unset the API tries `config/config.yaml` and falls back to environment variables if that file is missing or not readable; any other error reading it stops the API. When set, a missing or unreadable file stops the API. The dev Compose stack sets `/etc/stackweaver/config/config.yaml`. The API reads the file when it starts and its Compose `healthcheck` command reads it on each run, so restart the API after editing it | (unset) |
| `LOG_LEVEL` | Log verbosity (`debug`, `info`, `warn`, `error`) | `info` |
| `SERVER_HOST` | Listen address | `0.0.0.0` (from config.yaml) |
| `SERVER_PORT` | Listen port. The Compose `healthcheck` command probes `/readyz` on the same host and port; in Compose, recreate the container (`docker compose up -d api`) after changing either, because a restart keeps the old value | `8022` (from config.yaml) |
| `SERVER_WRITE_TIMEOUT` | Longest time the server takes to write a response, as a Go duration. Keep it at `3s` or more, or about `8s` with TLS to PostgreSQL, so a `/readyz` answer is not cut off. Chart value `api.server.writeTimeout` | `30s` (from config.yaml) |
| `TRUSTED_PROXIES` | Comma-separated CIDRs of proxies trusted for `X-Forwarded-For` client-IP attribution. Required behind an ingress or reverse proxy - without it every request is attributed to the proxy's IP, so all users share one per-IP rate-limit bucket. When unset the API trusts no proxies. The Helm chart sets the RFC1918 ranges by default (`api.trustedProxies`) | (unset - trust no proxies) |
| `RATE_LIMIT_RPS` / `RATE_LIMIT_BURST` | Global per-IP rate limit (requests/second and burst). The probe paths `/livez`, `/readyz` and `/health` are exempt | `100` / `200` |
| `AUTH_RATE_LIMIT_RPS` / `AUTH_RATE_LIMIT_BURST` | Stricter per-IP rate limit on `/auth/*`, which covers the login endpoints and the browser session endpoints (the SPA reads `GET /auth/session` on each page load and every five minutes). Raise when many users share one attributed IP (e.g. an office NATing through a single egress) | `10` / `20` |

### Database

Stackweaver requires PostgreSQL 17 or later and a database with the `UTF8` encoding. The API
reads the server version and the encoding when it starts and refuses to start on an older server
or another encoding, naming what it found.

The API protects the [audit trail](../../user-guides/administration/audit-trail.md) with
trigger-only protection: the database refuses ordinary updates, deletes and truncation of audit
events, and the API logs this at each start. The refusal does not bind the database's trusted
roles: the superuser, the API's database login, which owns the audit tables, and the owners of
the audit schema and of the database. Grant these roles only to the people and processes that
need them.

| Variable | Description | Default |
|---|---|---|
| `DATABASE_HOST` | PostgreSQL hostname | `localhost` (from config.yaml) |
| `DATABASE_PORT` | PostgreSQL port | `5432` (from config.yaml) |
| `DATABASE_USER` | PostgreSQL username | `iac` (from config.yaml) |
| `DATABASE_PASSWORD` | PostgreSQL password | `iac_password` (from config.yaml) |
| `DATABASE_NAME` | Database name | `iac_platform` (from config.yaml) |
| `DATABASE_SCHEMA` | Schema that holds the audit tables. An unquoted lowercase PostgreSQL name. Create a schema other than `public` before the first start. Set the same value wherever the API binary runs, its `migrate` command included, and on the orchestrator and `demoseed`. Config file key `database.schema` | `public` |
| `DATABASE_SSLMODE` | TLS mode: `disable`, `require`, `verify-ca` or `verify-full`. `verify-full` checks the server certificate against the trusted roots and the host name against `DATABASE_HOST`; `verify-ca` checks the certificate only | `disable` (from config.yaml) |
| `DATABASE_SSLROOTCERT` | PEM file of the roots trusted for the PostgreSQL server certificate, or `system` for the system trust store. When unset, the system trust store applies to `verify-full` and `verify-ca`. A file needs `DATABASE_SSLMODE` set to `require`, `verify-ca` or `verify-full`; `system` needs `verify-ca` or `verify-full`, and with `system` the host name is checked under `verify-ca` too, as under `verify-full`. Any other combination stops the process at startup with a message naming `DATABASE_SSLMODE`. For a private CA, set `DATABASE_SSLMODE=verify-full` and point this variable at the CA file | (unset) |
| `DATABASE_SSLCERT` | PEM file of the client certificate presented to PostgreSQL. Set it together with `DATABASE_SSLKEY`, with `DATABASE_SSLMODE` set to `require`, `verify-ca` or `verify-full` | (unset) |
| `DATABASE_SSLKEY` | PEM file of the client certificate's private key. The key must not be encrypted | (unset) |
| `DATABASE_MAX_OPEN_CONNS` | Most connections the API's pool opens. Readiness (`/readyz`) pings through this pool, so a full pool fails it. The API needs at least 2 connections: with 1 it refuses to start and names this variable. 0 or less means no limit. The config file key is `database.max_open_conns`; this variable overrides it. On an earlier release, keep 25 or more | `25` (from config.yaml) |
| `DATABASE_MAX_IDLE_CONNS` | Most idle connections the pool keeps | `5` (from config.yaml) |
| `DATABASE_CONN_MAX_LIFETIME` | Longest time a pooled connection is reused, as a Go duration | `5m` (from config.yaml) |

The API, the orchestrator and `demoseed` read the same `DATABASE_SSL*` variables. On Docker Compose,
set them in the `environment:` block of the `api` and `orchestrator` services and mount the
certificate files into both containers. A certificate file that is missing, unreadable or unusable
stops the process at startup with a message naming the variable. The processes read the files when
they start, so restart them after you replace a certificate.

Timestamps do not depend on `TZ` or on the host's time zone. The database connection always
uses the UTC session time zone, the platform stores every timestamp as an instant, and the
API writes each timestamp attribute in UTC as RFC 3339 with whole seconds, for example
`2026-10-17T18:04:05Z`.

### Authentication (Zitadel)

| Variable | Description | Default |
|---|---|---|
| `ZITADEL_ISSUER` | Zitadel OIDC issuer URL | `http://localhost:8080` |
| `ZITADEL_INTERNAL_ADDR` | Internal Zitadel address for gRPC calls | `internal-zitadel:8080` |
| `ZITADEL_API_CLIENT_ID` | OIDC client ID for the API | Auto-generated by `zitadel-init` |
| `ZITADEL_API_CLIENT_SECRET` | OIDC client secret for the API | Auto-generated by `zitadel-init` |
| `ZITADEL_BFF_CLIENT_ID` | Client ID of the confidential app the API signs browsers in with (see [The Browser Sign-in Client](../../user-guides/authentication/zitadel-setup.md#the-browser-sign-in-client)). **Required** with `GIN_MODE=release`: the API refuses to start without it | Auto-generated by `zitadel-init` |
| `ZITADEL_BFF_CLIENT_SECRET` | Client secret of that app, sent to Zitadel's token endpoint as HTTP Basic. **Required** with `GIN_MODE=release`: the API refuses to start without it | Auto-generated by `zitadel-init` |
| `ZITADEL_LOGIN_SERVICE_USER_TOKEN` | Service user PAT for the login UI, user management and the browser session checks. **Required** with `GIN_MODE=release`: the API refuses to start without it | Auto-generated by `zitadel-init` |
| `ZITADEL_WEBHOOK_IDP_SYNC_KEY` | Signing key for IdP sync webhook | Auto-generated by `zitadel-init` |
| `ZITADEL_WEBHOOK_COMPLEMENT_TOKEN_KEY` | Signing key for token complement webhook | Auto-generated by `zitadel-init` |

### Browser Sessions

A signed-in browser holds an `HttpOnly` session cookie; the session itself is stored in PostgreSQL. These settings bound how long it lasts. Each is a Go duration such as `30m` or `8h`; the API refuses to start with a value that is not a positive duration. See [Browser Sessions](../../user-guides/authentication/zitadel-setup.md#browser-sessions).

| Variable | Description | Default |
|---|---|---|
| `STACKWEAVER_SESSION_IDLE_TIMEOUT` | Sign a browser out after this long without keyboard, mouse or touch activity. Background requests do not count as activity. Helm: `api.session.idleTimeout` | `1h` |
| `STACKWEAVER_SESSION_MAX_LIFETIME` | Sign a browser out this long after sign-in, whatever its activity. This is also the session cookie's lifetime. Helm: `api.session.maxLifetime` | `12h` |
| `STACKWEAVER_SESSION_LIVENESS_INTERVAL` | How often a session is checked against Zitadel, so a session ended there, or a user or organization deactivated there, is signed out here within this interval. Helm: `api.session.livenessInterval` | `5m` |

Browser sign-in needs HTTPS, or `localhost`, because the session cookie is `Secure`. The API logs a warning at startup when `STACKWEAVER_APP_URL` is plain `http` on another host.

### Storage (S3-compatible)

| Variable | Description | Default |
|---|---|---|
| `STORAGE_BACKEND` | Storage provider (`s3`) | `s3` |
| `STORAGE_BUCKET` | Bucket for all storage (state, configs, registry) | `stackweaver` |
| `STORAGE_ENDPOINT` | S3-compatible endpoint (host:port) | `localhost:3900` |
| `STORAGE_ACCESS_KEY` | Access key / AWS access key ID | `GK000000000000000000000000` |
| `STORAGE_SECRET_KEY` | Secret key / AWS secret access key | (auto-generated) |
| `STORAGE_USE_SSL` | Use HTTPS for storage connection | `false` |
| `STORAGE_REGION` | S3 region | `garage` |
| `STORAGE_FORCE_PATH_STYLE` | Force path-style addressing (required for Garage) | `true` |

### Redis

| Variable | Description | Default |
|---|---|---|
| `REDIS_HOST` | Redis hostname. With TLS on, also the name the server certificate must carry unless `REDIS_TLS_SERVER_NAME` is set | `localhost` |
| `REDIS_PORT` | Redis port | `6379` |
| `REDIS_PASSWORD` | Redis password when TLS is off (leave empty if no auth). Refused when `REDIS_TLS` is `true`: set `REDIS_TLS_PASSWORD` instead | (empty) |
| `REDIS_DB` | Redis logical database index | `0` |
| `REDIS_USERNAME` | Redis ACL user. Requires the password: `REDIS_TLS_PASSWORD` with TLS on, `REDIS_PASSWORD` otherwise | (empty: the default user) |
| `REDIS_TLS` | `true` connects to Redis over TLS. The server certificate is always verified | `false` |
| `REDIS_TLS_PASSWORD` | Redis password when `REDIS_TLS` is `true`. With TLS on, this is the only variable the password is read from | (empty) |
| `REDIS_TLS_CA_FILE` | PEM file of the roots trusted for the Redis server certificate. When set, only these roots are trusted | (unset: the system trust store) |
| `REDIS_TLS_SERVER_NAME` | Name the Redis server certificate must carry | `REDIS_HOST` |
| `REDIS_TLS_CERT_FILE` | PEM file of the client certificate presented to Redis. Set it together with `REDIS_TLS_KEY_FILE` | (unset) |
| `REDIS_TLS_KEY_FILE` | PEM file of the client certificate's private key | (unset) |
| `REDIS_STARTUP_WAIT` | API only. How long the API retries Redis at startup before it opens its listener, as a non-negative Go duration such as `60s`. Once Redis answers, the API serves `terraform login` through that connection. `0` makes one attempt. The wait delays the listener by up to this long, so set it only when your health checks allow the API that much longer to start | `0` |

The API and the orchestrator read the same Redis variables; `REDIS_STARTUP_WAIT` applies to the API
only. On Docker Compose, set them in the `environment:` block of the `api` and `orchestrator` services
and mount any certificate files into both containers.

A `REDIS_TLS_*` variable or `REDIS_TLS_PASSWORD` set while TLS is off, `REDIS_PASSWORD` set while it is
on, `REDIS_USERNAME` without its password, a certificate without its key or the reverse, and a
certificate file that is missing, unreadable or unusable each stop the API and the orchestrator at
startup with a message naming the variable, before they contact the database. A Redis that is
unreachable or whose certificate is refused stops the orchestrator, which restarts until Redis
answers. The API keeps running without the features that need Redis, logging the reason, until it
restarts. The processes read the certificate files when they start, so restart them after you
replace a certificate.

The API must use the same `REDIS_DB` as the orchestrator, because the orchestrator wakes the
launchers waiting on the API through it and the API buffers live run output there. Pointing them at
different logical databases is only useful when you deliberately want two isolated sets of services
on one Redis, as a development slot does. Launchers never connect to Redis.

### Encryption

| Variable | Description | Default |
|---|---|---|
| `ENCRYPTION_KEY` | 32-byte hex key (64 hex chars) for encrypting sensitive data at rest. **Required** - the API refuses to start with a missing, too-short, or all-zero key. Generate one with `openssl rand -hex 32`. | (required) |
| `ANSIBLE_ENCRYPTION_KEY` | Alias for `ENCRYPTION_KEY` (checked first) | Falls back to `ENCRYPTION_KEY` |
| `DEV_INSECURE_KEY` | Set to `1` to allow starting with a missing/insecure key, falling back to an all-zero key. **Local development only - never set in production.** | unset |

This key protects the following stored values: workspace and variable-set variables, Ansible credentials, OpenTofu **state files**, saved **plan files**, configuration versions and playbook snapshots in object storage, and sensitive OpenTofu **output values**, the **plan JSON** of each run and **VCS connection tokens** in the database. Use the same value across every service that handles this data so they can read each other's ciphertext. The **orchestrator** also reads it, to decrypt VCS tokens when refreshing OAuth tokens, to decrypt the signing keys of notification and run-task webhooks, and to read runs' plan JSON for commit statuses and run-task stages.

The Helm chart provisions a strong `ENCRYPTION_KEY` automatically into a Kubernetes Secret (preserved across upgrades and uninstall) and injects it into the API **and orchestrator**, or you can bring your own - see the [Kubernetes guide](./kubernetes/README.md#secrets). Launchers and jobs never receive this key: a job is handed its decrypted inputs by the API, over a token for that job alone.

> [!WARNING]
> Keep the encryption key with your database and object-storage backups. Generating a new key is not a credential-rotation procedure and can make stored data unreadable.

State files and VCS tokens stored as plaintext remain readable: decryption tolerates plaintext, and each value is re-encrypted on its next write, so no migration step is required.

### OIDC Workload Identity

| Variable | Description | Default |
|---|---|---|
| `OIDC_ISSUER_URL` | Issuer URL for OIDC workload identity tokens (Azure/AWS/GCP/Vault keyless auth) | Falls back to `API_URL` |
| `OIDC_SIGNING_KEY` | PEM-encoded RSA private key (raw or base64) for signing OIDC tokens. Only the API holds it: it mints every job's workload identity tokens itself. **Required** - the API refuses to start without it, so every replica signs with the same stable key. Set `DEV_INSECURE_KEY=1` to auto-generate an ephemeral key for local development only. | (required) |

### GitHub Integration

| Variable | Description | Default |
|---|---|---|
| `GITHUB_APP_ID` | GitHub App ID | (none) |
| `GITHUB_APP_NAME` | GitHub App name (slug) | (none) |
| `GITHUB_APP_PRIVATE_KEY_PATH` | Path to GitHub App private key PEM file | (none) |
| `GITHUB_APP_PRIVATE_KEY` | PEM key contents (alternative to path) | (none) |
| `GITHUB_APP_CLIENT_ID` | The GitHub App's OAuth client ID ("Client ID" on the App's settings page). **Required** to connect a GitHub App installation: connecting asks the person to authorize the App, which confirms they can access the installation. In Docker Compose, put it in `vcs.env`. | (none) |
| `GITHUB_APP_CLIENT_SECRET` | A client secret generated on the App's settings page, used with `GITHUB_APP_CLIENT_ID`. In Docker Compose, put it in `vcs.env`; single-quote a value containing literal dollar signs. | (none) |
| `GITHUB_WEBHOOK_SECRET` | Webhook signing secret. **Required** for GitHub webhooks: the App's incoming deliveries are authenticated by HMAC-SHA256 of the body against this value, and the endpoint **rejects every delivery (401) when it is unset** - set the same value here and in the GitHub App's webhook configuration. In Docker Compose, put it in `vcs.env`; use the quoting guidance below. | (none) |

> [!WARNING]
> **Preserve literal dollar signs.** Single-quote values in Compose env files to avoid
> interpolation. In Compose YAML values, escape a literal dollar sign as `$$`. Keep the
> same actual secret at the provider and Stackweaver; validate using synthetic values.

For example, in `vcs.env`:

```dotenv
GITHUB_WEBHOOK_SECRET='example$literal'
```


### Azure DevOps Integration

| Variable | Description | Default |
|---|---|---|
| `AZURE_DEVOPS_CLIENT_ID` | Azure DevOps OAuth2 client ID | (none) |
| `AZURE_DEVOPS_CLIENT_SECRET` | Azure DevOps OAuth2 client secret | (none) |
| `AZURE_DEVOPS_WEBHOOK_SECRET` | Service-hook Basic-auth password. **Required** for Azure DevOps webhooks: each service-hook subscription must send this as its Basic-auth password, and the endpoint **rejects every delivery (401) when it is unset**. | (none) |
| `AZURE_DEVOPS_TENANT_ID` | Azure AD tenant ID | (none) |
| `AZURE_DEVOPS_REDIRECT_URI` | OAuth2 redirect URI | (none) |

### SSO

| Variable | Description | Default |
|---|---|---|
| `ENABLE_OIDC_TEAM_SYNC` | Sync team memberships from OIDC claims | `false` |
| `OIDC_REMOVE_FROM_NON_SSO_TEAMS` | Remove users from teams not managed by SSO | `false` |

### Platform administration

A platform administrator manages the installation itself: the OpenTofu versions catalogue, the list of platform administrators, and a read-only list of every organization. See [Platform administration](../../user-guides/administration/platform-administration.md) for what the role can and cannot do. On Docker Compose these variables go in `sso.env`; on Kubernetes they come from the chart's `platform.*` values.

| Variable | Description | Default |
|---|---|---|
| `STACKWEAVER_PLATFORM_ADMINS` | Comma-separated email addresses of the platform administrators the deployment declares. An address is matched case-insensitively against the email the identity provider reports as verified when that person signs in. A declared administrator cannot be removed through the API or the UI; removing an address from the list takes effect when the API restarts. When the list is empty, the API logs a warning at startup and nobody can reach the platform pages until the list is set. Declare only addresses you control at every identity provider this installation signs people in with, and declare them before anyone else could register them. In Kubernetes it comes from `platform.admins` | `ZITADEL_ADMIN_USERNAME` |
| `ZITADEL_ADMIN_USERNAME` | The bootstrap admin's email address, the same value `zitadel-init` creates the first Zitadel user with. The API reads it only as the seed of the declared list when `STACKWEAVER_PLATFORM_ADMINS` is unset. The Compose files set it on the `api` service; the Helm chart sets it from `zitadel.init.adminUsername` when `zitadel.bundled` is `true` and leaves it unset for an external Zitadel | `admin@ZITADEL.localhost` (Compose) |
| `STACKWEAVER_ORGANIZATION_CREATION` | Who may create organizations: `everyone`, or `platform-admins` to limit creation to platform administrators. Any other value stops the API at startup. In Kubernetes it comes from `platform.organizationCreation` | `everyone` |

### Runs, jobs and launchers

These settings apply to the whole installation. The API reads them and serves the values a job needs to it, and the Agent Pools page and `GET /api/v2/platform/settings` show them read-only under **Deployment settings**. Nothing in the API or the UI changes them. On Docker Compose, set them in the `environment:` block of the `api` service in `docker-compose.yml`; on Kubernetes, set them in `api.env`.

| Variable | Description | Default |
|---|---|---|
| `STACKWEAVER_HOSTED_SECRET` | The registration secret of the installation's hosted launchers. The API accepts it only for registering a hosted launcher, and the launchers present the same value. On Docker Compose `zitadel-init` generates it into `.env` and keeps it on every later run; on Kubernetes the chart's bootstrap Job generates it into a Secret, or you name your own with `secrets.hosted.secretName`. Rotate it by changing the value and restarting the API and the launchers. | Generated |
| `STACKWEAVER_RUN_TIMEOUT_DEFAULT` | Run timeout, in seconds, of a run or job whose workspace, job template, project and organization set none. The orchestrator reads it too, to find runs that ran past their timeout, so set the same value there (`orchestrator.env` on Kubernetes). | `7200` |
| `STACKWEAVER_SYNC_TIMEOUT` | Time limit, in seconds, of a sync that has no launching object (a snapshot capture, a VCS inventory file sync or a constructed rebuild), and of a dynamic inventory source sync whose source, project and organization set none. | `3600` |
| `STACKWEAVER_JOB_LOG_MAX_BYTES` | Most output stored for one job, in bytes. Above it the API keeps the beginning and the last 256 KiB, records how much it dropped, and the job runs on. | `67108864` (64 MiB) |
| `STACKWEAVER_HOSTED_DEFAULT_MAX_CONCURRENT_JOBS` | Jobs of one organization the hosted capacity runs at once, when a platform administrator has not set a cap on that organization's hosted capacity. `0` means unlimited. | `0` |
| `IMAGES_ALLOWED_REGISTRIES` | Comma-separated registries or registry paths run images may come from, for example `ghcr.io/acme,registry.example.com`. A bare image name counts as `docker.io`. Empty allows any registry. See [Run Images and Execution Environments](../../user-guides/launchers/run-images-and-execution-environments.md#the-registry-allowlist). | (empty) |
| `CACHE_SIZE_LIMIT` | Size bound of each organization's verified cache, in bytes or with a `Ki`, `Mi`, `Gi` or `Ti` suffix, when the organization sets none under Run Defaults. The oldest entries are removed first. | `50Gi` |
| `RUNNER_RATE_LIMIT_RPS` / `RUNNER_RATE_LIMIT_BURST` | Rate budget of each launcher on the `/api/v2/runner` routes, in requests per second and burst. These routes are exempt from the per-IP limit, so many launchers behind one address do not share a budget. | `20` / `40` |
| `JOB_RATE_LIMIT_RPS` / `JOB_RATE_LIMIT_BURST` | Rate budget of each job's process on the same routes. | `20` / `40` |

### Hosted capacity identity binding

These variables declare the one identity binding the hosted capacity offers every organization, described in [Hosted capacity binding](../../user-guides/launchers/identity-bindings-and-pull-secrets.md#hosted-capacity-binding). Enabling it lets every organization on the installation run jobs with the cloud access of the identity behind it, so enable it only where organizations may share that access. On Kubernetes, the chart sets them from `launcher.hostedIdentity` when `launcher.hostedIdentity.enabled` is `true`; on Docker Compose, set them in the `environment:` block of the `api` service. An invalid binding stops the API at startup with the reason.

| Variable | Description | Default |
|---|---|---|
| `STACKWEAVER_HOSTED_IDENTITY_NAME` | Name of the one identity binding the hosted capacity offers every organization; empty offers none. The binding's ID comes from the name, so a new name refuses every new run, job and sync that still selects the old one, until the selection is changed or the old name is configured again. Helm: `launcher.hostedIdentity.name` | (unset) |
| `STACKWEAVER_HOSTED_IDENTITY_MECHANISM` | The hosted binding's mechanism: `azure-workload-identity`, `aws-irsa`, `aws-pod-identity` or `gcp-workload-identity`. Helm: `launcher.hostedIdentity.mechanism` | (unset) |
| `STACKWEAVER_HOSTED_IDENTITY_SERVICE_ACCOUNT` | The ServiceAccount hosted job pods run as when they select the hosted binding. It must exist in the job namespace of every hosted launcher that may serve those jobs. Helm: `launcher.hostedIdentity.serviceAccount.name` | (unset) |
| `STACKWEAVER_HOSTED_IDENTITY_ANNOTATIONS` | The ServiceAccount's annotations, as a YAML mapping of annotation keys to string values, for example `azure.workload.identity/client-id: 00000000-0000-0000-0000-000000000000`. `azure-workload-identity` needs a client ID and `aws-irsa` needs `eks.amazonaws.com/role-arn`. Helm: `launcher.hostedIdentity.serviceAccount.annotations`, which the chart renders as JSON, a form YAML reads the same way | (unset) |

Write the annotations as YAML, on one line or across several, for example in a Compose file:

```yaml
STACKWEAVER_HOSTED_IDENTITY_ANNOTATIONS: |
  azure.workload.identity/client-id: 00000000-0000-0000-0000-000000000000
```

### Job mirrors, proxy and CA

The mirror block tells every job, and every launcher verifying cache entries, where to fetch what it installs. An air-gapped or egress-restricted installation points all of it at its own mirrors. The API reads these variables and hands them to each job, so a job in a container does not depend on its launcher host's environment. Set them where the settings under [Runs, jobs and launchers](#runs-jobs-and-launchers) go: the `api` service's `environment:` block on Docker Compose, or `api.env` on Kubernetes (`TOFU_RELEASES_URL` and `TOFU_VERSION_INDEX_URL` also have the chart values `tofu.releasesUrl` and `tofu.versionIndexUrl`). Unset values mean the public upstream.

| Variable | Description | Default |
|---|---|---|
| `TOFU_RELEASES_URL` | Base URL of OpenTofu release artifacts. Jobs download the OpenTofu version they need from it, and the API records it as the download URL of the versions it seeds. See [Using an internal OpenTofu mirror](#using-an-internal-opentofu-mirror). | `https://github.com/opentofu/opentofu/releases/download` |
| `TOFU_VERSION_INDEX_URL` | URL of the OpenTofu version index the API seeds the version catalogue from at startup. | `https://get.opentofu.org/tofu/api.json` |
| `STACKWEAVER_PROVIDER_MIRROR_URL` | Provider network mirror, written into every run's CLI configuration as `provider_installation { network_mirror }`. OpenTofu accepts only an `https` URL here, so a mirror behind your own CA also needs `STACKWEAVER_JOB_CA_FILE`. | (none) |
| `STACKWEAVER_GALAXY_SERVERS` | Galaxy or Automation Hub servers, as comma-separated `name=url` pairs in the order `ansible-galaxy` should try them, for example `hub=https://hub.example.com/api/galaxy/,galaxy=https://galaxy.ansible.com/`. A name is letters, digits and underscores. Applied to a job only when the job's `ansible.cfg` names no server list of its own. | (none) |
| `STACKWEAVER_GALAXY_SERVER_<NAME>_TOKEN` | Token of the server `<NAME>` (the name in upper case) from `STACKWEAVER_GALAXY_SERVERS`. Only the job's `ansible-galaxy` install receives it; playbooks, OpenTofu runs and syncs do not. | (none) |
| `STACKWEAVER_PIP_INDEX_URL` | pip index for jobs that install Python packages (`PIP_INDEX_URL`). | (none) |
| `STACKWEAVER_PIP_TRUSTED_HOST` | pip trusted host (`PIP_TRUSTED_HOST`). | (none) |
| `STACKWEAVER_JOB_HTTP_PROXY` / `STACKWEAVER_JOB_HTTPS_PROXY` / `STACKWEAVER_JOB_NO_PROXY` | Proxy settings every job runs with, set in both the upper- and lower-case spellings tools read. | (none) |
| `STACKWEAVER_JOB_CA_FILE` | Path, readable by the API, of a PEM file of extra CA certificates jobs trust in addition to the system roots. Its content travels with each job, which writes a combined bundle and points `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`, `GIT_SSL_CAINFO`, `PIP_CERT` and `CURL_CA_BUNDLE` at it. With the chart's `customCA`, the certificate is mounted into the API at `/etc/ssl/certs/custom-ca.crt`, which this variable can name. | (none) |

Jobs on an air-gapped network also need a route to the mirrors. On the container driver, list them in `RUNNER_ALLOW_TCP` on the launchers when they sit inside a denied range, as described under [Launchers](#launchers). On Kubernetes, the chart's job NetworkPolicy blocks the ranges in `launcher.clusterCIDRs`; NetworkPolicies add up, so a policy of your own in the job namespace that selects pods labelled `stackweaver.io/role: job` and allows egress to the mirror opens it.

### OpenTofu installation default version

A workspace runs the OpenTofu version set on the workspace, else on its project, else on its organization, else the installation default. `TOFU_DEFAULT_VERSION` sets the installation default. Set it on the API: in the `api` service's `environment:` block on Docker Compose, or with the chart value `tofu.defaultVersion` on Kubernetes.

| Value | Installation default |
|---|---|
| (unset or empty) | The version the published OpenTofu job image bakes. Runs that use it download nothing. |
| `latest` | The newest enabled, non-beta, non-deprecated version in the versions catalogue. |
| An exact version, such as `1.13.1` | That version. |

Any other value is logged as a warning when the API starts and treated as unset. The API adds the installation default to the versions catalogue at startup if it is missing, enables it if it is disabled, and refuses to disable or delete it. With `latest`, it refuses to disable or delete the last enabled, non-beta, non-deprecated version instead.

A workspace that sets no version follows the installation default, so a chart upgrade that bakes a newer engine moves those workspaces to it. Every run log opens with a line naming the engine version and where it came from: the image, the organization's cache, or the URL it was downloaded from.

OpenTofu reads state written by an earlier release, but an earlier release may not read state written by a later one. Before you roll back to a release whose job image bakes an older engine, set `TOFU_DEFAULT_VERSION` to the version your workspaces last ran. Lower it only after checking each workspace's state.

### Using an internal OpenTofu mirror

A run uses the image's own binary when the image bakes the version it needs. Otherwise it downloads that version the first time it needs it, from the organization's cache when it holds that version and from `TOFU_RELEASES_URL` otherwise, verifying the archive against the checksums published alongside the release. A download that fails with a server error, a timeout or a connection error is tried up to three times. When the version cannot be obtained, the run fails before `tofu init` and its log names the version, each place that was tried and the reason. An installation whose workspaces only use the installation default, with `TOFU_DEFAULT_VERSION` unset, needs no access to the release mirror at all.

Set `TOFU_RELEASES_URL` and `TOFU_VERSION_INDEX_URL` together: the first serves the binaries and the second populates the version catalogue, so overriding only one still leaves the other reaching for the internet. Your mirror must reproduce the upstream layout exactly, because the job builds these paths itself:

```
<TOFU_RELEASES_URL>/v<version>/tofu_<version>_linux_<arch>.zip
<TOFU_RELEASES_URL>/v<version>/tofu_<version>_SHA256SUMS
```

Checksum verification runs against your mirror's own `SHA256SUMS` file and cannot be turned off, so the mirror must serve that file alongside the archives. A launcher adds a release to the organization's cache only after verifying the signature of that file, so mirror the signature files as well: `tofu_<version>_SHA256SUMS.sig` and `tofu_<version>_SHA256SUMS.pem` for the default `cosign` verification, or `tofu_<version>_SHA256SUMS.gpgsig` for launchers started with `CACHE_VERIFY_TRANSPARENCY_LOG=false`. A malformed URL in either variable is logged at startup and ignored in favour of the upstream default rather than failing the service.

### Miscellaneous

| Variable | Description | Default |
|---|---|---|
| `CORS_EXTRA_ORIGINS` | Further browser origins the API trusts with credentials (comma-separated), on top of the origin of `STACKWEAVER_APP_URL`, which is always trusted. Needed only when the SPA is served from an origin other than `STACKWEAVER_APP_URL`. Every state-changing browser request must come from a trusted origin, so a missing origin here refuses all browser writes from it with `403` | (none) |
| `STACKWEAVER_BASE_URL` | Base URL for API-generated links | (derived) |
| `STACKWEAVER_WEBHOOK_BASE_URL` | Public origin Azure DevOps service hooks are registered on, without `/api/v2`. When unset, no service hook subscription is created or refreshed and the API logs a warning at startup and on each save of a linked resource. The Helm chart sets it from `ingress.public.host` when that is set. See [Public host for webhooks and discovery](./public-endpoints.md) | (none) |
| `ANSIBLE_SCHEDULER_ENABLED` | Fire Ansible schedules on their cron. Set `false` to stop cron firing; run now, held-job release, workflow progression, schedule outcomes and notifications continue either way. Any number of API replicas can leave it on: one replica at a time does each scheduler tick's work, so no schedule fires twice. | `true` |
| `TERRAFORM_DRIFT_DETECTION_ENABLED` | Enable drift detection | `true` |
| `RUNNER_MONITOR_ENABLED` | Enable launcher health monitoring | `true` |
| `STACKWEAVER_NOTIFICATIONS_ALLOW_PRIVATE` | Allow workspace notification webhooks to deliver to internal/private/loopback addresses. Off by default, so notification delivery cannot reach the cloud metadata endpoint or internal services (SSRF guard). Set to `true` only if your notification collectors run on an internal network. Applies to both the API (test deliveries) and the orchestrator (run-event deliveries). | `false` |
| `STACKWEAVER_RUN_TASKS_ALLOW_PRIVATE` | The run-task twin of the flag above: allow run-task webhooks (and the create-time URL verification) to reach internal/private/loopback addresses. Kept separate from the notifications flag so opening one surface does not silently open the other. Applies to the API (verification handshake) and the orchestrator (stage webhook delivery). | `false` |
| `STACKWEAVER_ANSIBLE_NOTIFICATIONS_ALLOW_PRIVATE` | The Ansible twin of the two flags above: allow Ansible notification templates of type webhook and Microsoft Teams to deliver to internal/private/loopback/link-local addresses. Off by default, so a template's URL, whatever it resolves to and wherever it redirects, cannot reach the cloud metadata endpoint or internal services. Set to `true` only if your Ansible notification receivers, such as an internal chat server, run on an internal network. Email notifications go to the SMTP host you configure and are not affected. Applies to the API, which sends both the test deliveries and the job and workflow event deliveries. | `false` |
| `STACKWEAVER_API_URL` | Public base URL of the API, used by the orchestrator to build the run-task webhook URLs external services call back to (`task_result_callback_url`, `plan_json_api_url`, `configuration_version_download_url`). Must be reachable by your task services. | `http://localhost:8022` (dev compose) |
| `STACKWEAVER_TASK_RESULT_TIMEOUT` | How long a run-task stage may go without progress (a callback or `running` heartbeat) before its remaining results are errored, as a Go duration. Matches TFE's 10-minute contract by default. | `10m` |
| `STACKWEAVER_TASK_RESULT_MAX_DURATION` | Hard cap on a run-task stage's total execution time, as a Go duration. Matches TFE's 60-minute contract by default. | `60m` |

---

## Frontend

The frontend is a React SPA built with Vite.
Configuration is loaded at runtime via an `env.js` file that sets values on `window.__STACKWEAVER__`.
The app falls back to `import.meta.env.VITE_*` build-time variables, and then to hardcoded defaults.

In Kubernetes, the Helm chart generates `env.js` automatically from the ingress configuration - the frontend image is generic and does not need domain-specific build args.
In the standalone Compose bundle, `frontend-config` writes `env.js` after identity initialization. Set its `VITE_*` inputs and re-run the config writer; adding those variables only to the frontend container does not update that file.

| Variable | Description | Default |
|---|---|---|
| `VITE_API_URL` | API base URL as seen by the browser. It must be on the same origin as the frontend, whose security policy allows calls to its own origin only; the Compose example sets it to `http://localhost:5173/api/v2` and proxies those paths to the API. | `http://localhost:8022/api/v2` |
| `VITE_BASE_PATH` | Base path for the SPA | `/` |

---

## Orchestrator

The orchestrator is a background service that routes each pending run to its pool (an agent pool, or the organization's hosted capacity for remote execution), requests the configuration snapshot of a VCS-backed run, wakes the launchers waiting for that pool through Redis, and releases work that is stuck.

| Variable | Description | Default |
|---|---|---|
| `LOG_LEVEL` | Log verbosity | `info` |
| `REDIS_HOST` | Redis hostname | `localhost` |
| `REDIS_PORT` | Redis port | `6379` |
| `REDIS_PASSWORD` | Redis password when TLS is off | (empty) |
| `REDIS_DB` | Redis database index | `0` |
| `REDIS_USERNAME`, `REDIS_TLS`, `REDIS_TLS_PASSWORD`, `REDIS_TLS_CA_FILE`, `REDIS_TLS_SERVER_NAME`, `REDIS_TLS_CERT_FILE`, `REDIS_TLS_KEY_FILE` | Redis ACL user and TLS settings, with the meanings and defaults listed under the API's [Redis](#redis) section | See [Redis](#redis) |
| `DATABASE_HOST` | PostgreSQL hostname | `localhost` |
| `DATABASE_PORT` | PostgreSQL port | `5432` |
| `DATABASE_USER` | PostgreSQL username | `stackweaver` |
| `DATABASE_PASSWORD` | PostgreSQL password | `stackweaver_password` |
| `DATABASE_NAME` | Database name | `stackweaver` |
| `DATABASE_SCHEMA` | Schema that holds the audit tables. Set the same value as on the API | `public` |
| `DATABASE_SSLMODE` | TLS mode | `disable` |
| `DATABASE_SSLROOTCERT`, `DATABASE_SSLCERT`, `DATABASE_SSLKEY` | PostgreSQL trusted roots and client certificate, with the meanings listed under the API's [Database](#database) section | (unset) |
| `ENCRYPTION_KEY` | 32-byte hex encryption key (**required**; `openssl rand -hex 32`) | (required) |
| `STACKWEAVER_RUN_TIMEOUT_DEFAULT` | The deployment default run timeout, in seconds, used to find runs and jobs that ran past their timeout. Set the same value as on the API. | `7200` |
| `GITHUB_APP_ID` | GitHub App ID (for PR status checks) | (none) |
| `GITHUB_APP_NAME` | GitHub App name | (none) |
| `GITHUB_APP_PRIVATE_KEY_PATH` | Path to GitHub App private key | (none) |

---

## Launchers

The launcher reads these variables, whether it runs from the `stackweaver-launcher` image, from a job image (`stackweaver-opentofu-runner`, `stackweaver-ansible-runner`) for the in-process driver, or as the binary on a host. A launcher holds no database, Redis or object storage credential, no encryption key and no signing key: it registers with the API, claims work, and each job fetches what it needs from the API with a token for that job alone. See [Set up launchers](../../user-guides/launchers/README.md) for how the pieces fit together.

On Docker Compose, the `launcher` service sets these in its `environment:` block in `docker-compose.yml`, and reads only `STACKWEAVER_HOSTED_SECRET` from `.env`. On Kubernetes, the chart sets them from the `launcher.*` values, and `launcher.env` adds any other variable. A launcher you run for an agent pool takes them from its own container or Deployment environment.

### Registration

| Variable | Description | Default |
|---|---|---|
| `STACKWEAVER_SERVER` | Base URL of the API the launcher registers with. Jobs reach the API at the same address, so it must resolve where they run: with `RUNNER_JOB_NAMESPACE` set, use a namespace-qualified Service name. The chart sets `http://<release>-api.<namespace>.svc:8022`. | (required) |
| `STACKWEAVER_TOKEN` | Agent token or API key a launcher of an agent pool registers with. | (required for an agent pool) |
| `RUNNER_AGENT_POOL_ID` | ID of the agent pool the launcher joins. | (required for an agent pool) |
| `STACKWEAVER_HOSTED` | `1` registers the launcher as one of the installation's hosted launchers, which serve every organization's hosted capacity in its placement group. | (unset) |
| `STACKWEAVER_HOSTED_SECRET` | The hosted registration secret (see [Runs, jobs and launchers](#runs-jobs-and-launchers)); required with `STACKWEAVER_HOSTED=1`. | (none) |
| `STACKWEAVER_ENV_FILE` | Docker Compose: path of the generated `.env`, from which the launcher reads `STACKWEAVER_HOSTED_SECRET` at start and nothing else. | (unset) |
| `STACKWEAVER_HOSTED_GROUP` | Placement group a hosted launcher serves. Chart value `launcher.hostedGroup`. | `default` |
| `STACKWEAVER_HOSTED_STRICT` | `1` makes the launcher refuse the in-process driver, the `host-identity` network mode and `CACHE_VERIFY_TRANSPARENCY_LOG=false`, and fail at start if any is configured. Chart value `launcher.hostedStrict`. | (unset) |
| `RUNNER_NAME` | Name the launcher registers under; it must be unique per launcher. The chart uses the pod name. | Hostname |
| `RUNNER_LABELS` | Comma-separated labels reported with the launcher. | (none) |
| `RUNNER_MAX_CONCURRENT_JOBS` | Jobs the launcher runs at once. Chart value `launcher.maxConcurrentJobs` (8). | `1` |
| `RUNNER_HEALTH_ADDR` | Address of the `/healthz`, `/livez` and `/readyz` endpoints; `off` turns them off. `/livez` and `/healthz` answer whenever the launcher runs. The image's `healthcheck` subcommand reads `/readyz` there. Chart value `launcher.healthPort`. | `:9090` |
| `RUNNER_DRAIN_GRACE` | How long a launcher that received `SIGTERM` waits for its jobs to finish before it deregisters, as a duration. | `5m` |
| `LOG_LEVEL` | Log verbosity. | `info` |

### Placement

| Variable | Description | Default |
|---|---|---|
| `RUNNER_DRIVER` | `inprocess`, `container` or `kubernetes`. Chart value `launcher.driver`. | `inprocess` (chart: `kubernetes`) |
| `RUNNER_ENGINES` | Engines the launcher serves: `tofu`, `ansible` or both, comma separated. An in-process launcher otherwise serves each engine whose toolchain it finds on its `PATH` and refuses to start with neither; the container and Kubernetes drivers otherwise serve both. | Found on `PATH` (in-process), both (container and Kubernetes) |
| `RUNNER_TOFU_IMAGE` | Job image of OpenTofu runs: a run that selects no run image runs in it, and a custom run image gets `stackweaver-executor`, the program that runs the job, copied from it. | `ghcr.io/vhco-pro/stackweaver-opentofu-runner:latest` |
| `RUNNER_ANSIBLE_IMAGE` | Job image of Ansible jobs and syncs, used the same way. | `ghcr.io/vhco-pro/stackweaver-ansible-runner:latest` |
| `RUNNER_JOB_IMAGE_PULL` | When the launcher pulls a job image: `always`, `missing` or `never`. When the registry cannot be reached, a cached job image still runs and the job shows a warning. Chart value `launcher.jobImages.pullPolicy` (`Always`, `IfNotPresent`, `Never`). | `always`; with only `RUNNER_IMAGE` set, no policy: pulled when missing on the container driver, the cluster's default on Kubernetes |
| `RUNNER_DOCKER_CONFIG` | The launcher's registry credential for private job images: Docker config files, comma separated, or a directory whose `.json` files are read. Inline `auths` entries (`auth`, or `username` and `password`, and on the container driver `identitytoken`) pull the job images and the firewall image, never a run image; `credsStore` and `credHelpers` are not supported. On the Kubernetes driver the launcher copies the matching entry into a pull Secret of each job's own, keyed by the job image's repository. Chart value `launcher.jobImages.pullSecrets`, by default `global.imagePullSecrets`. | (none) |
| `RUNNER_PLACEMENT_TIMEOUT` | How old a Kubernetes job pod may be, counted from its creation, before an image-pull error fails its job with the kubelet's reason, as a duration. Every launcher reads it at start, whatever its driver; only the Kubernetes driver uses it. A pod whose main container or an init container reports `ErrImagePull` or `ImagePullBackOff` and is older than this fails as soon as the launcher sees it, even if the kubelet would recover; a pod still waiting for its image without either error is not affected. The launcher applies the value to every job pod it waits on, lists, sweeps or removes, including pods it finds at start; without the variable, 5 minutes applies. On Kubernetes, set it with `launcher.env`. | `5m` |
| `RUNNER_IMAGE` | Deprecated: set `RUNNER_TOFU_IMAGE` and `RUNNER_ANSIBLE_IMAGE` instead. Alone, it is the image of every job, and the launcher logs a warning; it is ignored for an engine whose job image is set. | (none) |
| `RUNNER_NETWORK_MODE` | `platform` blocks the cloud metadata endpoints from jobs; `host-identity` leaves them open on the container and Kubernetes drivers. Chart value `launcher.network`. | `platform` |
| `RUNNER_KEEP_FAILED_FOR` | How long a failed job's container or pod is kept for inspection, as a duration, when its pool sets nothing. Chart value `launcher.keepFailedJobsFor`. | (none) |
| `RUNNER_REAP_INTERVAL` | How often the launcher sweeps, as a duration: once at start, then at every interval. A sweep reaches the launcher's own placements once the launcher has taken over the ones it found at start, and leaves a job it still runs alone until the launcher has reported how it ended. Sweeps never overlap: a sweep that comes due while one is still running starts as soon as that one ends. Sweeps go on while the launcher drains after the API asks it to, and stop when the process receives `SIGTERM` or `SIGINT`. A sweep blocked on the Docker or Podman engine holds back the next one until it returns. Each sweep tries to remove what has become eligible. The container driver removes an ended job container once the keep time it was placed with has passed (the pool's, else `RUNNER_KEEP_FAILED_FOR`), and at the next sweep when neither sets one. The Kubernetes driver removes the job pods it treats as ended: a finished pod, a pod that failed to start for a permanent reason or whose init container failed, and a pod whose main container or an init container reports `ErrImagePull` or `ImagePullBackOff` past `RUNNER_PLACEMENT_TIMEOUT`. It removes one at once when it succeeded or has no finish time, and otherwise once its keep time has passed; it also removes abandoned gated pods and per-job Secrets and ServiceAccounts no job owns, after fixed ages. On both drivers, the launcher also cleans up after launchers the API has declared lost: the offline launchers of the same pool or hosted group, last heard from within seven days, that hold no active work and no live job token (a canceled job may still be saving state). At most once per interval it lists their containers or pods before a heartbeat. If the answer still names their launcher, it stops the running ones with a grace of 60 seconds and removes those that are eligible. Removal is best effort. On Kubernetes, set it with `launcher.env`. | `1m` |
| `RUNNER_INVENTORY_INTERVAL` | Kubernetes driver: the minimum gap between two successful reads of the job namespace's objects, as a duration; a held or retried heartbeat delays the next read, and a failed read is tried again soon after. The reports show when a pull Secret or identity binding the launcher created is missing or has been taken over by another tool, such as Argo CD or Flux. A shorter interval shows that sooner, at the cost of one more read of the namespace per report. Set it with `launcher.env`. | `1m` |
| `RUNNER_DOCKER_SOCKET` | Docker or Podman API socket of the container driver. | `/var/run/docker.sock` |
| `RUNNER_NETWORK` | Jobs network of the container driver. The launcher creates it and, on a rootful engine, firewalls it. | (none) |
| `RUNNER_DENY_CIDRS` | Comma-separated ranges no job on the jobs network may reach, in addition to the cloud metadata ranges and the engine's other networks, such as the subnet of a database outside Docker. | (none) |
| `RUNNER_ALLOW_TCP` | Comma-separated `host:port` endpoints, or `http` and `https` URLs, that jobs reach beside the API even inside a denied range: an air-gapped installation's mirrors. Names are resolved when the launcher starts. On the container driver they are accepted by the jobs network's firewall; on the Kubernetes driver they are added as allowed peers of the job NetworkPolicy the launcher manages. | (none) |
| `RUNNER_FIREWALL_IMAGE` | Image of the short-lived container that programs the jobs network's firewall; it needs `iptables` on Docker and `nft` on Podman or Docker's nftables backend. The launcher image carries both. It is pulled only when missing. | `RUNNER_TOFU_IMAGE` |
| `RUNNER_EXTRA_HOSTS` | Comma-separated `host:address` entries added to every job container's hosts file, such as `host.docker.internal:host-gateway`. | (none) |
| `RUNNER_JOB_USER` | User job containers run as, instead of the image's user. | The image's user |
| `RUNNER_ALLOW_ROOT` | `true` lets the container driver run an image whose user is root. | `false` |
| `RUNNER_CONTAINER_RUNTIME` | Container runtime of job containers, such as `runsc` for gVisor or `kata`. | The engine's default |
| `RUNNER_JOB_NAMESPACE` | Namespace job pods run in. Chart value `launcher.jobNamespace`. | The launcher's namespace |
| `RUNNER_POD_TEMPLATE_CONFIGMAP` | ConfigMap, in the job namespace, of labels, annotations, node selector, tolerations and priority class merged into every job pod. Chart value `launcher.podTemplate`. | (none) |
| `RUNNER_RUNTIME_CLASS` | `runtimeClassName` of every job pod. Chart value `launcher.runtimeClassName`. | The cluster default |
| `RUNNER_JOB_UID` | uid a job pod runs as when its image's user is not numeric. Chart value `launcher.jobUID`. | (none; chart: `1001`) |
| `RUNNER_JOB_CPU_REQUEST`, `RUNNER_JOB_CPU_LIMIT` | CPU request and limit of every job pod, as a Kubernetes quantity in whole millicores, such as `250m` or `2`. Kubernetes driver only: a container or in-process launcher with any of the six job resource variables set refuses to start. A pool's `cpu-limit` replaces the limit, and a request above its effective limit drops to it. On Helm, set in `launcher.env`. | (none) |
| `RUNNER_JOB_MEMORY_REQUEST`, `RUNNER_JOB_MEMORY_LIMIT` | Memory request and limit of every job pod, in whole bytes, such as `512Mi`. A pool's `memory-limit` replaces the limit. On Helm, set in `launcher.env`. | (none) |
| `RUNNER_JOB_EPHEMERAL_STORAGE_REQUEST`, `RUNNER_JOB_EPHEMERAL_STORAGE_LIMIT` | Ephemeral-storage request and limit of every job pod, in whole bytes. The limit is also the `sizeLimit` of each scratch volume. On Helm, set in `launcher.env`. | (none) |
| `RUNNER_CLUSTER_CIDRS` | Comma-separated pod and service ranges job pods may not reach, except the API and DNS. Chart value `launcher.clusterCIDRs`. | (none) |
| `RUNNER_JOB_API_ENDPOINT` | The API's `address:port` as job pods reach it, opened in the job NetworkPolicy. | Resolved from `STACKWEAVER_SERVER` |
| `RUNNER_MANAGE_NETWORK_POLICY` | `false` leaves the job namespace's NetworkPolicy to you; the chart renders its own and sets this. | The launcher applies it |

Each job resource variable must be a positive Kubernetes quantity: lowercase `k` for thousands, `Ki` to `Ei` for powers of 1024, and no finer precision than a millicore of CPU or a byte. A request may not exceed its limit. An empty value counts as unset. The launcher stops before it registers and names every variable it refuses. With `STACKWEAVER_HOSTED_STRICT`, a hosted Kubernetes launcher also refuses to start unless all three limits are set.

`RUNNER_PLACEMENT_TIMEOUT`, `RUNNER_REAP_INTERVAL` and `RUNNER_INVENTORY_INTERVAL` take a positive duration such as `30s` or `5m`; an empty or blank value means the default. A launcher refuses to start on any other value and names the variable.

### The node-local cache

| Variable | Description | Default |
|---|---|---|
| `RUNNER_CACHE_DIR` | Directory of the launcher's node-local, read-only copy of the organizations' cache entries; `off` turns the copy off. | The launcher user's cache directory |
| `RUNNER_CACHE_VOLUME` | Named volume holding `RUNNER_CACHE_DIR`, which job containers mount their organization's part of. A container-driver launcher that itself runs in a container needs it for jobs to use the copy. | (none) |
| `RUNNER_CACHE_LOCAL_SIZE_LIMIT` | Size bound of the copy, in bytes or with a `Ki`, `Mi`, `Gi` or `Ti` suffix; the least recently used entries are removed first. | `20Gi` |
| `CACHE_VERIFY_TRANSPARENCY_LOG` | `false` verifies OpenTofu releases against the release key the launcher carries instead of with `cosign` and the Sigstore transparency log, for launchers that cannot reach the log. Refused under `STACKWEAVER_HOSTED_STRICT`. | `true` |
| `RUNNER_COSIGN` | Path of the `cosign` binary. The OpenTofu job image includes it. | `cosign` on the path |

### Job settings

| Variable | Description | Default |
|---|---|---|
| `STACKWEAVER_RUN_ENV_PASSTHROUGH` | Comma-separated names of further launcher variables to hand to jobs. See [Launcher variables that reach runs](#launcher-variables-that-reach-runs). Chart value `launcher.runEnvPassthrough`. | (none) |
| `ANSIBLE_HOST_KEY_CHECKING` | `true` makes Ansible jobs verify SSH host keys and honour a project or organization `ansible.cfg` `known_hosts`. Left unset, jobs skip strict checking, because managed hosts are often ephemeral. On the container and Kubernetes drivers, also name it in `STACKWEAVER_RUN_ENV_PASSTHROUGH` so it reaches the job. | `false` |

### Launcher variables that reach runs

A launcher's environment holds its registration and launcher tokens, and the processes a job
starts run code the job's author controls: OpenTofu providers, the `external` data source and
`local-exec` provisioners, playbooks, inventory plugins and scripts, and Galaxy installs. A
job's environment is therefore built from the variables the job defines itself, the
[mirror block](#job-mirrors-proxy-and-ca), and an allowlist of the launcher's own variables.
Every other launcher variable stays behind, including any variable added to a deployment later.

```mermaid
flowchart LR
    A["Launcher environment"] --> B["Built-in allowlist and explicit passthrough"]
    B --> D["Job processes"]
    C["Workspace variables, job credentials and minted workload identity"] --> D
    E["Mirror, proxy and CA settings from the API"] --> D
```

| Job scope | Inherited names from the launcher |
|---|---|
| Every job | `PATH`, `HOME`, `USER`, `LOGNAME`, `TMPDIR`, `TZ`, `LANG`, `LANGUAGE`, `LC_*`. |
| Proxies and CA bundles | `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, `ALL_PROXY` and lowercase equivalents; `SSL_CERT_FILE`, `SSL_CERT_DIR`, `REQUESTS_CA_BUNDLE`, `CURL_CA_BUNDLE`. |
| AWS pod identity | `AWS_ROLE_ARN`, `AWS_WEB_IDENTITY_TOKEN_FILE`, `AWS_ROLE_SESSION_NAME`, `AWS_REGION`, `AWS_DEFAULT_REGION`, `AWS_STS_REGIONAL_ENDPOINTS`, `AWS_CONTAINER_CREDENTIALS_FULL_URI`, `AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE`. |
| Azure pod identity | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_FEDERATED_TOKEN_FILE`, `AZURE_AUTHORITY_HOST`. |
| Kubernetes | `KUBERNETES_SERVICE_HOST`, `KUBERNETES_SERVICE_PORT`. |
| OpenTofu only | `TF_CLI_CONFIG_FILE`, `TF_PLUGIN_CACHE_DIR`, `TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE`, `TF_IN_AUTOMATION`, `TF_REGISTRY_DISCOVERY_RETRY`, `TF_REGISTRY_CLIENT_TIMEOUT`, `TF_PROVIDER_DOWNLOAD_RETRY`, `TF_TOKEN_<host>`. A run also receives a token of its own for the platform's private module registry. |
| Ansible jobs, inventory sync and Galaxy | `ANSIBLE_HOME`, `ANSIBLE_REMOTE_TMP`, `ANSIBLE_LOCAL_TEMP`, `ANSIBLE_COLLECTIONS_PATH`, `ANSIBLE_ROLES_PATH`, `VIRTUAL_ENV`, `AZURE_TENANT`, `AZURE_SUBSCRIPTION_ID`. Other `ANSIBLE_*` names set on the launcher are not passed on. |

A launcher holds no database, Redis or storage credential, encryption key or signing key, and
its registration and launcher tokens are not inherited through the built-in list.

For additional names, set the variable on the launcher and list it explicitly:

```dotenv
AWS_PROFILE=example-profile
AWS_CONFIG_FILE=/etc/aws/config
STACKWEAVER_RUN_ENV_PASSTHROUGH=AWS_PROFILE,AWS_CONFIG_FILE
```

Names are exact and comma-separated; wildcards are unsupported. On an in-process launcher
every named variable reaches the job's processes, and a referenced file must exist on the
launcher. On the container and Kubernetes drivers a named variable is passed into the job's
container or pod, where the job's processes receive it only when it is also on the built-in
list above, such as a `TF_TOKEN_<host>` credential. Give a job on those drivers any other
setting through its workspace or variable-set variables, or its job template's extra
variables. For Helm, use the launcher's `env` and `runEnvPassthrough` values:

```yaml
launcher:
  env:
    AWS_PROFILE: example-profile
    AWS_CONFIG_FILE: /etc/aws/config
  runEnvPassthrough:
    - AWS_PROFILE
    - AWS_CONFIG_FILE
```

Never list a platform secret: whatever you name here is readable by every job of the
launcher. Verify
with a harmless diagnostic on an isolated test workload, without printing secrets into logs.

---

## Zitadel (Identity Provider)

Zitadel is configured via its own YAML files and supports env var overrides using the `ZITADEL_*` prefix.
The following are the most relevant variables used in the StackWeaver deployment.

| Variable | Description | Default |
|---|---|---|
| `ZITADEL_MASTERKEY` | 32-byte encryption master key | (required) |
| `ZITADEL_FIRSTINSTANCE_ORG_HUMAN_PASSWORD` | Initial admin password | `Password1!` |

Bundled Zitadel takes its database connection from the same settings as the API, so it needs no
`ZITADEL_DATABASE_POSTGRES_*` variable. Before each Zitadel start, a short-lived container writes
the connection as one quoted connection string (`Database.Postgres.DSN`) into a second Zitadel
configuration file, and creates the `zitadel` database when it does not exist yet. The connection
string carries the TLS settings (`sslmode`, and `sslrootcert`, `sslcert` and `sslkey` when set) but
not the password, which Zitadel reads from `PGPASSWORD`:

- In Docker Compose, the `zitadel-database-config` service reads `POSTGRES_USER` and
  `POSTGRES_PASSWORD` from `.env`, and the `zitadel` service gets `PGPASSWORD` from the same
  `POSTGRES_PASSWORD`.
- In Kubernetes, the Zitadel pod's `database-config` init container reads the chart's PostgreSQL
  settings and the PostgreSQL Secret, keeps the file in memory, and waits at most 60 seconds for
  PostgreSQL to answer and at most 60 seconds more for its setup query before it fails and restarts. The Zitadel container gets `PGPASSWORD` from the same Secret.

| Variable | Description | Default |
|---|---|---|
| `ZITADEL_DB_WAIT` | Seconds the setup step waits for PostgreSQL to answer, and then for its setup query, before it fails. Read by the `zitadel-database-config` service in Docker Compose and the Zitadel pod's `database-config` init container in Kubernetes | Unset in Docker Compose (waits as long as PostgreSQL takes to start); `60` in the Helm chart |

The database user needs `CONNECT` on the `postgres` database and, on a new installation, the
`CREATEDB` privilege, unless you create the `zitadel` database for it first. Values are quoted, so a
password with spaces, quotes or backslashes works for Zitadel as it does for the API.

---

## zitadel-init

The zitadel-init container sets up the Zitadel organisation, OIDC apps, and service users.
In Docker Compose it writes the generated credentials to `.env` in your Compose directory.
In Kubernetes it runs as a sidecar in the Zitadel pod and patches the K8s Secret directly.
In Kubernetes, the `STACKWEAVER_NOTIFICATION_MODE`, `SMTP_*`, `STACKWEAVER_SELF_REGISTRATION` and `ZITADEL_ACCESS_TOKEN_LIFETIME` variables are set on the post-install/post-upgrade reconcile Job (`ZITADEL_INIT_MODE=reconcile`), not on the sidecar.

| Variable | Description | Default |
|---|---|---|
| `ZITADEL_INTERNAL_ADDR` | Internal Zitadel address | `internal-zitadel:8080` |
| `ZITADEL_DOMAIN` | Zitadel's external domain, sent as the gRPC authority so the request reaches the right instance | `localhost` |
| `PROJECT_ROOT` | Path to project root (for config files) | `/config` |
| `ZITADEL_PAT_PATH` | Path to PAT file written by Zitadel | `/pat/admin.pat` |
| `ZITADEL_PAT` | Pre-existing PAT (highest priority, skips file and secret read) | (empty) |
| `ZITADEL_CUSTOM_DOMAINS` | Additional custom domains | (none) |
| `FRONTEND_REDIRECT_URI` | Explicit sign-in redirect URI registered on the browser sign-in app; localhost defaults are added when this value is unset | `http://localhost:5173/auth/callback` |
| `FRONTEND_POST_LOGOUT_URI` | Post-logout redirect URI registered on the browser sign-in app; localhost defaults follow the `FRONTEND_REDIRECT_URI` setting | `http://localhost:5173` |
| `ZITADEL_BFF_BACKCHANNEL_LOGOUT_URI` | Back-channel logout URI registered on the browser sign-in app: the API's `/auth/oidc/end-session`, at an address Zitadel can reach. The Helm chart sets it to the API's in-cluster service. In Docker Compose, while the address's host does not resolve yet (the API starts after the initializer), the app is created without it and the `api-urls` run adds it | (empty) |
| `LOGIN_UI_BASE_URL` | URL of the SPA's `/login` route, set as Zitadel's Login V2 base URI on every run | `http://localhost:5173/login` |
| `STACKWEAVER_NOTIFICATION_MODE` | The API's notification mode, which decides whether codes can be delivered (`email` or `return_code`; `return_code` is refused in Kubernetes and needs `STACKWEAVER_ALLOW_RETURN_CODE=true` elsewhere) | `email` |
| `SMTP_HOST` | SMTP submission server as `host:port` for Zitadel's email provider; empty means no SMTP | (empty) |
| `SMTP_USER` | SMTP username; empty means no authentication | (empty) |
| `SMTP_PASSWORD` | SMTP password or API key | (empty) |
| `SMTP_SENDER_ADDRESS` | From address; required when `SMTP_HOST` is set | (empty) |
| `SMTP_SENDER_NAME` | From display name | `Stackweaver` |
| `SMTP_TLS` | Use TLS for the SMTP connection | `true` |
| `STACKWEAVER_SELF_REGISTRATION` | Allow anyone to create an account; takes effect only with SMTP | `false` |
| `ZITADEL_ACCESS_TOKEN_LIFETIME` | Lifetime of the access tokens Zitadel issues, as a duration (`1h`, `30m`); applied to the instance on every run, so changing it also updates an existing installation. It does not affect how long a browser stays signed in to Stackweaver. In Kubernetes it comes from `zitadel.config.accessTokenLifetime` | `1h` |
| `AZURE_AD_ALLOW_MULTI_TENANT` | Allow configuring Azure AD without `AZURE_AD_TENANT_ID`, letting any Microsoft account sign in and create an account | `false` |
| `ZITADEL_INIT_MODE` | `reconcile` applies only the email provider, the login policy and the access-token lifetime, and exits (the Helm chart's post-install/post-upgrade Job). `api-urls` registers only `ZITADEL_BFF_BACKCHANNEL_LOGOUT_URI` and moves the Actions targets to `ACTIONS_API_BASE_URL`, and exits; run it once the API is healthy, for example as a one-shot Compose service that depends on `api` with `condition: service_healthy` | (empty: full setup) |
| `ZITADEL_INIT_ENV_FILE` | Docker Compose: the file the initializer writes its generated values to | `<PROJECT_ROOT>/deploy/.env` |

### Kubernetes-only variables

These are set by the Helm chart and used by the sidecar for K8s Secret patching and deployment restarts.

| Variable | Description | Default |
|---|---|---|
| `K8S_SECRET_NAME` | Name of the K8s Secret to patch | (from Helm template) |
| `K8S_NAMESPACE` | Namespace (injected via Downward API) | (from pod metadata) |
| `K8S_API_DEPLOYMENT` | API deployment name (for rolling restart) | (from Helm template) |
| `K8S_FRONTEND_DEPLOYMENT` | Frontend deployment name | (from Helm template) |
| `K8S_KEY_CLIENT_ID` | Secret key name for client ID | `client-id` |
| `K8S_KEY_CLIENT_SECRET` | Secret key name for client secret | `client-secret` |
| `K8S_KEY_LOGIN_SERVICE_USER_TOKEN` | Secret key name for login service user token | `login-service-user-token` |
| `K8S_KEY_BFF_CLIENT_ID` | Secret key name for the browser sign-in client ID | `bff-client-id` |
| `K8S_KEY_BFF_CLIENT_SECRET` | Secret key name for the browser sign-in client secret | `bff-client-secret` |
| `K8S_KEY_WEBHOOK_IDP_SYNC_KEY` | Secret key name for webhook IdP sync key | `webhook-idp-sync-key` |
| `K8S_KEY_WEBHOOK_COMPLEMENT_TOKEN_KEY` | Secret key name for webhook complement token key | `webhook-complement-token-key` |
| `K8S_KEY_ADMIN_PAT` | Secret key name for persisted admin PAT | `admin-pat` |

---

## Login (custom Stackweaver SPA)

Login is served by the Stackweaver SPA via `/login/*` routes; the auth proxy in the API container handles all Zitadel session API calls and OIDC endpoint forwarding. The variables below configure the auth proxy.

| Variable | Description | Default |
|---|---|---|
| `ZITADEL_LOGIN_SERVICE_USER_TOKEN` | Service user PAT consumed by the auth proxy + TOTP service + Zitadel webhook handler | Auto-generated by `zitadel-init` |
| `ZITADEL_API_CLIENT_ID` | OIDC client_id for the API (used by the backchannel-logout audience binding per OIDC §2.6, together with `ZITADEL_BFF_CLIENT_ID`) | Auto-generated by `zitadel-init` |
| `ZITADEL_BFF_CLIENT_ID` / `ZITADEL_BFF_CLIENT_SECRET` | The browser sign-in client; see [Authentication (Zitadel)](#authentication-zitadel) | Auto-generated by `zitadel-init` |
| `STACKWEAVER_NOTIFICATION_MODE` | How verification, reset and login codes reach the user. `email`: only Zitadel delivers them, through its SMTP provider (see [Email (SMTP) and sign-up](./email.md)). `return_code`: development machines only, codes are returned to the browser; refused unless `STACKWEAVER_ALLOW_RETURN_CODE=true` is also set, and always refused when `GIN_MODE=release`. Any other value stops the API at startup. | `email` |
| `STACKWEAVER_ALLOW_RETURN_CODE` | Development-only switch that permits `STACKWEAVER_NOTIFICATION_MODE=return_code`. Only the exact value `true` counts. `zitadel-init` reads the same variable. Leave it unset on anything but a development machine. | (unset) |
| `STACKWEAVER_ENV_FILE` | Path of an env file the API reads once at startup, before any other setting. The API takes from it only the values `zitadel-init` generates: the Zitadel client IDs and secrets, the login service token, the webhook keys and `STACKWEAVER_HOSTED_SECRET`. Their non-empty values take precedence over the container's environment; every other entry in the file keeps the value Compose gave the container. The Compose example points it at its own `.env`, so the API receives the credentials `zitadel-init` writes there after the container was created. Not used in Kubernetes. | (unset) |
| `STACKWEAVER_DEFAULT_REDIRECT_URI` | Where Zitadel returns the browser after sign-in: the SPA's `/auth/callback` page. The API sends it on every authorize request and on the code exchange, so it must be registered on the browser sign-in app. The origin of this URI is also the post-logout redirect. The Helm chart sets it to `https://<ingress.hosts.app>/auth/callback` | (empty - `STACKWEAVER_APP_URL` + `/auth/callback`) |
| `STACKWEAVER_AUTO_SUBMIT_CODE` | Auto-submit OTP forms on full-length digit paste (UX toggle) | `false` |
| `STACKWEAVER_APP_URL` | Browser-visible base URL of the SPA. Its origin is always trusted for credentialed browser requests, and when `STACKWEAVER_DEFAULT_REDIRECT_URI` is unset the sign-in redirect is this URL plus `/auth/callback` | (empty - falls back to API's own public base URL) |
| `STACKWEAVER_PUBLIC_URL` | Browser/client-visible origin of this API, such as `https://stackweaver.example.com`. The OIDC discovery document's issuer and endpoint URLs are built from it, so a forged `X-Forwarded-Host`/`X-Zitadel-*` header cannot steer them, and its host joins the trusted-host allowlist. The Helm chart sets it to the origin of the API's public URL: the app origin on a single-origin install, the API's own origin when `frontend.env.VITE_API_URL` names one. A value in `api.env` replaces the chart's. The Compose example defaults it to `STACKWEAVER_APP_URL`, because the browser reaches the API through the frontend. | (empty - falls back to the header-derived host, limited to trusted hosts) |
| `STACKWEAVER_REGISTRY_HOST` | Host that module sources name the platform's private module registry by (`<host>/<organization>/<module>/<provider>`). Each OpenTofu run gets a registry token of its own for this host, so a job installs the organization's private modules without any credential on the launcher. A host or a URL. The Helm chart sets it to the API's public host. | The host of `STACKWEAVER_PUBLIC_URL`, else `API_URL`, else `STACKWEAVER_APP_URL` |
| `STACKWEAVER_TRUSTED_HOSTS` | Comma-separated extra hosts honored in `X-Forwarded-Host`/`X-Zitadel-*` headers when building auth URLs, on top of the hosts of `STACKWEAVER_PUBLIC_URL`, `STACKWEAVER_APP_URL` and the Zitadel issuer (which are trusted automatically). The port counts: an entry with a port, such as `proxy.example.com:8443`, matches only that port; an entry without one matches the host with no port or with its scheme's default port, and a bare host matches ports 80 and 443. | (empty) |
| `STACKWEAVER_LOGINNAME_LOCKOUT_THRESHOLD` | Failed-password attempts per loginName before lockout | `5` |
| `STACKWEAVER_LOGINNAME_LOCKOUT_WINDOW` | Sliding window for the lockout threshold | `15m` |
| `CUSTOM_REQUEST_HEADERS` | Comma-separated `key:value` list of headers added to every Zitadel call (e.g. `x-zitadel-instance-host:zitadel.example.com` for custom-domain deployments) | (none) |

---

## Environment File Layout (Docker Compose)

When running with Docker Compose, environment variables are split across several files in your Compose directory (the directory that holds `docker-compose.yml`).

| File | Purpose | Created by |
|---|---|---|
| `.env` | Core settings (encryption key, database, frontend URLs) plus the Zitadel credentials and client IDs and the hosted launchers' registration secret | You, from `.env.example`; `zitadel-init` fills in the `ZITADEL_*` keys and `STACKWEAVER_HOSTED_SECRET` |
| `sso.env` | Identity and access configuration: SSO / external IdP credentials, identity mail (SMTP), platform administrators and the organization-creation setting | Manual (see `sso.env.example`) |
| `vcs.env` | VCS provider OAuth credentials (GitHub, Azure DevOps) | Manual (see `vcs.env.example`) |
| `oidc.env` | OIDC workload identity signing key and issuer URL | Manual (see `oidc.env.example`) |

> [!WARNING]
> The `zitadel-init` container sets the `ZITADEL_*` keys in `.env` on every run, generates `STACKWEAVER_HOSTED_SECRET` once
> and keeps it, and leaves every other entry as it is. Do not edit the `ZITADEL_*` values by hand, because the next run replaces them.
> Put identity and access settings (SSO, SMTP, platform administration) in `sso.env`, VCS settings in `vcs.env`, and workload identity settings in `oidc.env`.
> The settings of runs, jobs, mirrors and launchers have no file of their own: set them in the `environment:` block of the `api`, `orchestrator` or `launcher` service in `docker-compose.yml`, as the tables above say.

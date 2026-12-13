---
title: "Docker Compose"
icon: docker
description: "Docker Compose deployment guide covering services, configuration, and management"
covers:
  - "deploy/docker-compose.yml"
  - "deploy/sso.env.example"
  - "deploy/vcs.env.example"
  - "deploy/oidc.env.example"
  - "scripts/zitadel-init/**"
  - "backend/internal/launcher/**"
  - "core/models/**"
---

# Install with Docker Compose

Run Stackweaver and its database, Redis, object storage and identity provider on one host.
The downloadable bundle uses pre-built images; you do not need the application source.
Use [Helm](../kubernetes/README.md) when deploying into Kubernetes.

## Before you start

- A Linux host with Docker Engine 24 or later and Compose v2, or Podman with a Compose
  provider (see [Run on Podman](#run-on-podman)), plus a POSIX shell and OpenSSL for the
  commands below. The launchers place every job in a container through the engine's socket.
  Docker Engine 26 or later lets job containers mount the launchers' node-local cache; on
  older engines jobs fetch every cache entry through the API.
- At least 4 GB free RAM; allow 8 GB for an evaluation with workload execution. Size production
  capacity for the runs you expect, rather than treating these as a capacity guarantee.
- Ports 5173 (frontend), 8022 (API) and 8080 (Zitadel) available.
- Pull access to every required image. For private packages, obtain access and authenticate
  with `docker login ghcr.io`; see [GHCR access](../kubernetes/kubernetes-pull-secret-ghcr.md).
- PostgreSQL 17 or later. The bundled `postgres` service runs PostgreSQL 17; if you point
  Stackweaver at your own server, it must be version 17 or later, or the API refuses to start.

The supplied localhost passwords and storage keys are evaluation defaults. Before exposing a
new install, choose unique database/storage credentials and a Zitadel master key/password in
the bundle's bootstrap input files. Keep existing keys when moving a configured installation.

For a **new** installation, review these coupled inputs before copying `.env.example`:

| Setting | Locations that must agree |
|---|---|
| Database password | `POSTGRES_PASSWORD` in `.env.example`. The `zitadel-database-config` service and the `zitadel` service (as `PGPASSWORD`) both read it. |
| Zitadel administrator password | `FirstInstance.Org.Human.Password` in `zitadel-init-steps.yaml` is the first-instance password. Keep the bundle's `ZITADEL_ADMIN_PASSWORD` input consistent; changing that env input alone does not change an existing account. |
| Zitadel master key | `ZITADEL_MASTERKEY` in `.env.example`: exactly 32 bytes. Keep it unchanged for existing identity data. |
| Object-storage credentials | `STORAGE_ACCESS_KEY` (`GK` plus 24 hex characters) and `STORAGE_SECRET_KEY` (64 hex characters) in `.env.example`; Garage initialization imports these values. |

Do not apply a first-instance password change to an existing database and expect account
rotation. Use the account's password-change flow instead.

## 1. Download the complete bundle

Use **Download** in this file browser and extract the archive into an empty directory. Keep
all files together, including the hidden `.env.example`, SQL, nginx and Zitadel YAML files.
Run the following commands in that directory, not in a source checkout's `deploy/` directory.

::: code-explorer ./example
:::

## 2. Generate keys and start

This is a first-install sequence. Do not copy over existing configuration or regenerate an
existing installation's encryption/signing keys.

```bash
cp .env.example .env

# The api, orchestrator and zitadel-init services read these three files directly,
# so they must exist before Compose starts even when you configure nothing in them.
# Leave sso.env and vcs.env as-is for a plain installation; fill them in when you
# add SSO, email (SMTP) or a VCS provider.
cp sso.env.example sso.env
cp vcs.env.example vcs.env
cp oidc.env.example oidc.env

# The launcher's registry credential for private job images. Leave it empty when the
# job images are public to you; see "Private job images" below.
cp registry-auth.json.example registry-auth.json

# Generate the workload identity signing key. This is required: the API refuses
# to start without OIDC_SIGNING_KEY, even when you do not use workload identity.
sed -i.bak "s|^OIDC_SIGNING_KEY=.*|OIDC_SIGNING_KEY=$(openssl genrsa 2048 | openssl base64 -A)|" oidc.env

# Generate a unique 32-byte encryption key. This is required: the API refuses to
# start with a missing or all-zero key. The key encrypts stored credentials,
# state and plans at rest.
sed -i.bak "s/^ENCRYPTION_KEY=.*/ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env
rm -f oidc.env.bak .env.bak

docker compose up -d
```

The three integration env files must exist even when you leave their optional settings empty.
The API requires the OIDC signing key and the encryption key.

The initializer writes generated identity credentials, and the launchers' registration
secret, into the bundle's `.env`. The API reads
that output at startup, and `frontend-config` writes the browser's `env.js`. Do not edit the
generated identity values or use that output for persistent SSO/VCS/OIDC configuration.

```bash
docker compose ps
docker compose logs -f zitadel-init
```

The API migrates the database before it answers, and `zitadel-api-urls` starts once the API
reports healthy (see [Check API health](#check-api-health)). Wait for initialization to
complete and for `docker compose ps` to show the `api` service as `healthy`, then open
`http://localhost:5173`. The example's initial
Zitadel administrator is `admin@ZITADEL.localhost` / `Password1!` unless you changed its bootstrap
password before the first start. Change that password before sharing the installation.

Without SMTP, public sign-up and email recovery are unavailable. Use SSO or an administrator-created
account with a verified address; see [Sign-in email and sign-up](../email.md).

## 3. Check the network path

Containers use Docker service names internally. PostgreSQL, Redis and Garage are not published
to the host; API, frontend and Zitadel are. The orchestrator and the `launcher` publish no
ports. The launcher holds no database, Redis or storage credential: it reaches the API at
`http://host.docker.internal:8022`, the API's published port, and every run, job and sync
it claims runs in a container of its own on a separate jobs network (see
[Launchers and job containers](#launchers-and-job-containers)).

| Address on the host | Purpose |
|---|---|
| `http://localhost:5173` | Browser application, login pages and same-origin API proxy. |
| `http://localhost:8022` | Direct API/CLI and webhook access. |
| `http://localhost:8080` | Zitadel identity service. |

For a reverse proxy, the simplest app route sends the entire app hostname to port 5173; the
bundle's `frontend-proxy.conf` handles API paths. You can also route API paths directly:

```mermaid
flowchart LR
    Client([Browser / Terraform CLI])

    Client --> AppDomain["app.example.com"]
    Client --> AuthDomain["auth.example.com"]

    AppDomain -->|"/api/v2/*\n/auth/*\n/.well-known/*\n/v1/modules/*\n/health"| API["API :8022"]
    AppDomain -->|"/auth/callback, /auth/login\nEverything else (incl. /login/*)"| Frontend["Frontend :5173"]

    AuthDomain --> Zitadel["Zitadel :8080"]
```

Match SPA `/auth/callback` and `/auth/login` before a broad `/auth/*` API rule. Other API paths
include `/api/v2/*`, the discovery documents, `/v1/modules/*` and `/health`. Serve `/login/*`
from the frontend. Keep browser API requests on the app origin.

For public domains, follow [Configure a Zitadel domain](../../../user-guides/authentication/zitadel-custom-domain.md)
and reconcile persistent identity settings and registered redirects. A reverse proxy or
[Cloudflare Tunnel](./cloud-flare-tunnel.md) does not change those registrations for you.

### Public pages and indexing

Public product pages and documentation share the app hostname. The frontend requests
exclusion from search by default. To publish those pages, use the bundle's optional
`docker-compose.public-site.yml` override and configure your own HTTPS address with
[Public pages and search indexing](../public-site.md#docker-compose).

### HTTPS and browser sessions


Browser sign-in needs HTTPS. After sign-in the browser's only credential is a session cookie, `__Host-sw_session`, which is `HttpOnly`, `Secure` and `SameSite=Strict`, and browsers drop a `Secure` cookie received over plain HTTP on any host other than `localhost`. The default `http://localhost:5173` works as it is; any other address needs TLS in front of Stackweaver. The API logs a warning at startup when `STACKWEAVER_APP_URL` is plain `http` on a host other than `localhost`.

A reverse proxy in front of the app domain must do the following:

- Pass the `Cookie` request header and the `Set-Cookie` response header through unmodified. Do not rewrite cookie domains or paths (for example with nginx `proxy_cookie_domain` or `proxy_cookie_path`): a `__Host-` cookie must have no `Domain` and `Path=/`, and the browser rejects it otherwise.
- Forward the `X-Stackweaver-CSRF` request header. The browser sends it on every request, and the API refuses a cookie-authenticated request without it with `403`.
- Set `X-Forwarded-Proto` when it terminates TLS, and list the proxy in `TRUSTED_PROXIES` so the client IP recorded for a session and used for rate limiting is the browser's.

The API trusts the origin of `STACKWEAVER_APP_URL` for browser requests. Set `CORS_EXTRA_ORIGINS` only when the SPA is served from another origin than that, because every state-changing browser request from an origin that is not trusted is refused.

How long a sign-in lasts is set in `.env` with `STACKWEAVER_SESSION_IDLE_TIMEOUT` (default `1h` without activity), `STACKWEAVER_SESSION_MAX_LIFETIME` (default `12h` after sign-in) and `STACKWEAVER_SESSION_LIVENESS_INTERVAL` (default `5m`). A sign-in survives a browser restart until one of these limits ends it. See [Browser Sessions](../../../user-guides/authentication/zitadel-setup.md#browser-sessions).

## Check API health

Compose reports the API's health with the image's own check of readiness. These are the terms
the Compose and [Kubernetes](../kubernetes/README.md#api-health-probes) guides share:

| Term | Meaning |
|---|---|
| liveness | Whether the API process answers; `/livez`. A failing liveness probe restarts the container. Kubernetes runs this probe; Compose does not. |
| readiness | Whether the API's own database pool can ping Postgres within 2 seconds; `/readyz`. A failing readiness probe withdraws the pod from its Service without a restart. In Compose, readiness decides the `api` service's health status. |
| startup probe | The probe that holds liveness and readiness off while the API starts and migrates. Its budget is `failureThreshold * periodSeconds`. Kubernetes runs it; Compose's `start_period` plays the same part. |
| `healthcheck` command | `/stackweaver-api healthcheck`, the image's own check of `/readyz`, used by Docker Compose. |

### Probe endpoints

The API answers three probe paths at its root, on the published port `8022`:

| Path | Answer |
|---|---|
| `/livez` | `200` with `{"status":"ok"}` whenever the process can serve a request. |
| `/readyz` | `200` with `{"status":"ok"}` when the API's pool pinged Postgres within 2 seconds; otherwise `503` with `{"status":"unavailable","failing":["postgres"]}`. |
| `/health` | `200` with `{"status":"ok"}`. It does not check the database. |

`/livez` and `/readyz` answer `GET` and `HEAD`; no error text reaches an answer. All three paths
skip the per-address rate limiter and are kept out of the API's request log. Point an external
monitor at `http://<host>:8022/readyz`, the API's published port. The frontend port does not
proxy `/readyz`.

Concurrent `/readyz` requests share one ping through the API's existing pool, and a finished
ping answers later requests for 1 second, so readiness holds at most one connection at a time.
Each ping has 2 seconds, counted from when it starts. A full pool (`DATABASE_MAX_OPEN_CONNS`, 25 by default) fails
readiness. The API needs at least 2 connections: with `DATABASE_MAX_OPEN_CONNS` set to 1 it
refuses to start and names the variable, and 0 or less means no limit. On an earlier release, keep
25 or more. Keep
`SERVER_WRITE_TIMEOUT` at 3 seconds or more, or about 8 seconds with TLS to Postgres, so the
server does not cut off the answer. The Kubernetes guide lists the
[remaining readiness limits](../kubernetes/README.md#what-readiness-checks), which apply to
Compose in the same way.

### The healthcheck command

Both Compose files give the `api` service this healthcheck:

```yaml
healthcheck:
  test: ["CMD", "/stackweaver-api", "healthcheck"]
  interval: 10s
  timeout: 5s
  retries: 5
  start_period: 15m
```

The command reads the API's configuration as the server does (`SERVER_HOST`, `SERVER_PORT` and
an optional `CONFIG_PATH` file), probes `/readyz` on the API's own address, `127.0.0.1:8022` by
default, and exits `0` only on a `200`. It ignores proxy variables, does not follow redirects
and gives up after 4 seconds. A failure prints a line that starts with `healthcheck:`.

The start period gives the API 15 minutes to migrate and start. The first success ends it, so a
healthy start is not delayed. Check the status and the latest results:

```bash
docker compose ps api
docker inspect --format '{{json .State.Health}}' api
```

A custom API image you set for the `api` service must contain `/stackweaver-api` with its
`healthcheck` command and serve `/livez` and `/readyz`.

### What Compose health does

Compose health shows the API's status and orders the first start: `zitadel-api-urls` waits for
the `api` service to report healthy. It does not restart a container and does not withdraw the
published port; an unhealthy API keeps receiving requests.

If the API is still unhealthy when the start period and retries run out, the first
`docker compose up` stops before `zitadel-api-urls` and exits with an error naming `api`. Read
`docker compose logs api`, fix the cause, and run `docker compose up -d` again.

The command reads the configuration as it is when it runs:

- After changing an address environment value such as `SERVER_HOST` or `SERVER_PORT`, recreate
  the container with `docker compose up -d api`. A restart keeps the old value.
- After editing a mounted configuration file named by `CONFIG_PATH`, restart the API with
  `docker compose restart api`, so the server and its healthcheck read the same file.


## Launchers and job containers

The `launcher` service is the installation's hosted launcher. It runs the
`ghcr.io/vhco-pro/stackweaver-launcher` image and serves every organization's hosted capacity:
OpenTofu runs and Ansible jobs in remote execution mode, and every sync that captures a snapshot
from a VCS provider. It registers with `STACKWEAVER_HOSTED_SECRET`, which `zitadel-init`
generates into `.env` once and keeps on later runs.

The launcher uses the container driver. It mounts the host's Docker socket and starts a fresh
container for every job from that engine's job image: `stackweaver-opentofu-runner` for OpenTofu
runs, `stackweaver-ansible-runner` for Ansible jobs and syncs. The socket is root-equivalent on
the host, so the launcher runs as `root` only to reach it and never runs user code itself.

| Job container property | Behavior |
|---|---|
| User and filesystem | The image's non-root user, a read-only root filesystem and no capabilities. |
| Lifetime | Removed when the job ends. `RUNNER_KEEP_FAILED_FOR` keeps a failed one for inspection. |
| Network | The jobs network `stackweaver-jobs` (`RUNNER_NETWORK`), firewalled on a rootful engine: through the host's `DOCKER-USER` chain on Docker, through an nftables table of its own on Podman and on Docker's nftables backend. |
| Can reach | DNS, the internet and the API through `host.docker.internal:8022`. |
| Cannot reach | Cloud metadata endpoints, the Compose network with PostgreSQL, Redis and Garage, other jobs and any other port the host publishes. |
| Cache | A read-only mount of its organization's part of the launcher's node-local cache volume. |

| Launcher setting | Purpose | Example file value |
|---|---|---|
| `RUNNER_MAX_CONCURRENT_JOBS` | Jobs the launcher runs at once, OpenTofu runs, Ansible jobs and syncs together. | `8` |
| `RUNNER_TOFU_IMAGE`, `RUNNER_ANSIBLE_IMAGE` | Job image of each engine: OpenTofu runs run in the first, Ansible jobs and syncs in the second. | The two published job images |
| `RUNNER_JOB_IMAGE_PULL` | When the launcher pulls a job image: `always`, `missing` or `never`. | `always` (default) |
| `RUNNER_DOCKER_CONFIG` | The launcher's registry credential for private job images, the `registry-auth` secret. | `/run/secrets/registry-auth` |
| `RUNNER_FIREWALL_IMAGE` | Image the jobs network's firewall rules are written from. | The launcher image |
| `RUNNER_DENY_CIDRS` | Further ranges jobs must not reach. | (none) |
| `RUNNER_ALLOW_TCP` | Endpoints jobs must reach inside a denied range, such as an air-gapped installation's mirrors. | (none) |
| `RUNNER_CACHE_DIR`, `RUNNER_CACHE_VOLUME` | Location and volume of the node-local cache, `stackweaver-launcher-cache`. | Set on the launcher |
| `RUNNER_CACHE_LOCAL_SIZE_LIMIT` | Size bound of the node-local cache. | `20Gi` (default) |

### Private job images

The launcher pulls the job images itself, on every placement, so a host keeps running the
current image after a tag moves. `docker compose pull` does not pull them. For a job image your
host must log in to pull, put the credential in `registry-auth.json`, which Compose hands the
launcher alone as the `registry-auth` secret:

```json
{ "auths": { "ghcr.io": { "auth": "<base64 of username:token>" } } }
```

Use an inline `auth`, or a `username` and `password`, entry. Credential helpers (`credsStore`,
`credHelpers`) are not supported, and the launcher warns about them at start. The credential
pulls the job images and nothing else: a run image is pulled with its own credential. When the
registry cannot be reached, a job whose default job image is already on the host runs that copy,
with a warning in its output.

The [environment reference](../environment-variables.md#launchers) lists every launcher
variable. Installation-wide settings for runs and jobs, such as the default run timeout, the
run image registry allowlist and the job mirrors, are read by the API. Set them in the `api`
service's `environment:` block; see
[Runs, jobs and launchers](../environment-variables.md#runs-jobs-and-launchers).

To run work inside your own network as well, add agent pools and start launchers in them;
see [Set up launchers](../../../user-guides/launchers/README.md).

### Run on Podman

The launchers speak the Docker Engine API, which Podman also serves. To run the stack with
`podman compose` and a Compose provider (`docker-compose` or `podman-compose`):

1. Enable Podman's API socket: `systemctl enable --now podman.socket` for rootful Podman
   (`/run/podman/podman.sock`), or `systemctl --user enable --now podman.socket` for
   rootless Podman (`$XDG_RUNTIME_DIR/podman/podman.sock`).
2. Mount that socket into the launcher service at `/var/run/docker.sock` in place of the
   Docker socket. A rootful socket must be reachable by the user the launcher runs as.

On rootful Podman the launcher creates the jobs network through Podman's own API, without
Podman's isolation between networks: the launcher's nftables table is that network's policy, and
it still refuses every other Podman network. If Docker also runs on the host, Docker's
`FORWARD` drop policy cuts rootful Podman containers off from the internet. Let the jobs
network's subnet (`podman network inspect stackweaver-jobs`) past it in Docker's `DOCKER-USER`
chain:

```bash
sudo iptables -I DOCKER-USER -s <jobs subnet> -j ACCEPT
sudo iptables -I DOCKER-USER -d <jobs subnet> -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
```

Rootless Podman cannot program the host firewall, so the jobs network has no firewall and
the launcher logs a warning. Every job then checks whether a cloud metadata endpoint
answers from its network and refuses to run if one does, so such a host fails closed. A
pool's CPU and memory limits apply on cgroup v2 hosts with delegation; elsewhere jobs run
without them unless the pool requires them. On Podman, each job's part of the node-local
cache volume is mounted from the volume's directory on the host, so the volume must use the
`local` driver.

## Change settings in the right place

| File | Responsibility |
|---|---|
| `.env.example` and first-install bootstrap inputs | Operator-chosen initial values for this standalone bundle. Preserve your configured installation's files after bootstrap. |
| `.env` | Generated identity output and the hosted launchers' registration secret (`STACKWEAVER_HOSTED_SECRET`) alongside the bundle's operator values. Do not hand-edit generated entries. |
| `sso.env` | Persistent SSO and SMTP settings. |
| `vcs.env` | Persistent GitHub/Azure DevOps credentials. |
| `oidc.env` | Persistent workload-identity signing key and issuer. |
| `zitadel-defaults.yaml`, `zitadel-init.yaml`, `zitadel-init-steps.yaml` | Persistent identity setup; follow the domain guide for changes. |

After changing initializer inputs, run it again without restarting its dependencies, then
apply the generated consumer settings:

```bash
docker compose run --rm --no-deps zitadel-init
docker compose up -d
```

A plain container restart does not reload Compose's `env_file` values. When it starts, the
API reads the values `zitadel-init` generates (the client IDs and secrets and
`STACKWEAVER_HOSTED_SECRET`) from `.env`, and the launchers read `STACKWEAVER_HOSTED_SECRET`
the same way. Those values win over the container environment, so a shell override on the
command line cannot replace a generated value.

For GitHub, use the [complete GitHub App guide](../../../user-guides/vcs/github-app.md), including
the private-key mount for the API and orchestrator. See the
[environment reference](../environment-variables.md) for service settings.

### Give a variable to runs

A job container starts with the run's own variables, the mirror, proxy and CA settings the
API hands it, and a fixed allowlist of the launcher's environment (path, locale, proxy and CA
settings, cloud identity variables and a few OpenTofu and Ansible settings), listed in
[Launcher variables that reach runs](../environment-variables.md#launcher-variables-that-reach-runs).
The launcher's registration secret and launcher token never reach it. Give runs further
settings through workspace and variable-set variables rather than the launcher's environment.

## Preserve data and upgrade

Use [Back up and restore](../backup-and-restore.md) for a complete recovery set and
restore rehearsal, and [Plan and verify an upgrade](../upgrading.md) to select component
versions and check the result. The same guide shows how to retrieve the
[database inventory checks](../upgrading.md#retrieve-the-database-inventory-checks)
from the verified target chart package. The commands below provide Compose details.

| Volume | Data | Critical? |
|---|---|---|
| `postgres_data` | Database (all application state) | Yes; back up regularly |
| `garage_data` | Object storage (OpenTofu state, configs, registry) | Yes; back up regularly |
| `garage_meta` | Garage metadata (the index of the objects in `garage_data`) | Yes; back up together with `garage_data` |
| `stackweaver-launcher-cache` | The launcher's node-local copy of the organizations' cache entries | No; refilled from object storage |
| `zitadel-pat` | Zitadel admin PAT (shared with init job) | Preserve with the configured identity and generated `.env` |


Back up the database, object storage and the configuration/key files together. A database
backup without the encryption or Zitadel master key is insufficient to recover encrypted data.
The application and identity data are separate databases. Export both, using the configured
users/database names if you changed them:

```bash
docker compose exec -T postgres pg_dump -U stackweaver stackweaver > application-backup.sql
docker compose exec -T postgres pg_dump -U stackweaver zitadel > identity-backup.sql
```

Protect the backup as sensitive data. These dumps do not include object storage, volumes or key/configuration files.
The Garage data and metadata volumes must be backed up consistently together. The
organizations' caches live in the same bucket, so a restore of object storage brings them back too.

The audit trail in the database has trigger-only protection on Compose: the database refuses
ordinary edits and deletes of audit events, but the API's own database login, which owns the
audit tables, could disable that refusal. The API logs `audit protection is trigger-only` at each
start. Keep the database credentials and backups to the people who administer the installation;
see [Verify the audit trail](../../../user-guides/administration/audit-trail.md#what-verification-cannot-detect).

### Prepare the browser-session upgrade

For an installation using the bundled initializer, the next `docker compose up -d` after pulling switches it to server-side browser sessions with nothing else to run: `zitadel-init` creates the confidential browser sign-in app, writes `ZITADEL_BFF_CLIENT_ID` and `ZITADEL_BFF_CLIENT_SECRET` to `.env`, deactivates the public frontend app, and the API reads the new values when it starts.

Before you upgrade, check two settings in `.env` if you run Stackweaver on an address other than `http://localhost:5173`:

- Set `STACKWEAVER_APP_URL` to the app's public URL. The API builds the sign-in redirect from it, so it must match the `/auth/callback` URL registered in `zitadel-init.yaml`. If you had set `VITE_ZITADEL_REDIRECT_URI`, set `STACKWEAVER_APP_URL` to the same origin; `VITE_ZITADEL_REDIRECT_URI` is not read and can be removed.
- Serve the app over HTTPS, as described in [HTTPS and Browser Sessions](#https-and-browser-sessions).

After the upgrade, each browser signs in once and returns to the page it had open. API tokens, the Terraform CLI and launchers keep working without any change. A script that called the API with a Zitadel access token must use an API token instead, created under **Settings > API Tokens**.

If you go back to a release from before server-side browser sessions by setting the StackWeaver image tags in `docker-compose.yml` to an older version, browsers cannot sign in until you reactivate the public frontend app, because the older `zitadel-init` signs browsers in with it and never reactivates it. Sign in to the Zitadel console as the administrator, open the `IAC Platform Project` project in the `IAC Platform` organization, select the `IAC Platform Frontend` application, and reactivate it. A later upgrade deactivates it again.

If you operate an external Zitadel without this initializer, create **Stackweaver BFF** and
provide its BFF credentials before upgrading. Follow [the confidential-client setup](../../../user-guides/authentication/zitadel-setup.md#using-an-external-zitadel).


### Upgrade to the release with one launcher

One `launcher` service, from the `stackweaver-launcher` image, replaces the `launcher` and
`ansible-launcher` services.

1. Stop the old Ansible launcher with a timeout above its drain grace, so its running jobs
   finish:

   ```bash
   docker compose stop --timeout 390 ansible-launcher
   ```

   A launcher waits up to `RUNNER_DRAIN_GRACE` (5 minutes by default) for its jobs, then stops
   the ones still running. To let longer jobs finish, raise `RUNNER_DRAIN_GRACE` on the
   launchers and the timeout above it, plus 60 seconds.
2. Replace your `docker-compose.yml` with the one of the new release, and copy
   `registry-auth.json.example` to `registry-auth.json` beside it. Add the credential for any
   private job image, as [Private job images](#private-job-images) describes.
3. Pull the images, start the stack and remove the container of the service that is gone:

   ```bash
   docker compose pull
   docker compose up -d --remove-orphans
   ```

   Without `--remove-orphans` the old `ansible-launcher` container keeps running its old image
   beside the new launcher, and nothing updates it again. The new launcher's
   `stop_grace_period` lets the old `launcher` container drain its jobs before Compose replaces
   it.
4. Once the upgrade works, you can remove the old Ansible launcher's cache volume, which nothing
   mounts: `docker volume rm stackweaver-ansible-launcher-cache`. Its entries are copies of
   object storage.

### Upgrade to the release with launchers

> [!IMPORTANT]
> Back up PostgreSQL and the object storage (the `garage_data` and `garage_meta` volumes, or
> your external bucket) before you upgrade to the release that introduces the launchers. The
> upgrade is forward-only: the database cannot be downgraded in place afterwards, and rolling
> back is a restore of both backups together with the previous `docker-compose.yml`.

1. Replace your `docker-compose.yml` with the one of the new release. It replaces the
   `runner` and `ansible-runner` services with `launcher` and `ansible-launcher`, which mount
   the Docker socket, and adds the two cache volumes. Take the two launcher services from the
   example as they are, including their read-only mount of `.env`.
2. Pull the images, start the stack and remove the containers of the services that are gone:

   ```bash
   docker compose pull
   docker compose up -d --remove-orphans
   ```

   `zitadel-init` adds `STACKWEAVER_HOSTED_SECRET` to `.env` on this run. The API and the
   launchers start after it completes and read that value from `.env` through
   `STACKWEAVER_ENV_FILE`, so the same command starts working hosted launchers.
3. Queue again any OpenTofu run that failed with `Run was pending for too long and was
   automatically cancelled`. The orchestrator fails a run that is still pending 30 minutes
   after it was created, so keep the time between stopping the old services and starting the
   launchers short.
4. Upgrade the launchers of your agent pools to the same release and remove `RUNNER_MODE`
   from their environment. The program that runs each job comes from its launcher's image; see
   [Set up launchers](../../../user-guides/launchers/operate.md#operate-and-troubleshoot).
5. If a cloud trust matches an Ansible job's subject exactly, update it to the job name in
   [the token subject](../../../user-guides/workload-identity/token-subjects.md).
   Rename any organization, project, workspace, template or job whose name contains a colon:
   a run or job whose configured identity cannot be minted fails before it starts.
6. Once the upgrade works, delete the `runner-workspaces` and `ansible-workspaces` volumes,
   which nothing mounts. Find their prefixed names with `docker volume ls`, then run
   `docker volume rm <project>_runner-workspaces <project>_ansible-workspaces`. Each
   organization's verified cache in object storage takes the place of the per-project Galaxy
   cache they held, and fills again as jobs run.

### Apply the selected images

Before upgrading, read the relevant release notes and save a recovery copy. Pull the images
selected in your Compose file, then recreate changed services:

```bash
docker compose pull
docker compose up -d
docker compose ps
```

The API migrates the schema at startup. Image rollback alone may not reverse a schema change.
Mutable `latest` tags select whatever is published at pull time; pin the versions or digests
you have reviewed for repeatable production deployments.

Use `docker compose down` to stop the stack while retaining named volumes.

> [!WARNING]
> `docker compose down -v` deletes the named volumes and their data. It is not an upgrade or
> troubleshooting step. Keep configuration, keys and persistent data together during recovery.

## Diagnose startup problems

| Symptom | Read/check |
|---|---|
| Image pull denied | Package access, GHCR login and the exact image/tag. A job that fails pulling its job image needs the credential in `registry-auth.json` (see [Private job images](#private-job-images)). |
| A published port is unavailable | `docker compose ps` and the host's listening ports. |
| Identity initialization failed | `docker compose logs zitadel-init` and `docker compose logs zitadel`; reconcile after correcting inputs. |
| API cannot reach PostgreSQL | Database health and matching credentials; `docker compose ps postgres` should report healthy. |
| `docker compose up` stops because `api` is unhealthy | The API did not pass its healthcheck within the start period and retries. Read `docker compose logs api` and `docker inspect --format '{{json .State.Health}}' api`, fix the cause and run `docker compose up -d` again; see [What Compose health does](#what-compose-health-does). |
| API logs `stackweaver requires PostgreSQL 17 or later` and exits | The database server is older than PostgreSQL 17. Upgrade it, or use the bundled `postgres` service. |
| API logs `the audit trail needs a UTF8 database` and exits | The application database was created with another encoding. Create it with `UTF8`, or use the bundled `postgres` service. |
| API logs an `audit integrity step` error and exits | The first start of this release refused the existing audit table and changed nothing. Follow [the audit trail upgrade](../upgrading.md#audit-trail) and start again. |
| Blank page or wrong API address | Browser console, frontend logs and same-origin `VITE_API_URL`; reapply configuration and reload. |
| A run or job stays pending | `docker compose logs launcher`. A launcher that says a hosted launcher needs `STACKWEAVER_HOSTED_SECRET` cannot read `.env`: check that its service sets `STACKWEAVER_ENV_FILE` and mounts `.env` as in the example Compose file, and that `zitadel-init` completed. A launcher that cannot reach the API retries, and `docker compose ps` shows it unhealthy until it is registered. |
| The orchestrator logs `Waiting for the API to migrate the database` | The API migrates the schema when it starts, and the orchestrator waits for it after an upgrade. Read `docker compose logs api` for the reason the API has not finished starting. |
| The API or orchestrator logs `the database schema is at version N, newer than this release's version M` and exits | A later release migrated the database, or started to. Run that release or a later one. To return to an earlier release, restore the pre-upgrade backup; see [Upgrading](../upgrading.md). |
| A job fails because a cloud metadata endpoint is reachable | The jobs network is not firewalled on this host, which happens on rootless engines, and Stackweaver refuses to run a job that could reach the node's identity. Run the launcher against a rootful engine, or block the metadata ranges in the host's own firewall. |

Use `docker compose logs api`, `docker compose logs orchestrator` or `docker compose logs launcher`
to narrow the failing service. Do not share initializer
logs without checking them for credentials. To inspect PostgreSQL interactively:

```bash
docker compose exec postgres psql -U stackweaver -d stackweaver
```

For source access or contribution enquiries, contact `contact@vhco.pro`.

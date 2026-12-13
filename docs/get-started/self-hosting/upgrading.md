---
title: "Upgrading"
description: "Choose component versions, prepare recovery, upgrade with Compose or Helm, and check the result."
nav_order: 40
covers:
  - "deploy/**"
  - "core/models/migrate.go"
  - "scripts/changelog/**"
  - "scripts/zitadel-init/**"
---

# Plan and verify an upgrade

Choose a reviewed set of component versions, take a recoverable backup, then follow the
procedure for your deployment. A healthy container is the first check; sign-in, saved data
and launcher connectivity must work too.

```mermaid
flowchart LR
    A[Review affected changes] --> B[Record versions and back up]
    B --> C[Test a restored copy]
    C --> D[Upgrade during maintenance]
    D --> E[Verify before resuming work]
```

## 1. Decide what you are upgrading

Read the [Stackweaver changelog](../../changelog.md). Start with the **For** and **Action**
fields for your deployment, then open the linked task guides. Review the selected component
release notes too; the central feed contains reviewed changes with confirmed availability,
not every commit or an exhaustive compatibility matrix.

| Record | Why it matters |
|---|---|
| Current and target component tags or digests | API, frontend, orchestrator, the launcher image, the two job images and the initializer publish independently. A matching version number across them is not required. |
| Chart version and complete values, for Helm | A chart version selects templates and defaults; image overrides can select different containers. |
| Identity and storage arrangement | Bundled Zitadel/Garage and external services have different recovery owners. |
| Self-hosted launcher versions | Upgrading the platform does not upgrade launchers running elsewhere. Upgrade them with the platform, because the program that runs each job comes from its launcher's image. |

**Confirmed available by** in the feed establishes that a change is present in the listed
component releases. It is not the first release containing the change, a minimum supported
version, or proof that an arbitrary mixture of versions is compatible. Verify your chosen
artifacts with [release verification](../../security/verifying-releases.md).

For an upgrade from browser-held OAuth tokens to server-side sessions, prepare identity
before changing containers. External Zitadel needs the confidential **Stackweaver BFF**
client and its credentials in advance. Use the deployment-specific instructions below.
Automation uses `tfe-` API tokens; a Zitadel access token is not an API credential.

## 2. Prepare recovery and a quiet maintenance window

1. Record the exact images, Compose configuration or Helm revision/values, and third-party
   database, object-store and identity versions. Pin target images to reviewed immutable
   references or explicit component tags; avoid an incidental move to `latest`.
2. Take a [complete backup](./backup-and-restore.md), including keys, identity, database and
   object data. A database dump alone does not restore a deployment.
3. Restore into an isolated environment and test the target versions there. Keep it away
   from production launchers, schedules, webhooks, SMTP and cloud targets.
4. Pause incoming work and schedules, let active jobs/runs finish, and stop self-hosted
   launchers for the maintenance window. Confirm no pending run, job or update-on-launch sync
   remains. The orchestrator fails an OpenTofu run that is still pending 30 minutes after it
   was created, so queue any such run again after the upgrade.
5. Keep the orchestrator running until the maintenance window starts, so it delivers the run
   triggers and notifications of finished work. On the first start of a release that records a
   schema version, the API marks as delivered any trigger or notification that was still pending
   from more than an hour earlier.

For Kubernetes, the first-release procedure uses Recreate on every API upgrade, including
intermediate hops. It stops the source API before the target migrates the database and causes
an API outage during image pull and startup. A job running on an earlier release can lose
its completion report if it finishes during the outage. Keep the quiet maintenance window
until acceptance checks pass.

> [!WARNING]
> Upgrades are forward-only. Changing image tags back does not reverse database migrations
> or identity changes: rolling back is a restore of the pre-upgrade backup with the previous
> versions. Keep a tested, matching pre-upgrade recovery set. Never use `docker compose down -v` as an
> upgrade step or delete Kubernetes Secrets/PVCs to make a rollout proceed.

The database records the schema version of the release that last migrated it. An API or
orchestrator older than that version, or older than a migration that started and did not
finish, refuses to start and logs:

```text
the database schema is at version N, newer than this release's version M
```

Start that release or a later one. To return to an earlier release, restore the pre-upgrade
backup. Releases without a schema version do not check it, so never start one against a database
that a later release has migrated.

The API migrates through one database session that holds a lock for the whole migration, so API
replicas that start together migrate once: one migrates while the others wait. Connect the API to
PostgreSQL directly or through a pooler in session mode. A pooler in transaction mode fails the
migration.

## 3. Apply the selected deployment procedure

### Docker Compose

Work in your installed bundle directory. Review image pins in `docker-compose.yml` or a
retained override. For example, an override has the same service names as the bundle:

```yaml
# images.yaml: replace both placeholders with reviewed image references.
services:
  api:
    image: ghcr.io/vhco-pro/stackweaver-api@sha256:REPLACE_WITH_API_DIGEST
  frontend:
    image: ghcr.io/vhco-pro/stackweaver-frontend@sha256:REPLACE_WITH_FRONTEND_DIGEST
```

Include every component you intend to change; this example pins only two. Use the same
file set for every Compose command. Review the complete image list before pulling:

```bash
docker compose -f docker-compose.yml -f images.yaml config --images
docker compose -f docker-compose.yml -f images.yaml pull
docker compose -f docker-compose.yml -f images.yaml up -d
docker compose -f docker-compose.yml -f images.yaml ps -a
```

Follow [Compose upgrade preparation](./docker-compose/README.md#prepare-the-browser-session-upgrade)
for a browser-session transition, [the launcher upgrade](./docker-compose/README.md#upgrade-to-the-release-with-launchers)
when you move from the `runner` services to launchers, and the
[Compose upgrade procedure](./docker-compose/README.md#apply-the-selected-images).
Preserve generated `.env` and the persistent `sso.env`, `vcs.env`, `oidc.env`, keys and
configuration. Do not regenerate them or copy first-install examples over them. Container
environment changes require recreation with `up -d`; a bare restart retains old values.

### Kubernetes and Helm

Read [Helm upgrade preparation](./kubernetes/README.md#upgrading) first. In particular, the
browser-session transition with bundled Zitadel has a specific initializer ordering and
must not use `--wait` or `--atomic`. External Zitadel's BFF credentials must already exist.
An upgrade from a chart version before 0.16.1 also follows
[the launcher upgrade](./kubernetes/README.md#upgrading-to-the-chart-version-with-launchers).

To migrate the database before the new API rolls out, with an external PostgreSQL, enable the
[migration Job](./kubernetes/README.md#migrate-the-database-before-an-upgrade). It leaves the
first upgrade onto a release that records a schema version to the API's own start, with Recreate.

If your values set `garage.storage.existingClaim` without `garage.storage.existingMetaClaim`, do
not restart the Garage pod. First follow
[the Garage claim upgrade](./kubernetes/README.md#upgrading-with-an-existing-garage-claim).

Complete the [native API strategy preparation](./kubernetes/README.md#api-strategy-transition)
at the unchanged source version before changing the chart or API images. This applies to
every pre-query-mode-fix source, including the `5.109.17` and `5.116.0` source releases.
These first-release instructions use Recreate for every upgrade. The verified fixed API
component boundary will be documented after publication, separately from chart versions
and monorepo/source tags.

Record the installed release before changing it. The example uses release and namespace
`stackweaver`; replace them if yours differ. Values can contain secrets, so save them in a
protected directory outside version control:

```bash
umask 077
mkdir -p recovery-record
helm history stackweaver --namespace stackweaver > recovery-record/revisions.txt
helm get values stackweaver --namespace stackweaver --all \
  > recovery-record/installed-values.yaml
kubectl get pods,pvc --namespace stackweaver
```

After source preparation passes, set `CHART_VERSION` to the reviewed target and maintain a
complete `my-values.yaml`, with the image overrides and external Secret names your
installation needs. Keep Recreate through this target operation.

```bash
guard_api prepared
helm --kube-context "$KUBE_CONTEXT" upgrade "$HELM_RELEASE" \
  oci://ghcr.io/vhco-pro/charts/stackweaver \
  --version "$CHART_VERSION" --namespace "$NAMESPACE" --values my-values.yaml
guard_api target
kubectl --context "$KUBE_CONTEXT" get jobs,pods,pvc --namespace "$NAMESPACE"
kubectl --context "$KUBE_CONTEXT" rollout status "deployment/$API_DEPLOYMENT" --namespace "$NAMESPACE"
```

After readiness, [restore the captured original strategy](./kubernetes/README.md#apply-the-target-and-restore-after-readiness)
against the same namespace, Helm owner and Deployment UID, then verify it. A failed migrated
upgrade uses the matching pre-upgrade recovery set before strategy restoration. Preserve
the saved identity and desired configuration while recovery or restoration remains pending.

A settings-only change should use the installed chart version and `--reuse-values`, with
only the intended overrides. Keep it separate from a software upgrade. Neither Helm
history nor `helm rollback` restores a database, an overwritten Secret or external storage.

### Local Kustomize, Argo CD and Flux

Follow the [desired-configuration API upgrade procedure](./kubernetes/kustomize/README.md#api-upgrades)
through your installation's management path. Apply or reconcile Recreate at the unchanged
source version, wait for its observed revision and live strategy, then change target pins
with Recreate retained. Restore after readiness or completed matching-backup recovery.
Keep the selected apply mode, controller identity and Deployment UID through all stages.

### Retrieve the database inventory checks

The verified target chart package includes two read-only checks in its README.
Retrieve the package using the reviewed chart version and OCI manifest digest.

```bash
(
  set -eu
  umask 077
  mkdir -p recovery-record
  chart_dir=$(mktemp -d recovery-record/chart.XXXXXXXX)
  helm pull "oci://ghcr.io/vhco-pro/charts/stackweaver@${CHART_DIGEST}" \
    --destination "$chart_dir"
  packages=("$chart_dir"/*.tgz)
  test "${#packages[@]}" -eq 1
  test -f "${packages[0]}"
  actual_version=$(helm show chart "${packages[0]}" | awk '/^version: / {print $2; exit}')
  test "$actual_version" = "$CHART_VERSION"
  tar -xOzf "${packages[0]}" stackweaver/README.md > "$chart_dir/README.md"
)
```

Use **Verify the stopped source database inventory** when the upgrade procedure holds
the source writers before the target migrates the database. The staged procedure also
uses **Inspect launcher work on the staged target database** after the target API is
ready with intake paused. Use the recorded database and launcher identities in both
checks. Advance only after the required database result and the separate runtime and
controller checks succeed.

## 4. Verify before reopening access

Keep background workers and external integrations paused until the relevant checks pass.
Use a dedicated test workspace/inventory and harmless targets for execution checks.

| Check | Expected result |
|---|---|
| Deployment and bootstrap | Required containers/pods are healthy; initializer/reconcile jobs complete without credential errors. |
| Browser sign-in, refresh and sign-out | The expected account reaches its organization and protected pages. Reauthenticate after the browser-session transition. |
| API token | A `tfe-` token can read a resource it is authorized to read; a denied cross-organization read stays denied. |
| Saved data and object storage | A known workspace, state version and prior job output are readable. |
| Stored credentials and identity | A dedicated test credential remains usable; sign-in and configured SSO still work. |
| Launcher connectivity | **Settings > Agent Pools** shows hosted launchers online under **Hosted capacity**, and your self-hosted launchers online in their pools. A controlled plan or harmless playbook produces output. Do not apply production changes as a smoke test. |

If a check fails, keep maintenance in place, collect redacted logs, and compare the target
configuration to the saved record. Use the linked deployment troubleshooting guidance.
Restore the matched recovery set when the failure requires a data rollback; do not point
old binaries at a migrated database without a release-specific recovery procedure.

Resume schedules, launchers and incoming triggers deliberately, then watch the first normal
runs and jobs. Keep the recovery set until the upgraded installation has passed your
retention and acceptance policy.

## 5. Release-specific instructions

### TLS to external PostgreSQL and Redis

From the chart version that adds TLS to external PostgreSQL and Redis, an external PostgreSQL
defaults to `verify-full`, an external Redis defaults to TLS and needs `secrets.redis.secretName`, the
chart refuses TLS settings in `api.env` and `orchestrator.env`, and bundled Zitadel is pinned to a
release. Follow [Upgrading to TLS by default](./kubernetes/README.md#upgrading-to-tls-by-default)
before you upgrade a Helm release.

With Docker Compose, take the example's `docker-compose.yml` and `zitadel-database-config.sh`
together: the script no longer writes the database password into Zitadel's connection string, and
the `zitadel` service now reads it from `PGPASSWORD`. The example pins Zitadel to a release
instead of `latest`; if your running Zitadel is newer, keep its version in `docker-compose.yml`,
because Zitadel does not support moving to an older release.

### Audit trail

The release that adds the [audit trail](../../user-guides/administration/audit-trail.md)
moves earlier audit history aside and starts a protected audit chain on the API's first
start. Follow these steps when you upgrade into it.

1. Check the database. The API refuses to start on a server older than PostgreSQL 17 or a
   database whose encoding is not `UTF8`. Read the encoding with:

   ```sql
   SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database();
   ```

2. To keep the audit tables in a schema other than `public`, create the schema and set
   [`DATABASE_SCHEMA`](./environment-variables.md#database) to it on the API and the
   orchestrator before the upgrade.
3. On Kubernetes, set `api.migrationJob.enabled=false` for this upgrade and keep the
   [Recreate strategy](./kubernetes/README.md#api-strategy-transition). The migration Job
   refuses the first start's rename and fails the upgrade. The first start runs within the
   API's [startup budget](./kubernetes/README.md#probe-settings), so keep a `helm --wait`
   `--timeout` that covers it, as [Waiting deployments](./kubernetes/README.md#waiting-deployments)
   describes.
4. Upgrade. On its first start the API renames the existing `audit_logs` table to
   `audit_logs_legacy`, makes it read-only and creates the new audit tables. It logs
   `audit protection is trigger-only` at this and every later start.
5. On Kubernetes, enable the migration Job again for later upgrades.

If the first start finds an audit table it cannot use, it logs an `audit integrity step` error,
changes nothing and stops. Correct the cause and start again:

| The log names | Cause | What to do |
|---|---|---|
| `has a type that cannot be read as its audit type` | A column of the existing `audit_logs` was changed to an incompatible type. | Change the column back to its original type. |
| `inherits from or is a partition of` | The existing `audit_logs` takes part in table inheritance or partitioning. | Detach it so it stands alone. |
| `carries the audit trail's chain columns` or `exists but the audit marker does not` | Only some audit tables were restored from a backup of a release with the audit trail. | Restore the whole database from that backup. |
| `exists outside the audit schema` | The audit tables are in another schema than `DATABASE_SCHEMA` names. | Set `DATABASE_SCHEMA` to the schema that holds them. |

Earlier audit history stays in `audit_logs_legacy`, outside the chain, so verification does
not cover it. The API marks those events `pre-chain`. Each person still sees their own
earlier events; organization and workspace activity lists show them only to people who can
see the whole organization, and usage counts include them.
[Verify the audit trail](../../user-guides/administration/audit-trail.md#history-from-before-the-audit-trail)
describes the rules.

### Correct timestamps written outside UTC

Stackweaver stores and returns timestamps in UTC whatever time zone its services run in. On
its first start, the upgraded API changes six database columns to `timestamp with time
zone`. Each value in them is read as UTC. Values written by a process running in UTC keep
their instant; the published images run in UTC.

Follow this procedure only if the API or the orchestrator ever ran with `TZ` set to another
zone, or on a host whose time zone is not UTC. Values that process wrote are off by its UTC
offset:

| Column | What it holds | Effect of a wrong value |
|---|---|---|
| `api_keys.expires_at` | When an API token expires | The token stops working early or late. |
| `api_keys.last_used_at` | When an API token was last used | Display only. |
| `vcs_connections.token_expires_at` | When the stored VCS access token expires | The token is refreshed early or late. |
| `runners.last_heartbeat_at` | A launcher's latest heartbeat | Overwritten within a minute while the launcher runs. |
| `runner_job_executions.started_at` | When a launcher started an execution | History only. |
| `runner_job_executions.finished_at` | When a launcher finished an execution | History only. |

1. Find the offset the process ran at. Run `date +%z` on that host, or read the `TZ` you set:
   `+0200` is `2 hours`, `-0500` is `-5 hours`.
2. Find the window: when that process started running in that zone, and when you upgraded.
   If the window crosses a daylight-saving change, split it into two windows, each with its
   own offset.
3. After the upgraded API has started once, connect to the database with `psql` and start a
   transaction with `BEGIN;`.
4. For each column and window, replace the placeholders and count the rows first, then run the
   update with the same values. Each update must report the same number of rows as its count.
   Use the statements for the column:

   - **The four columns stamped when they are written** (`api_keys.last_used_at`,
     `runners.last_heartbeat_at`, `runner_job_executions.started_at` and `finished_at`). A
     value the process wrote inside the window now sits shifted by the offset:

     ```sql
     SELECT count(*) FROM <table>
     WHERE <column> BETWEEN '<window start>'::timestamptz + interval '<offset>'
                        AND '<window end>'::timestamptz + interval '<offset>';

     UPDATE <table> SET <column> = <column> - interval '<offset>'
     WHERE <column> BETWEEN '<window start>'::timestamptz + interval '<offset>'
                        AND '<window end>'::timestamptz + interval '<offset>';
     ```

   - **`vcs_connections.token_expires_at`.** The connection is rewritten whenever its token
     refreshes, so its row says nothing about when the expiry was written. Stackweaver stores an
     expiry only for Azure DevOps connections, from Microsoft's sign-in tokens, which last at
     most 90 minutes. Extend the window end by those 90 minutes:

     ```sql
     SELECT count(*) FROM vcs_connections
     WHERE token_expires_at BETWEEN '<window start>'::timestamptz + interval '<offset>'
                                AND '<window end>'::timestamptz + interval '90 minutes' + interval '<offset>';

     UPDATE vcs_connections SET token_expires_at = token_expires_at - interval '<offset>'
     WHERE token_expires_at BETWEEN '<window start>'::timestamptz + interval '<offset>'
                                AND '<window end>'::timestamptz + interval '90 minutes' + interval '<offset>';
     ```

     Run it soon after the upgrade. A token the upgraded API stored in its first 90 minutes can
     match as well and is shifted too. For an offset east of UTC that only makes Stackweaver
     refresh the token early.

5. When every column and window is done, `COMMIT;`. If a count looks wrong, `ROLLBACK;`
   instead.

For example, an API that ran at `+0200` from 1 April to 1 October 2026 needs, for
`api_keys.last_used_at`:

```sql
UPDATE api_keys SET last_used_at = last_used_at - interval '2 hours'
WHERE last_used_at BETWEEN '2026-04-01T00:00:00Z'::timestamptz + interval '2 hours'
                       AND '2026-10-01T00:00:00Z'::timestamptz + interval '2 hours';
```

`api_keys.expires_at` has no repair statement. Launcher tokens renew their expiry on every
heartbeat, so a running launcher's token corrects itself after the upgrade. A job token lasts only
as long as its job, and registration and rotation tokens were always stored in UTC. A user, team or
organization token created with an explicit expiry may expire off by the UTC offset that expiry was
given in. Check the expiry date shown for each such token, and reissue any whose expiry matters.

> [!WARNING]
> Run each update once. A second run shifts the same rows again. A value written by a UTC
> process can match the statements too, and it is shifted as well. For an offset east of UTC, a
> wrongly shifted VCS token expiry only brings its next refresh forward.

---
title: "Kubernetes with Helm"
icon: kubernetes
description: "Kubernetes Helm chart deployment guide with secrets, ingress, SSO, and external dependencies"
covers:
  - "deploy/helm/**"
  - "scripts/zitadel-init/**"
  - "backend/internal/launcher/**"
  - "core/runnerdriver/kubernetes/**"
  - "core/models/**"
---

# Install Stackweaver with Helm

Deploy Stackweaver and its bundled PostgreSQL, Redis, Garage and Zitadel services in one Helm
release. You can replace those dependencies with existing services. This is a deployment
procedure; use [Kustomize and GitOps](./kustomize/README.md) for declarative reconciliation.

## Before you start

- Kubernetes 1.27+ APIs (job pods use scheduling gates) and Helm 3.12+ as documented by the chart. Use a maintained cluster
  version supported by your operator, with Helm available on the machine that runs the deployment.
- An ingress controller, app and auth DNS names, and TLS certificates for both hosts.
- Persistent storage suitable for PostgreSQL and Garage.
- PostgreSQL 17 or later. The bundled PostgreSQL runs version 17; an external server must be
  version 17 or later, or the API refuses to start.
- Access to all image packages; create the [GHCR pull Secret](./kubernetes-pull-secret-ghcr.md)
  in the release namespace before installation when private images need it.
- Permission to create the workloads and bootstrap Job/RBAC in that namespace.

Select a published chart version from the
[chart registry](https://github.com/vhco-pro/stackweaver-helm/pkgs/container/charts%2Fstackweaver)
and set `CHART_VERSION` to that exact version. Do not infer a production version from an
example or a source checkout's placeholder chart metadata. Review image tags/digests as well;
a pinned chart with mutable image tags does not make every image immutable.

## 1. Set hostnames and routing

Save as `my-values.yaml`. Replace both hosts, TLS Secret names and the ingress class for your
cluster. The TLS Secrets must exist or be supplied by your certificate controller.

```yaml
global:
  imagePullSecrets:
    - name: ghcr-pull-secret
ingress:
  enabled: true
  provider: nginx-inc
  className: nginx
  hosts:
    app: stackweaver.example.com
    auth: auth.stackweaver.example.com
  tls:
    enabled: true
    secretName: stackweaver-tls
    authSecretName: stackweaver-auth-tls
```

Omit the pull-secret entry only if your configured images do not need authentication.
The chart routes API, discovery and auth-proxy requests on the app host to the API; SPA and
login pages go to the frontend. The auth host reaches Zitadel. Browser API calls remain on
the app origin.

To keep both hosts internal while Azure DevOps, a GitHub App or a cloud token service still
reaches Stackweaver, add a public host that serves only those paths with `ingress.public`; see
[Public host for webhooks and discovery](../public-endpoints.md).

```mermaid
flowchart LR
    C["Browser / OpenTofu CLI"] --> I["App ingress"]
    I --> F["Frontend and login pages"]
    I --> A["API and auth proxy"]
    C --> Z["Auth ingress / Zitadel"]
    A --> P[("PostgreSQL")]
    A --> R[("Redis")]
    A --> G[("Garage / S3")]
    L["Launchers"] --> A
    L --> J["Job pods"]
    J --> A
```

### Choose storage before installing

PostgreSQL and Garage each request a ReadWriteOnce claim. Launchers and job pods use no
persistent claim. To choose the storage class, merge the following into `my-values.yaml`,
replacing the class names:

```yaml
postgresql:
  storage:
    storageClass: block-storage-class
garage:
  storage:
    storageClass: block-storage-class
```

Use `kubectl get storageclass` to inspect available classes. You can instead provide existing
claims. Garage needs two different ones: object data, and the metadata that indexes it. The
chart refuses to render with only one of them.

```yaml
postgresql:
  storage:
    existingClaim: stackweaver-postgresql
garage:
  storage:
    existingClaim: stackweaver-garage-data
    existingMetaClaim: stackweaver-garage-meta
```

The Garage pod runs as user and group 1000 and must be able to write to both claims. Keep the
metadata claim on block storage, because Garage holds it in a SQLite database. Back up both
claims together.

## 2. Install and check bootstrap

```bash
helm install stackweaver oci://ghcr.io/vhco-pro/charts/stackweaver \
  --version "$CHART_VERSION" \
  --namespace stackweaver --create-namespace \
  --values my-values.yaml
kubectl get pods,pvc --namespace stackweaver
kubectl logs --namespace stackweaver job/stackweaver-secrets-init
kubectl logs --namespace stackweaver deployment/stackweaver-zitadel -c zitadel-init
```

To have Helm wait until the release is ready, add `--wait` with a `--timeout` that covers the
whole rollout, as [Waiting deployments](#waiting-deployments) describes. Helm's default of
5 minutes is shorter than the API's startup budget.

The default secret bootstrap creates missing passwords, encryption/signing keys and the hosted launcher registration secret. The
bundled Zitadel initializer then creates the identity applications and service users, patches
the identity Secret and restarts consumers. Existing initialized credentials are preserved.
The frontend receives runtime configuration; a domain change does not require building a new image.

The initial bundled administrator name is configured by `zitadel.init.adminUsername` before
the first installation. For the default release/Secret names, read the generated login in
a trusted local terminal:

```bash
kubectl get secret stackweaver-zitadel --namespace stackweaver \
  --output=jsonpath='{.data.admin-username}' | base64 --decode
kubectl get secret stackweaver-zitadel --namespace stackweaver \
  --output=jsonpath='{.data.admin-password}' | base64 --decode
```

Use your actual Secret name/key mapping if you supplied a BYO Secret or changed chart keys.
These commands print credentials; do not send their output to shared logs. Change the initial
password after signing in.

Verify both HTTPS hostnames, successful sign-in and return to the app. With no SMTP, use SSO
or an administrator-created verified account. Configure [email and sign-up](../email.md)
before relying on verification or password-reset mail.

## Public pages and indexing

The frontend serves public product pages and documentation at your app hostname. Search
indexing is disabled by default. Set `frontend.publicSite.url` and explicitly enable
`frontend.publicSite.indexing` when publishing those pages; see
[Public pages and search indexing](../public-site.md#helm) for values, supported URL paths
and response checks. These settings do not change DNS, TLS or sign-in registrations.

## Ingress Controller Provider

| `ingress.provider` | Use |
|---|---|
| `nginx-inc` | NGINX Inc controller presets; default class `nginx`. |
| `traefik` | Minimal Traefik annotations; set `className: traefik`. Advanced settings may require middleware resources. |
| `community-nginx` | Existing community ingress-nginx deployments during migration. |
| `none` | Supply controller annotations or external routing yourself. |

The community ingress-nginx controller is retired; plan migration to a maintained controller.
See the [Kubernetes retirement notice](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/).
Do not confuse it with NGINX Inc's separate controller.

Shared annotations merge first, followed by app/auth-specific annotations:

```yaml
ingress:
  provider: traefik
  className: traefik
  annotations: {}
  appAnnotations: {}
  authAnnotations: {}
```

For controllers using different resource kinds, set `ingress.enabled: false` and manage those
routes yourself. Keep SPA `/auth/callback` and `/auth/login` routed to the frontend while
other `/auth` traffic goes to the API.

### Trusted Proxies and Client-IP Attribution

Set `api.trustedProxies` to the ingress controller's actual trusted network. The chart defaults
to RFC1918 private ranges; an empty string trusts no proxies. Without an appropriate setting,
requests can share the ingress pod's IP and the same login rate-limit bucket.

```yaml
api:
  trustedProxies: "10.244.0.0/16"
```

Replace that example with your controller's network. If users legitimately share an office
NAT, review auth rate limits instead of widening proxy trust; see the
[environment reference](../environment-variables.md#server).

## Secrets

The bootstrap Job creates whole Secrets only when absent. It does not rotate or overwrite an
existing Secret. Generated Secrets are not owned by the Helm release, so an uninstall retains
them. Hooks run before install/upgrade in Helm and before sync in Argo CD. With `--no-hooks`,
pre-provision required Secrets yourself.

> [!WARNING]
> Deleting a live Secret is not a rotation procedure. A replacement password can stop access
> to existing databases, and losing the encryption or Zitadel master key can make data
> unreadable. Back up keys and data together before an upgrade or recovery action.

### Bring Your Own Secrets

Create the following Secrets in the target namespace before installation, then reference
every name in your values. Commands contain secret material; run in a protected session or
use your secret-management tooling. Protect the generated PEM file as a private key.

```bash
NAMESPACE=stackweaver
kubectl create namespace $NAMESPACE

# PostgreSQL password
kubectl create secret generic my-db-secret \
  --namespace $NAMESPACE \
  --from-literal=password="$(openssl rand -base64 24)"

# Storage credentials (Garage format: access-key = GK + 24 hex, secret-key = 64 hex)
kubectl create secret generic my-storage-secret \
  --namespace $NAMESPACE \
  --from-literal=access-key="GK$(openssl rand -hex 12)" \
  --from-literal=secret-key="$(openssl rand -hex 32)"

# Encryption key (32-byte hex string)
kubectl create secret generic my-encryption-secret \
  --namespace $NAMESPACE \
  --from-literal=encryption-key="$(openssl rand -hex 32)"

# Hosted launcher registration secret (tfe- followed by 64 hex characters)
kubectl create secret generic my-hosted-secret \
  --namespace $NAMESPACE \
  --from-literal=hosted-secret="tfe-$(openssl rand -hex 32)"

# OIDC workload-identity signing key
openssl genrsa 2048 > oidc-signing-key.pem
kubectl create secret generic my-oidc-secret \
  --namespace $NAMESPACE \
  --from-file=signing-key=oidc-signing-key.pem

# Zitadel credentials
kubectl create secret generic my-zitadel-secret \
  --namespace $NAMESPACE \
  --from-literal=masterkey="$(openssl rand -hex 16)" \
  --from-literal=admin-password="$(openssl rand -base64 16)" \
  --from-literal=client-id="" \
  --from-literal=client-secret="" \
  --from-literal=login-service-user-token="" \
  --from-literal=bff-client-id="" \
  --from-literal=bff-client-secret="" \
  --from-literal=webhook-idp-sync-key="" \
  --from-literal=webhook-complement-token-key="" \
  --from-literal=admin-pat=""
```

Reference them in your values file.

```yaml
secrets:
  postgresql:
    secretName: my-db-secret
  storage:
    secretName: my-storage-secret
  encryption:
    secretName: my-encryption-secret
  hosted:
    secretName: my-hosted-secret
  zitadel:
    secretName: my-zitadel-secret
  oidc:
    secretName: my-oidc-secret
```



The chart's rendered manifests do not contain generated credential values, but values you
supply directly to env overrides can still appear there. Treat rendered output accordingly.
When all six credential Secret names are supplied **and bundled Garage is disabled**, the
bootstrap Job and its RBAC are omitted. Bundled Garage still needs its own bootstrap Secret.
Mirror `secretsInit.image.repository` when operating an internal registry.

### BYO Zitadel Secret with External Zitadel

With `zitadel.bundled: false`, the bundled initializer does not create applications or fill
in identity keys. Configure the external instance first, including its applications, service
user and registered redirects; provide the populated values below and its issuer/internal
address. Deployment wiring alone does not configure an external identity provider.

```bash
kubectl create secret generic my-zitadel-secret \
  --namespace stackweaver \
  --from-literal=client-id="<your API app client ID>" \
  --from-literal=client-secret="<your API app client secret>" \
  --from-literal=bff-client-id="<your confidential BFF app client ID>" \
  --from-literal=bff-client-secret="<your confidential BFF app client secret>" \
  --from-literal=login-service-user-token="<your service user PAT>" \
  --from-literal=masterkey="" \
  --from-literal=admin-password="" \
  --from-literal=webhook-idp-sync-key="" \
  --from-literal=webhook-complement-token-key=""
```

> [!WARNING]
> If you set `zitadel.bundled: false` without providing `secrets.zitadel.secretName`, the bootstrap Job generates a Zitadel secret with empty derived keys and there is no sidecar to populate them.
> The API will fail to start, and browser sign-in will be unavailable.


### Required Keys Reference

| Credential | Required keys by default | Values prefix |
|---|---|---|
| PostgreSQL | `password` | `secrets.postgresql` |
| S3 credentials | `access-key`, `secret-key` | `secrets.storage` |
| Platform encryption | `encryption-key` | `secrets.encryption` |
| Hosted launcher registration | `hosted-secret` | `secrets.hosted` |
| Workload identity | `signing-key` (RSA private PEM) | `secrets.oidc` |
| Bundled Zitadel | `masterkey`, `admin-password`; initializer fills derived keys | `secrets.zitadel` |
| External Zitadel | `client-id`, `client-secret`, `bff-client-id`, `bff-client-secret`, `login-service-user-token`; configure webhook keys when used | `secrets.zitadel` |

Override `secrets.<component>.keys.*` if your existing Secret uses different names. Missing
required keys can prevent pods from starting; inspect pod events rather than assuming an
empty value was accepted.

<a id="runner-security-and-isolation"></a>

## Launchers and job isolation

The launcher Deployment, `<release>-launcher`, runs the `stackweaver-launcher` image. A launcher
registers with the API as the installation's hosted launcher, using the hosted registration
Secret, and places every OpenTofu run, Ansible job and sync it claims in a pod of its own in the
job namespace. Each pod runs that engine's job image: `launcher.jobImages.opentofu` for runs and
`launcher.jobImages.ansible` for jobs and syncs. A launcher holds no database,
Redis or storage credential, no encryption key and no signing key, and it never runs user
code. The job pod fetches what its job needs from the API with a token valid for that one
job, held in a Secret the pod owns, and the pod is removed when the job ends. Run output,
status and history live in PostgreSQL and object storage, so nothing you see in the UI
depends on a pod.

Every job pod satisfies the restricted Pod Security Standard: it runs as a non-root user with
a read-only root filesystem and writable `/tmp` and working directories, drops all Linux
capabilities, forbids privilege escalation and runs under the default seccomp profile. It
never uses the host network, PID or IPC namespace, mounts no host path, and carries no
ServiceAccount token unless its identity needs one. To have the cluster enforce the profile,
run jobs in a namespace of their own with `launcher.jobNamespace` and
`launcher.createJobNamespace: true`, which labels the namespace
`pod-security.kubernetes.io/enforce: restricted`. `launcher.runtimeClassName` runs job pods
under a sandboxed runtime such as gVisor or Kata. Ansible `become` executes on the managed
target, not inside the job pod. These controls do not turn untrusted IaC into a sandbox or
remove the permissions granted to its cloud identity.

The chart renders a NetworkPolicy for job pods. They take no inbound traffic and reach DNS,
the API and the internet, but not the cluster's pod and service ranges you list in
`launcher.clusterCIDRs`, the node's cloud metadata endpoints or Azure's platform address
`168.63.129.16`, so a job cannot borrow the node's identity. `launcher.clusterCIDRs` takes IPv4
and IPv6 ranges. Jobs resolve names through the cluster's DNS service. A NetworkPolicy needs a network plugin that enforces it. To let jobs use
the node's identity, set `launcher.network: host-identity`, which leaves the metadata
endpoints open and keeps `168.63.129.16` closed. Jobs otherwise authenticate to clouds with the per-run identity token the
platform mints, or with an identity binding a pool offers (see
[Set up launchers](../../../user-guides/launchers/identity-bindings-and-pull-secrets.md#identity-bindings)).

The launchers serve every organization's hosted capacity: runs and jobs in remote execution
mode, every sync that captures a snapshot from a VCS provider, and every VCS inventory file sync
whose identity binding does not place it on an agent pool. `launcher.replicas` and
`launcher.maxConcurrentJobs` (8 by default, shared by both engines) size it. Each launcher runs
under its own ServiceAccount, bound to a Role in the job namespace. The Role lets the launcher read, create, patch and delete job pods and their
Secrets and ServiceAccounts, and read pod logs and ConfigMaps. It grants no exec and no
NetworkPolicy changes, because the chart manages the job namespace's NetworkPolicies itself.
The launcher holds nothing cluster-scoped. It serves `/healthz`, `/livez` and `/readyz` on
`launcher.healthPort`, which the chart probes. `launcher.hostedGroup` names the placement
group the launchers serve, and `launcher.hostedStrict: true` makes them refuse the in-process
driver and the `host-identity` network. With `launcher.driver: inprocess` each job runs inside a
launcher pod instead, so the chart renders one launcher Deployment per engine from that engine's
job image, `<release>-launcher-opentofu` and `<release>-launcher-ansible`.
`launcher.inprocess.opentofu` and `launcher.inprocess.ansible` set their `replicas`, `resources`,
`nodeSelector`, `tolerations` and `affinity`, and anything they leave unset comes from the shared
`launcher` values. In-process launchers do not call the Kubernetes API, so their pods mount no
ServiceAccount token and the chart renders no launcher Role or RoleBinding. `launcher.driver`
accepts `kubernetes` and `inprocess`; any other value fails the install. Job pods read the organizations' cache entries
through the API, because a pod under the restricted profile cannot mount a node directory.

A job pod receives the run's own variables, the mirror, proxy and CA settings the API hands
it, and a fixed allowlist of the launcher's environment (path, locale, proxy and CA settings
and a few OpenTofu and Ansible settings), listed in
[Launcher variables that reach runs](../environment-variables.md#launcher-variables-that-reach-runs).
A variable you set in `launcher.env` and name in `launcher.runEnvPassthrough` is passed into
the job pod,
where the job's processes receive it when it is also on that allowlist; give runs any other
setting through workspace or variable-set variables. Settings for runs and jobs across the
installation, such as the default run timeout, the run image registry allowlist and the job
mirrors, are read by the API: set them in `api.env`, as listed under
[Runs, jobs and launchers](../environment-variables.md#runs-jobs-and-launchers).

For an air-gapped cluster, point the job mirrors at your own (see
[Job mirrors, proxy and CA](../environment-variables.md#job-mirrors-proxy-and-ca)). The job
NetworkPolicy blocks the ranges in `launcher.clusterCIDRs`, so a mirror or registry inside the
cluster must be opened to job pods: list it in `launcher.extraJobEgress`, whose entries are
NetworkPolicy egress rules (`to` and `ports`) appended to the job policy as given, or add a
NetworkPolicy of your own in the job namespace that selects pods labelled
`stackweaver.io/role: job`. NetworkPolicies add up, so either opens that destination without
widening anything else.

`launcher.keepFailedJobsFor` keeps a failed job's pod for inspection for that long, for
example `30m`; the job has already removed every credential it wrote before the pod is kept.
`launcher.podTemplate` adds labels, annotations, a node selector, tolerations and a priority
class to every job pod. To run work inside your own network as well, add agent pools and
start launchers in them; see [Set up launchers](../../../user-guides/launchers/README.md).

### Job pod resources

Every job pod gets CPU, memory and ephemeral-storage requests and limits from six launcher
variables. Set them in `launcher.env`:

```yaml
launcher:
  env:
    RUNNER_JOB_CPU_REQUEST: 250m
    RUNNER_JOB_CPU_LIMIT: "2"
    RUNNER_JOB_MEMORY_REQUEST: 512Mi
    RUNNER_JOB_MEMORY_LIMIT: 2Gi
    RUNNER_JOB_EPHEMERAL_STORAGE_REQUEST: 1Gi
    RUNNER_JOB_EPHEMERAL_STORAGE_LIMIT: 8Gi
```

Without them a job pod has only its agent pool's limits, if any, and a cluster policy that
requires limits rejects it. [Environment variables](../environment-variables.md) lists the rules
each value must follow.

- The ephemeral-storage limit is also the `sizeLimit` of each scratch volume (`/tmp`, the job's
  working directory and, for a custom run image, the copied executor). The init container that
  copies the executor into a custom run image gets the job container's requests and limits.
- An agent pool's `cpu-limit` and `memory-limit` replace these limits for that pool's jobs, and
  a request above its effective limit drops to it. A memory limit written with an uppercase `K`,
  such as `7000K`, reaches the pod as `7000k`.
- Leaving a request out while setting its limit makes Kubernetes request the limit, so a 2-CPU
  limit without `RUNNER_JOB_CPU_REQUEST` requests 2 CPUs per job.
- Size nodes for the slots in use: eight running jobs request 2 CPUs, 4 GiB of memory and 8 GiB of
  storage with the values above. A job whose pod no node has room for waits until its timeout.
- Storage limits are enforced by the kubelet, which measures use periodically and evicts a pod
  over its limit. Check that your nodes' filesystem layout supports local ephemeral-storage
  accounting.
- With `launcher.hostedStrict: true`, set all three limits: a strict launcher refuses to start
  without them.
- The variables apply to the Kubernetes driver only. With `launcher.driver: inprocess`, leave them
  out: an in-process launcher with any of them set refuses to start.

To enforce limits with a cluster policy, such as an AKS policy that denies containers without
CPU and memory limits, enable it only after the launchers place conforming pods:

1. Set the six variables in `launcher.env` and upgrade the chart.
2. Confirm the launcher pods run an image from this release. With the default `latest` tag and
   `IfNotPresent`, a node can keep an older image; `launcher.image.pullPolicy: Always` avoids
   that. A legacy `runner.image.pullPolicy` or `ansibleRunner.image.pullPolicy` takes
   precedence, so check the rendered `imagePullPolicy` with `helm template` and clear those
   values.
3. Let the old launchers drain, then check that a new job pod carries every field the policy
   requires.
4. Check which operations the policy matches. The launcher creates each job pod held by a
   scheduling gate and then applies it again to release the gate, so a policy that also matches
   UPDATE must admit that second apply.
5. Enable the policy.

To roll back:

1. Disable or relax the policy.
2. Without `launcher.hostedStrict`, remove the variables from `launcher.env` (and from the older
   `runner.env` and `ansibleRunner.env`, if you set them there).

With `launcher.hostedStrict: true`, keep `RUNNER_JOB_CPU_LIMIT`, `RUNNER_JOB_MEMORY_LIMIT` and
`RUNNER_JOB_EPHEMERAL_STORAGE_LIMIT` set while a launcher pod can still start an image that requires
them. A node with such an image cached can start one after the rollback, and it refuses to start
without all three.

Keep the platform encryption key consistent across the API and orchestrator; launchers and
job pods never hold it. The chart creates a strong key by default; a BYO key is a
64-character hex representation of 32 bytes. Keep it with recovery backups.

### Hosted capacity identity binding

`launcher.hostedIdentity` gives the hosted capacity one
[identity binding](../../../user-guides/launchers/identity-bindings-and-pull-secrets.md#hosted-capacity-binding),
off by default, which every organization can select for its runs, jobs and syncs on the hosted
capacity.

> [!WARNING]
> Enabling `launcher.hostedIdentity` lets every organization on the installation run jobs with the
> cloud access of the identity behind it, such as an Azure managed identity. Enable it only on an
> installation whose organizations may share that access. To keep organizations apart, give each
> one a binding on its own agent pool instead.

```yaml
launcher:
  hostedIdentity:
    enabled: true
    name: hosted-workload-identity
    mechanism: azure-workload-identity
    serviceAccount:
      create: true
      name: stackweaver-hosted-identity
      annotations:
        azure.workload.identity/client-id: "<managed identity client ID>"
```

| Value | Default | Meaning |
| --- | --- | --- |
| `launcher.hostedIdentity.enabled` | `false` | Offer the hosted binding. |
| `launcher.hostedIdentity.name` | `hosted-workload-identity` | The name organizations see. The chart refuses an empty name. The binding's ID comes from it, so renaming it refuses every new run, job and sync that still selects the old name until the selection is changed; configuring the old name again makes those selections valid again. |
| `launcher.hostedIdentity.mechanism` | `azure-workload-identity` | `azure-workload-identity`, `aws-irsa`, `aws-pod-identity` or `gcp-workload-identity`. |
| `launcher.hostedIdentity.serviceAccount.create` | `true` | Create the ServiceAccount in the job namespace, with no mounted token. Set `false` when it is declared elsewhere. |
| `launcher.hostedIdentity.serviceAccount.name` | `stackweaver-hosted-identity` | The ServiceAccount hosted job pods run as when they select the binding. |
| `launcher.hostedIdentity.serviceAccount.annotations` | `{}` | Its annotations. `azure-workload-identity` needs `azure.workload.identity/client-id`, and `aws-irsa` needs `eks.amazonaws.com/role-arn`. |

The chart passes the binding to the API as the `STACKWEAVER_HOSTED_IDENTITY_*` variables
(see [Hosted capacity identity binding](../environment-variables.md#hosted-capacity-identity-binding)) and, with
`serviceAccount.create`, creates the ServiceAccount in the job namespace. It refuses to render the
binding with `launcher.hostedStrict` or with a `launcher.driver` other than `kubernetes`. For Azure,
federate the managed identity with the subject
`system:serviceaccount:<launcher.jobNamespace>:<serviceAccount.name>`, where an empty
`launcher.jobNamespace` means the release namespace; the full Azure steps are in
[Set up Azure workload identity](../../../user-guides/launchers/identity-bindings-and-pull-secrets.md#set-up-azure-workload-identity).
A hosted launcher you run outside the chart must place job pods in a namespace that holds the same
ServiceAccount, or the jobs it places for the hosted binding fail.

## API health probes

The kubelet checks the API with three probes. This section explains what each one checks, the
values that tune them and where your own monitoring should look.

| Term | Meaning |
|---|---|
| liveness | Whether the API process answers; `/livez`. A failing liveness probe restarts the container. |
| readiness | Whether the API's own database pool can ping Postgres within 2 seconds; `/readyz`. A failing readiness probe withdraws the pod from its Service without a restart. |
| startup probe | The probe that holds liveness and readiness off while the API starts and migrates. Its budget is `failureThreshold * periodSeconds`. |
| `healthcheck` command | `/stackweaver-api healthcheck`, the image's own check of `/readyz`, used by [Docker Compose](../docker-compose/README.md#check-api-health). The chart does not use it. |

### Probe endpoints

The API serves three probe paths at its root, outside `/api/v2`:

| Path | Answer | Used by |
|---|---|---|
| `/livez` | `200` with `{"status":"ok"}` whenever the process can serve a request. | The startup and liveness probes. |
| `/readyz` | `200` with `{"status":"ok"}` when the API's pool pinged Postgres within 2 seconds; otherwise `503` with `{"status":"unavailable","failing":["postgres"]}`. | The readiness probe and your monitors. |
| `/health` | `200` with `{"status":"ok"}`. It does not check the database. | The app ingress and the browser's connection banner. |

`/livez` and `/readyz` answer `GET` and `HEAD` with `Content-Type: application/json` and
`Cache-Control: no-store`; a `HEAD` answer carries no body. No error text reaches an answer.
All three paths skip the per-address rate limiter, so a kubelet or monitor never receives
`429`, and none of them is written to the API's request log.

If you override `api.image.repository` or `api.image.tag` with an image of your own, that image
must serve `/livez` and `/readyz`. Otherwise the startup probe never passes and the kubelet
restarts the container when the budget runs out.

### Probe settings

| Value | Path | Default | Effect |
|---|---|---|---|
| `api.startupProbe` | `/livez` | `periodSeconds: 10`, `timeoutSeconds: 5`, `failureThreshold: 90` | A 15 minute startup budget. Liveness and readiness start after the first success. |
| `api.livenessProbe` | `/livez` | `periodSeconds: 20`, `timeoutSeconds: 5`, `failureThreshold: 3` | Restarts the container after three failed checks. |
| `api.readinessProbe` | `/readyz` | `periodSeconds: 10`, `timeoutSeconds: 5`, `failureThreshold: 3` | Withdraws the pod from the API Service after three failed checks. |
| `api.progressDeadlineSeconds` | | Empty: the startup budget plus 300, so `1200` | The Deployment's progress deadline. |

The startup budget covers the whole start: from the container start, through the database
migrations and the audit trail's integrity step, to the first `/livez` answer. The integrity step
has no chart value of its own; it stops the start if it has not finished within 120 seconds. The kubelet can count the first failure early, so the
effective window can be up to one period (10 seconds) shorter than the configured budget. An
API still starting when the budget runs out is restarted. For a very large installation whose
migrations can take longer, widen the budget, for example to 30 minutes:

```yaml
api:
  startupProbe:
    failureThreshold: 180
```

The progress deadline follows the budget, so a start that stays within its budget is not
reported as failed progress (`ProgressDeadlineExceeded`). With the override above it is
`2100`. An explicit `api.progressDeadlineSeconds` replaces the derived value.

### What readiness checks

Concurrent `/readyz` requests share one ping through the API's existing database pool, and a
finished ping answers later requests for 1 second, so readiness holds at most one connection at a
time however often it is probed. It opens no pool or session of its own. Each ping has 2 seconds,
counted from when it starts, and any error, including that timeout, answers `503`. With the
default settings an answer arrives within about 2.5 seconds. Postgres alone decides readiness; Redis and object storage do not.

Know these limits when you read a readiness result:

- A hung pooled connection holds a probe for up to the 2 second timeout. The pool then
  discards that connection.
- Some failures stretch the answer to about 7 seconds: with TLS to Postgres, a new
  connection that fails after its handshake; and, against a stalled server, closing an idle
  connection that has passed its lifetime (`DATABASE_CONN_MAX_LIFETIME`, 5 minutes by
  default). The probe's 5 second timeout counts either case as a failure.
- A full pool fails readiness. When all of the pool's connections (`DATABASE_MAX_OPEN_CONNS`,
  25 by default) are busy, the ping waits for one and answers `503` at the timeout, so an API
  saturated that long turns unready.
- The API needs at least 2 connections. With `DATABASE_MAX_OPEN_CONNS` set to 1 it refuses to
  start and names the variable; 0 or less means no limit. A pool of 2 or more serves concurrent
  launches without deadlocking, though a small pool turns unready sooner under load. On an earlier
  release, keep 25 or more.
- A ping costs one round trip, or two when the driver checks the reused connection's session
  (more than a second after it last reset that session), plus a new connection when the reused
  one is bad. Database load is at most about one ping a second, whatever the probe rate.
- The server-wide connection limit (Postgres `max_connections`) fails readiness only when the
  pool needs a new connection. While Postgres refuses new connections, readiness passes or
  fails depending on which idle connection the ping reaches and whether its session check
  discards a stale one first.
- Recovery after a network stall waits until the pool has discarded its stale connections,
  each costing at most one probe's timeout, and until any connection attempt that got stuck
  during the fault has ended. With neither `connect_timeout` nor `PGCONNECT_TIMEOUT` set, an
  attempt stuck on an open connection can stay blocked indefinitely.
- With several configured database hosts, readiness reports whether the pool reaches one of
  them.

The API's write timeout (`api.server.writeTimeout`, the `SERVER_WRITE_TIMEOUT` variable, `30s`
by default) must leave room for the answer. Keep it at 3 seconds or more, or about 8 seconds
with TLS to Postgres. Below that, the server can cut off the answer, and the probe reports its
own timeout as a failure.

### Readiness timing

With the default values, when Postgres becomes unreachable:

1. The next readiness probe, within 10 seconds, fails with a `503` or by its timeout.
2. The third failure follows 20 seconds later, so the pod turns unready within about 36 seconds
   of the loss. A result answers for 1 second after its ping finishes, so a probe just after the
   loss can still see the last passing result.
3. The EndpointSlice controller withdraws the pod from the API Service. Liveness keeps
   answering `200`, so nothing restarts.
4. Once Postgres accepts connections again and the pool holds no stale connection or stuck
   connection attempt, the next probe passes and the pod is Ready within about 13 seconds,
   counting a failing result that still answers for its last second.
   After a network stall, the recovery limit above applies first.

### Monitor readiness

Point monitors at `/readyz` on the API Service, `http://<release>-api.<namespace>:8022/readyz`,
or on a pod. The app ingress has no route for `/readyz`: on the app host that path reaches the
frontend, whose answer says nothing about the API. Only callers that reach the API Service or
a pod can add readiness load: the kubelet probes once every 10 seconds per pod, and each
monitor adds its own rate.

### The connection banner during an outage

The browser's connection banner checks `/health` on the app host. The ingress routes that path
to the API Service, so what the banner shows while no API pod is ready depends on the
controller:

| `ingress.provider` | App host `/health` while no API pod is ready | Banner |
|---|---|---|
| `nginx-inc` (default) | The controller's error, `502` for an empty upstream. | Shows the outage until a pod is ready again. |
| `traefik` | With Traefik's default `allowEmptyServices: false` the route is skipped, and the frontend answers `/health` with `200`. | Stays connected. |

### Waiting deployments

The startup budget and a waiting Helm command's timeout are separate. `helm install --wait` and
`helm upgrade --wait` give up after their own `--timeout`, 5 minutes by default, whatever the
probes allow. Pass a `--timeout` that covers the whole rollout: image pulls, init containers,
the startup budget and readiness after it. With the default 15 minute budget, for example:

```bash
helm upgrade stackweaver oci://ghcr.io/vhco-pro/charts/stackweaver \
  --version "$CHART_VERSION" \
  --namespace stackweaver --values my-values.yaml \
  --wait --timeout 30m
```

Raise the timeout with the budget. A `kubectl rollout status` check needs the same margin.

## Image pull policy

The six Stackweaver image settings `api.image`, `frontend.image`, `orchestrator.image`,
`launcher.image`, `secretsInit.image` and `zitadel.init.image` default to an empty `pullPolicy`.
The chart resolves it per tag:

| Tag | Resolved `pullPolicy` |
|---|---|
| `latest` | `Always`, so every start runs the image currently published under `latest`. |
| Any other tag, including a digest reference | `IfNotPresent`. |

An explicit `pullPolicy` on any of these settings wins. Job pods follow
`launcher.jobImages.pullPolicy` instead, as [Job image pulls](#job-image-pulls) describes.

## Using External Dependencies

To use existing PostgreSQL, Redis and S3 services, save overrides like these alongside the
matching credential Secrets. Replace hosts, database and bucket values. An external PostgreSQL
server must run PostgreSQL 17 or later, and the application database must use the `UTF8`
encoding; the API checks both when it starts and refuses to start otherwise. To keep the audit
tables in a schema other than `public`, create it first and set `DATABASE_SCHEMA` to the same
value in `api.env` and `orchestrator.env`, as
[Environment variables](../environment-variables.md#database) describes.

Bundled Zitadel keeps its data in a `zitadel` database on the same server, with the same user and
password. Its pod's `database-config` init container runs the `postgresql.image` image, so mirror
that image too when your cluster cannot pull from Docker Hub. The init container connects to the
`postgres` database, so the user needs `CONNECT` on it. On a new installation the init container
creates the `zitadel` database, which needs the `CREATEDB` privilege. Without it, create the database
first, owned by that user.

External PostgreSQL and Redis are reached over verified TLS by default. This example trusts only
the PostgreSQL server's CA, from a Secret, and keeps the Redis password in a Secret, which Redis TLS
requires. See [TLS to external PostgreSQL and Redis](#tls-to-external-postgresql-and-redis) for
every option and for servers without TLS.

```bash
kubectl create secret generic postgres-ca --namespace stackweaver \
  --from-file=ca.crt=/path/to/postgres-ca.crt
kubectl create secret generic redis-auth --namespace stackweaver \
  --from-literal=password='<the Redis password>'
```

```yaml
# External PostgreSQL
postgresql:
  enabled: false
  external:
    host: my-postgres.example.com
    port: 5432
    username: stackweaver
    database: stackweaver
    sslmode: verify-full
    rootCertSecret: postgres-ca

# External Redis
redis:
  enabled: false
  external:
    host: my-redis.example.com
    port: 6379

secrets:
  redis:
    secretName: redis-auth

# External S3-compatible storage (AWS S3, R2, B2, MinIO, etc.)
garage:
  enabled: false

storage:
  bucket: stackweaver
  region: eu-west-1
  endpoint: s3.eu-west-1.amazonaws.com  # explicit endpoint required by the chart
  useSSL: true
  forcePathStyle: false
```

## TLS to external PostgreSQL and Redis

The API and the orchestrator connect to an external PostgreSQL and Redis over TLS by default, and
the API's migration Job and bundled Zitadel connect to an external PostgreSQL that way; each verifies
the server certificate and its host name. A
bundled PostgreSQL or Redis runs inside the cluster without TLS, and the chart ignores these values
for it.

### Values

| Value | Default | Meaning |
|---|---|---|
| `postgresql.external.sslmode` | `verify-full` | `disable`, `require`, `verify-ca` or `verify-full`. `allow` and `prefer` are refused, because they fall back to plain text |
| `postgresql.external.rootCertSecret` | empty | Secret holding `ca.crt`, the only CA trusted for PostgreSQL. Required with `verify-ca` |
| `postgresql.external.clientCertSecret` | empty | Secret holding `tls.crt` and `tls.key`, the client certificate presented to PostgreSQL |
| `redis.external.tls.enabled` | `true` | Connect to Redis over TLS. Requires `secrets.redis.secretName` |
| `redis.external.tls.serverName` | empty | Name the Redis certificate is checked against. Empty uses `redis.external.host` |
| `redis.external.tls.caSecret` | empty | Secret holding `ca.crt`, the only CA trusted for Redis |
| `redis.external.tls.clientCertSecret` | empty | Secret holding `tls.crt` and `tls.key`, the client certificate presented to Redis |
| `redis.external.username` | empty | Redis ACL user. Requires `secrets.redis.secretName` with that user's password |

Without a CA Secret, a server is verified against each image's system roots, which hold
[`customCA`](#custom-ca-certificates). With one, only that CA is trusted for that server. The chart
mounts the Secrets read-only at `/etc/stackweaver/postgres-ca/`, `/etc/stackweaver/postgres-client/`,
`/etc/stackweaver/redis-ca/` and `/etc/stackweaver/redis-client/`, readable by the container's user.
Create them before you install:

```bash
kubectl create secret generic postgres-client --namespace stackweaver \
  --from-file=tls.crt=client.crt --from-file=tls.key=client.key
kubectl create secret generic redis-ca --namespace stackweaver \
  --from-file=ca.crt=/path/to/redis-ca.crt
```

The client key must not be encrypted.

### PostgreSQL verification

| `sslmode` | `rootCertSecret` | What is checked |
|---|---|---|
| `disable` | must be empty | Nothing: plain text |
| `require` | must be empty | Encrypted, not verified |
| `verify-ca` | required | The certificate chain against that CA |
| `verify-full` | empty | The chain against each image's system roots plus `customCA`, and the host name |
| `verify-full` | set | The chain against that CA, and the host name |

The host name checked is `postgresql.external.host`. A `postgresql.external.clientCertSecret` with
`sslmode: disable` is refused.

With bundled Zitadel and `verify-full` without `rootCertSecret`, Zitadel's `database-config` step
trusts only `customCA`, because its image has no CA roots of its own. A server certificate from a
public CA then needs that CA in `customCA` or in `rootCertSecret`; without either the step stops
with a message naming `customCA`.

A custom image that carries `~/.postgresql/root.crt` makes `require` verify the chain against that
file. The Stackweaver images and `postgres:17` carry none.

A node that still runs an older cached API or orchestrator image applies `sslmode` but ignores the CA
and client certificate Secrets. Under `verify-full` it verifies the server against its system roots,
which hold `customCA`, instead of the selected CA Secret, and it presents no client certificate, so a
server that requires one refuses it. Make sure every node runs the new images before you rely on a CA
Secret or a client certificate.

### Redis

With Redis TLS on, the chart passes the password from `secrets.redis.secretName` as
`REDIS_TLS_PASSWORD` and never as `REDIS_PASSWORD`. With it off, the password is passed as
`REDIS_PASSWORD`. The API waits up to 60 seconds for Redis when it starts (`REDIS_STARTUP_WAIT`),
so a Redis that comes up shortly after the API still serves `terraform login`.

A Redis used with TLS must close its plain-text port or require a password on it. A node that still
runs an older cached API or orchestrator image ignores the TLS settings and, against a plain-text
port that needs no password, connects without TLS.

### Settings the chart refuses

The render stops, naming the value, for:

- an `sslmode` other than the four listed, and a `rootCertSecret` or `clientCertSecret` the
  verification table does not allow;
- `redis.external.tls.serverName`, `caSecret` or `clientCertSecret` with Redis TLS off;
- external Redis TLS, or `redis.external.username`, without `secrets.redis.secretName`;
- `REDIS_PASSWORD` in `api.env` or `orchestrator.env` while external Redis TLS is on;
- any `DATABASE_SSL*`, `REDIS_TLS*` or `PGSSL*` variable, `PGSERVICE` or `PGSERVICEFILE` in
  `api.env` or `orchestrator.env`, because the chart values are their one source.

Every other variable stays settable in `api.env` and `orchestrator.env`, and your value replaces the
chart's. A few change TLS behavior:

| Variable | Effect |
|---|---|
| `DATABASE_HOST`, `REDIS_HOST` | The name the server certificate is checked against, unless `redis.external.tls.serverName` is set |
| `SSL_CERT_DIR` | Replaces Go's certificate directories, which drops `customCA` |
| `REDIS_STARTUP_WAIT` | Must fit the API's startup budget (see below) |
| `REDIS_DB` | Must be the same for the API and the orchestrator |

### Startup budget

The API opens its listener only after its migrations, the OpenTofu catalogue seeding (its version
index fetch takes at most 10 seconds), the Redis startup wait (`REDIS_STARTUP_WAIT`, 60 seconds by
default) and up to 50 seconds for its other Redis connections. The startup probe's effective window,
`api.startupProbe.failureThreshold` times `periodSeconds` less one `periodSeconds`, must cover all of
them. The default 15-minute budget does.

### Certificate changes and recovery

The processes read certificate files when they start. After you replace a certificate Secret,
restart the Deployments that use it:

```bash
kubectl -n stackweaver rollout restart deployment/stackweaver-api \
  deployment/stackweaver-orchestrator deployment/stackweaver-zitadel
```

A wrong or expired certificate makes the orchestrator and Zitadel's `database-config` step restart,
and the API degrade or stop, each with a log naming the certificate failure. Fix the Secret and
restart the Deployments; no Stackweaver or Zitadel sign-in and no reinstall is needed. The
[migration Job](#migrate-the-database-before-an-upgrade) runs as a `helm upgrade` or Argo CD sync
hook, which a restart does not rerun: after fixing the Secret, retry the failed `helm upgrade` or
sync.

### Upgrading to TLS by default

Before you upgrade from a chart version without these values:

1. For an external PostgreSQL without TLS, set `postgresql.external.sslmode: disable`. For an
   external Redis without TLS, set `redis.external.tls.enabled: false`. Change a legacy `sslmode`
   of `allow` or `prefer` to `require` or a verifying mode.
2. To keep external Redis TLS on, create a Secret with the Redis password, set
   `secrets.redis.secretName` to it, remove `REDIS_PASSWORD` from `api.env` and
   `orchestrator.env`, and close the server's plain-text port or require a password on it.
3. Move refused variables out of `api.env` and `orchestrator.env`:
   - Settings the previous images applied: `DATABASE_SSLMODE` becomes
     `postgresql.external.sslmode`. `PGSSLROOTCERT=system` becomes `verify-full` without
     `rootCertSecret`; a CA file with `require` or `verify-ca` becomes `verify-ca` with that file
     in `rootCertSecret`; a CA file with `verify-full` becomes `verify-full` with it.
     `PGSSLCERT` and `PGSSLKEY` become `clientCertSecret`. Move the TLS settings of a
     `PGSERVICE` or `PGSERVICEFILE` entry the same way, and its other settings to the chart's
     PostgreSQL values. A `PGSSLMODE` there never took effect, because the chart's
     `DATABASE_SSLMODE` wins; remove it, and any other `PGSSL*` variable, which has no equivalent.
   - Settings the previous images ignored: `DATABASE_SSLROOTCERT`, `DATABASE_SSLCERT`,
     `DATABASE_SSLKEY` and every `REDIS_TLS*` variable. Remove them, and decide whether to set the
     matching chart value: setting it turns on verification the installation never had.
4. Make sure every node runs the new API and orchestrator images. An older cached image ignores
   the new settings.
5. Upgrade with your complete values file (`-f my-values.yaml`, holding every override you keep,
   including any given earlier with `--set`) or, with Helm 3.14 or later,
   `--reset-then-reuse-values`. Do not use `--reuse-values` for this upgrade: it keeps the previous
   chart's defaults (`sslmode: disable`, no Redis TLS). A value you set explicitly stays as set.
6. The chart pins bundled Zitadel to a release. If your Zitadel ran `latest` and is newer than the
   pinned release, set `zitadel.image.tag` to its version, because Zitadel does not support moving
   to an older release.

Earlier releases cannot speak Redis TLS: rolling back to one against servers that accept only TLS
leaves the API and the orchestrator unable to connect.

## Custom CA Certificates

If your Zitadel instance (or any other upstream service such as an external S3-compatible storage or PostgreSQL endpoint) is signed by an internal or corporate certificate authority, the Go services will refuse TLS connections with an error such as "x509: certificate signed by unknown authority".

To fix this, provide the CA certificate to the chart using one of three approaches.

**Option 1 - inline PEM in your values file** (simplest, cert is public data):

```yaml
customCA:
  cert: |
    -----BEGIN CERTIFICATE-----
    MIIDXTCCAkWgAwIBAgIJAL...
    -----END CERTIFICATE-----
```

The chart creates a ConfigMap from this value automatically.

**Option 2 - existing ConfigMap** (if you manage the cert separately):

```bash
kubectl create configmap my-ca-bundle \
  --namespace stackweaver \
  --from-file=ca.crt=/path/to/corporate-ca.crt
```

```yaml
customCA:
  existingConfigMap: my-ca-bundle
```

**Option 3 - existing Secret** (for GitOps workflows using External Secrets Operator or Sealed Secrets):

```yaml
customCA:
  existingSecret: my-ca-secret
  key: ca.crt  # key within the Secret (default: ca.crt)
```

In all cases the certificate is mounted at `/etc/ssl/certs/custom-ca.crt` using `subPath`, so the system certificate directory is not replaced.
The Go services include the mounted Linux certificate directory in their trust roots. Test the failing connection again after rollout; a CA mount does not bypass hostname verification.

The certificate is mounted into the API, orchestrator and launcher containers, the API's
migration Job, and bundled Zitadel and its `database-config` step. Job pods
mount nothing of the chart's, so the chart also sets `STACKWEAVER_JOB_CA_FILE` on the API,
which hands the certificate to every job; the job adds it to the system roots, so a private
registry or mirror behind that CA works from job pods too. A `STACKWEAVER_JOB_CA_FILE` you
set in `api.env` takes precedence.


## SSO Configuration

This chart SSO wiring requires **bundled Zitadel and its initializer**. With external
Zitadel, configure its provider and login policy in that instance; these chart values do not
register the provider there.

Use the [provider-specific SSO guides](../../../user-guides/sso/README.md) for application
registration, claims, policy and redirect URLs. This chart wiring assumes the upstream app
already exists. Generic OIDC support depends on that provider's compatibility; a values field
alone is not proof of a working integration.

For Entra, create the Secret and set non-secret values:

```bash
kubectl create secret generic stackweaver-sso --namespace stackweaver \
  --from-literal=azure-ad-client-secret='replace-with-client-secret'
```

```yaml
sso:
  secretName: stackweaver-sso
  enableOidcTeamSync: true
  azureAd:
    clientId: replace-with-client-id
    tenantId: replace-with-tenant-id
```

Keep a tenant ID. To intentionally accept multiple tenants, explicitly set
`sso.azureAd.allowMultiTenant: true`; omitting the ID alone is refused. This broadens who
can sign in, so set the upstream application policy deliberately. For a generic provider, use
`oidc-idp-client-secret` in the Secret and the `sso.oidcProvider` fields instead:

```yaml
sso:
  secretName: stackweaver-sso
  oidcProvider:
    name: Okta
    issuer: https://dev-12345678.okta.com/oauth2/default
    clientId: replace-with-client-id
  keys:
    oidcProviderClientSecret: oidc-idp-client-secret
```

`sso.keys.azureAdClientSecret` overrides the Azure key name. When configuring both paths,
include both keys in the same Secret rather than creating the same Secret twice. Apply
settings with the complete retained release values and inspect initializer results.

## Email (SMTP) and Sign-up

Use [Configure sign-in email](../email.md) for the SMTP Secret, values, reconcile Job,
registration policy and delivery checks. The Job configures only bundled Zitadel.

## Frontend Runtime Configuration

The chart creates `env.js` using the ingress hostnames. Browser sign-in uses the API's
confidential client, not a frontend client ID. The API derives its app URL and `/auth/callback`
from `ingress.hosts.app` and `ingress.tls.enabled`. Serve non-localhost browser sessions over HTTPS.
The chart also sets the API's public origin, `STACKWEAVER_PUBLIC_URL`, which the sign-in discovery
document is built from: the app origin, or the origin of `frontend.env.VITE_API_URL` when that names
another. Set it in `api.env` to use a different value.
`frontend.env.VITE_ZITADEL_REDIRECT_URI` is not read; remove it after aligning the ingress and
registered callback. Keep browser API requests on the frontend origin. Override
`frontend.env.VITE_API_URL` only with consistent routing and browser policy.

### Deploying Without Ingress (localhost / port-forward)

Port-forwarding is useful for diagnostics:

```bash
kubectl port-forward --namespace stackweaver svc/stackweaver-frontend 5173:8080
```

Run separate forwards for API `8022:8022` and bundled Zitadel `8080:8080` when needed. These
three forwards alone do **not** provide the same-origin routing and matching public identity
configuration needed for a complete browser login. For a local evaluation, use the supplied
[Compose setup](../docker-compose/README.md), or supply a local reverse proxy and configure
its app/auth URLs and callbacks consistently. Do not weaken the browser security policy to
make an unproxied split-port example work.

## Upgrading

Use [Plan and verify an upgrade](../upgrading.md) for component selection, maintenance
and acceptance checks. Prepare a coordinated [recovery set](../backup-and-restore.md#kubernetes-and-externally-managed-services)
before changing the release; Helm history alone cannot restore data or keys.

> [!IMPORTANT]
> When upgrading an installation that uses the public frontend client, complete
> [browser-session upgrade preparation](#upgrading-to-server-side-browser-sessions) first,
> including image pins or pull policies for the bundled initializer.
> With external Zitadel, create the confidential client and populate `bff-client-id` and
> `bff-client-secret` before upgrading. Follow [browser-session upgrade preparation](#upgrading-to-server-side-browser-sessions).

Save your current values and recovery data. Choose the target `CHART_VERSION`, read its
release notes, and keep a complete `my-values.yaml` under configuration management. Follow
the ordered [API strategy transition](#api-strategy-transition) before changing the version.
Local Kustomize, Argo CD and Flux installations use their
[desired-configuration procedure](./kustomize/README.md#api-upgrades). The verified
target package contains the [database inventory checks](../upgrading.md#retrieve-the-database-inventory-checks).

Upgrading from a chart version without TLS to external PostgreSQL and Redis by default changes
how the release connects; follow [Upgrading to TLS by default](#upgrading-to-tls-by-default) first.

For a small settings-only change, pin the **installed** version and use `--reuse-values`
with the specific override file. Do not combine an incidental settings change with an
unreviewed chart upgrade. ConfigMap checksum changes roll affected pods; check init and
reconcile Jobs as well as workload readiness. Bootstrap skips existing Secrets rather than
adding or rotating keys, and creates any whole Secret a new chart version adds; follow
release-specific schema migration instructions when needed.

### Migrate the database before an upgrade

With an external PostgreSQL, the chart can migrate the database in a Job before an upgrade
changes any Deployment. A migration that fails or runs out of time then fails the upgrade or the
sync, and the running API keeps serving.

The Job needs:

- An external PostgreSQL (`postgresql.enabled=false`). Argo CD runs the Job before every full
  sync, the first included, when a bundled database does not exist yet.
- For a custom CA, `customCA.existingSecret` or `customCA.existingConfigMap`. The chart refuses
  `customCA.cert` with the Job, because Argo CD runs the Job before the chart creates its CA
  ConfigMap.
- A database that already records a schema version. On a database an earlier release migrated,
  the Job exits without changing it, and the API migrates it at its own start with the Recreate
  strategy. Later upgrades use the Job.

Leave the Job disabled for the upgrade into the release that adds the
[audit trail](../../../user-guides/administration/audit-trail.md). The first start of that release
renames the existing audit table, and only the API's own start under the Recreate strategy may do
that, so the Job refuses it and fails the upgrade. Set `api.migrationJob.enabled=false` for that
one upgrade and enable the Job again afterwards. See [the audit trail upgrade](../upgrading.md#audit-trail).

Enable it in your values:

```yaml
api:
  migrationJob:
    enabled: true
```

| Value | Default | Meaning |
| --- | --- | --- |
| `api.migrationJob.enabled` | `false` | Run the database migration in a pre-upgrade Job |
| `api.migrationJob.backoffLimit` | `1` | Retries of a failed migration before the upgrade fails |
| `api.migrationJob.activeDeadlineSeconds` | empty | Seconds the migration may run; empty uses the API's startup budget, 900 by default |

Helm runs the Job before every `helm upgrade`, not at install, and waits for it within
`helm upgrade --timeout`, with or without `--wait`. That timeout is 5 minutes by default, shorter
than the Job's default deadline of 15 minutes, so pass a longer one, for example `--timeout 20m`.
Argo CD runs it before every full
sync; a selective sync skips hooks, so run upgrades as a full sync. The Job runs as the
namespace's `default` ServiceAccount with no token mounted, or as `serviceAccount.name` when
`serviceAccount.create` is `false`. The API still migrates at its own start and finds nothing
left to do.

### API strategy transition

The chart omits the API Deployment's strategy, so Kubernetes defaults it to RollingUpdate.
These first-release instructions require a temporary native Recreate transition for every
upgrade, including required intermediate hops. An earlier API can retain cached database
queries while the new API adds columns. Preparing Recreate at the source version stops
those old pods before the target starts its database migration. The verified fixed **API
component version** will be documented after publication. API component versions, chart
versions and monorepo source tags identify different artifacts.

Recreate causes an API outage during image pull and startup. Pause incoming work and
schedules, let active work finish, and stop external launchers as described in
[upgrade preparation](../upgrading.md). A job of the older release that finishes during the
outage can lose its completion report. Upgrade the API, launchers and job images together,
and retain the matching pre-upgrade recovery set.

This procedure uses Helm 3, minimum 3.12, and its native three-way merge updates. Native
preservation checks use Helm 3.20.0. Source and target API manifests must both omit
`spec.strategy`. A customized chart that renders it needs its own reviewed desired-strategy
transition before changing versions.

#### Record the installation

Run the stages from one operator shell. Set your selected context, namespace and release,
then save protected state outside version control. Retain this directory after a failure.

```bash
umask 077
export KUBE_CONTEXT="$(kubectl config current-context)"
export NAMESPACE=stackweaver
export HELM_RELEASE=stackweaver
export STATE_DIR="$(mktemp -d)"
helm --kube-context "$KUBE_CONTEXT" get manifest "$HELM_RELEASE" \
  --namespace "$NAMESPACE" > "$STATE_DIR/source-manifest.yaml"
helm --kube-context "$KUBE_CONTEXT" history "$HELM_RELEASE" \
  --namespace "$NAMESPACE" > "$STATE_DIR/source-history.txt"
helm --kube-context "$KUBE_CONTEXT" template "$HELM_RELEASE" \
  oci://ghcr.io/vhco-pro/charts/stackweaver --version "$CHART_VERSION" \
  --namespace "$NAMESPACE" --values my-values.yaml \
  --show-only templates/api/api-deployment.yaml > "$STATE_DIR/target-api.yaml"
```

Find the API Deployment in the saved source manifest by its rendered name and labels
`app.kubernetes.io/component: api` and `app.kubernetes.io/instance` matching your release.
Confirm exactly one source object, the same target name, and an omitted strategy in both
manifests. Set that rendered name explicitly, including any fullname override.

```bash
export API_DEPLOYMENT=REPLACE_WITH_RENDERED_API_DEPLOYMENT_NAME
```

Define this guard in the same shell. It checks namespace, Helm owner, rendered name and
recorded UID on every invocation. The original live strategy is saved beside the desired
source manifest. Merge patches include UID and resource-version preconditions.

```bash
guard_api() {
  python3 - "$STATE_DIR" "$KUBE_CONTEXT" "$NAMESPACE" "$HELM_RELEASE" "$API_DEPLOYMENT" "$1" <<'PY'
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys

directory, context, namespace, release, name, action = sys.argv[1:]
directory = Path(directory)
lock = (directory / "strategy.lock").open("a")
fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
command = ["kubectl", "--context", context, "--namespace", namespace, "--request-timeout=20s"]
selector = f"app.kubernetes.io/component=api,app.kubernetes.io/instance={release}"
items = json.loads(subprocess.check_output(command + ["get", "deployments", "-l", selector, "-o", "json"]))["items"]
assert len(items) == 1, "expected exactly one API Deployment"
current = items[0]
metadata = current["metadata"]
assert metadata["namespace"] == namespace and metadata["name"] == name
assert metadata["annotations"]["meta.helm.sh/release-name"] == release
assert metadata["annotations"]["meta.helm.sh/release-namespace"] == namespace
assert metadata["labels"]["app.kubernetes.io/managed-by"] == "Helm"
path = directory / "api-strategy.json"
if path.exists():
    record = json.loads(path.read_text())
else:
    assert action == "prepare", "the original strategy record is missing"
    revision = json.loads(subprocess.check_output(["helm", "--kube-context", context, "status", release, "--namespace", namespace, "-o", "json"]))["version"]
    record = {"context": context, "namespace": namespace, "release": release,
              "name": name, "uid": metadata["uid"], "original_strategy": current["spec"]["strategy"],
              "original_template": current["spec"]["template"], "source_revision": revision,
              "original_desired_manifest": "source-manifest.yaml", "phase": "captured", "pending": True}
assert (record["context"], record["namespace"], record["release"], record["name"], record["uid"]) == (context, namespace, release, name, metadata["uid"])
if action == "prepared":
    assert current["spec"]["strategy"] == {"type": "Recreate"}
    assert current["spec"]["template"] == record["original_template"]
    revision = json.loads(subprocess.check_output(["helm", "--kube-context", context, "status", release, "--namespace", namespace, "-o", "json"]))["version"]
    assert revision == record["source_revision"], "source release changed during preparation"
    record["phase"] = "prepared"
if action == "target":
    assert current["spec"]["strategy"] == {"type": "Recreate"}
    record["phase"] = "target-applied"
if action in ("restore", "restored"):
    replicas = current["spec"].get("replicas", 1)
    status = current.get("status", {})
    assert status.get("observedGeneration", 0) >= metadata["generation"]
    assert all(status.get(field, 0) >= replicas for field in ("updatedReplicas", "readyReplicas", "availableReplicas"))
if action in ("prepare", "restore"):
    strategy = {"type": "Recreate"} if action == "prepare" else record["original_strategy"]
    patch = {"metadata": {"uid": metadata["uid"], "resourceVersion": metadata["resourceVersion"]},
             "spec": {"strategy": {"rollingUpdate": None, **strategy}}}
    (directory / "strategy.patch.json").write_text(json.dumps(patch))
if action == "restored":
    assert current["spec"]["strategy"] == record["original_strategy"]
    record["phase"] = "restored"
    record["pending"] = False
temporary = path.with_suffix(".tmp")
temporary.write_text(json.dumps(record, indent=2) + "\n")
os.replace(temporary, path)
PY
}
```

#### Prepare at the unchanged source version

Run each command only after the preceding one succeeds. The complete native strategy patch
sets `type: Recreate` and `rollingUpdate: null`. The null removes the API-server-defaulted
rolling fields. Changing strategy leaves the source Pod template unchanged.

```bash
guard_api prepare
kubectl --context "$KUBE_CONTEXT" --namespace "$NAMESPACE" patch deployment "$API_DEPLOYMENT" \
  --type=merge --patch-file "$STATE_DIR/strategy.patch.json"
kubectl --context "$KUBE_CONTEXT" --namespace "$NAMESPACE" rollout status \
  "deployment/$API_DEPLOYMENT" --timeout=15m
guard_api prepared
```

The final guard requires live strategy `{"type":"Recreate"}`, an unchanged source Pod
template and the original Helm revision. Complete this stage before changing the chart or
any API image version.

#### Apply the target and restore after readiness

Keep Recreate through the target update. Standard source and target charts omit the
strategy, so Helm preserves that native patch during its merge. Complete the applicable
identity initialization and readiness checks before restoration.

```bash
guard_api prepared
helm --kube-context "$KUBE_CONTEXT" upgrade "$HELM_RELEASE" \
  oci://ghcr.io/vhco-pro/charts/stackweaver --version "$CHART_VERSION" \
  --namespace "$NAMESPACE" --values my-values.yaml
guard_api target
kubectl --context "$KUBE_CONTEXT" --namespace "$NAMESPACE" rollout status \
  "deployment/$API_DEPLOYMENT" --timeout=15m
```

Run `guard_api restore` only after target readiness or completed documented recovery.
It revalidates the same Deployment and its readiness, and prepares the original strategy.

```bash
guard_api restore
kubectl --context "$KUBE_CONTEXT" --namespace "$NAMESPACE" patch deployment "$API_DEPLOYMENT" \
  --type=merge --patch-file "$STATE_DIR/strategy.patch.json"
kubectl --context "$KUBE_CONTEXT" --namespace "$NAMESPACE" rollout status \
  "deployment/$API_DEPLOYMENT" --timeout=15m
guard_api restored
kubectl --context "$KUBE_CONTEXT" get pods,pvc --namespace "$NAMESPACE"
```

On any failure, keep the state directory, prepared strategy and saved desired configuration.
Capture API, launcher, PostgreSQL and controller diagnostics before recovery. A migrated
deployment requires the [matching pre-upgrade recovery set](../backup-and-restore.md#kubernetes-and-externally-managed-services).
An image rollback alone cannot reverse its schema. After recovery completes and the same
recorded Deployment is ready, restore and verify its original strategy. A changed UID or
owner leaves restoration pending for the operator to resolve.

### OpenTofu engine version

Workspaces that set no OpenTofu version run the installation default, `tofu.defaultVersion`.
Left empty, it is the version the release's job image bakes, so an upgrade to a release with
a newer engine moves those workspaces to it. Each run log's first line names the engine that
ran. To choose the default yourself, set `tofu.defaultVersion` to `latest` or to an exact
version; see [Environment variables](../environment-variables.md#opentofu-installation-default-version).

> [!IMPORTANT]
> Before you roll the chart back to a release whose job image bakes an older engine, set
> `tofu.defaultVersion` to the OpenTofu version your workspaces last ran. OpenTofu does not
> guarantee that an older release can read state a newer one wrote. Lower the value only after
> checking each workspace's state.

### Job pod resources with strict hosted isolation

With `launcher.hostedStrict: true`, a hosted Kubernetes launcher refuses to start unless the CPU,
memory and ephemeral-storage limits are all set. Before the launcher runs an image from this
release, set `RUNNER_JOB_CPU_LIMIT`, `RUNNER_JOB_MEMORY_LIMIT` and
`RUNNER_JOB_EPHEMERAL_STORAGE_LIMIT` in `launcher.env`, or in the environment of a strict launcher
outside the chart. If a strict launcher refuses to start, set the three limits and restart it.

### Job image pulls

Job pods pull their job image as `launcher.jobImages.pullPolicy` says: `Always` by default,
pinned tags included, so a moved tag runs its current image. `IfNotPresent` and `Never` are the
alternatives.

- Every node must reach the registry of the job images. The kubelet pulls them even when the node
  holds a copy.
- For a private job image, such as `ghcr.io/vhco-pro/stackweaver-opentofu-runner`, list its
  dockerconfigjson Secret in `launcher.jobImages.pullSecrets`, or leave that empty to use
  `global.imagePullSecrets`. The chart mounts those Secrets into the launcher pod, and the
  launcher copies the matching registry's credential into a pull Secret of each job's own in the
  job namespace, keyed by the job image's repository so that no run image receives it. Use an
  `auth`, or a `username` and `password`, entry: an `identitytoken` entry cannot reach a job pod.
- A job pod whose main container or an init container reports `ErrImagePull` or `ImagePullBackOff` fails
  once it is older than `RUNNER_PLACEMENT_TIMEOUT` (five minutes by default, counted from the
  pod's creation), with the kubelet's reason in the run or job's error. A pod still waiting for its
  image without either error is not affected.

### Upgrading with an existing Garage claim

Follow this procedure if your values set `garage.storage.existingClaim` without
`garage.storage.existingMetaClaim`. The chart requires both, and `helm upgrade` stops with an
error until they are set.

> [!CAUTION]
> In such a release, Garage's metadata exists only inside the running Garage pod. Deleting,
> draining or restarting that pod, or upgrading with an empty metadata claim, loses every stored
> object: state, plans, logs and configuration archives. Copy the metadata first.

You need kubectl 1.32 or later and permission to add ephemeral containers to a pod. The
commands use the release and namespace `stackweaver`. If a GitOps controller reconciles the
release, suspend it until the last step.

1. Finish the [strategy preparation](#prepare-at-the-unchanged-source-version) first. Then pause
   incoming work and let running work finish. Stop everything that writes to storage,
   then wait until those pods are gone. With `launcher.driver: inprocess`, scale both launcher
   Deployments that `kubectl get deployments` lists:

   ```bash
   kubectl --namespace stackweaver scale --replicas=0 \
     deployment/stackweaver-api deployment/stackweaver-orchestrator deployment/stackweaver-launcher
   kubectl --namespace stackweaver get pods
   ```

2. Take a consistent snapshot of the metadata. Continue only when the Garage log shows
   `Metadata db snapshot finished`:

   ```bash
   kubectl --namespace stackweaver exec stackweaver-garage-0 --container garage-init -- sh -c \
     'wget -qO- --post-data "" --header "Authorization: Bearer $GARAGE_ADMIN_TOKEN" \
      "http://127.0.0.1:3903/v2/CreateMetadataSnapshot?node=self"'
   kubectl --namespace stackweaver logs stackweaver-garage-0 --container garage --tail=20
   ```

3. Attach a helper container to the pod and save the snapshot with the node's identity and
   layout files. Attaching it does not restart the pod:

   ```bash
   cat > meta-mount.json <<'EOF'
   {"volumeMounts": [{"name": "meta", "mountPath": "/meta", "readOnly": true}]}
   EOF
   kubectl --namespace stackweaver debug stackweaver-garage-0 --image=alpine:3.23 \
     --container=meta-copy --profile=restricted --custom=meta-mount.json -- sleep 3600
   kubectl --namespace stackweaver get pod stackweaver-garage-0 --output \
     jsonpath='{.status.ephemeralContainerStatuses[0].state}'
   ```

   Once the helper reports `running`:

   ```bash
   kubectl --namespace stackweaver exec stackweaver-garage-0 --container meta-copy -- sh -c '
     set -eu
     mkdir /tmp/out
     cd /meta
     for f in *; do
       case "$f" in db.sqlite*|snapshots) ;; *) cp -p "$f" /tmp/out/ ;; esac
     done
     cp -p "$(ls -d snapshots/* | sort | tail -n 1)/db.sqlite" /tmp/out/
     tar -C /tmp/out -cf - .' > garage-meta.tar
   tar -tf garage-meta.tar
   ```

   The list must hold `db.sqlite`, `node_key`, `node_key.pub` and `cluster_layout`. The archive
   contains storage credentials. Keep it protected, outside version control.

4. Create the metadata claim and load the archive into it. Set a storage class if your cluster
   has no default:

   ```bash
   kubectl --namespace stackweaver apply -f - <<'EOF'
   apiVersion: v1
   kind: PersistentVolumeClaim
   metadata:
     name: stackweaver-garage-meta
   spec:
     accessModes: ["ReadWriteOnce"]
     resources:
       requests:
         storage: 1Gi
   ---
   apiVersion: v1
   kind: Pod
   metadata:
     name: garage-meta-loader
   spec:
     restartPolicy: Never
     securityContext:
       runAsNonRoot: true
       runAsUser: 1000
       fsGroup: 1000
       seccompProfile:
         type: RuntimeDefault
     containers:
       - name: loader
         image: alpine:3.23
         command: ["sleep", "3600"]
         securityContext:
           allowPrivilegeEscalation: false
           capabilities:
             drop: ["ALL"]
         volumeMounts:
           - name: meta
             mountPath: /meta
     volumes:
       - name: meta
         persistentVolumeClaim:
           claimName: stackweaver-garage-meta
   EOF
   kubectl --namespace stackweaver wait --for=condition=Ready pod/garage-meta-loader --timeout=5m
   kubectl --namespace stackweaver exec -i garage-meta-loader -- \
     tar -C /meta -xf - --no-same-owner < garage-meta.tar
   kubectl --namespace stackweaver exec garage-meta-loader -- ls -l /meta
   ```

   Compare the listing with step 3 before you continue, then delete the loader:

   ```bash
   kubectl --namespace stackweaver delete pod garage-meta-loader
   ```

5. Stop Garage, so that nothing writes to the old metadata. This discards the pod's own copy:

   ```bash
   kubectl --namespace stackweaver scale --replicas=0 statefulset/stackweaver-garage
   kubectl --namespace stackweaver wait --for=delete pod/stackweaver-garage-0 --timeout=5m
   ```

6. Add the claim to your values beside the existing one, and upgrade as in
   [Upgrading](#upgrading). The upgrade starts every workload at its configured replicas:

   ```yaml
   garage:
     storage:
       existingClaim: your-current-claim
       existingMetaClaim: stackweaver-garage-meta
   ```

7. Check that Garage kept its layout. The log must say `Layout already configured`;
   `Configuring cluster layout` means Garage started with an empty metadata claim. In that case
   stop the API, the orchestrator and the launchers, stop Garage and load the archive again:

   ```bash
   kubectl --namespace stackweaver logs stackweaver-garage-0 --container garage-init
   ```

8. Open a known state version and the log of an old run. Keep `garage-meta.tar` until both work
   and your next backup has completed, then delete it.

### Upgrading to the chart version with one launcher

One launcher Deployment, `<release>-launcher`, replaces the OpenTofu and Ansible launcher
Deployments, `<release>-runner` and `<release>-ansible-runner`.

1. Upgrade to chart 0.16.2 (Stackweaver 5.109.17) first, if you run an earlier chart. That
   release gives the old launcher pods a termination grace above their drain grace, and the
   upgrade to one launcher relies on it: Helm deletes the two old Deployments, and their pods
   stop with their own spec. Skipping that release stops the old pods after 30 seconds, and the
   Ansible jobs and applies running at that moment are lost.
2. Move your `runner.*` and `ansibleRunner.*` values under `launcher`, as the table under
   "Deprecated launcher values" in the chart README lists. For two minor releases the chart
   translates them and lists each translated value in the install notes.
3. Run `helm upgrade`. A launcher drains for up to `RUNNER_DRAIN_GRACE` (5 minutes by default)
   and then stops the jobs still running. To let longer jobs finish, raise `RUNNER_DRAIN_GRACE`
   in `launcher.env` and raise `launcher.terminationGracePeriodSeconds` above it, plus the
   60-second kill grace.

### Upgrading to the chart version with launchers

Chart version 0.16.1 is the first with launchers.

> [!IMPORTANT]
> Back up PostgreSQL and the object storage bucket before you upgrade from an earlier chart
> version. The upgrade is forward-only: the database cannot be downgraded in place
> afterwards, and rolling back is a restore of both backups with the previous chart version,
> not a `helm rollback`.

1. Remove `runnerWorkspaces`, `ansibleRunner.galaxyCache`, `ansibleRunner.workloadIdentity`,
   `ansibleRunner.tmpSizeLimit` and `ansibleRunner.workspacesSizeLimit` from your values.
   The chart has none of them. Remove `RUNNER_MODE` from `runner.env` and
   `ansibleRunner.env` if you set it.
2. Set `launcher.clusterCIDRs` to your cluster's pod and service ranges, so job pods cannot
   reach in-cluster services. To run job pods in a namespace of their own, also set
   `launcher.jobNamespace` with `launcher.createJobNamespace: true`.
3. Run `helm upgrade` with the new chart version, as in [Upgrading](#upgrading). The upgrade
   adds the hosted launcher registration Secret, which the bootstrap Job generates unless you
   name your own with `secrets.hosted.secretName`. It also removes the launchers' workspace and
   Galaxy cache PersistentVolumeClaims the chart created.
4. Queue again any OpenTofu run that failed with `Run was pending for too long and was
   automatically cancelled`. The orchestrator fails a run that is still pending 30 minutes
   after it was created, so finish the upgrade promptly once the old launchers stop.
5. Upgrade the launchers of your agent pools to the same release and remove `RUNNER_MODE`
   from their environment. The program that runs each job comes from its launcher's image; see
   [Set up launchers](../../../user-guides/launchers/operate.md#operate-and-troubleshoot).
   A launcher you run with the Kubernetes driver outside the chart needs the Role described
   under [Run every job in a pod of its own](../../../user-guides/launchers/start-a-launcher.md#run-every-job-in-a-pod-of-its-own).
6. If a cloud trust matches an Ansible job's subject exactly, update it to the job name in
   [the token subject](../../../user-guides/workload-identity/token-subjects.md).
   Rename any organization, project, workspace, template or job whose name contains a colon:
   a run or job whose configured identity cannot be minted fails before it starts.
7. Once the upgrade works, delete any claim you supplied through `existingClaim`, such as the
   statically provisioned `runner-workspaces-pvc` and its PersistentVolume of the Kustomize
   example. Helm leaves those in place, and nothing mounts them.

Each organization's verified cache in object storage takes the place of the per-project Galaxy
cache, and fills again as jobs run. An Ansible inventory sync that used AKS workload identity
through `ansibleRunner.workloadIdentity` uses an identity binding of an agent pool, or the
[hosted capacity identity binding](#hosted-capacity-identity-binding), instead; see
[Dynamic inventories](../../../user-guides/ansible/dynamic-inventories/cloud-sources.md#choose-azure-source-authentication).

### Upgrading to server-side browser sessions

If your release signs browsers in with the public frontend app, the chart version that introduces server-side browser sessions adds two keys to the Zitadel Secret, `bff-client-id` and `bff-client-secret`, which the API requires. With the bundled Zitadel, the zitadel-init sidecar creates them. The upgrade changes the sidecar's settings, so `helm upgrade` replaces the Zitadel pod and the new sidecar runs without a separate restart: it creates the browser sign-in app, writes `bff-client-id` and `bff-client-secret` into the Zitadel Secret, deactivates the public frontend app, and restarts the API Deployment. Upgrade as follows:

1. Pin each Stackweaver image to its reviewed component version or digest; component versions need not match. Set `api.image.tag`, `frontend.image.tag`, `orchestrator.image.tag`, `launcher.image.tag`, `secretsInit.image.tag` and `zitadel.init.image.tag` to the corresponding component version, or set their `pullPolicy` to `Always`. Pin the job images with `launcher.jobImages.opentofu.tag` and `launcher.jobImages.ansible.tag`. With `tag: latest` and an explicit `pullPolicy: IfNotPresent`, a node that still holds an older `latest` image runs the older zitadel-init, which never writes `bff-client-id`, and the new API pods wait in `CreateContainerConfigError` indefinitely.
2. Run `helm upgrade` without `--wait` and without `--atomic`. The new API pods cannot start until the new keys exist, so a waiting upgrade would time out, and an atomic one would roll back.
3. Watch the API rollout. The examples use release and namespace `stackweaver`; substitute
   your own names if different:

   ```bash
   kubectl rollout status deployment/stackweaver-api \
     --namespace stackweaver
   ```

   If API pods are still not Ready a few minutes after Zitadel is, inspect the initializer
   sidecar's output and resolve any reported error before restarting the API:

   ```bash
   kubectl logs deployment/stackweaver-zitadel \
     --container zitadel-init --namespace stackweaver
   kubectl rollout restart deployment/stackweaver-api \
     --namespace stackweaver
   ```

Browser sign-in is unavailable from the upgrade until the API rollout finishes, usually about
a minute. With the [Recreate transition](#api-strategy-transition), previous API pods stop
before the target starts, so API tokens and launchers also lose API access during that window.

The chart does not read `frontend.env.VITE_ZITADEL_REDIRECT_URI`. The sign-in redirect is always the app URL followed by `/auth/callback`, and the chart builds the app URL from `ingress.hosts.app`, with `https` when `ingress.tls.enabled` is true and `http` otherwise. If you had set `VITE_ZITADEL_REDIRECT_URI`, set `ingress.hosts.app` and `ingress.tls.enabled` so that they produce the same callback URL, and remove `VITE_ZITADEL_REDIRECT_URI` from `frontend.env`.

With an external Zitadel (`zitadel.bundled: false`), create the browser sign-in app and add `bff-client-id` and `bff-client-secret` to your Zitadel Secret **before** you upgrade, as described in [Using an External Zitadel](../../../user-guides/authentication/zitadel-setup.md#using-an-external-zitadel).

After the upgrade, each browser signs in once and returns to the page it had open, and a sign-in then lasts across browser restarts up to `api.session.maxLifetime`. API tokens, the Terraform CLI and launchers are unaffected. A script that called the API with a Zitadel access token must use an API token instead, created under **Settings > API Tokens**.

If you roll back to a chart version from before server-side browser sessions, with `helm rollback` or by pinning older image tags, browsers cannot sign in until you reactivate the public frontend app, because the older zitadel-init signs browsers in with it and never reactivates it. Sign in to the Zitadel console as the administrator, open the `IAC Platform Project` project in the `IAC Platform` organization, select the `IAC Platform Frontend` application, and reactivate it. A later upgrade deactivates it again.

## Uninstalling

```bash
helm uninstall stackweaver --namespace stackweaver
```

This removes the release, not necessarily all its data. Generated Secrets and PostgreSQL/Garage
StatefulSet claims remain. Back up the database, object data, encryption/signing
keys and complete Zitadel Secret before retiring the installation. In a protected recovery
directory, export the identity key material:

```bash
kubectl get secret stackweaver-zitadel --namespace stackweaver \
  --output=yaml > zitadel-secret-backup.yaml
```

Back up the other credential Secrets too; these files contain secrets and are not a GitOps commit.

Deleting persistent volumes loses data; deleting only keys can make retained data unreadable.
A deliberate full reset must account for both generated and operator-supplied resources.
Use an explicit reviewed inventory instead of a broad label-delete command.

## Troubleshooting

| Symptom | Check |
|---|---|
| Install fails before workloads appear | `kubectl logs --namespace stackweaver job/stackweaver-secrets-init`; inspect its pod events for pull errors or denied Secret access. |
| Identity setup waits or fails | The `zitadel-init` container logs, required Secret keys and external/public addresses. |
| Pods wait in `Pending` | PVC binding, storage class, access mode and scheduling events. |
| Pull denied | Namespace-local pull Secret, package permissions and exact image/tag. |
| Sign-in succeeds but returns to a wrong host | App URL, runtime config, issuer and registered redirect agree. |
| SMTP settings did not apply | The post-install/post-upgrade reconcile Job and provider delivery logs. |
| The API container restarts before it finishes migrating | The startup budget ran out. Read the API logs for migration progress and widen `api.startupProbe.failureThreshold`; see [Probe settings](#probe-settings). |
| An API pod stays running but not Ready | Readiness fails: the pool cannot ping Postgres within 2 seconds. Check Postgres, the database credentials and `DATABASE_MAX_OPEN_CONNS`; see [What readiness checks](#what-readiness-checks). |
| `helm --wait` times out while the API is still starting | Helm's `--timeout` is shorter than the rollout; see [Waiting deployments](#waiting-deployments). |
| The orchestrator logs `Waiting for the API to migrate the database` | The API migrates the schema when it starts, and the orchestrator waits for it after an upgrade. Check that the new API pods start and become ready: `kubectl logs --namespace stackweaver deployment/stackweaver-api`. |
| The API or orchestrator logs `the database schema is at version N, newer than this release's version M` and exits | A later release migrated the database, or started to. Run that release or a later one. To return to an earlier release, restore the pre-upgrade backup; see [Upgrading](../upgrading.md). |

For bundled identity, the initial administrator PAT file is transient. Later restarts use
the persisted `admin-pat` key in the identity Secret when that file is absent. A missing
file alone is not a reason to regenerate credentials.

A bootstrap Job is retained for about an hour after completion for diagnosis. If policy
forbids it, supply every required Secret and disable bundled Garage to omit it. For a Secret
apply-conflict during a chart migration, inspect that version's release notes and ownership;
do not delete credentials to clear the error.

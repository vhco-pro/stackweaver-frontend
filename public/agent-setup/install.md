# Install Stackweaver

Follow the rules in https://stackweaver.sh/agent-setup/start.md throughout.

## 1. Choose the method

Ask the person, unless the project already says:

- **Docker Compose** on one Linux host, for evaluation or a small installation. Start here when unsure. Guide: https://stackweaver.sh/docs/get-started/self-hosting/docker-compose/README.md
- **Kubernetes with Helm**, for production. Guide: https://stackweaver.sh/docs/get-started/self-hosting/kubernetes/README.md

Read the chosen guide in full, then check its "Before you start" list against the host or cluster and report what is missing. For Compose that includes Docker Engine 24 or later with Compose v2, at least 4 GB free memory, OpenSSL, and free ports 5173, 8022 and 8080.

Ask whether this is a new installation. Steps 2 and 3 are for a new one only. For an existing installation, follow https://stackweaver.sh/docs/get-started/self-hosting/upgrading.md and never regenerate its keys.

## 2a. Docker Compose

1. Create an empty directory. Read the bundle's file list from https://stackweaver.sh/docs/get-started/self-hosting/docker-compose/example.explorer.json and download each `path` from `https://stackweaver.sh/docs/get-started/self-hosting/docker-compose/example/<path>`, including the hidden `.env.example`.
2. Before a host is reachable by anyone else, tell the person which evaluation defaults to replace (the guide's table of coupled settings: database password, Zitadel administrator password, Zitadel master key, storage keys) and let them choose the values.
3. Run the guide's "Generate keys and start" commands in that directory, exactly as written. They copy the example env files and generate the encryption and signing keys.
4. Put SSO, email, VCS and workload identity settings only in `sso.env`, `vcs.env` and `oidc.env`. The identity values the initializer writes into `.env` are generated: never edit them.

## 2b. Helm

1. Ask for the chart version, the app and auth hostnames, the TLS Secret names and the ingress class. The chart version comes from the chart registry the guide links. Never guess one.
2. Write `my-values.yaml` from the guide's "Set hostnames and routing" section, then run its `helm install` command and the checks after it.
3. The guide's commands that read the first administrator login print credentials: give them to the person to run.

## 3. Check it works

1. Wait until the API is healthy. Compose: `docker compose ps` shows `api` as `healthy`, and `curl http://localhost:8022/readyz` answers `{"status":"ok"}`. Helm: `kubectl get pods --namespace stackweaver` shows the pods ready; the guide's "API health probes" section explains what readiness checks.
2. If it is not, read the logs the guide names (`docker compose logs zitadel-init`, `docker compose logs api`, or the Helm guide's `kubectl logs` commands) and report what they say.
3. Ask the person to open the sign-in address (`http://localhost:5173` for a local Compose install) and sign in with the first administrator. Tell them where the guide says that login comes from, and to change its password.

## Before you hand over

- Browser sign-in on any address other than `localhost` needs HTTPS in front of Stackweaver. Point the person at the guide's reverse proxy and HTTPS section.
- Without SMTP there is no sign-up or password reset mail: https://stackweaver.sh/docs/get-started/self-hosting/email.md
- Backups: https://stackweaver.sh/docs/get-started/self-hosting/backup-and-restore.md
- Offer the next step: https://stackweaver.sh/agent-setup/first-workspace.md

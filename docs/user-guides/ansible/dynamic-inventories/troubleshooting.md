---
title: "Troubleshoot Ansible dynamic inventories"
nav_order: 4
description: "Fix dynamic inventory syncs that fail, find no hosts or leave stale hosts behind."
covers:
  - "core/services/ansible/**"
  - "backend/internal/executor/syncexec/**"
  - "backend/internal/api/v2/handlers/runner_agent_work_items.go"
  - "backend/internal/api/v2/handlers/ansible/**"
  - "frontend/src/pages/Ansible/**"
  - "frontend/src/components/ansible/**"
  - "backend/cmd/launcher/**"
  - "backend/internal/api/v2/handlers/runner_agent.go"
---

# Troubleshoot dynamic inventories

## Diagnose a sync result

Open **Syncs** and select the run you want to investigate. Use its status and captured output to decide what to check next.

<iframe src="/docs/architecture/diagrams/inventory-sync-troubleshooting.html" title="Where did my Ansible hosts go?"></iframe>

[Open the inventory troubleshooting diagram in its own view](/docs/architecture/diagrams/inventory-sync-troubleshooting.html).

| Symptom | Check next |
|---|---|
| Authentication fails | Credential provider/organization, expiry, runtime identity and cloud permissions. For Azure federation, also verify issuer, audience and the source-name subject. |
| Success with no hosts | Provider scope and filters. Set explicit GCP projects; no projects can produce a successful sync that contacts nothing. |
| Hosts disappear after sync | Check that the host is in the repository file, and whether a cloud source owns it. A VCS sync removes every host no cloud source owns that the inventory file does not list; a host a cloud source owns follows that source's Overwrite setting. Also check Overwrite, successful empty results and overlapping host/group names, and review the source's output before retrying. |
| Adding, renaming or moving a host or group of a VCS inventory answers `409 Conflict` | A VCS inventory takes its hosts and groups from its repository file. Change them in the file and run **Sync from VCS**. See [Edit hosts and groups of a VCS inventory](README.md#edit-hosts-and-groups-of-a-vcs-inventory). |
| A plugin warning appears | Read the captured output in **Syncs**. An amber indicator can accompany a successful result. Check options against the installed collection's documentation. |
| `azure_cloud` is undefined | The image the sync runs in lacks the Azure collection's `azure-cli-core` dependency. If the source selects an execution environment of your own, add `azure-cli-core` to that image and rebuild it. |
| Desired grouping, hostname or region control is absent or ineffective | Use VCS plugin YAML or source API `config`; the generic form fields do not configure those provider options. |

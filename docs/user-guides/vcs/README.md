---
title: "VCS integrations"
layout: overview
description: "Connect GitHub or Azure DevOps repositories for infrastructure and Ansible workflows."
covers:
  - "frontend/src/pages/Settings/VCSConnections.tsx"
capabilities: [
  {
    "id": "vcs-connections",
    "name": "GitHub and Azure DevOps connections",
    "summary": "Connect repositories for code-driven infrastructure and Ansible workflows.",
    "area": "platform",
    "availability": "available",
    "evidence": [
      "backend/internal/api/v2/handlers/vcs_connections.go",
      "backend/internal/api/v2/handlers/vcs_app_installation.go",
      "core/services/vcs/provider.go"
    ]
  }
]
---

# VCS integrations

## Repository credentials for syncs on agent pools

An inventory file sync can run on one of your agent pools, when its identity binding places it there. This covers a VCS inventory and a static or dynamic inventory with a VCS source. What the pool receives to clone the repository depends on the connection:

- A GitHub App connection gives each such sync a token that reaches only the inventory's repository and can only read it.
- A GitHub token, GitLab, Bitbucket or Azure DevOps connection holds a stored credential, which reaches every repository the connection can reach. Its file syncs run on an agent pool only when the organization turns on **Allow stored VCS credentials on agent pools**, which is off by default.

To change the setting, open **Settings > VCS Connections** and use the **Allow stored VCS credentials on agent pools** switch in the **Organization** section. Only members who may manage the organization can change it: its owners, and members of a team with membership management. For other members the switch is disabled.

![The Organization section of VCS Connections with the Allow stored VCS credentials on agent pools switch turned off.](../images/vcs-stored-credentials.png)

Over the API, set the `allow-stored-vcs-credentials-on-agent-pools` attribute:

```bash
curl -X PATCH "$STACKWEAVER_URL/api/v2/organizations/<organization>" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/vnd.api+json" \
  -d '{"data":{"type":"organizations","attributes":{"allow-stored-vcs-credentials-on-agent-pools":true}}}'
```

File syncs on the hosted capacity receive the connection's credential whatever the setting. [Repository credentials on agent pools](../launchers/identity-bindings-and-pull-secrets.md#repository-credentials-on-agent-pools) describes what happens to a sync while the setting is off.

## Automate Azure DevOps registration

The Azure DevOps guide includes a [Terraform setup module](./azure-devops.md#terraform-setup) for the Microsoft Entra ID app registration. Follow the provider guide for permissions and callback configuration before connecting repositories.

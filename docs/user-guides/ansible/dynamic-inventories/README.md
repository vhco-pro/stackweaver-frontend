---
title: "Dynamic inventories"
layout: "overview"
description: "Discover Ansible hosts from a repository or cloud source, check each sync, choose refresh and merge behaviour, and run ad hoc commands."
covers:
  - "core/services/ansible/**"
  - "backend/internal/executor/syncexec/**"
  - "backend/internal/api/v2/handlers/runner_agent_work_items.go"
  - "backend/internal/api/v2/handlers/ansible/**"
  - "frontend/src/pages/Ansible/**"
  - "frontend/src/components/ansible/**"
  - "backend/cmd/launcher/**"
  - "backend/internal/api/v2/handlers/runner_agent.go"
capabilities: [
  {
    "id": "cloud-inventories",
    "name": "Cloud and Git inventories",
    "summary": "Refresh hosts from cloud inventory plugins or a Git repository, with sync history and per-source merge controls.",
    "area": "ansible",
    "availability": "available",
    "limitations": "A VCS-backed inventory syncs on the hosted capacity unless it resolves to an agent pool's identity binding, which places the sync on that pool when the pool lets the inventory's project use it; a stored credential reaches the pool only when the organization allows it. A cloud source syncs on its project's or organization's default agent pool when one is set, and on the hosted capacity otherwise. Azure sources can use federated identity.",
    "evidence": [
      "core/services/ansible/inventory_source.go",
      "core/services/ansible/inventory_source_sync_test.go",
      "backend/internal/executor/syncexec/run.go"
    ]
  },
  {
    "id": "ad-hoc-commands",
    "name": "Ad hoc commands",
    "summary": "Run an allowed module against selected inventory hosts without registering a playbook.",
    "area": "ansible",
    "availability": "available",
    "limitations": "Modules are restricted by an allowlist. Ad hoc jobs do not install repository Galaxy requirements.",
    "evidence": [
      "core/services/ansible/job.go",
      "core/services/ansible/job_test.go",
      "backend/internal/executor/ansibleexec/run.go"
    ]
  }
]
---

# Dynamic inventories

Refresh hosts from a cloud provider or a repository inventory file, check what was found,
then use those stored hosts in an Ansible job. Choose how the inventory should refresh
before later launches.

## Before you start

You need access to the inventory and permission to manage it: inventory write for a
project-scoped inventory, or organization Ansible management for an organization-scoped
one. Creating a new inventory also requires organization Ansible management. Reading sync
history requires organization Ansible read permission. A visible button alone does not
establish that your account can perform the operation.

The sync must reach the repository and cloud APIs and have the required Ansible
inventory plugin and authentication available where it runs. A VCS inventory syncs on the
organization's **hosted capacity** unless its identity binding belongs to an agent pool,
which then runs the sync if it lets the inventory's project use it; see
[Where a VCS inventory's file sync runs](../../launchers/identity-bindings-and-pull-secrets.md#where-a-vcs-inventorys-file-sync-runs).
A cloud source syncs on its project's or organization's default
agent pool when one is set, and on the hosted capacity otherwise. Choose a credential or
identity with read access to the resources you intend to discover.

For the cloud examples below, scope that access to the resources you need:

| Provider | Discovery access |
|---|---|
| AWS | `ec2:DescribeInstances`; region enumeration can also require `ec2:DescribeRegions`. |
| Azure | The `Reader` role on the target subscription or resource groups. |
| GCP | `compute.instances.list` on each target project. |

<a id="two-approaches" style="scroll-margin-top: 7rem"></a>

## Choose where configuration lives

VCS versus cloud source chooses where discovery settings live. UI, API and Terraform
choose how you register and manage that definition; they are not competing inventory types.
Use the UI steps below, [API requests](cloud-sources.md#configure-a-source-through-the-api), or
[Terraform/OpenTofu definitions](cloud-sources.md#manage-the-definition-with-terraform-or-opentofu).
All three paths still need a successful discovery and a host-set check.

| Use | When to choose it | Where discovery settings live |
|---|---|---|
| **VCS** inventory | Review plugin configuration in Git, including provider filters, hostnames and grouping. | A plugin YAML file in the selected repository and branch. |
| **Dynamic** inventory with cloud sources | Combine sources with their own credentials and refresh settings. | Each source's configuration. Use the API for provider-specific settings the form does not expose. |

The cloud-source form does not expose regions, GCP projects, Azure subscription/resource
groups or a general plugin configuration editor. Its generic hostname and grouping
controls are not used by the current cloud configuration generators. Configure those
settings through VCS YAML or the source API `config` before relying on them.

**Custom Script** appears in the source selector but its sync implementation is incomplete.
Use a supported cloud source or a VCS inventory file.

<a id="how-it-works" style="scroll-margin-top: 7rem"></a>

## Understand the refresh

```mermaid
flowchart LR
    A["Start sync"] --> B["Read file or source config"]
    B --> C["Discover hosts and groups"]
    C --> D["Store successful result"]
    D --> E["Check Hosts and Syncs"]
    E --> F["Launch job with stored hosts"]
```

<details>
<summary>What each step does</summary>

The sync reads the repository file or generates a plugin file from the cloud
source configuration. It runs Ansible's inventory discovery and records the result.
Jobs use the stored hosts and variables. Refreshing them is a separate operation, which
can also run automatically before a job when update on launch is enabled.

</details>

<a id="viewing-synced-hosts" style="scroll-margin-top: 7rem"></a>
<a id="syncing-and-live-status" style="scroll-margin-top: 7rem"></a>

## Check a sync before using its hosts

1. Wait for **Synced**, or read the failed or canceled source's reason on **Sources**. A green state with zero
   hosts is not proof that authentication and scope are correct.
2. Open **Hosts** and check the count, names, `ansible_host` and variables against the intended
   machines. Open **Groups** if your playbook targets generated groups.
3. Open **Syncs** and select the run. Check its trigger, counts, duration and captured output.
   Every sync, VCS file syncs included, streams its output while it runs.
4. Select the inventory in your job template only after the host set is appropriate.

![Sync output dialog with the source, discovered hosts and successful result.](../../images/inventories-sync-output.png)

The page refreshes active sync status automatically. A local completion notification can
stop waiting after about a minute; that does not cancel the sync. Return to **Syncs** for
the final result. Warnings can accompany a successful discovery; read them before assuming
the returned host set is complete.

<a id="overlapping-and-canceled-syncs" style="scroll-margin-top: 7rem"></a>

## Understand overlapping and canceled syncs

Several syncs of one inventory or source can be requested before the first one ends, for
example by a schedule, a webhook and a launch. Stackweaver keeps them in request order:

- The status shows the newest requested sync. An older sync that ends later never replaces
  a newer result. Its row on **Syncs** ends with "Not applied: a newer sync of this inventory
  was applied first".
- A new request while a sync of the same target is still waiting reuses that sync, so a
  burst of requests runs once.

Changing what a sync reads cancels its unfinished syncs. The inventory or source shows
**Canceled** with the reason, the sync's row on **Syncs** shows canceled, and its result is
never applied, even when the sync already fetched it. Hosts stay as the last applied sync
left them. Nothing is queued in its place: request a sync again, or let the next schedule
or launch request one.

| Target | Changes that cancel its syncs |
|---|---|
| VCS inventory | The VCS connection, repository, branch or inventory path. |
| Constructed inventory | The rules, the limit, or the input inventories, including their order. |
| Cloud source | The configuration, hostname variable, grouping, instance filters, **Overwrite**, **Overwrite variables**, credential, run image or identity binding. Disabling the source cancels them too. |
| Any | Deleting the inventory or the source. |

A rename, description, verbosity, schedule, update on launch, cache timeout or time limit
change cancels nothing. Deleting a source keeps its rows on **Syncs**, named after the
deleted source; deleting an inventory removes its sync history with it.

## Edit hosts and groups while a sync runs

A host, group or membership edit and a sync applying its result to the same inventory never
interleave: the edit is saved completely before or after the sync applies.

- An edit saves only the fields you change. A description, port or enabled flag set by hand
  stays after every later sync.
- A hostname, or variables a sync sets, are replaced by the next sync applied after your edit,
  even one that started earlier.
- An edit of a host or group that a sync removed meanwhile answers `404 Not Found` and never
  brings it back. A sync that still lists the name adds a new host or group without your
  earlier edits.
- When a sync is applying a large result, an edit waits up to 10 seconds. After that it answers
  `409 Conflict` with "this inventory is busy with a sync or another change; nothing was saved,
  try again", and nothing is saved. Retry the edit. Through the API, this answer carries the error
  `code` `inventory-busy`; retry only a `409` with that code.
- Creating or renaming a host or group onto a name the inventory already has answers `409 Conflict`
  without that code. Choose another name.

<a id="per-source-sync-behavior" style="scroll-margin-top: 7rem"></a>

## Choose refresh and merge settings

These settings belong to individual cloud sources. A VCS inventory does not gain
automatic Git refresh from this table: use **Sync from VCS**, then check its result
before launching jobs that need repository changes. Constructed inventories have
their own rebuild and cache behavior, described below.

The inventory file is authoritative. Each successful VCS sync removes the hosts and
groups the file no longer lists, so a deleted VM stops being targeted and a host leaves
a keyed group that disappeared. Keep every host and group in the file: a VCS inventory
refuses hand edits that the next sync would undo, as
[Edit hosts and groups of a VCS inventory](#edit-hosts-and-groups-of-a-vcs-inventory)
describes. Hosts and groups a cloud source owns are left to that source's **Overwrite**
setting.

| Setting | Effect |
|---|---|
| **Update on launch** | Enabled sources refresh before jobs use this inventory. A recent successful sync within the cache timeout can skip that refresh; a failed or canceled sync never does. A launch waits for a sync of the source that is still in progress. The default is on. |
| **Cache timeout** | Seconds for which a successful source sync is considered fresh. Set it to `0` to refresh on every launch. |
| **Overwrite** | After a successful sync, remove hosts/groups owned by this source that disappeared from its result. A successful empty result can remove all of that source's rows. Failed discovery leaves them unchanged. |
| **Overwrite variables** | Replace a host's variables, including manually added keys. With it off, merge variables; synced values win on conflicting keys. |
| **Sync verbosity** | Increase diagnostic output when investigating a problem, then check **Syncs**. |

Avoid overlapping host/group names when sources must remain independent. Discovery can
update an existing name and adopt a previously unowned row; a manually created name is
not guaranteed protection from later overwrite pruning.

### When an update-on-launch sync fails

> [!WARNING]
> A failed or canceled refresh does **not** fail the job automatically. The job is released
> and uses stored hosts from the last successful source sync. A sync requested more than 30
> minutes ago also stops holding the job. Check the job's inventory-refresh warning before
> trusting that its targets were freshly discovered.

The warning names each affected source, gives a short reason (the sync failed, was
canceled, did not finish within 30 minutes or could not be requested) and the last
successful refresh, or says that it has never synced and contributed no hosts. The warning
does not repeat the sync's output; open the source's sync history for the details. It appears above the job's tabs and at
the start of its output, wherever the job runs. A source whose sync could not be started at
all is named too; its own status stays as it was, so the job's warning is where that shows.

<details>
<summary>Refresh warnings in the API and notifications</summary>

The job API exposes `inventory-sync-warnings`, including each source's ID/name, the short
reason, and `last-successful-sync-at` (null when there is none). Notifications sent by the template
carry the warning in `warnings` and `extra.inventory_sync_warnings`. A channel subscribed
only to failures will not receive a successful job's warning. Check the job or sync history
when you need to establish which inventory was used.

</details>

## Edit hosts and groups of a VCS inventory

A VCS inventory takes its hosts and groups from its repository file. Change them in the file
and run **Sync from VCS**. The API answers `409 Conflict` to these writes, for every host and
group of the inventory, including those a cloud source owns:

- adding a host or a group;
- adding a host to a group, including one it is already in;
- moving a group under another parent;
- renaming a host or a group;
- changing a host's hostname or variables.

These edits stay open:

- enabling or disabling a host;
- a host's or group's description, a host's port and a group's variables;
- deleting a host or a group, and removing a host from a group.

An update that resends the values already stored is accepted. Values are compared as the API
returns them, so resending the variables you read is not a change. A resent parent is still
checked: a group whose stored parent belongs to another inventory answers `400` when nothing
else in the request is refused, and renaming it answers `409` first.

If a sync changed a host's hostname or variables, or a group's parent, after you read it, an
update that resends the old value answers `409`, as long as the sync saved its change before
the update read the row. Retry without those fields, or read the row again first.

### What a sync does with the hosts and groups

A successful sync reconciles the inventory with the hosts and groups its parsed output yields:

- When no row of that name exists at the sync's lookup, it adds a host or group back as a new
  row. A host gets the file's hostname and variables, is enabled, uses port 22, and has no
  description and no source owner. A group gets its name, no description or variables and no
  source owner, and a parent only when the parsed inventory gives it exactly one parent group,
  not counting `all`. Earlier hand settings on such a row are gone.
- It restores the memberships its parsed effective groups call for, nested groups included.
- It removes hosts and groups the file does not list and no cloud source owns.

To confirm the result, check the host, group or membership itself. **Syncs** shows the sync's
own output.

### Clear a group's kept parent

When the file stops giving a group exactly one parent group and that parent stays in the
inventory, the group keeps it, and a VCS inventory does not let you move it by hand.

1. Delete the group through the API: `DELETE /api/v2/ansible/groups/{id}`. The inventory page
   offers no group actions on a VCS inventory.
2. Confirm the delete succeeded and the group is gone. Deleting a group also removes all of its
   host memberships and detaches the groups under it.
3. Run **Sync from VCS**. When no group of that name exists at the sync's lookup, the group comes
   back with a new ID and no description or variables.
4. Check the group, its parent and its memberships. The sync restores only the memberships and
   parent edges its parsed output gives, so a child group the file gives no single parent stays
   without one.

If the old parent was removed by the sync, the group already has no parent.

<a id="running-ad-hoc-commands" style="scroll-margin-top: 7rem"></a>

## Run an ad hoc command

1. Select **Run Command** on the inventory, or the terminal action for one host.
2. Choose a permitted module and arguments, the host limit, a machine credential and where
   it runs: the hosted capacity or one of your self-hosted agent pools. `command` and `shell` accept free-form arguments; other modules use key/value pairs.
3. Run it and check the normal job page for output, events and results.

This requires ad hoc command permission, which is separate from template execution.
The organization controls the module allowlist. Ad hoc jobs do not install repository
Galaxy requirements. Verify the target limit before running a command that changes machines.

<a id="deleting-an-inventory" style="scroll-margin-top: 7rem"></a>

## Delete an inventory

Choose **Delete** and read the dependency message before confirming. An ordinary
delete can be blocked by templates, jobs, sources or constructed inputs that reference it.

> [!WARNING]
> **Force Delete Everything** removes the inventory and dependent sources, templates,
> schedules, jobs/events and affected workflow steps. Constructed inventories lose this
> input. This is irreversible and requires organization Ansible management permission.
> Keep the inventory if you need its dependent records and history.

To delete through the API, use:

```text
DELETE /api/v2/ansible/inventories/<inventory-id>
```

For the destructive cascade, add `?force=true` to that endpoint. An ordinary delete
returns `409 Conflict` while dependencies block it. The API force request acts immediately;
it does not show the UI confirmation.

---
title: "Playbooks"
nav_order: 1
description: "Register repository playbooks, choose cached or fresh execution, verify sync and remove unused registrations."
covers:
  - "backend/internal/api/v2/handlers/ansible/**"
  - "core/repository/ansible_playbook*"
  - "core/services/vcs/**"
  - "frontend/src/pages/Ansible/**"
  - "frontend/src/components/ansible/**"
  - "backend/cmd/launcher/**"
  - "backend/internal/api/v2/handlers/runner_agent.go"
  - "backend/internal/services/ansiblefiles/**"
  - "core/services/ansible/playbook_sync.go"
capabilities: [
  {
    "id": "ansible-playbooks",
    "name": "Playbook registration and sync",
    "summary": "Register a playbook or bulk-import a repository, then choose the synced snapshot or a fresh capture at launch for execution.",
    "area": "ansible",
    "availability": "available",
    "limitations": "A playbook without a snapshot is synced before its job runs. Fresh mode captures branch HEAD at launch, not a pinned webhook commit.",
    "evidence": [
      "backend/internal/api/v2/handlers/ansible/playbook_discovery.go",
      "core/services/ansible/playbook_sync.go",
      "backend/cmd/launcher/main.go",
      "backend/internal/api/v2/handlers/runner_agent.go"
    ]
  }
]
---

# Managing Ansible playbooks

Register a repository file so you can use it in a job template. Choose a source mode to
control whether jobs use the last synced snapshot or a snapshot of the branch captured
when they launch.

![Playbooks page with search and filters above registrations showing their repository, file path, branch and sync status.](../images/playbooks-overview.png "Example playbooks. Use New Playbook for one file or Import from repository for several.")

## Before you start

For creation or import from the **Playbooks** page, you need organization-level Ansible
management permission and at least one project in the organization. Use a
[GitHub or Azure DevOps connection](../vcs/README.md) in that same organization with access
to the repository and branch containing your playbooks.

The Playbooks page and import wizard do not offer a project picker. Do not rely on a
particular default project. If placement matters, specify the project through the
[provider or API examples below](#automate-registrations).

### Prepare a repository file

A registration points to a playbook; it does not create its YAML. If you need a small file
to verify repository loading, commit this as `site.yml` on the branch you will register:

```yaml
- name: Verify repository playbook loading
  hosts: localhost
  connection: local
  gather_facts: false
  tasks:
    - name: Confirm the playbook loaded
      ansible.builtin.debug:
        msg: Repository playbook loaded
```

This example runs in the job itself and changes no managed hosts. A successful task verifies
that the file loaded; it does not test connectivity or permissions on your target hosts.
Use your own playbook for the actual work. Collection dependencies belong in repository
`requirements.yml`; see [Galaxy collections](../../features/ansible/galaxy-collections.md).

| Interface | Use it for |
|---|---|
| Web interface | Register one file, discover several files for import and inspect sync results. |
| Terraform provider | Declare registrations with an explicit project, repository, file and source mode. |
| REST API | Register or bulk-import files, change source mode, request a sync and read its result. See [Automate registrations](#automate-registrations). |

<a id="source-modes" style="scroll-margin-top: 7rem"></a>

## Choose what a job runs

| Source mode | What runs |
|---|---|
| **Cached snapshot** (default) | Content captured by the last successful sync. A job keeps running from it when the VCS provider is unreachable. |
| **Fresh from remote** / **Fresh from VCS at runtime** | The selected branch's HEAD when the job is launched. The launch requests a capture and waits for it, so fresh mode needs repository access. Concurrent launches can share an in-progress capture of the same source. |

Fresh mode does not pin a job to the commit that triggered a webhook. Cached mode can
use an older snapshot while a new sync is still in progress. Check the intended commit
before launching work that depends on a particular revision.

Galaxy dependencies and playbook tasks can still need network access in either mode.

<details>
<summary>Snapshots on the hosted capacity and agent pools</summary>

Every job starts from a snapshot, wherever it runs. Snapshots are captured by a sync on the
hosted capacity, so a job never clones from your VCS provider, and a launcher of an agent pool
needs neither a route to it nor a VCS credential. If a cached playbook has no verified snapshot,
its launch requests a sync and the job waits for it. Each job uses the capture assigned to
that launch. If the sync fails or a newer capture replaces the assigned archive before the
job finishes retrieving it, Stackweaver reports that a new run is required. Start a new run
once a capture succeeds.

</details>

<a id="registering-a-single-playbook" style="scroll-margin-top: 7rem"></a>

## Register one playbook

1. Open **Playbooks** and select **New Playbook**.
2. Choose the **VCS Connection**, repository and branch.
3. Select the **Playbook Path** and check the generated **Name**, or enter your own name.
4. Under **Source**, choose **Cached snapshot (recommended)** or **Fresh from remote**.
5. Select **Create Playbook** and check that it appears on the Playbooks page.

![Create Playbook form with a repository, main branch, bootstrap playbook path and cached source selected.](../images/playbooks-register.png "Example registration ready to submit. The Name can be changed before creating the playbook.")

To prepare a cached revision before launching, open the playbook and select **Sync now**.
Wait for a successful sync, then check the commit on the playbook's source card. For an
end-to-end launch, continue with [your first Ansible job](../../get-started/your-first-ansible-job.md).

<a id="importing-many-playbooks-at-once" style="scroll-margin-top: 7rem"></a>

## Import several playbooks

1. On **Playbooks**, select **Import from repository**.
2. Choose the connection, repository and branch.
3. Use **Directory Filter** if needed, then select files under **Playbook Files**.
   Already registered files are disabled and identify their existing registration.
4. Choose **Source Mode** and import up to 200 files at a time.
5. Read the per-file results. Some files can be created while others fail; correct the
   reported failures and retry those files.

![Import wizard with two new playbook files selected and existing registrations checked and disabled.](../images/playbooks-import.png "Example repository: two files selected for import. The other three are already registered.")

New registrations queue a sync, so an import result does not prove content is already
synced. Check the eventual sync status before relying on a cached revision. Repeating an
import skips registrations already present for the same project, connection, repository,
branch and path. Files with colliding names receive disambiguated names; check the result.

<a id="picking-a-playbook-directly-in-a-job-template" style="scroll-margin-top: 7rem"></a>

## Pick a file while creating a template

In a job template's playbook field, choose **Registered** for an existing playbook or
**From repository** to select a connection, repository, branch and **Playbook File**.

Saving the template reuses an existing registration or creates one if needed. New registrations
through this path default to cached mode. Canceling the form does not register the selected file.

<a id="reading-a-playbook" style="scroll-margin-top: 7rem"></a>

## Read a playbook's page

Open a playbook from the **Playbooks** page. Its page answers four questions in order: where
the file comes from, which commit jobs run, how its jobs have gone and what uses it.

![Playbook page with a source card, three status tiles, a section bar and the job templates that use the playbook.](../images/playbooks-detail.png "Example playbook. The source card shows the commit jobs run; the tiles and sections show how its jobs went.")

| Part | What it shows |
|---|---|
| Source card | The repository and file path, the branch, the sync state (**Synced**, **Syncing** or **Sync failed**) and the snapshot (**Cached** with its size, or **Fresh at launch**). Below them, the commit jobs run, with its message and author. The repository, file, branch and commit each open on GitHub or Azure DevOps. |
| Tiles | The running or last job, the pattern of recent results, and the next scheduled run. Select a tile to open its section. |
| **Used by** | Every job template that runs the playbook, with its last eight runs, its last status, its next run (a schedule, **On push to** a branch, or **Manual**) and **Launch**. |
| **Recent jobs** | The ten newest jobs with their status, host results, the commit each ran, start time and duration. **All jobs for this playbook** opens the Jobs list filtered to it. |
| **Source** | The playbook file from the snapshot jobs run, with line numbers. Switch to **Outline** for a summary of its plays. Without a snapshot it shows the branch head. |
| **Variables** | The variables the file declares, their defaults and the templates that set each one. A warning names any template that does not set a required, prompted variable. |

When a recent job failed, a notice between the section bar and the section names it, with
**Open output**. Dismiss it to hide it in this browser until a newer job fails.

A banner appears above the source card when the source needs attention:

| Banner | What it means |
|---|---|
| Syncing | A sync is running. Jobs keep the current snapshot until it finishes. |
| The last sync failed | Jobs still run the previous snapshot, or capture the branch at launch if there is none. Read the error, then select **Retry sync**. |
| The branch has commits the synced copy does not | The branch moved on since the last sync. Select **Sync now** to run its head, or **Compare** to see the commits. |
| History changed since the synced copy | The branch was rewound or rewritten. Select **Sync now** to run its current head. |

The Jobs list keeps the playbook filter as a **Playbook** chip. Remove the chip to see every
job again.

<a id="finding-playbooks-on-the-overview-page" style="scroll-margin-top: 7rem"></a>

## Find a playbook or recover a failed sync

Search matches the name, description and file path. Filter by provider or sync status;
sort by name, creation time, last sync, provider or sync status. Sorting applies to the
whole list, not just the current page. Use **Clear filters** to reset the view.

| Sync state | What to do |
|---|---|
| **Syncing** | Wait for the result before expecting a new cached revision. |
| **Synced** | Check the commit and sync time when a specific revision matters. |
| **Sync failed** | Read the error from the status indicator or the playbook's banner. Check repository access, branch and path, then use **Retry sync** on the banner or **Sync now**. |

Playbook snapshots are limited to 32 MiB compressed. If a snapshot exceeds the limit,
reduce the repository content captured and sync it again before starting a new run.

An older cached snapshot can remain usable after a failed sync. A green result from an
import or an existing registration alone does not establish which revision a job ran.
The job's **Playbook source** event identifies the revision it ran. For a cached job it
names the snapshot commit and capture time. For a fresh job it names the commit captured
from the branch head when the job was launched. Checking branch HEAD yourself before launch
does not establish which revision the job ran, so check that event when a recorded revision
is required.

<a id="how-playbook-discovery-filters-files" style="scroll-margin-top: 7rem"></a>

## If the file is missing from discovery

Discovery lists YAML candidates by path conventions; it does not validate that every
candidate is an executable playbook. Check that the file is in the selected repository
and branch, then consider the exclusions below.

<details>
<summary>Excluded paths and repository listing limits</summary>

Role internals, variable and inventory directories, tests, hidden directories and dependency
files are excluded. Examples include `roles/`, `tasks/`, `group_vars/`, `inventories/`,
`.github/`, `requirements.yml` and cloud inventory plugin files. Both `.yml` and `.yaml`
files can be candidates outside excluded locations.

A very large GitHub repository can return a truncated file listing. If the form finds no
candidates, it offers a typed path. When it lists other candidates but omits your file,
use the registration operation in the [API explorer](/docs/api-reference/explorer), or
move the playbook to a discoverable path. Do not assume every form accepts arbitrary paths.

</details>

<a id="deleting-a-playbook" style="scroll-margin-top: 7rem"></a>

## Delete a registration

Choose **Delete** from the list or playbook detail page and review the confirmation.

Two things block the delete, and the dependency message names how many of each there are:

- **Job templates that use the playbook.** Point those templates at another playbook or
  delete them, then delete the registration again.
- **Jobs using the playbook that have not finished**, pending or running. Wait for them to
  finish, or cancel them from the job page, then delete the registration again.

Jobs that ran the playbook stay, with their output, host results and events. The job page
shows the playbook by the name it had when the job ran, marked **Deleted**, without a link.
Such a job cannot be relaunched; launch a new job from another playbook or template instead.
Schedules that synced the playbook stay without a playbook. The playbook's cached snapshot
and stored content are removed from object storage.

> [!WARNING]
> **Force Delete Everything** cancels the jobs using the playbook that have not finished, and
> also removes the dependent job templates with their jobs and events, schedules that target
> the playbook, and workflow steps that run those templates. Jobs that ran the playbook
> without one of those templates stay. This cannot be undone. It requires playbook write
> access and organization-level Ansible management permission.

## Automate registrations

### Declare a playbook with Terraform

Configure the [Stackweaver provider](../terraform-provider.md) with your host, token and
organization. Add this resource to `playbooks.tf`, supplying existing project and
VCS connection IDs from that organization:

```hcl
variable "project_id" { type = string }
variable "vcs_connection_id" { type = string }

resource "stackweaver_ansible_playbook" "baseline" {
  project_id        = var.project_id
  name              = "Production baseline"
  vcs_connection_id = var.vcs_connection_id
  vcs_repository    = "example-platform/operations"
  vcs_branch        = "main"
  playbook_path     = "site.yml"
  source_mode       = "cached"
}
```

Replace the repository, branch and path with your own, review the plan, then apply it.
The resource registers a file; it does not launch a job. Check the registration's sync
status and cached commit before using it. Changing `source_mode` to `fresh` updates the
registration. If it already exists outside Terraform, set `PLAYBOOK_ID` to the existing
registration's ID and import it before managing it with this resource.

```bash
terraform import stackweaver_ansible_playbook.baseline "$PLAYBOOK_ID"
```

### Register and sync through the API

Configure the environment as in [Using the API](../../architecture/using-the-api.md). Save
this as `playbook.json`, replacing the project and connection IDs and repository details:

```json
{
  "data": {
    "type": "ansible-playbooks",
    "attributes": {
      "name": "Production baseline",
      "vcs-repository": "example-platform/operations",
      "vcs-branch": "main",
      "playbook-path": "site.yml",
      "source-mode": "cached"
    },
    "relationships": {
      "project": {"data": {"type": "projects", "id": "<project-id>"}},
      "vcs-connection": {"data": {"type": "vcs-connections", "id": "<connection-id>"}}
    }
  }
}
```

```bash
curl --fail --silent --show-error --request POST \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  --header "Content-Type: application/vnd.api+json" \
  --data @playbook.json \
  "$STACKWEAVER_API_URL/api/v2/organizations/$STACKWEAVER_ORGANIZATION/ansible/playbooks"
```

Creation returns `201 Created` with the playbook ID in `data.id`; its initial sync can
still be pending. Set `PLAYBOOK_ID` to that ID. Request another sync when needed:

```bash
curl --fail --silent --show-error --request POST \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  "$STACKWEAVER_API_URL/api/v2/ansible/playbooks/$PLAYBOOK_ID/actions/sync"
```

`202 Accepted` means the sync was queued. Read `GET /api/v2/ansible/playbooks/{id}` until
`data.attributes.last-sync-status` reports its result, then check `cached-commit` for cached
execution. The same response reports `cached-commit-subject` and `cached-commit-author` for
that commit, and `snapshot-current`, which is `true` when the snapshot was captured from the
playbook's current repository, branch and path. To update the source mode, send
`PATCH /api/v2/ansible/playbooks/{id}` with this body:

```json
{
  "data": {
    "type": "ansible-playbooks",
    "attributes": {"source-mode": "fresh"}
  }
}
```

The current playbook edit dialog has no source-mode selector.

### Compare the branch and read the synced file

Compare the branch head with the snapshot jobs run:

```bash
curl --fail --silent --show-error \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  "$STACKWEAVER_API_URL/api/v2/ansible/playbooks/$PLAYBOOK_ID/source-status"
```

The answer is in `meta.source-status`: `state`, `branch`, `snapshot-commit`, `head-commit`,
`ahead-by`, `behind-by` and `checked-at`, with a `reason` when the state is `unknown`.

| `state` | Meaning |
|---|---|
| `current` | The branch head is the snapshot's commit. |
| `ahead` | The branch has `ahead-by` commits the snapshot does not. |
| `rewound` | The snapshot has `behind-by` commits the branch head does not, for example after the branch was reset. |
| `diverged` | The branch has commits the snapshot does not, and the snapshot has commits the branch does not. |
| `unknown` | The provider could not be asked or did not answer; `reason` says why. |
| `not-applicable` | The playbook has no repository or no published snapshot, or uses fresh mode. |

Read the playbook file as jobs run it:

```bash
curl --fail --silent --show-error \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  "$STACKWEAVER_API_URL/api/v2/ansible/playbooks/$PLAYBOOK_ID/snapshot-file"
```

The file is in `meta.snapshot-file` with its `path`, `commit`, `content` and `size-bytes`.
This reads the stored snapshot, so it works while the VCS provider is unreachable. The route
answers `404 Not Found` when the playbook has no published snapshot, and
`422 Unprocessable Entity` for a file over 1 MiB.

To list the job templates that use a playbook, add `filter[playbook-id]=$PLAYBOOK_ID` to
`GET /api/v2/organizations/{organization}/ansible/job-templates`. Each job template reports
`recent-runs`, its eight newest runs with a sliced launch counted once, or `null` when you may
read the template but not its jobs. Each job reports `source-commit`, the commit it ran.

### Import several files through the API

Save this as `playbooks-import.json`, replacing the identifiers and repository details.
Include only paths that exist on the selected branch; this example registers two files.

```json
{
  "data": {
    "type": "ansible-playbooks",
    "attributes": {
      "project-id": "<project-id>",
      "vcs-connection-id": "<connection-id>",
      "repository": "example-platform/operations",
      "branch": "main",
      "source-mode": "cached",
      "playbooks": [
        {"path": "site.yml", "name": "Production baseline"},
        {"path": "playbooks/bootstrap.yml", "name": "Bootstrap hosts"}
      ]
    }
  }
}
```

```bash
curl --fail --silent --show-error --request POST \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  --header "Content-Type: application/vnd.api+json" \
  --data @playbooks-import.json \
  "$STACKWEAVER_API_URL/api/v2/organizations/$STACKWEAVER_ORGANIZATION/ansible/playbooks/actions/bulk-import"
```

Expect HTTP `200`, a `data` array of registrations, and `meta.created`, `meta.skipped`,
`meta.failed` and `meta.failed-rows`. Inspect failures even when the HTTP request succeeds,
then retry only the affected files. New registrations still need a successful sync before
their cached content is ready. The limit is 200 files per request. Use the
[API explorer](/docs/api-reference/explorer) for complete operation schemas.

---
title: "Workspace settings"
description: "Edit workspace settings through UI, Terraform or API and verify source, state and automation consequences."
covers:
  - "frontend/src/pages/WorkspaceDetail.tsx"
  - "frontend/src/components/workspace/EditWorkspaceDialog*"
  - "backend/internal/api/v2/handlers/terraform/workspaces.go"
capabilities: [
  {
    "id": "workspace-settings",
    "name": "Workspace settings",
    "summary": "Change a workspace name, working directory, OpenTofu version and execution settings without recreating it.",
    "area": "opentofu",
    "availability": "available",
    "limitations": "Changing repository or branch points existing state at different configuration. Review state-affecting changes carefully.",
    "evidence": [
      "backend/internal/api/v2/handlers/terraform/workspaces.go",
      "backend/internal/api/v2/handlers/terraform/workspace_update_parity_test.go",
      "frontend/src/pages/WorkspaceDetail.tsx"
    ]
  }
]
---

# Edit workspace settings

Update a workspace in place instead of recreating it. Review what the next run will
execute before changing its configuration source, working directory, engine version or
automation settings.

> [!WARNING]
> Changing a repository, branch or working directory can point existing state at different
> configuration. It does not move state to another workspace. Review a fresh plan before
> applying, especially when auto-apply is enabled.

## Edit through the UI

1. Open the intended workspace and choose **Edit** in its header.
2. Change the required fields. Check the repository, branch and working directory together.
3. Review any source-change warning. The absence of a warning does not prove a change is safe.
4. Choose **Update Workspace**, reopen the dialog and confirm the stored values.
5. Queue a reviewable plan when ready. Check the resulting configuration before approving apply.

![Edit Workspace dialog with source settings, working directory and execution/automation controls.](./images/workspace-edit.png)

The maintained example uses synthetic data. No settings are saved during capture.

## Decide what needs a plan or additional review

| Setting | Consequence |
|---|---|
| Name and description | Change identification. A rename changes name-based links and API addressing. |
| Connection, repository, branch, working directory | Choose the configuration read by future work; compare it against existing state. |
| OpenTofu version | Changes the engine used for runs. Check configuration, provider and state compatibility. **Inherit** clears the workspace's own version, so it runs its project's, its organization's or the installation default; the hint under the control names that version and where it comes from. |
| Auto-queue | Controls automatic runs from repository pushes. |
| Auto-apply | Can apply successful plans without a manual approval. |
| Allow destroy plans | Permits destroy operations to be queued; turning it off does not disable other run types. |
| Allow force delete | Permits deleting the workspace despite active infrastructure. This does not destroy that infrastructure. |
| Execution mode and agent pool | Inherit the project's and organization's defaults, or choose remote execution on the organization's hosted capacity, local execution, or agent execution on an agent pool of your own; confirm the pool's launchers have the required access. A mode you choose, remote included, applies even when the project defaults to an agent pool. |
| Run image and identity binding | Choose the image the workspace's runs execute in and the identity binding they use, or inherit them from the project, organization or platform. See [Run images and execution environments](../../user-guides/launchers/run-images-and-execution-environments.md). |
| Run timeout | Set separately with **Run Timeout > Edit**. UI uses hours; the API stores seconds. |

Changing settings does not retroactively rewrite the configuration of work already running.
Avoid overlapping execution while switching a workspace's source, pool or run image.

## Manage settings with Terraform

Configure the [Stackweaver provider](../../user-guides/terraform-provider.md). Update the
resource already managing this workspace; do not create a second one for an existing workspace:

```hcl
resource "stackweaver_workspace" "production" {
  name               = "production"
  organization       = "example-platform"
  description        = "Production infrastructure"
  working_directory  = "environments/production"
  execution_mode     = "remote"
  auto_apply         = false
  allow_destroy_plan = false
}
```

Retain the resource's VCS settings, project and other managed values. If adopting an
existing workspace, import its ID first, using the resource address in your configuration:

```bash
terraform import stackweaver_workspace.production ws-replace-with-id
terraform plan -out=workspace.tfplan
terraform apply workspace.tfplan
```

Apply only the reviewed plan. A rename or execution-setting change is not a request to
recreate infrastructure. The `tfe_workspace` alias supports the corresponding workspace
fields; check the installed provider's schema for optional settings. The platform-specific
run timeout is described separately in [Run timeouts](./run-timeout.md).

## Update through the API

Use a token with workspace write permission. Set the API origin and workspace ID, and read
the current record first:

```bash
curl --fail-with-body \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  "$STACKWEAVER_API_URL/api/v2/workspaces/$WORKSPACE_ID"
```

For this example, save `workspace-update.json` with the intended current directory and
replace its ID with `WORKSPACE_ID`:

```json
{
  "data": {
    "type": "workspaces",
    "id": "ws-replace-with-id",
    "attributes": {
      "description": "Production infrastructure",
      "working-directory": "environments/production",
      "auto-apply": false,
      "allow-destroy-plan": false
    }
  }
}
```

An update changes only the attributes it sends. Leave `working-directory` or `description`
out to keep the stored value, or send `""` to clear it; a cleared working directory runs at
the repository root.

```bash
curl --fail-with-body --request PATCH \
  --header "Authorization: Bearer $STACKWEAVER_TOKEN" \
  --header 'Content-Type: application/vnd.api+json' \
  --data-binary @workspace-update.json \
  "$STACKWEAVER_API_URL/api/v2/workspaces/$WORKSPACE_ID"
```

Read back the resource and check the directory, automation flags and any other values you
changed. Use the [API explorer](/docs/api-reference/explorer) for the complete schema and
[Path filters](./vcs-path-filtering.md) for trigger-only settings. Repository YAML does not
replace these platform settings.

## Verify the next run

Check that the next run used the intended repository revision, directory, engine, run image and
pool. Review the resource changes and verify auto-apply/destroy policies before applying.
If the result is unexpected, stop further automatic work, correct the settings and inspect
state before another attempt. A source warning does not automatically migrate or repair state.

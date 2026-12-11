# Run a first OpenTofu workspace

Follow the rules in https://stackweaver.sh/agent-setup/start.md throughout. Guide: https://stackweaver.sh/docs/get-started/your-first-opentofu-workspace.md

The example uses OpenTofu's built-in `terraform_data` resource, so it creates no cloud infrastructure and needs no cloud credentials.

## 1. Check what the person has

Ask, and stop until each is in place:

- An installation they can sign in to, and an organization where they may create workspaces. They can make one with **Create Organization** on the organization list.
- A repository connected to Stackweaver through the GitHub App or Azure DevOps: https://stackweaver.sh/docs/user-guides/vcs/github-app.md or https://stackweaver.sh/docs/user-guides/vcs/azure-devops.md
- A branch they control, separate from production configuration.

## 2. Add the configuration

With the person's agreement, save the guide's `main.tf` as `examples/first-workspace/main.tf` in that repository, commit it and push it to the chosen branch.

## 3. Create the workspace

Ask which way they prefer:

- **In the UI.** Walk them through the guide's "Create the workspace in the UI" steps: name `first-workspace`, working directory `examples/first-workspace`, remote execution, auto-apply off.
- **As code.** Use https://stackweaver.sh/agent-setup/provider.md to set up the provider, then the guide's `stackweaver_workspace` example in a separate management directory. `oauth_token_id` is the Stackweaver VCS connection's UUID, read from the guide's `vcs-connections` request, never a GitHub installation ID or a token.

## 4. Plan, then apply only if asked

1. The person queues a run with **New run** and **Plan & Apply**, or **Plan Only** to only look.
2. Check the plan: one `terraform_data.hello` to add and a `greeting` output. Stop on anything else, such as cloud resources, deletions or replacements.
3. Only when the person confirms, they choose **Apply Plan**. Afterwards `greeting` is `Hello from Stackweaver`.

## Before you hand over

If the run stays queued or fails, use the guide's troubleshooting table and **View Raw Output**. Point the person at workspace variables for real configurations: https://stackweaver.sh/docs/user-guides/opentofu/managing-workspace-variables.md

# Manage Stackweaver as code

Follow the rules in https://stackweaver.sh/agent-setup/start.md throughout. Guide: https://stackweaver.sh/docs/user-guides/terraform-provider.md

The `vhco-pro/stackweaver` provider manages Stackweaver itself: projects, workspaces, teams and other platform objects. It does not install Stackweaver; use https://stackweaver.sh/agent-setup/install.md for that.

## 1. Credentials

1. Ask the person for the installation's hostname and the organization name.
2. They create an API token under **Settings > API Tokens** with the permissions they need, and export it as `TFE_TOKEN` in their own shell or CI secret store. Never ask them to paste it into the chat, and never write it into a file.
3. Set `hostname` explicitly in the provider block. The provider's default host is not a self-hosted installation.

## 2. A small configuration

1. In a separate management directory, write the guide's `main.tf` with the person's hostname and organization: the `stackweaver` provider and one `stackweaver_project`.
2. Ask the person to choose a provider version compatible with their Stackweaver release from https://registry.terraform.io/providers/vhco-pro/stackweaver/latest/docs, pin it, and keep the dependency lock file in version control.

## 3. Plan, then apply only if asked

1. Run `terraform init` and `terraform plan`, or `tofu` for both.
2. Show the plan. Stop if it proposes a deletion or replacement nobody expected.
3. Run `terraform apply` only when the person confirms, then `terraform state show stackweaver_project.platform`, and ask them to check that the project appears under **Projects**.

## Existing Terraform Cloud configurations

The provider also accepts `tfe_*` resource names for the resources it supports. Moving state from Terraform Cloud is a separate migration: follow https://stackweaver.sh/docs/user-guides/opentofu/migrating-from-terraform-cloud.md and never point existing state at a new host and apply it blindly.

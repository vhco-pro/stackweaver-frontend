# Set up Stackweaver

Stackweaver is a self-hosted platform for infrastructure as code. It plans and applies OpenTofu, runs Ansible jobs, stores state and run history, and serves a Terraform Enterprise compatible API, so `terraform` and `tofu` with a `cloud` block work against it. These instructions are for a coding agent working with a person.

## Rules for every step

- Read the linked guide before you act on it. The guides are the source of truth; use only the commands, values and settings they show.
- Ask the person before you change their machine, cluster, repository or Stackweaver organization, and before anything that deletes data, such as removing volumes, a namespace, a workspace or state.
- Never paste a password, API token or private key into the chat, a log or a file committed to Git. When a command prints a credential, let the person run it themselves.
- Stop and explain when something the guide expects is missing, instead of working around it.

## 1. Find out where the person is

Ask which of these they want, unless they already said:

1. **Install Stackweaver** on a Linux host with Docker Compose, or on Kubernetes with Helm: https://stackweaver.sh/agent-setup/install.md
2. **Run a first OpenTofu workspace** on an installation they can already sign in to: https://stackweaver.sh/agent-setup/first-workspace.md
3. **Manage Stackweaver as code** with the `vhco-pro/stackweaver` Terraform provider: https://stackweaver.sh/agent-setup/provider.md

Fetch the matching file and follow it. They chain: an install ends by offering the first workspace.

## Learn more

The full documentation is served as Markdown under https://stackweaver.sh/docs/, for example https://stackweaver.sh/docs/README.md. https://stackweaver.sh/llms.txt lists the main pages.

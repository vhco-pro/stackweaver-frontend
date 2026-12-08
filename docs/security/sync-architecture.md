---
title: "Satellite publication"
description: "Understand the satellite publication path, signing identities, enforced checks and limits of the public audit evidence."
covers:
  - ".github/workflows/sync-*.yml"
  - ".github/workflows/bump-core.yml"
---

<!-- Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details. -->

# Understand satellite publication

Stackweaver's public component repositories receive selected source from a private monorepo.
A release-bot opens a sync pull request; a separate reviewer App can approve it and request
a squash merge. The satellite then builds and publishes its own releases.

Use this page to distinguish the source-publication boundary from the artifact-signing
boundary. For commands that verify a deployed image or chart, use
[Verify a release](./verifying-releases.md).

```mermaid
flowchart TD
  A[Private monorepo source] --> B[Release App opens signed sync PR]
  B --> C[Reviewer App checks eligible PR metadata]
  C --> D[Review and repository merge requirements]
  D --> E[Satellite squash commit]
  E --> F[Tagged satellite release workflow]
  F --> G[Image or chart plus signed attestations]
```

<details>
<summary>Diagram legend: which identity signs what?</summary>

- The release App creates the sync PR. Its PR-head commit uses the monorepo sync workflow's
  Sigstore identity.
- The reviewer App creates an automated approval. That approval is not a human review.
- A squash merge creates a new commit. Its signature is separate from the PR head's signature.
- The satellite release workflow signs its artifact and publishes attestations for that digest.

</details>

## Trust boundaries

**Public source and private development.** You can inspect the satellite's source, PR history
and workflows. The shared `core/` module and upstream review records are not publicly
readable. Auditors can request access under NDA at [contact@vhco.pro](mailto:contact@vhco.pro).
Public artifact provenance identifies the satellite build; it does not by itself prove
which private monorepo change was reviewed.

**Two Apps and GitHub permissions.** `stackweaver-release-bot` writes sync branches and PRs.
`stackweaver-pr-reviewer` approves eligible PRs and requests auto-merge. They use separate App
credentials because a PR author cannot supply its own required approval.

| App | Observed repository permissions | Purpose |
|---|---|---|
| Release bot | Contents write, pull requests write, administration read, metadata read | Publish the sync branch and PR. |
| PR reviewer | Contents write, pull requests write, metadata read | Approve and request squash auto-merge. |

The reviewer has no workflow-write or administration permission in the checked App metadata.
These scopes are separate from conditions in the automation. A compromised App credential
can be used outside that workflow, so the workflow's author/branch checks do not prove that
an attacker would need both App keys. Repository rules and the App's actual permissions
remain part of the boundary.

## What the approval workflow checks

The public `auto-approve-sync.yml` starts on `workflow_run` when a pull request check
completes: `CodeQL` in every satellite except Helm, and `Chart lint` in Helm. A
`workflow_run` workflow always runs the version on the default branch, so a pull request
cannot change the workflow that approves it. The job runs only when all of these match:

1. The completed check ran for a `pull_request` event and succeeded.
2. The check is the satellite's own `codeql.yml`, or `chart-lint.yml` in Helm.
3. The tested branch is in the satellite itself, not a fork, and starts with `sync/`.

The job does not check out or execute PR source. It reads only GitHub API data. Before it
mints a reviewer token, a guard step requires all of the following and fails otherwise:

- Exactly one open, non-draft PR from `stackweaver-release-bot[bot]` targets `main` from
  that branch, and its head is the exact commit the check tested.
- The full changed-file list is complete and touches no path under `.github/workflows/`,
  on either side of a rename.
- The PR did not change while the guard read it.

The approval step checks the PR again before and after it posts the approval. If the PR
changed, it dismisses the approval and does not request a merge. Squash auto-merge is
requested only for the verified head commit. These checks run in the automation; a
compromised App credential can still be used outside it.

The nine public satellites use the same auto-approval workflow, apart from the check that
starts it in Helm. Workflow edits need explicit maintainer scrutiny, including whether the
final approval and merge steps are prevented from running. Matching text in a workflow is
not proof of that control flow.

## What repository protection enforces

A review requirement and required status checks are separate settings. The protection
snapshots checked on 26 October 2026, and on 6 November 2026 for the launcher, show:

| Satellites | Approving reviews | Required status check | Dismiss stale reviews |
|---|---|---|---|
| API, Frontend, Orchestrator, Ansible runner, Zitadel init, Secrets init | 1 | Component CodeQL analysis | Yes |
| OpenTofu runner, Launcher | 1 | Go CodeQL analysis | No |
| Helm | 1 | None configured in branch protection | Yes |

All nine checked protections apply to administrators and disable force pushes and branch
deletion. These observations describe the checked configuration, not an immutable promise.
Read the current rules for the repository you are assessing; do not assume that every lint,
test or release scan is a required merge check, or that settings are identical across satellites.
Additional repository rulesets can impose further requirements.

Sync jobs use per-component concurrency groups and retain running jobs. They check for an
existing sync PR or published sync branch before retrying publication. This reduces duplicate
publication work; it is not a guarantee of a fixed release time.

## Inspect public evidence

With GitHub CLI access to public repositories, choose the satellite you want to inspect.
The [repository map](../architecture/repositories.md) lists the components; the OpenTofu
job image is `vhco-pro/stackweaver-opentofu-runner` and the launcher is
`vhco-pro/stackweaver-launcher`.

```bash
REPO=vhco-pro/stackweaver-api

# Read the full workflow, including conditions on later approval/merge steps.
gh api "repos/${REPO}/contents/.github/workflows/auto-approve-sync.yml" \
  --jq '.content' | base64 --decode

# Inspect recent sync PRs and their resulting merge commits.
gh pr list --repo "$REPO" --state merged \
  --author app/stackweaver-release-bot --limit 5 \
  --json number,headRefName,headRefOid,mergeCommit,url

# Read the Apps' published permission declarations.
gh api apps/stackweaver-release-bot --jq '.permissions'
gh api apps/stackweaver-pr-reviewer --jq '.permissions'
```

Expect the job conditions and the guard step described above, and check that a failed guard
stops the approval and merge steps. App metadata describes declared permissions; it does not prove which installations
or tokens had access at the time of a specific merge. Follow
[sync-signature verification](./verifying-releases.md#verify-a-sync-commit) to verify a selected
PR head's signer.

## Inspect maintainer evidence

The protection lookup below needs suitable repository access. For fine-grained tokens,
GitHub requires **Administration: read**. It can fail for an ordinary external reader even
when the repository is public.

```bash
REPO=vhco-pro/stackweaver-api

gh api "repos/${REPO}/branches/main/protection" --jq '{
  reviews: .required_pull_request_reviews.required_approving_review_count,
  dismiss_stale: .required_pull_request_reviews.dismiss_stale_reviews,
  checks: (.required_status_checks.contexts // []),
  admins: .enforce_admins.enabled,
  force_push: .allow_force_pushes.enabled,
  deletions: .allow_deletions.enabled
}'

# Inspect additional active repository rulesets as part of the assessment.
gh api "repos/${REPO}/rulesets" --jq '.[] | {id, name, enforcement}'
```

Compare the result with the selected repository's expected policy. A `403` or `404` alone
cannot distinguish missing permission from missing configuration. Ask a maintainer for a
dated export when you cannot inspect the settings yourself.

App-installation lookup authenticates as the relevant App. It does not list both Apps for
an ordinary reader. For an audit, request separate evidence of installation, token scope,
upstream reviews, credential handling and applicable bypass actors. Public workflow/source
checks alone cannot establish those facts.

## What to retain for an audit

Keep the repository and commit, workflow revision, PR head and squash commit, protection/ruleset
snapshot, App permission evidence and verified artifact digest together. Separate source
observations from private maintainer assertions and artifact-level verification results.

Do not infer a human review from an App approval, or infer uncompromised code from a valid
signature. Use [OSPS evidence](./osps-baseline-compliance.md) for the control mapping and
[release verification](./verifying-releases.md) for artifact checks. Report a suspected
security problem through [the private reporting policy](https://github.com/vhco-pro/stackweaver-frontend/security/policy).

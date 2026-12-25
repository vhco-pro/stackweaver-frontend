// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { Terminal, Globe, Code, GitFork, GitBranch, GitPullRequest, GitCommitHorizontal, User } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getVcsCommitUrl, getVcsBranchUrl, getVcsPullRequestUrl } from '@/lib/vcs';
import type { Run, Workspace } from '@/api/client';
import { metaIconTone } from '@/lib/metaChip';
import { MetaChip } from './MetaChip';

interface RunSourceDisplayProps {
  run: Run;
  workspace?: Workspace; // Optional workspace info for constructing commit links
  /** Pass `contents` to let the chips join a parent flex row. */
  className?: string;
}

type DisplaySource = 'cli' | 'ui' | 'vcs' | 'api';

const TRIGGERS: Record<DisplaySource, { icon: LucideIcon; label: string; tone: string }> = {
  cli: { icon: Terminal, label: 'CLI', tone: metaIconTone.trigger },
  ui: { icon: Globe, label: 'UI', tone: metaIconTone.trigger },
  api: { icon: Code, label: 'API', tone: metaIconTone.trigger },
  vcs: { icon: GitFork, label: 'VCS', tone: metaIconTone.vcs },
};

const iconClass = 'h-3.5 w-3.5 shrink-0';

/** The trigger a configuration version's source names. */
function configurationTrigger(cvSource: string): DisplaySource {
  if (cvSource === 'tfe-vcs') return 'vcs';
  if (cvSource === 'tfe-cli') return 'cli';
  if (cvSource === 'tfe-ui') return 'ui';
  return 'api';
}

/**
 * Who queued the run. The run's own source says it: a person in the UI, an API caller, or a
 * configuration version (a VCS push or pull request). A configuration version's source names the
 * trigger of a run queued from it, and tells a CLI upload apart from other API callers. An API
 * that does not report the run's source leaves the configuration version's to decide.
 */
function runTrigger(runSource: string | undefined, cvSource: string | undefined): DisplaySource | null {
  switch (runSource) {
    case 'tfe-ui':
      return 'ui';
    case 'tfe-api':
      return cvSource === 'tfe-cli' ? 'cli' : 'api';
    case 'tfe-configuration-version':
      return cvSource ? configurationTrigger(cvSource) : 'api';
    default:
      return cvSource ? configurationTrigger(cvSource) : null;
  }
}

/**
 * How a run was triggered, as meta chips: "via CLI", "via UI", "via API", or "via VCS" followed by
 * the pull request, source branch, commit and committer when the run came from a VCS capture.
 */
export function RunSourceDisplay({ run, workspace, className }: RunSourceDisplayProps) {
  const displaySource = runTrigger(run.source, run['configuration-version-source']);
  if (!displaySource) {
    return null;
  }

  // The commit facts describe the configuration, so a VCS configuration keeps them whoever queued it.
  const isVcs = run['configuration-version-source'] === 'tfe-vcs';
  const commitHash = isVcs ? run['commit-hash'] : undefined;
  const committer = isVcs ? run.committer : undefined;
  const committerName = committer?.replace(/\s+<[^<>]*>$/, '') || committer;
  const prNumber = isVcs ? run['pr-number'] : undefined;
  const sourceBranch = isVcs ? run['source-branch'] : undefined;

  const repo = workspace?.vcs_repository;
  const provider = workspace?.vcs_provider ?? '';
  const account = workspace?.vcs_account_name;
  const prUrl = repo && prNumber ? getVcsPullRequestUrl(provider, repo, prNumber, account) : null;
  const branchUrl = repo && sourceBranch ? getVcsBranchUrl(provider, repo, sourceBranch, account) : null;
  const commitUrl = repo && commitHash ? getVcsCommitUrl(provider, repo, commitHash, account) : null;

  const trigger = TRIGGERS[displaySource];
  const TriggerIcon = trigger.icon;

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <MetaChip icon={<TriggerIcon className={cn(iconClass, trigger.tone)} />} title={`Triggered via ${trigger.label}`}>
        via {trigger.label}
      </MetaChip>
      {prNumber != null && prNumber > 0 && (
        <MetaChip
          href={prUrl}
          title={prUrl ? `Open pull request #${prNumber}` : `Pull request #${prNumber}`}
          icon={<GitPullRequest className={cn(iconClass, metaIconTone.pullRequest)} />}
        >
          #{prNumber}
        </MetaChip>
      )}
      {sourceBranch && (
        <MetaChip
          href={branchUrl}
          title={branchUrl ? `Open branch ${sourceBranch}` : `Branch ${sourceBranch}`}
          icon={<GitBranch className={cn(iconClass, metaIconTone.vcs)} />}
        >
          <span className="font-mono">{sourceBranch}</span>
        </MetaChip>
      )}
      {commitHash && (
        <MetaChip
          href={commitUrl}
          title={commitUrl ? `Open commit ${commitHash.slice(0, 7)}` : `Commit ${commitHash.slice(0, 7)}`}
          icon={<GitCommitHorizontal className={cn(iconClass, metaIconTone.commit)} />}
        >
          <span className="font-mono">{commitHash.slice(0, 7)}</span>
        </MetaChip>
      )}
      {committer && (
        <MetaChip
          title={committerName === committer ? 'Committer' : `Committer: ${committer}`}
          icon={<User className={cn(iconClass, metaIconTone.person)} />}
        >
          {committerName}
        </MetaChip>
      )}
    </div>
  );
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The playbook's source, the one place the page shows git data, as the design lab's direction E lays
 * it out: the file bar (repository / path, then branch, sync state and snapshot) and the commit line
 * (the commit jobs run, its subject and author). The repository, path, branch and commit are links
 * to the provider; they carry no external-link icon and the card has no separate "View on" action
 * (owner decision of 2026-12-13).
 */

import { RepositoryRename, RepositoryStatusNotice } from '@/components/vcs/RepositoryStatusNotice';
import { CheckCircle2, ChevronRight, CircleX, FolderGit2, GitBranch, GitCommitHorizontal, Loader2, RefreshCw, Tag } from 'lucide-react';
import type { AnsiblePlaybook } from '@/api/ansible';
import { Card } from '@/components/ui/card';
import { LFSPointerNotice, SubmoduleList } from '@/components/vcs/CaptureContentDetails';
import type { CaptureContent } from '@/lib/captureContent';
import { currentRepository, linkedRepository, getVcsBranchUrl, getVcsCommitUrl, getVcsFileUrl, getVcsProviderIcon, getVcsRepoUrl } from '@/lib/vcs';
import { cn } from '@/lib/utils';
import { commitRunText, formatBytes, formatRelativeTime, isFreshMode, shortSha, updateAtStart } from './model';
import { pillBase, pillPlain, pillTone } from './pillStyle';
import { pageText } from './pageText';

// On a phone every fact in the meta row is a 44 px target, so branch, sync state and snapshot keep
// one line and one top.
const metaTall = 'max-sm:min-h-11';
const link = 'hover:underline underline-offset-2';

function SyncStatePill({ playbook, syncing }: { playbook: AnsiblePlaybook; syncing: boolean }) {
  if (syncing) {
    return (
      <span className={cn(pillBase, pillTone.run, metaTall)}>
        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
        Syncing
      </span>
    );
  }
  switch (playbook.last_sync_status) {
    case 'successful':
      return (
        <span className={cn(pillBase, pillTone.ok, metaTall)}>
          <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
          Synced
        </span>
      );
    case 'failed':
      return (
        <span className={cn(pillBase, pillTone.fail, metaTall)}>
          <CircleX aria-hidden="true" className="h-3.5 w-3.5" />
          Sync failed
        </span>
      );
    default:
      return (
        <span className={cn(pillBase, pillTone.idle, metaTall)}>
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
          Never synced
        </span>
      );
  }
}

function SnapshotPill({ playbook }: { playbook: AnsiblePlaybook }) {
  const fresh = isFreshMode(playbook);
  const size = formatBytes(playbook.cached_size_bytes);
  return (
    <span
      className={cn(pillBase, pillPlain, metaTall)}
      title={fresh ? 'Jobs get the latest version from Git before they run' : 'Jobs run a snapshot stored at sync time, not a fresh clone'}
    >
      {fresh ? 'Fresh at launch' : size ? `Cached · ${size}` : 'Cached'}
    </span>
  );
}

/** The submodules the snapshot holds, folded, and the notice about its Git LFS pointers. */
function SnapshotContent({ content }: { content: CaptureContent }) {
  const { submodules, lfsPointerCount } = content;
  return (
    <div className="space-y-2 border-t border-slate-200 px-4 py-2.5 max-sm:px-3.5 dark:border-white/8" data-testid="snapshot-content">
      {submodules.length > 0 && (
        <details className="group">
          <summary className={`flex w-fit cursor-pointer list-none items-center gap-2 rounded ${pageText.bodySm} text-slate-700 max-sm:min-h-11 dark:text-slate-300 [&::-webkit-details-marker]:hidden`}>
            <FolderGit2 aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            {`Submodules: ${submodules.length}`}
            <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground group-open:rotate-90" />
          </summary>
          <div className="pb-1 pl-6 pt-2">
            <SubmoduleList submodules={submodules} />
          </div>
        </details>
      )}
      {lfsPointerCount > 0 && <LFSPointerNotice count={lfsPointerCount} />}
    </div>
  );
}

interface SourceCardProps {
  playbook: AnsiblePlaybook;
  syncing: boolean;
  snapshotMissing: boolean;
  organization: string;
  onChooseRepository: () => void;
  /** What the published snapshot holds beside the repository's own files. */
  content?: CaptureContent | null;
  /** The snapshot was captured from a tag with the configured branch name. */
  fromTag?: boolean;
}

export function SourceCard({ playbook, syncing, snapshotMissing, content, fromTag, organization, onChooseRepository }: SourceCardProps) {
  const notice = (
    <RepositoryStatusNotice status={playbook.vcs_status} account={playbook.vcs_account_name}
      organization={organization} onChooseRepository={onChooseRepository} />
  );
  if (!playbook.vcs_connection_id || !playbook.vcs_repository) {
    return (
      <Card className={`px-4 py-3 ${pageText.control} text-muted-foreground`} data-testid="source-card">
        {playbook.vcs_status === 'detached' ? (
          <>
            {notice}
            <p className="mt-2 text-foreground">{currentRepository(playbook)}</p>
            <RepositoryRename configured={playbook.vcs_repository} current={playbook.vcs_repository_current} />
          </>
        ) : 'No repository: this playbook is not connected to version control.'}
        {playbook.playbook_path && <span className={`ml-1 font-mono ${pageText.mono} text-foreground`}>{playbook.playbook_path}</span>}
      </Card>
    );
  }

  const provider = playbook.vcs_provider ?? '';
  const account = playbook.vcs_account_name;
  const repo = currentRepository(playbook);
  const linkName = linkedRepository(playbook);
  const branch = playbook.vcs_branch || 'main';
  const commit = playbook.cached_commit ?? '';
  const repoUrl = getVcsRepoUrl(provider, linkName, account);
  const branchUrl = getVcsBranchUrl(provider, linkName, branch, account);
  const fileUrl = getVcsFileUrl(provider, linkName, branch, playbook.playbook_path, account, commit || null);
  const commitUrl = commit ? getVcsCommitUrl(provider, linkName, commit, account) : null;
  const cut = playbook.playbook_path.lastIndexOf('/') + 1;
  const dir = playbook.playbook_path.slice(0, cut);
  const file = playbook.playbook_path.slice(cut);
  const runText = snapshotMissing ? null : commitRunText(playbook);
  const subject = playbook.cached_commit_subject;
  const author = playbook.cached_commit_author;

  const branchChip = cn(
    `inline-flex h-[26px] min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-slate-300 bg-white/75 px-2.5 ${pageText.mono} text-slate-900`,
    'dark:h-7 dark:border-white/14 dark:bg-white/5 dark:text-slate-300',
    metaTall,
  );

  return (
    <Card className="overflow-hidden" data-testid="source-card">
      {notice}
      <div className={`flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3 ${pageText.control} max-sm:flex-col max-sm:flex-nowrap max-sm:items-stretch max-sm:px-3.5`}>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 max-sm:flex-col max-sm:flex-nowrap max-sm:items-stretch max-sm:gap-0.5" title={`${repo}/${playbook.playbook_path}`}>
          <span className="flex min-w-0 max-w-full items-center gap-1.5">
            <span className="shrink-0">{getVcsProviderIcon(provider, 'h-4 w-4')}</span>
            {repoUrl ? (
              <a href={repoUrl} target="_blank" rel="noopener noreferrer" className={cn(`inline-flex min-w-0 items-center overflow-hidden font-mono ${pageText.mono} tracking-[-0.01em] dark:tracking-normal max-sm:min-h-11`, link)}>
                <span className="truncate">{repo}</span>
              </a>
            ) : (
              <span className={`truncate font-mono ${pageText.mono} tracking-[-0.01em] dark:tracking-normal`}>{repo}</span>
            )}
            <span className="shrink-0 text-slate-400 max-sm:hidden dark:text-slate-500">/</span>
          </span>
          <a
            href={fileUrl ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(`flex min-w-0 max-w-full items-center font-mono ${pageText.mono} tracking-[-0.01em] text-foreground dark:tracking-normal max-sm:min-h-11`, link)}
            title={commit ? `${playbook.playbook_path} at ${shortSha(commit)}` : playbook.playbook_path}
          >
            <span className="min-w-0 truncate max-sm:text-muted-foreground">{dir}</span>
            <span className="shrink-0" data-testid="source-file-name">{file}</span>
          </a>
        </div>
        <RepositoryRename configured={playbook.vcs_repository} current={repo} />
        <div className="flex min-w-0 max-w-full flex-nowrap items-center gap-2 sm:ml-auto" data-testid="source-meta">
          {fromTag ? (
            <span className={branchChip} title={`The last snapshot came from the tag ${branch}`}>
              <Tag aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-mono text-xs">{branch}</span>
              <span className="shrink-0 text-xs text-muted-foreground">tag</span>
            </span>
          ) : branchUrl ? (
            <a href={branchUrl} target="_blank" rel="noopener noreferrer" className={cn(branchChip, 'hover:border-slate-400 dark:hover:border-white/25')} title={`Branch ${branch}`}>
              <GitBranch aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-mono text-xs">{branch}</span>
            </a>
          ) : (
            <span className={branchChip}>
              <GitBranch aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-mono text-xs">{branch}</span>
            </span>
          )}
          <SyncStatePill playbook={playbook} syncing={syncing} />
          {!snapshotMissing && <SnapshotPill playbook={playbook} />}
        </div>
      </div>
      {runText && (
        <div className={`flex items-center gap-x-3.5 border-t border-slate-200 px-4 py-2.5 ${pageText.bodySm} text-slate-700 max-sm:px-3.5 dark:border-white/8 dark:text-slate-300`} data-testid="commit-line">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 max-sm:flex-col max-sm:items-stretch max-sm:flex-nowrap">
            <span className="flex min-w-0 max-w-full items-center gap-2">
              <GitCommitHorizontal aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
              {commitUrl ? (
                <a
                  href={commitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn('inline-flex shrink-0 items-center rounded-md bg-slate-900/5 px-1.5 py-px font-mono text-xs text-foreground dark:bg-white/6 max-sm:min-h-11 max-sm:min-w-11', link)}
                  title={`Commit ${commit}`}
                >
                  {shortSha(commit)}
                </a>
              ) : (
                <span className="shrink-0 rounded-md bg-slate-900/5 px-1.5 py-px font-mono text-xs text-foreground dark:bg-white/6">{shortSha(commit)}</span>
              )}
              {subject && <span className="min-w-0 truncate" title={subject}>{subject}</span>}
            </span>
            <span className="inline-flex flex-wrap items-center gap-x-1.5 text-muted-foreground max-sm:text-xs">
              {author && <span>by {author}</span>}
              <span data-testid="commit-run-text">
                {author && '· '}
                {runText.kind === 'runs-this' && `jobs run this, synced ${formatRelativeTime(playbook.cached_at)}`}
                {runText.kind === 'synced-before-change' && 'synced before the source changed'}
                {runText.kind === 'fresh' && `jobs ${updateAtStart(playbook)}; last updated ${formatRelativeTime(playbook.cached_at)}`}
              </span>
            </span>
          </div>
        </div>
      )}
      {!snapshotMissing && content && <SnapshotContent content={content} />}
    </Card>
  );
}

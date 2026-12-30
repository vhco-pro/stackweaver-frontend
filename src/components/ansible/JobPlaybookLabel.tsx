// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useNavigate } from 'react-router-dom';
import { FileCode } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { MetaChip } from '@/components/runs/MetaChip';
import { metaIconTone } from '@/lib/metaChip';
import { inlineLink } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import type { JobPlaybookState } from './jobPlaybook';

interface JobPlaybookLabelProps {
  state: JobPlaybookState;
  orgName: string;
  /** `header` is the compact line under the job title; `detail` is the Playbook row of the details card. */
  variant: 'header' | 'detail';
}

/**
 * The playbook a job ran, as the job page shows it: a link while the playbook exists, and the
 * recorded name marked as deleted once it is gone. It never links to a playbook that does not
 * exist.
 */
export function JobPlaybookLabel({ state, orgName, variant }: JobPlaybookLabelProps) {
  const navigate = useNavigate();
  const openPlaybook = state.kind === 'linked'
    ? () => { void navigate(`/app/${orgName}/ansible/playbooks/${state.id}`); }
    : undefined;
  const deletedTitle = 'The playbook this job ran has been deleted. The job keeps its history.';
  const deletedBadge = state.kind === 'deleted' && state.name && (
    <Badge
      variant="outline"
      className="shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-700 dark:text-amber-400"
    >
      Deleted
    </Badge>
  );
  const name = state.kind === 'adhoc' ? 'Ad hoc command'
    : state.kind === 'deleted' ? state.name || 'Deleted playbook'
      : state.kind === 'linked' ? state.name : state.name || 'Unknown';

  if (variant === 'header') {
    return (
      <MetaChip
        title={state.kind === 'deleted' ? deletedTitle : `Playbook: ${name}`}
        icon={<FileCode className={cn('h-3.5 w-3.5 shrink-0', metaIconTone.playbook)} aria-hidden="true" />}
        onClick={openPlaybook}
        trailing={deletedBadge}
        className={openPlaybook ? 'min-h-11 md:min-h-0' : undefined}
      >
        {name}
      </MetaChip>
    );
  }

  if (openPlaybook) {
    return (
      <button
        type="button"
        onClick={openPlaybook}
        className={cn(inlineLink, 'max-sm:flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center max-sm:text-left')}
      >
        <span className="break-all">{name}</span>
      </button>
    );
  }

  if (state.kind === 'deleted') {
    return (
      <span className="flex flex-wrap items-center gap-1.5" title={deletedTitle}>
        <span className="break-all text-muted-foreground">{name}</span>
        {deletedBadge}
      </span>
    );
  }

  return (
    <span className="flex items-center gap-1.5">
      <span className="break-all">{name}</span>
    </span>
  );
}

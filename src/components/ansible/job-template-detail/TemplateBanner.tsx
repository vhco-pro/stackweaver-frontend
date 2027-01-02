// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The job template banner, as the design lab draws it: only for a disabled template or a playbook
 * whose last sync failed. It says what a launch runs and links to the playbook, which owns the error.
 */

import { AlertTriangle, Edit, FileCode2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { shortSha } from '@/components/ansible/playbook-detail/model';
import type { TemplateBannerCase } from './model';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';

export function TemplateBanner({
  banner,
  orgName,
  playbookId,
  onEdit,
  canEdit,
}: {
  banner: TemplateBannerCase;
  orgName: string;
  playbookId: string;
  onEdit: () => void;
  canEdit: boolean;
}) {
  const disabled = banner.kind === 'disabled';
  let detail: React.ReactNode;
  switch (banner.kind) {
    case 'disabled':
      detail = 'Launch, schedules and push launches start no jobs until it is enabled.';
      break;
    case 'sync-failed-current':
      detail = (
        <>
          Jobs from this template still run <span className="font-mono">{shortSha(banner.commit)}</span>. The playbook page has the error.
        </>
      );
      break;
    case 'sync-failed-no-snapshot':
      detail = 'Jobs update from Git at start until a sync succeeds. The playbook page has the error.';
      break;
    case 'sync-failed-fresh':
      detail = 'Jobs update from Git at start. The playbook page has the error.';
      break;
  }
  return (
    <div
      role="status"
      data-testid="template-banner"
      className="flex items-start gap-3 rounded-[14px] border border-amber-500/35 bg-amber-500/[0.08] px-3.5 py-3"
    >
      <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="min-w-0 flex-1">
        <p className="font-[650]">{disabled ? 'This template is disabled' : "The playbook's last sync failed"}</p>
        <p className={cn("mt-0.5 text-slate-600 dark:text-slate-300", textScale.control)}>{detail}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {disabled ? (
            canEdit && (
              <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={onEdit}>
                <Edit aria-hidden="true" className="mr-2 h-4 w-4" />
                Enable in Edit
              </Button>
            )
          ) : (
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" asChild>
              <Link to={`/app/${orgName}/ansible/playbooks/${playbookId}`}>
                <FileCode2 aria-hidden="true" className="mr-2 h-4 w-4" />
                Open playbook
              </Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

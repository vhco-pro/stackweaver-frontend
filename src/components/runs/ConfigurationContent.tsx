// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, FolderGit2 } from 'lucide-react';
import { configurationVersionsApi } from '@/api/client';
import { CaptureContentDetails } from '@/components/vcs/CaptureContentDetails';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { captureContentOf } from '@/lib/captureContent';
import { metaChipActionClass, metaChipClass, metaIconTone } from '@/lib/metaChip';
import { cn } from '@/lib/utils';

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The submodules and Git LFS pointers of the configuration a run uses, as a chip that opens the list. It
 * shows nothing when the configuration has neither, or when the API does not report them.
 */
export function ConfigurationContent({ configurationVersionId }: { configurationVersionId: string | undefined }) {
  const { data: version } = useQuery({
    queryKey: ['configuration-version', configurationVersionId],
    queryFn: () => configurationVersionsApi.get(configurationVersionId!),
    enabled: !!configurationVersionId,
    // What the capture recorded arrives with its archive, and does not change after that.
    refetchInterval: (query) => (query.state.data?.attributes.status === 'fetching' ? 3000 : false),
  });
  const content = captureContentOf(version?.attributes);
  if (!content) return null;

  const summary = [
    content.submodules.length > 0 && counted(content.submodules.length, 'submodule'),
    content.lfsPointerCount > 0 && counted(content.lfsPointerCount, 'Git LFS pointer'),
  ].filter(Boolean).join(', ');
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          data-testid="configuration-content"
          aria-label={`Configuration: ${summary}`}
          title="Show what the configuration holds"
          className={cn(metaChipClass, metaChipActionClass)}
        >
          <FolderGit2 className={cn('h-3.5 w-3.5 shrink-0', metaIconTone.vcs)} />
          <span className="min-w-0 truncate">{summary}</span>
          <ChevronDown className="h-3 w-3 opacity-60" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Configuration</DialogTitle>
          <DialogDescription>What the capture of the repository holds for this run&apos;s plan and apply.</DialogDescription>
        </DialogHeader>
        <CaptureContentDetails content={content} />
      </DialogContent>
    </Dialog>
  );
}

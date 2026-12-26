// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { CapturedSubmodule, CaptureContent } from '@/lib/captureContent';

export function SubmoduleList({ submodules }: { submodules: CapturedSubmodule[] }) {
  return (
    <ul className="space-y-1.5 text-xs">
      {submodules.map((s) => (
        <li key={s.path} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-all font-mono text-foreground">{s.path}</span>
          <span className="min-w-0 break-all text-muted-foreground">{s.repository}</span>
          <span className="font-mono text-muted-foreground" title={s.commit}>{s.commit.slice(0, 7)}</span>
        </li>
      ))}
    </ul>
  );
}

export function LFSPointerNotice({ count }: { count: number }) {
  return (
    <p className="text-xs text-muted-foreground">
      {count === 1 ? '1 file is a Git LFS pointer.' : `${count} files are Git LFS pointers.`} LFS content is not
      fetched: jobs and runs see the pointer files.
    </p>
  );
}

/** The submodules a capture cloned and its notice about Git LFS pointers. */
export function CaptureContentDetails({ content }: { content: CaptureContent }) {
  return (
    <div className="space-y-3">
      {content.submodules.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{`Submodules: ${content.submodules.length}`}</p>
          <SubmoduleList submodules={content.submodules} />
        </div>
      )}
      {content.lfsPointerCount > 0 && <LFSPointerNotice count={content.lfsPointerCount} />}
    </div>
  );
}

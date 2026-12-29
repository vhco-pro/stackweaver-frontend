// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** Source: the playbook file jobs run, at full height, or its plays as an outline. */

import { Loader2, Server, Shield } from 'lucide-react';
import { YamlViewer } from '@/components/code/YamlViewer';
import { Card } from '@/components/ui/card';
import { shortSha } from './model';
import { playOutline } from './playbookFile';
import type { PlaybookFileView } from './usePlaybookFile';
import { pageText } from './pageText';

/** Lines in the file, not counting the empty line after a final newline. */
function lineCount(content: string): number {
  return content.replace(/\n$/, '').split('\n').length;
}

const tag = 'inline-flex items-center gap-1 rounded-md border border-gray-200 px-1.5 py-0.5 text-xs dark:border-white/10';

export function SourceSection({
  path,
  file,
  loading,
  error,
  view,
}: {
  path: string;
  file?: PlaybookFileView;
  loading: boolean;
  error: Error | null;
  view: 'source' | 'outline';
}) {
  const plays = file && view === 'outline' ? playOutline(file.content) : [];
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-slate-200 px-[18px] pb-3 pt-3.5 dark:border-white/8">
        <span className={`font-mono ${pageText.bodySm} font-[650]`}>{path.split('/').pop()}</span>
        {file && (
          <span
            className={`${pageText.bodySm} font-medium text-muted-foreground`}
            data-testid="source-origin"
            title={file.source === 'snapshot' ? 'The snapshot jobs run' : 'Read live from the branch head: no snapshot is published'}
          >
            {lineCount(file.content)} lines · YAML · at{' '}
            {file.source === 'snapshot' ? (
              <>
                {shortSha(file.commit)}
                <span className="sr-only">, the snapshot jobs run</span>
              </>
            ) : (
              <>the head of {file.ref}</>
            )}
          </span>
        )}
      </div>
      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="px-4 py-6 text-sm text-muted-foreground" data-testid="source-unavailable">
          The file is not available here: {error.message}{error.message.endsWith('.') ? '' : '.'}
        </p>
      ) : view === 'source' ? (
        <YamlViewer content={file?.content ?? ''} className="rounded-none border-0" maxHeight="none" />
      ) : (
        <ol className="divide-y divide-gray-200 dark:divide-white/5" aria-label="Plays">
          {plays.map((play, i) => (
            <li key={`${i}-${play.name}`} className="flex gap-3 px-4 py-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                {i + 1}
              </span>
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-medium">{play.name}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={tag}>
                    <Server aria-hidden="true" className="h-3 w-3" />
                    <span className="font-mono">{play.hosts || 'no hosts'}</span>
                  </span>
                  {play.become && (
                    <span className={tag}>
                      <Shield aria-hidden="true" className="h-3 w-3" />
                      become
                    </span>
                  )}
                  {play.serial && <span className={tag}>serial {play.serial}</span>}
                  {play.roles.map((role) => (
                    <span key={role} className={tag}>
                      role {role}
                    </span>
                  ))}
                  <span>
                    {play.taskCount} task{play.taskCount === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
            </li>
          ))}
          {plays.length === 0 && <li className="px-4 py-6 text-sm text-muted-foreground">The file holds no plays to outline.</li>}
          <li className="px-4 py-2 text-xs text-muted-foreground">Outline read from the file in the browser.</li>
        </ol>
      )}
    </Card>
  );
}

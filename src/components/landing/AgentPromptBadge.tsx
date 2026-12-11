// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { GradientButton } from '@/components/ui/gradient-button';
import { brandById, type Brand, type BrandPolicy } from '@/lib/brands';
import { cn } from '@/lib/utils';
import { AGENT_PROMPT, AGENT_SETUP_URL } from './agentPrompt';

type CopyState = 'idle' | 'copied' | 'denied';

/** Coding agents shown in the pill, best known first, since a phone shows only the first few. Each shows only when its brand policy allows. */
const AGENT_BRANDS = ['claude', 'openai', 'cursor', 'perplexity', 'windsurf', 'cline'] as const;

/** Display names in the "works with" description; OpenAI's coding agent is Codex. */
const AGENT_NAMES: Record<string, string> = { claude: 'Claude', openai: 'Codex' };

/** The strip shows at most this many logos. */
const MAX_LOGOS = 6;

/**
 * Below `sm`, each logo after the first few hides at a viewport width where the pill would no
 * longer fit beside the hero's padding: the pill is about 232px plus 28px for the first chip and
 * 20px for each overlapping one, and the hero keeps 48px of padding. Classes are written out in
 * full so Tailwind sees them. The description still names every agent.
 */
const NARROW_HIDE = ['max-[327px]:hidden', 'max-[327px]:hidden', 'max-[347px]:hidden', 'max-[367px]:hidden'];
const PHONE_HIDE = 'max-sm:hidden';

/**
 * Mark size in pixels per brand, so every logo reads at the same visual weight in its 28px chip: a
 * solid, square mark is drawn smaller than an open or narrow one. Artwork is cropped to its own
 * bounds (see src/assets/brands/SOURCES.md), so these sizes compare like for like.
 */
const OPTICAL_SIZE: Record<string, number> = { claude: 16, openai: 14, cursor: 14, perplexity: 14, windsurf: 17, cline: 15 };
const DEFAULT_SIZE = 15;

/** "Claude, Codex and Cursor": the names joined the way a sentence lists them. */
function listNames(brands: readonly Brand[]): string {
  const names = brands.map(brand => AGENT_NAMES[brand.id] ?? brand.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

/**
 * "Copy prompt for agents": one click puts a one-line prompt on the clipboard that sends a coding
 * agent to Stackweaver's agent runbooks. A strip of agent logos follows the label, each shown only
 * when its owner's policy allows it (frontend/src/lib/brands.ts); the names are read out as the
 * button's description instead of as alt text per logo. A denied clipboard shows the prompt so it
 * can be copied by hand.
 */
export function AgentPromptBadge({ className, brandPolicy = 'permitted' }: { className?: string; brandPolicy?: BrandPolicy }) {
  const [state, setState] = useState<CopyState>('idle');
  const describedBy = useId();
  const brands = AGENT_BRANDS.map(id => brandById(id, brandPolicy)).filter((brand): brand is Brand => brand !== undefined).slice(0, MAX_LOGOS);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const copy = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(AGENT_PROMPT);
      setState('copied');
      timer.current = setTimeout(() => { setState('idle'); }, 2000);
    } catch {
      // Insecure origins have no clipboard and a browser may refuse the write.
      setState('denied');
    }
  };

  const copied = state === 'copied';

  return (
    <div className={cn('flex flex-col items-center', className)}>
      <GradientButton
        emphasis="secondary"
        onClick={() => { void copy(); }}
        aria-describedby={brands.length > 0 ? describedBy : undefined}
        className="w-auto h-11 rounded-full pl-2 pr-2 text-sm font-medium [--sw-ring-radius:9999px] transition-transform duration-150 ease-out motion-safe:active:scale-[0.97]"
      >
        <span className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-full transition-colors duration-150',
              copied
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-gradient-to-br from-blue-500/15 via-indigo-500/15 to-purple-500/15 text-indigo-600 dark:from-blue-400/25 dark:via-indigo-400/25 dark:to-purple-400/25 dark:text-indigo-200',
            )}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-3.5 w-3.5" />}
          </span>
          <span className={cn('min-w-[10.5rem] text-left', brands.length === 0 && 'pr-3')}>{copied ? 'Copied' : 'Copy prompt for agents'}</span>
          {brands.length > 0 && (
            <span aria-hidden="true" className="flex items-center pl-0.5">
              {brands.map((brand, index) => (
                <span
                  key={brand.id}
                  className={cn(
                    'relative flex h-7 w-7 items-center justify-center rounded-full bg-white ring-2 ring-white shadow-[inset_0_0_0_1px_rgb(15_23_42/0.08)] dark:bg-slate-800 dark:ring-slate-900 dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]',
                    index > 0 && '-ml-2',
                    NARROW_HIDE[index] ?? PHONE_HIDE,
                  )}
                  style={{ zIndex: brands.length - index, fontSize: OPTICAL_SIZE[brand.id] ?? DEFAULT_SIZE }}
                >
                  <BrandIcon brand={brand} />
                </span>
              ))}
            </span>
          )}
        </span>
      </GradientButton>
      {brands.length > 0 && <span id={describedBy} className="sr-only">Works with {listNames(brands)}</span>}

      <p aria-live="polite" className="sr-only">{copied ? 'Prompt copied to the clipboard.' : ''}</p>

      {state === 'denied' && (
        <div role="status" className="mt-3 w-full max-w-xl rounded-xl border border-amber-300/70 bg-amber-50/90 p-3 text-left text-sm text-amber-900 backdrop-blur-md dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100">
          <p className="mb-2">Your browser did not allow copying. Copy this prompt into your agent:</p>
          <code className="block select-all break-words rounded-lg bg-white/80 px-3 py-2 font-mono text-xs text-slate-900 dark:bg-slate-950/60 dark:text-gray-100">
            {AGENT_PROMPT}
          </code>
          <a href={AGENT_SETUP_URL} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-6 items-center underline underline-offset-2">
            Read the instructions it points to
          </a>
        </div>
      )}
    </div>
  );
}

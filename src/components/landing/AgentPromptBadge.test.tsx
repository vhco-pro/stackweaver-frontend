// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentPromptBadge } from './AgentPromptBadge';
import { AGENT_PROMPT, AGENT_SETUP_URL } from './agentPrompt';

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

describe('AgentPromptBadge', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('copies the one-line agent prompt and shows Copied', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    render(<AgentPromptBadge />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt for agents' }));

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(AGENT_PROMPT);
    expect(screen.getByText('Prompt copied to the clipboard.')).toBeInTheDocument();
  });

  it('shows the prompt to copy by hand when the clipboard is denied', async () => {
    stubClipboard(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    render(<AgentPromptBadge />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt for agents' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('did not allow copying');
    expect(status).toHaveTextContent(AGENT_PROMPT);
    expect(screen.getByRole('link', { name: 'Read the instructions it points to' })).toHaveAttribute('href', AGENT_SETUP_URL);
  });

  it('shows the agent logos in order and names them in the description', () => {
    render(<AgentPromptBadge />);
    const button = screen.getByRole('button', { name: 'Copy prompt for agents' });
    expect(button).toHaveAccessibleDescription('Works with Claude, Codex, Cursor, Perplexity, Windsurf and Cline');
    const chips = [...button.querySelectorAll('[data-brand]')];
    expect(chips.map(el => el.getAttribute('data-brand'))).toEqual(['claude', 'openai', 'cursor', 'perplexity', 'windsurf', 'cline']);
    // A phone shows at most four, fewer on a narrow one, so the pill stays inside the hero.
    expect(chips.map(el => el.parentElement?.classList.contains('max-sm:hidden'))).toEqual([false, false, false, false, true, true]);
    expect(chips.slice(0, 4).map(el => [...(el.parentElement?.classList ?? [])].find(c => c.startsWith('max-[')))).toEqual(['max-[327px]:hidden', 'max-[327px]:hidden', 'max-[347px]:hidden', 'max-[367px]:hidden']);
  });

  it('drops the strip and its description when a collection shows no logos', () => {
    render(<AgentPromptBadge brandPolicy="none" />);
    const button = screen.getByRole('button', { name: 'Copy prompt for agents' });
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(button.querySelectorAll('[data-brand]')).toHaveLength(0);
  });

  it('points at a runbook the public site serves, which links its sibling runbooks', () => {
    const publicDir = resolve(__dirname, '../../../public');
    const runbook = (url: string) => readFileSync(resolve(publicDir, new URL(url).pathname.slice(1)), 'utf8');
    const start = runbook(AGENT_SETUP_URL);
    const linked = start.match(/https:\/\/stackweaver\.sh\/agent-setup\/[\w-]+\.md/g) ?? [];
    expect(linked.length).toBeGreaterThanOrEqual(3);
    for (const url of linked) expect(runbook(url)).toMatch(/^# /);
  });
});

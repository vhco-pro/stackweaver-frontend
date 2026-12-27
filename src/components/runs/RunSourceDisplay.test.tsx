// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Run } from '@/api/client';
import { RunSourceDisplay } from './RunSourceDisplay';

const run = (fields: Partial<Run>) => ({ id: 'run-1', ...fields }) as Run;
const recorded = { 'source-repository': 'acme/original', 'source-vcs-provider': 'github' } as const;

describe('RunSourceDisplay', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('names the trigger in one chip', () => {
    render(<RunSourceDisplay run={run({ 'configuration-version-source': 'tfe-cli' })} />);
    const chip = screen.getByTitle('Triggered via CLI');
    expect(chip.textContent).toBe('via CLI');
  });

  it('falls back to the run source without a configuration version', () => {
    render(<RunSourceDisplay run={run({ source: 'tfe-ui' })} />);
    expect(screen.getByTitle('Triggered via UI').textContent).toBe('via UI');
  });

  it.each([
    ['tfe-ui', 'tfe-vcs', 'UI'],
    ['tfe-api', 'tfe-vcs', 'API'],
    ['tfe-configuration-version', 'tfe-vcs', 'VCS'],
    ['tfe-api', 'tfe-cli', 'CLI'],
    ['tfe-configuration-version', 'tfe-api', 'API'],
  ] as const)('names who queued a %s run of a %s configuration version', (source, cvSource, label) => {
    render(<RunSourceDisplay run={run({ source, 'configuration-version-source': cvSource })} />);
    expect(screen.getByTitle(`Triggered via ${label}`).textContent).toBe(`via ${label}`);
  });

  it('keeps the commit of a VCS configuration on a run queued from the UI', () => {
    render(
      <RunSourceDisplay
        run={run({ ...recorded, source: 'tfe-ui', 'configuration-version-source': 'tfe-vcs', 'commit-hash': '7f3c9a1e0b2d' })}
      />,
    );
    expect(screen.getByTitle('Triggered via UI').textContent).toBe('via UI');
    expect(screen.getByTitle('Open commit 7f3c9a1').textContent).toBe('7f3c9a1');
  });

  it('renders nothing when the trigger is unknown', () => {
    const { container } = render(<RunSourceDisplay run={run({})} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the pull request, branch, commit and committer of a VCS run as separate chips', () => {
    render(
      <RunSourceDisplay
        run={run({
          ...recorded,
          'configuration-version-source': 'tfe-vcs',
          'pr-number': 42,
          'source-branch': 'feat/network-tags',
          'commit-hash': '7f3c9a1e0b2d4c6f',
          committer: 'alex.devries',
        })}
      />,
    );
    expect(screen.getByTitle('Triggered via VCS').textContent).toBe('via VCS');
    expect(screen.getByTitle('Open pull request #42').textContent).toBe('#42');
    expect(screen.getByTitle('Open branch feat/network-tags').textContent).toBe('feat/network-tags');
    expect(screen.getByTitle('Open commit 7f3c9a1').textContent).toBe('7f3c9a1');
    expect(screen.getByTitle('Committer').textContent).toBe('alex.devries');
  });

  it('shows only the name in a push committer chip and preserves the full identity in the tooltip', () => {
    const committer = 'Lena Fischer <lena.fischer@example.com>';
    render(<RunSourceDisplay run={run({ 'configuration-version-source': 'tfe-vcs', committer })} />);

    expect(screen.getByText('Lena Fischer')).toBeVisible();
    expect(screen.getByTitle(`Committer: ${committer}`).textContent).toBe('Lena Fischer');
    expect(screen.queryByText(committer)).not.toBeInTheDocument();
  });

  it('opens the recorded repository after the workspace has been relinked', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<RunSourceDisplay run={run({ ...recorded, 'configuration-version-source': 'tfe-vcs', 'pr-number': 42 })} />);
    fireEvent.click(screen.getByTitle('Open pull request #42'));
    expect(open).toHaveBeenCalledWith('https://github.com/acme/original/pull/42', '_blank', 'noopener,noreferrer');
  });

  it('opens a linked chip in a new tab without following the surrounding card link', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const onCardClick = vi.fn();
    render(
      <div onClick={onCardClick}>
        <RunSourceDisplay run={run({ ...recorded, 'configuration-version-source': 'tfe-vcs', 'pr-number': 42 })} />
      </div>,
    );
    fireEvent.click(screen.getByTitle('Open pull request #42'));
    expect(open).toHaveBeenCalledWith('https://github.com/acme/original/pull/42', '_blank', 'noopener,noreferrer');
    expect(onCardClick).not.toHaveBeenCalled();
  });

  it.each(['acme/original', undefined])('keeps VCS facts static without a recorded connection (%s)', (repository) => {
    render(<RunSourceDisplay run={run({ 'source-repository': repository, 'configuration-version-source': 'tfe-vcs', 'commit-hash': '7f3c9a1e0b2d' })} />);
    const chip = screen.getByTitle('Commit 7f3c9a1');
    expect(chip.tagName).toBe('SPAN');
  });
});

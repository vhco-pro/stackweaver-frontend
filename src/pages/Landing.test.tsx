// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins what the public landing page says and where it points: every GitHub link at the
// public organization, no claim the product does not ship, the two sections that explain
// compatibility and the license, and no hand-registered scroll listener.

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Landing from './Landing';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: null }) }));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', resolvedTheme: 'dark', setTheme: () => undefined }),
}));
vi.mock('@/components/gdpr/CookieConsent', () => ({ CookieConsent: () => null }));
const generated = vi.hoisted(() => ({ entry: null as string | null }));
vi.mock('@/lib/generatedPage', () => ({ startedOnGeneratedPage: (key: string) => key === generated.entry, markGeneratedPageShown: () => undefined }));

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
const LANDING_COMPONENTS = readdirSync(join(SRC, 'components/landing'))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
  .map((f) => `components/landing/${f}`);
const LANDING_SOURCES = ['pages/Landing.tsx', ...LANDING_COMPONENTS];
const LINK_SOURCES = [
  ...LANDING_SOURCES,
  'components/navigation/PublicNav.tsx',
  'components/layout/Footer.tsx',
  '../public/.well-known/security.txt',
];

const renderPage = () =>
  render(
    <MemoryRouter>
      <Landing />
    </MemoryRouter>
  );

describe('Landing: links', () => {
  it('points every GitHub link in the landing sources at the public organization', () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const file of LINK_SOURCES) {
      for (const url of read(file).match(/https?:\/\/github\.com\/[^\s'"`)<>]*/g) ?? []) {
        seen += 1;
        if (!/^https:\/\/github\.com\/vhco-pro(\/|$)/.test(url)) offenders.push(`${file}: ${url}`);
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it('gives security.txt a policy and the two contacts the public policy names', () => {
    const txt = read('../public/.well-known/security.txt');
    expect(txt).toMatch(/^Policy: https:\/\/github\.com\/vhco-pro\/stackweaver-frontend\/security\/policy$/m);
    expect(txt).toMatch(/^Contact: https:\/\/github\.com\/vhco-pro\/stackweaver-frontend\/security\/advisories\/new$/m);
    expect(txt).toMatch(/^Contact: mailto:contact@vhco\.pro$/m);
    expect(txt).toMatch(/^Expires: /m);
  });
});

describe('Landing: copy', () => {
  it('shows the tagline', () => {
    const { container } = renderPage();
    expect(container.textContent).toContain('Your one-stop shop for all infrastructure automation');
  });

  it('makes no claim the product does not ship', () => {
    const { container } = renderPage();
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/10x faster/i);
    expect(text).not.toMatch(/policy-as-code/i);
    expect(text).not.toMatch(/\bOPA\b/);
    expect(text).not.toMatch(/Sentinel/i);
    expect(text).not.toContain('Open Source Orchestration');
    expect(text).toContain('A look behind the login');
  });

  it('never presents Stackweaver as shipping or running the terraform binary', () => {
    const { container } = renderPage();
    const text = container.textContent ?? '';
    expect(text).toContain('Stackweaver itself does not ship or run the Terraform binary');
    const rest = text.replace('Stackweaver itself does not ship or run the Terraform binary', '');
    expect(rest).not.toMatch(/(ships?|runs?|bundles?|includes?|hosts?|manages?) (the )?terraform (binary|cli|runs?)/i);
    expect(rest).not.toMatch(/managed terraform/i);
  });
});

describe('Landing: Compatibility section', () => {
  it('presents the provider, what it covers, and that runs execute on OpenTofu', () => {
    const { container } = renderPage();
    const section = container.querySelector('#compat') as HTMLElement;
    expect(section).not.toBeNull();
    const s = within(section);
    expect(s.getByRole('heading', { level: 2 })).toHaveTextContent('Manage Stackweaver as code.');
    expect(s.getByRole('heading', { name: 'Both tools, one configuration' })).toBeInTheDocument();
    expect(s.getByRole('heading', { name: 'The CLI you already use' })).toBeInTheDocument();
    expect(s.getByRole('heading', { name: 'A standard API underneath' })).toBeInTheDocument();
    expect(section.textContent).toMatch(/playbooks, inventories, credentials and job templates/);
    expect(section.textContent).toMatch(/Runs execute on OpenTofu/);
    expect(section.textContent).toMatch(/terraform login stackweaver\.example\.com/);
  });

  it('frames Terraform Enterprise as a compatible API, never as a rival', () => {
    const { container } = renderPage();
    const text = (container.querySelector('#compat') as HTMLElement).textContent ?? '';
    expect(text).toMatch(/implements the Terraform Enterprise API/);
    expect(text).not.toMatch(/no TFE provider|unlike|instead of|replace|migrat|switch from|better than/i);
  });

  it('links to the provider guide, the Registry and the provider source', () => {
    const { container } = renderPage();
    const section = within(container.querySelector('#compat') as HTMLElement);
    expect(section.getByRole('link', { name: /Provider guide/ })).toHaveAttribute('href', '/docs/user-guides/terraform-provider');
    const registry = 'https://registry.terraform.io/providers/vhco-pro/stackweaver/latest/docs';
    expect(section.getByRole('link', { name: /Terraform Registry/ })).toHaveAttribute('href', registry);
    expect(section.getByRole('link', { name: 'vhco-pro/stackweaver' })).toHaveAttribute('href', registry);
    expect(section.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/vhco-pro/terraform-provider-stackweaver'
    );
  });

  it('opens the code card on the provider, with four tabs', () => {
    const { container } = renderPage();
    const section = within(container.querySelector('#compat') as HTMLElement);
    const tabs = section.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['provider', 'ansible', 'cloud', 'login']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(section.getByRole('tabpanel')).toHaveTextContent('source = "vhco-pro/stackweaver"');
  });
});

describe('Landing: License & Security section', () => {
  it('states the license as published, signed releases and where data lives', () => {
    const { container } = renderPage();
    const section = container.querySelector('#trust') as HTMLElement;
    expect(section).not.toBeNull();
    const text = section.textContent ?? '';
    expect(text).toMatch(/Business Source License 1\.1/);
    expect(text).toMatch(/as long as you do not offer it to others as a managed service/);
    expect(text).toMatch(/Apache 2\.0 within four years of its release/);
    expect(text).not.toMatch(/non-commercial|five years/i);
    expect(text).toMatch(/Sigstore/);
    expect(text).toMatch(/your database and your bucket/);
  });

  it('links to the published license and to the two security pages in the docs', () => {
    const { container } = renderPage();
    const section = within(container.querySelector('#trust') as HTMLElement);
    expect(section.getByRole('link', { name: 'Read the license' })).toHaveAttribute(
      'href',
      'https://github.com/vhco-pro/stackweaver-api/blob/main/LICENSE'
    );
    expect(section.getByRole('link', { name: 'Verify a release' })).toHaveAttribute('href', '/docs/security/verifying-releases');
    expect(section.getByRole('link', { name: 'Security overview' })).toHaveAttribute('href', '/docs/security');
  });
});

describe('Landing: structure', () => {
  it('has no roadmap section', () => {
    const { container } = renderPage();
    expect(container.querySelector('#roadmap')).toBeNull();
    expect(screen.queryByText('The Roadmap')).toBeNull();
    expect(read('pages/Landing.tsx')).not.toMatch(/roadmap/i);
  });

  it('registers no scroll listener in Landing or the landing components', () => {
    const offenders = LANDING_SOURCES.filter((f) => /addEventListener\(\s*['"]scroll['"]/.test(read(f)) || /onScroll=/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('plays the hero entrance on a page view that did not start on generated HTML', () => {
    generated.entry = null;
    const { container } = renderPage();
    expect(container.querySelector('[data-hero-description]')).toBeNull();
    expect(container.querySelector('[data-slot="typing-text"]')).not.toBeNull();
  });

  it('skips the hero entrance on the first page view after a generated page, and plays it after navigating', () => {
    // MemoryRouter gives its first entry the key `default`, as the browser router does with no state.
    generated.entry = 'default';
    try {
      const first = renderPage();
      const hero = first.container.querySelector('[data-hero-copy]');
      expect(hero?.querySelector('[data-hero-description]')?.textContent).toBe('The DevOps automation platform for managing infrastructure and configuration at scale.');
      expect(hero?.querySelector('h1')?.textContent).toBe('Stackweaver');
      expect(hero?.querySelector('h1 [style]')).toBeNull();
      first.unmount();
      const later = render(<MemoryRouter initialEntries={['/terms', '/']} initialIndex={1}><Landing /></MemoryRouter>);
      expect(later.container.querySelector('[data-hero-description]')).toBeNull();
    } finally {
      generated.entry = null;
    }
  });

  it('marks the stage the application renders as live', () => {
    const { container } = renderPage();
    expect(container.querySelector('[data-stage]')?.hasAttribute('data-stage-live')).toBe(true);
  });

  it('keeps the anchors the navigation links to', () => {
    const { container } = renderPage();
    for (const id of ['overview', 'compat', 'install', 'features']) {
      expect(container.querySelector(`#${id}`), id).not.toBeNull();
    }
  });
});

describe('Landing: hero background cost', () => {
  const css = read('index.css');
  /** Every rule whose selector names the aurora layers, and every aurora keyframe block. */
  const auroraRules = [...css.matchAll(/([^{}]*aurora[^{}]*)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
  const auroraKeyframes = [...css.matchAll(/@keyframes\s+(aurora[\w-]*)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map((m) => ({ name: m[1], body: m[2] }));

  it('draws the aurora pre-blurred, with no live filter to re-rasterize every frame', () => {
    expect(auroraRules.length).toBeGreaterThan(0);
    for (const rule of auroraRules) expect(rule.body, rule.selector).not.toMatch(/(^|[;\s])filter\s*:/);
  });

  it('animates the aurora only through transform and opacity, which the compositor moves without repainting', () => {
    expect(auroraKeyframes.length).toBeGreaterThan(0);
    for (const frames of auroraKeyframes) {
      const properties = [...frames.body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(properties.filter((p) => p !== 'transform' && p !== 'opacity'), frames.name).toEqual([]);
    }
  });

  it('stops the aurora for a visitor who asks for reduced motion, and when the hero holds still', () => {
    const reduced = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([^{}]*\{[^{}]*\})*[^{}]*\}/g) ?? [];
    expect(reduced.some((block) => /\.aurora-bg[^{]*\{[^}]*animation\s*:\s*none/.test(block))).toBe(true);
    expect(css).toMatch(/\[data-hero-motion=["']?still["']?\]\s+\.aurora-bg[^{]*\{[^}]*animation-play-state\s*:\s*paused/);
  });

  it('marks the hero background still for a visitor who asks for reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      const { container } = renderPage();
      const backgrounds = container.querySelectorAll('[data-hero-motion]');
      expect(backgrounds.length).toBeGreaterThan(0);
      for (const b of backgrounds) expect(b.getAttribute('data-hero-motion')).toBe('still');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Landing: tour progress controls', () => {
  it('exposes labelled, keyboard-native progress buttons for every screen', () => {
    const { container } = renderPage();
    const controls = container.querySelectorAll('button[data-tour-progress]');
    expect(controls).toHaveLength(7);
    for (const control of controls) {
      expect(control).toHaveAttribute('aria-label', expect.stringMatching(/^Show /));
      expect(control.closest('[aria-hidden="true"]')).toBeNull();
    }
  });
});

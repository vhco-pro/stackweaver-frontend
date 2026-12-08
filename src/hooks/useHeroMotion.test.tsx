// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins when the landing hero background may animate (#1257): only for a visitor who has not asked
// for reduced motion, whose browser rasterizes on a GPU, while the hero is on screen.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { useHeroMotion, rendersInSoftware, resetSoftwareRenderingCache } from './useHeroMotion';

type WebGLStub = { renderer?: string } | null;

function stubWebGL(stub: WebGLStub) {
  return vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
    if (kind !== 'webgl' || stub === null) return null;
    return {
      RENDERER: 0x1f01,
      getExtension: (name: string) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
      getParameter: () => stub.renderer ?? 'ANGLE (NVIDIA GeForce RTX 3060)',
    };
  }) as unknown as HTMLCanvasElement['getContext']);
}

let reduceMotion = false;
const observers: { callback: IntersectionObserverCallback; target?: Element }[] = [];

beforeEach(() => {
  reduceMotion = false;
  observers.length = 0;
  resetSoftwareRenderingCache();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reduceMotion : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal('IntersectionObserver', class {
    private readonly entry: (typeof observers)[number];
    constructor(callback: IntersectionObserverCallback) { this.entry = { callback }; observers.push(this.entry); }
    observe(target: Element) { this.entry.target = target; }
    disconnect() { /* nothing to release */ }
    unobserve() { /* nothing to release */ }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Probe() {
  const ref = useRef<HTMLDivElement>(null);
  const animate = useHeroMotion(ref);
  return <div ref={ref} data-testid="probe" data-animate={String(animate)} />;
}

function setVisible(visible: boolean) {
  act(() => {
    for (const o of observers) {
      o.callback([{ isIntersecting: visible, target: o.target } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });
}

describe('rendersInSoftware', () => {
  it('is false for a hardware WebGL renderer', () => {
    stubWebGL({ renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620)' });
    expect(rendersInSoftware()).toBe(false);
  });

  it.each(['Google SwiftShader', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 19.1.0, 256 bits)', 'Microsoft Basic Render Driver', 'Software Rasterizer'])(
    'is true for the software renderer %s',
    (renderer) => {
      stubWebGL({ renderer });
      expect(rendersInSoftware()).toBe(true);
    },
  );

  it('is true when the browser refuses a WebGL context without a major performance caveat', () => {
    stubWebGL(null);
    expect(rendersInSoftware()).toBe(true);
  });

  it('keeps a hardware answer when releasing the probe context fails', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
      RENDERER: 0x1f01,
      getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 0x9246 }),
      getParameter: () => 'ANGLE (NVIDIA GeForce RTX 3060)',
    })) as unknown as HTMLCanvasElement['getContext']);
    expect(rendersInSoftware()).toBe(false);
  });

  it('asks for a context that fails on a major performance caveat', () => {
    const getContext = stubWebGL({});
    rendersInSoftware();
    expect(getContext).toHaveBeenCalledWith('webgl', expect.objectContaining({ failIfMajorPerformanceCaveat: true }));
  });
});

describe('useHeroMotion', () => {
  it('animates on a GPU while the hero is on screen', () => {
    stubWebGL({});
    const { getByTestId } = render(<Probe />);
    setVisible(true);
    expect(getByTestId('probe').dataset.animate).toBe('true');
  });

  it('holds still once the hero leaves the screen, and resumes when it returns', () => {
    stubWebGL({});
    const { getByTestId } = render(<Probe />);
    setVisible(true);
    setVisible(false);
    expect(getByTestId('probe').dataset.animate).toBe('false');
    setVisible(true);
    expect(getByTestId('probe').dataset.animate).toBe('true');
  });

  it('holds still when the visitor asks for reduced motion', () => {
    stubWebGL({});
    reduceMotion = true;
    const { getByTestId } = render(<Probe />);
    setVisible(true);
    expect(getByTestId('probe').dataset.animate).toBe('false');
  });

  it('holds still when the browser rasterizes in software', () => {
    stubWebGL({ renderer: 'Google SwiftShader' });
    const { getByTestId } = render(<Probe />);
    setVisible(true);
    expect(getByTestId('probe').dataset.animate).toBe('false');
  });
});

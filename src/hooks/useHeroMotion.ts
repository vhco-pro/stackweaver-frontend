// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState, useSyncExternalStore, type RefObject } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** Renderer names browsers report for WebGL drawn on the CPU. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render driver/i;

let softwareRendering: boolean | undefined;

/**
 * True when the browser rasterizes without a GPU. A WebGL context requested with
 * `failIfMajorPerformanceCaveat` is refused when the browser would draw it in software; where one
 * is granted, a renderer name such as SwiftShader or llvmpipe still marks a CPU rasterizer. The
 * answer does not change while the page is open, so it is worked out once.
 */
export function rendersInSoftware(): boolean {
  if (softwareRendering !== undefined) return softwareRendering;
  let software = true;
  try {
    const gl = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) as unknown;
      software = typeof renderer === 'string' && SOFTWARE_RENDERER.test(renderer);
      try {
        // Release the probe's context now rather than at garbage collection.
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // The answer is already known; a failed release changes nothing.
      }
    }
  } catch {
    software = true;
  }
  softwareRendering = software;
  return software;
}

/** Forget the cached answer; for tests. */
export function resetSoftwareRenderingCache() {
  softwareRendering = undefined;
}

const subscribeReducedMotion = (onChange: () => void) => {
  const mq = window.matchMedia(REDUCED_MOTION);
  mq.addEventListener('change', onChange);
  return () => { mq.removeEventListener('change', onChange); };
};
const noSubscription = () => () => {};

/**
 * Whether the landing hero's decorative background may animate: only for a visitor who has not
 * asked for reduced motion, in a browser that rasterizes on a GPU, while `target` is on screen.
 * Otherwise the background holds a still frame, which looks the same and costs nothing per frame.
 * Server rendering answers `false`, so generated HTML never animates.
 */
export function useHeroMotion(target: RefObject<Element | null>): boolean {
  const reduced = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => true);
  const hardware = useSyncExternalStore(noSubscription, () => !rendersInSoftware(), () => false);
  const [onScreen, setOnScreen] = useState(true);

  useMountEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) setOnScreen(entry.isIntersecting);
    });
    observer.observe(el);
    return () => { observer.disconnect(); };
  });

  return !reduced && hardware && onScreen;
}

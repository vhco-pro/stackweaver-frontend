// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** One submodule a capture cloned: where it is in the repository, its host and path, and its commit. */
export interface CapturedSubmodule {
  path: string;
  repository: string;
  commit: string;
}

/**
 * What a capture recorded about its submodules and Git LFS pointers, as a playbook's source status, an
 * inventory sync and a configuration version return it (#1628).
 */
export interface CaptureContent {
  submodules: CapturedSubmodule[];
  lfsPointerCount: number;
}

/** The attributes a read carries it in. Both are absent when the capture recorded nothing. */
export interface CaptureContentAttributes {
  submodules?: CapturedSubmodule[];
  'lfs-pointer-count'?: number;
  /** The configured branch name is a tag of the repository. */
  'from-tag'?: boolean;
}

/** What a read says about its capture, or null when there is nothing to show. */
export function captureContentOf(attributes: CaptureContentAttributes | undefined): CaptureContent | null {
  const submodules = attributes?.submodules ?? [];
  const lfsPointerCount = attributes?.['lfs-pointer-count'] ?? 0;
  return submodules.length > 0 || lfsPointerCount > 0 ? { submodules, lfsPointerCount } : null;
}

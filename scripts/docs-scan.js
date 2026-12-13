// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * Stackweaver's rule for which files under docs/ are public documentation. It uses Node built-ins only,
 * so the capability, changelog and guide visual checks can run before any package is installed, and the
 * public site's vhcopress build takes the same rule through `include`.
 */

const fs = require('fs');
const path = require('path');

const DOCS_ROOT = path.join(__dirname, '..', 'docs');

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|avif)$/i;

// Data assets that ship with the docs: copied verbatim, never indexed as pages.
//
// The allowlist is explicit rather than a `.json` glob because docs/redirects.json is a BUILD
// INPUT, not a published file - it is compiled into docs-redirects.json, and copying it would
// publish the raw source next to its own output. Only two .json files exist under docs/, and
// they need opposite treatment, so naming the published one is the honest way to say which.
//
// The API explorer and docs/architecture/using-the-api.md share this stable asset URL.
const PUBLISHED_ASSETS = new Set(['api-reference/openapi.json']);

// Ignore patterns for filenames (case-insensitive, matches anywhere in filename)
const FILE_IGNORE_PATTERNS = [
  /-analysis\.md$/i,
  /_ANALYSIS\.md$/i,
  /\.plan\.md$/i,        // Matches .plan.md anywhere (e.g., add_trivy_*.plan.md)
  /-plan\.md$/i,
  /_PLAN\.md$/i,
  /_plan\.md$/i,
  /implementation.*\.md$/i,
  /IMPLEMENTATION.*\.md$/i,
  /-research\.md$/i,
  /_RESEARCH\.md$/i,
  /-sitrep\.md$/i,
  /_SITREP\.md$/i,
  /-status\.md$/i,
  /_STATUS\.md$/i,
  /-checklist\.md$/i,
  /_CHECKLIST\.md$/i,
  /-audit\.md$/i,
  /_AUDIT\.md$/i,
  /-summary\.md$/i,
  /_SUMMARY\.md$/i,
  /-issue\.md$/i,
  /_old\.md$/i,
  /_v0\.md$/i,
  /_v1\.md$/i,
  /^TODO\.md$/i,
  /\/TODO\.md$/i,        // Also match TODO.md in subdirectories
  /^random\.md$/i,
];

// Ignore patterns for directories (relative to docs root)
const DIR_IGNORE_PATTERNS = [
  'archive',
  'internal',
  'architecture/status',
  'architecture/analysis',
  'architecture/auth/*/research',
  'architecture/auth/*/plans',
  'architecture/auth/*/implementation',
  'architecture/legacy',
];

// Directories to always include (even if parent is ignored)
const ALWAYS_INCLUDE_DIRS = [
  'api-reference',
  'setup',
  'features',
  'ansible',
  'terraform',
  'frontend',
  'security',
];

/**
 * Check if a file path matches any ignore pattern
 */
function shouldIgnoreFile(filePath) {
  const fileName = path.basename(filePath);

  // Always include README.md files (they'll be filtered from tree in buildTree if needed)
  if (fileName.toLowerCase() === 'readme.md') {
    return false;
  }

  // Check filename patterns
  return FILE_IGNORE_PATTERNS.some(pattern => pattern.test(filePath));
}

/**
 * Check if a directory path matches any ignore pattern
 */
function shouldIgnoreDir(dirPath, root = DOCS_ROOT) {
  const relativePath = path.relative(root, dirPath);

  // Check if directory matches ignore patterns
  for (const pattern of DIR_IGNORE_PATTERNS) {
    // Handle wildcards
    if (pattern.includes('*')) {
      const regex = new RegExp('^' + pattern.replace(/\*/g, '[^/]+') + '/?$');
      if (regex.test(relativePath)) {
        return true;
      }
    } else {
      if (relativePath === pattern || relativePath.startsWith(pattern + '/')) {
        // Check if it's in an always-include dir
        const parts = relativePath.split('/');
        for (const alwaysInclude of ALWAYS_INCLUDE_DIRS) {
          if (parts.includes(alwaysInclude)) {
            return false;
          }
        }
        return true;
      }
    }
  }

  return false;
}

/**
 * Recursively scan docs directory and build file tree.
 * Returns Markdown, internal-only HTML, and copied image/data lanes.
 * HTML is indexed but served from source by the development frontend, never copied.
 *
 * @param {string} dirPath - Directory to scan
 * @param {string} [root] - Root to compute relative paths from (defaults to DOCS_ROOT)
 * @param {boolean} [noFilter] - When true, skip all ignore filters (used for internal docs)
 */
function scanDocsDir(dirPath, root = DOCS_ROOT, noFilter = false) {
  const mdFiles = [];
  const htmlFiles = [];
  const imageFiles = [];

  // Skip if directory should be ignored (unless filtering is disabled)
  if (!noFilter && shouldIgnoreDir(dirPath, root)) {
    return { mdFiles, htmlFiles, imageFiles };
  }

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relativePath = path.relative(root, fullPath);

    if (entry.isDirectory()) {
      // Recursively scan subdirectories
      const sub = scanDocsDir(fullPath, root, noFilter);
      mdFiles.push(...sub.mdFiles);
      htmlFiles.push(...sub.htmlFiles);
      imageFiles.push(...sub.imageFiles);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.md')) {
        if (noFilter || !shouldIgnoreFile(relativePath)) {
          mdFiles.push({ relativePath, fullPath });
        }
      } else if (noFilter && /\.html$/i.test(entry.name)) {
        htmlFiles.push({ relativePath, fullPath });
      } else if (IMAGE_EXTENSIONS.test(entry.name)) {
        imageFiles.push({ relativePath, fullPath });
      } else if (PUBLISHED_ASSETS.has(relativePath.split(path.sep).join('/'))) {
        imageFiles.push({ relativePath, fullPath });
      }
    }
  }

  return { mdFiles, htmlFiles, imageFiles };
}

/**
 * The vhcopress include filter: whether a path relative to the docs root is public. A directory and a
 * Markdown file answer as the scan does; any other file kind is the build's own business.
 */
function include(relativePath, kind) {
  const native = relativePath.split('/').join(path.sep);
  return kind === 'directory' ? !shouldIgnoreDir(path.join(DOCS_ROOT, native), DOCS_ROOT) : !shouldIgnoreFile(native);
}

module.exports = { DOCS_ROOT, IMAGE_EXTENSIONS, PUBLISHED_ASSETS, include, scanDocsDir, shouldIgnoreDir, shouldIgnoreFile };

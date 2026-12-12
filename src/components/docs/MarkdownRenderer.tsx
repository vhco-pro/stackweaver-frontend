// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useDocsEnvironment } from './DocsEnvironment';
import { Children, createContext, isValidElement, useCallback, useContext, useEffect, useState, useRef, useMemo, type ReactNode, type KeyboardEvent, type RefObject } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useNavigate, useLocation } from 'react-router-dom';
import ReactMarkdown, { type Options as MarkdownOptions } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import { cn } from '@/lib/utils';
import { glassSurface } from '@/lib/surfaces';
import './disclosures.css';
import { ChevronRight } from 'lucide-react';
import { DocsCodeBlock } from './DocsCodeBlock';
import { JsonSyntaxHighlighter } from '@/components/code/JsonSyntaxHighlighter';
import { CalloutBox, type CalloutType } from '@/components/docs/CalloutBox';
import { CodeGroup } from '@/components/docs/CodeGroup';
import { MermaidDiagram } from '@/components/docs/MermaidDiagram';
import { FileTreeViewer } from '@/components/docs/FileTreeViewer';
import { CodeExplorer } from '@/components/docs/CodeExplorer';
import { GitHubSnippet } from '@/components/docs/GitHubSnippet';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useTheme } from '@/contexts/ThemeContext';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { brandById, brandForHeading, type BrandPolicy } from '@/lib/brands';

// Types for ReactMarkdown components
interface MarkdownHeadingProps {
  children?: ReactNode;
  id?: string;
  [key: string]: unknown;
}

interface MarkdownPreProps {
  children?: ReactNode;
  [key: string]: unknown;
}

interface MarkdownCodeProps {
  className?: string;
  children?: ReactNode;
  node?: unknown;
  [key: string]: unknown;
}

interface MarkdownLinkProps {
  href?: string;
  children?: ReactNode;
  [key: string]: unknown;
}

interface MarkdownBlockProps {
  className?: string;
  children?: ReactNode;
  [key: string]: unknown;
}

interface ReactElementLike {
  type?: string | ((props: unknown) => ReactNode) | { name?: string };
  props?: {
    children?: ReactNode;
    className?: string | string[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface CodeGroupItem {
  lang?: string;
  label?: string;
  value: string;
}

interface ParsedCallout {
  type: CalloutType | null;
  title?: string;
  content: ReactNode;
}

type UnknownRecord = Record<string, unknown>;

interface MarkdownImageProps {
  src?: string;
  alt?: string;
  title?: string;
  [key: string]: unknown;
}

interface DocImageProps {
  src?: string;
  alt?: string;
  title?: string;
  currentDir: string;
  docsBase: string;
  onLightbox: (src: string, alt: string) => void;
}

/**
 * Derive the expected dark-variant src from a resolved image src.
 * e.g. /docs/features/screenshot.png -> /docs/features/screenshot-dark.png
 */
function darkVariant(src: string): string {
  // External image services own their URLs; filename variants apply to local assets.
  if (/^(?:https?:)?\/\//i.test(src)) return src;
  const dot = src.lastIndexOf('.');
  if (dot === -1) return src + '-dark';
  return src.slice(0, dot) + '-dark' + src.slice(dot);
}

/**
 * Standalone DocImage component for rendering doc images.
 * Must live outside the useMemo in MarkdownRenderer so hook state is preserved
 * across memo recomputations.
 */
function DocImage({ src, alt, title, currentDir, docsBase, onLightbox }: DocImageProps) {
  const { resolvedTheme } = useTheme();
  const { assetUrl } = useDocsEnvironment();
  const isDark = resolvedTheme === 'dark';
  const [darkFailed, setDarkFailed] = useState(false);
  const [lastSrc, setLastSrc] = useState(src);

  // Resolve relative src to an absolute /docs/... path
  const resolvedSrc = (() => {
    if (!src) return '';
    // Pass through absolute URLs and data URIs
    if (
      src.startsWith('http://') ||
      src.startsWith('https://') ||
      src.startsWith('/') ||
      src.startsWith('data:')
    ) {
      return src;
    }
    // Relative path - strip leading ./
    let rel = src.startsWith('./') ? src.slice(2) : src;
    // Handle ../
    if (rel.startsWith('../')) {
      const upLevels = (rel.match(/\.\.\//g) || []).length;
      const dirParts = currentDir ? currentDir.split('/') : [];
      const targetDir = dirParts.slice(0, Math.max(0, dirParts.length - upLevels)).join('/');
      rel = rel.replace(/^(\.\.\/)+/, '');
      return `${docsBase}/${targetDir ? targetDir + '/' : ''}${rel}`;
    }
    return `${docsBase}/${currentDir ? currentDir + '/' : ''}${rel}`;
  })();

  // Reset darkFailed when the image src changes (derived state during render, no effect needed)
  if (lastSrc !== src) {
    setLastSrc(src);
    setDarkFailed(false);
  }

  const activeSrc = assetUrl(isDark && !darkFailed ? darkVariant(resolvedSrc) : resolvedSrc);

  const handleClick = () => {
    if (activeSrc) onLightbox(activeSrc, alt ?? '');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLImageElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleClick();
    }
  };

  const imgEl = (
    <img
      src={activeSrc}
      alt={alt ?? ''}
      title={title}
      loading="lazy"
      onError={isDark && !darkFailed ? () => { setDarkFailed(true); } : undefined}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      className="block max-w-full h-auto rounded-md border border-border/40 my-4 cursor-zoom-in focus:outline-hidden focus:ring-2 focus:ring-ring"
    />
  );

  if (title) {
    return (
      <figure className="my-4">
        {/* Re-render img without the outer my-4 margin since figure handles it */}
        <img
          src={activeSrc}
          alt={alt ?? ''}
          loading="lazy"
          onError={isDark && !darkFailed ? () => { setDarkFailed(true); } : undefined}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
          tabIndex={0}
          className="block max-w-full h-auto rounded-md border border-border/40 cursor-zoom-in focus:outline-hidden focus:ring-2 focus:ring-ring"
        />
        <figcaption className="mt-2 text-center text-sm text-muted-foreground">
          {title}
        </figcaption>
      </figure>
    );
  }

  return imgEl;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

function getNodeType(node: unknown): string | null {
  if (!isRecord(node)) return null;
  return typeof node.type === 'string' ? node.type : null;
}

function getChildren(node: unknown): unknown[] | null {
  if (!isRecord(node)) return null;
  return Array.isArray(node.children) ? (node.children as unknown[]) : null;
}

function paragraphText(node: unknown): string | null {
  if (getNodeType(node) !== 'paragraph') return null;
  const children = getChildren(node);
  if (!children) return null;
  const parts: string[] = [];
  for (const c of children) {
    if (!isRecord(c)) continue;
    const type = getNodeType(c);
    if (type === 'text') {
      if (typeof c.value === 'string') parts.push(c.value);
    } else if (type === 'link') {
      // remark auto-links bare URLs - extract href so directives containing URLs still match
      if (typeof c.url === 'string') parts.push(c.url);
    }
  }
  return parts.join('');
}

function isCodeGroupContainerStart(node: unknown): boolean {
  const text = paragraphText(node);
  return typeof text === 'string' && /^:::\s*code-group\s*$/i.test(text.trim());
}

function isCodeExplorerStart(node: unknown): { path: string; defaultFile: string; selfClosed: boolean } | null {
  const text = paragraphText(node);
  if (typeof text !== 'string') return null;
  // When there is no blank line between ::: code-explorer and :::, remark puts both
  // lines in the same paragraph as "::: code-explorer ./path\n:::". Check only the
  // first line so the pattern still matches.
  const lines = text.split('\n');
  const firstLine = (lines[0] ?? '').trim();
  const match = /^:::\s*code-explorer\s+(\S+)(?:\s+default="([^"]+)")?\s*$/i.exec(firstLine);
  if (!match) return null;
  // selfClosed: closing ::: is in the same paragraph (no blank line between directives)
  const selfClosed = lines.length > 1 && lines.slice(1).some((l) => /^:::\s*$/.test(l.trim()));
  return { path: match[1], defaultFile: match[2] ?? '', selfClosed };
}

const GITHUB_SNIPPET_RE = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+?)(?:#L(\d+)(?:-L(\d+))?)?$/;

function isCodeSnippetStart(node: unknown): { url: string; selfClosed: boolean } | null {
  const text = paragraphText(node);
  if (typeof text !== 'string') return null;
  const lines = text.split('\n');
  const firstLine = (lines[0] ?? '').trim();
  const directiveMatch = /^:::\s*code-snippet\s+(\S+)\s*$/i.exec(firstLine);
  if (!directiveMatch) return null;
  const url = directiveMatch[1];
  if (!GITHUB_SNIPPET_RE.test(url)) return null;
  const selfClosed = lines.length > 1 && lines.slice(1).some((l) => /^:::\s*$/.test(l.trim()));
  return { url, selfClosed };
}

function isCodeGroupContainerEnd(node: unknown): boolean {
  const text = paragraphText(node);
  return typeof text === 'string' && /^:::\s*$/.test(text.trim());
}

function isCodeNode(node: unknown): node is UnknownRecord {
  return getNodeType(node) === 'code' && isRecord(node);
}

/**
 * Markdown syntax for CodeGroup (minimal, explicit):
 *
 * ::: code-group
 * ```bash [Bash]
 * ...
 * ```
 * ```yaml [Kubernetes]
 * ...
 * ```
 * :::
 */
function remarkCodeGroup() {
  return (tree: unknown) => {
    const visit = (node: unknown) => {
      const children = getChildren(node);
      if (!children) return;
      const nextChildren: unknown[] = [];

      for (let i = 0; i < children.length; i++) {
        const child = children[i];

        // ::: code-snippet <github-url> ... ::: - single-file GitHub embed
        const snippetMatch = isCodeSnippetStart(child);
        if (snippetMatch) {
          if (snippetMatch.selfClosed) {
            nextChildren.push({ type: 'codeSnippet', url: snippetMatch.url });
            continue;
          }
          let j = i + 1;
          while (j < children.length && !isCodeGroupContainerEnd(children[j])) {
            j++;
          }
          if (j < children.length) {
            nextChildren.push({ type: 'codeSnippet', url: snippetMatch.url });
            i = j;
            continue;
          }
        }

        // ::: code-explorer <path> ... ::: - must be checked before code-group (same closer)
        const explorerMatch = isCodeExplorerStart(child);
        if (explorerMatch) {
          if (explorerMatch.selfClosed) {
            // Opening and closing ::: were in the same paragraph (no blank line between them)
            nextChildren.push({ type: 'codeExplorer', path: explorerMatch.path, defaultFile: explorerMatch.defaultFile });
            continue;
          }
          let j = i + 1;
          while (j < children.length && !isCodeGroupContainerEnd(children[j])) {
            j++;
          }
          if (j < children.length) {
            nextChildren.push({ type: 'codeExplorer', path: explorerMatch.path, defaultFile: explorerMatch.defaultFile });
            i = j; // skip through the closing :::
            continue;
          }
        }

        // Preferred authoring syntax: ::: code-group ... :::
        if (isCodeGroupContainerStart(child)) {
          const items: CodeGroupItem[] = [];
          let j = i + 1;
          let foundEnd = false;
          let valid = true;

          while (j < children.length) {
            const n = children[j];

            if (isCodeGroupContainerEnd(n)) {
              foundEnd = true;
              break;
            }

            if (isCodeNode(n)) {
              const langRaw = n.lang;
              const metaRaw = n.meta;
              const valueRaw = n.value;

              const lang =
                typeof langRaw === 'string' && langRaw.trim()
                  ? langRaw.trim()
                  : 'text';
              const meta = typeof metaRaw === 'string' ? metaRaw.trim() : '';
              const labelMatch = meta.match(/^\[(.+)\]$/);
              const label = (labelMatch?.[1] || meta || lang).trim();
              const value = typeof valueRaw === 'string' ? valueRaw : '';
              items.push({ lang, label, value });
            } else {
              // If container contains non-code content, don't transform (avoid swallowing content).
              valid = false;
              break;
            }

            j++;
          }

          if (valid && foundEnd && items.length >= 2) {
            nextChildren.push({ type: 'codeGroup', items });
            i = j; // skip everything through the closing :::
            continue;
          }
        }

        nextChildren.push(child);
      }

      if (isRecord(node)) {
        node.children = nextChildren;
      }
      for (const c of nextChildren) visit(c);
    };

    visit(tree);
  };
}

function codeGroupToHast(node: unknown) {
  const n = node as { items?: CodeGroupItem[] };
  return {
    type: 'element',
    tagName: 'codegroup',
    properties: {
      'data-code-group-items': JSON.stringify(n.items || []),
    },
    children: [],
  };
}

function codeExplorerToHast(node: unknown) {
  const n = node as { path?: string; defaultFile?: string };
  return {
    type: 'element',
    tagName: 'codeexplorer',
    properties: {
      'data-path': n.path ?? '',
      'data-default': n.defaultFile ?? '',
    },
    children: [],
  };
}

function codeSnippetToHast(node: unknown) {
  const n = node as { url?: string };
  return {
    type: 'element',
    tagName: 'codesnippet',
    properties: {
      'data-url': n.url ?? '',
    },
    children: [],
  };
}

// Generate hash for code block (simple hash function)
function hashCode(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36);
}

// Parse callout from blockquote children
// Matches patterns like: > [!NOTE], > [!WARNING], etc.
function parseCallout(children: ReactNode): ParsedCallout {
  // Simple recursive text extractor - handle React elements properly
  const getText = (node: ReactNode): string => {
    if (node == null) return '';
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (typeof node === 'boolean') return '';
    if (Array.isArray(node)) {
      return node.map(getText).join('');
    }
    if (typeof node === 'object' && 'props' in node) {
      const props = node.props as { children?: ReactNode };
      if (props.children) {
        return getText(props.children);
      }
    }
    return '';
  };

  // Must be array of children (paragraphs)
  if (!Array.isArray(children) || children.length === 0) {
    return { type: null, content: children };
  }

  // Type assertion: children is ReactNode[]
  const childrenArray = children as ReactNode[];

  // Check all children to find the one with [!NOTE] marker
  let markerChildIndex = -1;
  let markerText = '';
  
  for (let i = 0; i < childrenArray.length; i++) {
    const childText = getText(childrenArray[i]).trim();
    if (childText.includes('[!')) {
      markerChildIndex = i;
      markerText = childText;
      break;
    }
  }
  
  // If no marker found, return regular blockquote
  if (markerChildIndex === -1) {
    return { type: null, content: children };
  }
  
  // Match [!TYPE] - extract type
  const typeMatch = markerText.match(/\[!(\w+)\]/);
  
  if (!typeMatch) {
    return { type: null, content: children };
  }

  const type = typeMatch[1].toLowerCase();
  const validTypes: CalloutType[] = ['note', 'tip', 'important', 'warning', 'caution'];
  
  if (!validTypes.includes(type as CalloutType)) {
    return { type: null, content: children };
  }

  // Title is ONLY text immediately after [!TYPE] on the SAME line
  const lines = markerText.split('\n');
  const firstLine = lines[0] || '';
  const titleMatch = firstLine.match(/\[!(\w+)\]\s+(.+)$/);
  const title = titleMatch?.[2]?.trim() || undefined;

  // Content extraction: marker child contains [!NOTE] + content (separated by newline)
  // Extract content after [!NOTE] from markerText
  const contentAfterMarker = markerText.replace(/\[!(\w+)\]\s*/, '').trim();
  
  // Get subsequent children (after marker child)
  const subsequentChildren = childrenArray.slice(markerChildIndex + 1);
  
  // The marker child (children[markerChildIndex]) is a React element that contains both [!NOTE] and content
  // We need to filter the [!NOTE] part from it but keep the content (which has markdown formatting)
  // Since react-markdown already parsed it, the content is in React element form (with <strong>, <code>, etc.)
  
  // Try to filter the marker child's children to remove [!NOTE] text node but preserve content
  const markerChild = childrenArray[markerChildIndex];
  let filteredMarkerChild: ReactNode | null = null;
  
  if (contentAfterMarker && markerChild && typeof markerChild === 'object' && 'props' in markerChild) {
    // Type guard for React element with props
    const markerChildWithProps = markerChild as { props: { children?: ReactNode } };
    // Try to extract children from marker child and filter out [!NOTE]
    const markerProps = markerChildWithProps.props;
    if (markerProps.children) {
      // Filter children - remove [!NOTE] marker but keep all content after it
      const filterMarkerFromChildren = (node: ReactNode): ReactNode | null => {
        if (typeof node === 'string') {
          // If string contains [!NOTE], extract content after it
          // Match [!TYPE] and capture everything after it, even if content starts immediately (e.g., [!IMPORTANT]**)
          // The pattern allows for optional whitespace/newline but will capture content that starts immediately
          const markerMatch = node.match(/\[!(\w+)\](.*)/s);
          if (markerMatch && markerMatch[2] !== undefined) {
            // When the marker line also carries a title (same-line title rendered as
            // the heading), drop the entire first line so it isn't repeated in the
            // body; otherwise just strip the [!TYPE] marker. The latter handles
            // cases like [!IMPORTANT]** or [!IMPORTANT] ** or [!IMPORTANT]\n**.
            const afterMarker = title
              ? markerMatch[2].replace(/^[^\n]*(?:\r?\n|$)/, '').trimStart()
              : markerMatch[2].replace(/^\s*(?:\n|\r\n?)?/, '').trimStart();
            return afterMarker || null;
          }
          // If string doesn't contain [!NOTE] marker, keep it
          return node;
        }
        if (Array.isArray(node)) {
          const filtered = node.map(filterMarkerFromChildren).filter(item => item !== null && item !== '');
          return filtered.length > 0 ? filtered : null;
        }
        if (node && typeof node === 'object' && 'props' in node) {
          const props = node.props as { children?: ReactNode };
          const filteredChildren = filterMarkerFromChildren(props.children || '');
          if (filteredChildren === null || filteredChildren === '') return null;
          return { ...node, props: { ...props, children: filteredChildren } };
        }
        return node;
      };
      
      filteredMarkerChild = filterMarkerFromChildren(markerProps.children);
      if (filteredMarkerChild && filteredMarkerChild !== '') {
        filteredMarkerChild = { ...markerChildWithProps, props: { ...markerProps, children: filteredMarkerChild } } as ReactNode;
      }
    }
  }
  
  // Build content array
  const content: ReactNode[] = [];
  if (filteredMarkerChild) {
    content.push(filteredMarkerChild);
  }
  // Add subsequent non-whitespace children
  subsequentChildren.forEach(child => {
    const childNode = child;
    const text = getText(childNode).trim();
    if (text.length > 0) {
      content.push(childNode);
    }
  });

  return {
    type: type as CalloutType,
    title,
    content: content.length > 0 ? content : null,
  };
}

export interface MarkdownRendererProps {
  content: string;
  className?: string;
  // Generated overviews own the page title; authored context retains its other headings.
  hideTitle?: boolean;
  enableCallouts?: boolean;
  enableCodeGroups?: boolean;
  enableMermaid?: boolean;
  // For internal link resolution (used in docs viewer)
  docPath?: string;
  // Base path for docs routes (e.g. '/docs' or '/internal-docs')
  docsBase?: string;
  // Whether the current page loaded a directory README (affects relative link resolution)
  isDirectoryPage?: boolean;
  // Custom link handler (optional, for non-docs contexts)
  onLinkClick?: (href: string) => void;
  // Which brand logos headings may show; a public page keeps the default.
  brandLogos?: BrandPolicy;
  // Keeps raw HTML unsanitized. Only for the reviewed docs and blog bundled with the
  // frontend; content a user, module author or repository supplies must leave it unset.
  trustedHtml?: boolean;
}

// GitHub's README allow-list, plus the escaped code group the remark plugin emits.
// The docs-only code explorer and remote snippet elements are dropped.
const untrustedHtmlSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'codegroup'],
  attributes: { ...defaultSchema.attributes, codegroup: ['data*'] },
};
type RehypePlugins = NonNullable<MarkdownOptions['rehypePlugins']>;
const trustedRehypePlugins: RehypePlugins = [rehypeRaw];
const untrustedRehypePlugins: RehypePlugins = [rehypeRaw, [rehypeSanitize, untrustedHtmlSchema]];

// ─── Frontmatter parsing ─────────────────────────────────────────────────────

interface DocFrontmatter {
  title?: string;
  description?: string;
  status?: string;
  status_description?: string;
  author?: string;
  priority?: string;
  created?: string;
  updated?: string;
  issue?: string;
  goal?: string;
  [key: string]: unknown;
}

const FRONTMATTER_RE = /(?:^|\n)---\s*\n([\s\S]*?)\n---\s*\n/;

function parseFrontmatter(raw: string): { meta: DocFrontmatter; body: string } {
  const match = raw.match(FRONTMATTER_RE);
  if (!match) return { meta: {}, body: raw };

  const block = match[1];
  const meta: DocFrontmatter = {};
  for (const line of block.split('\n')) {
    const kv = /^([\w-]+):\s*(.+)$/.exec(line);
    if (kv) {
      meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  // Remove the entire frontmatter block (including any preceding copyright comment)
  const body = raw.replace(/^[\s\S]*?---\s*\n[\s\S]*?\n---\s*\n/, '');
  return { meta, body };
}

const STATUS_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  planned:       { bg: 'bg-blue-500/10',   text: 'text-blue-600 dark:text-blue-400',     border: 'border-blue-500/20' },
  'in-progress': { bg: 'bg-amber-500/10',  text: 'text-amber-600 dark:text-amber-400',   border: 'border-amber-500/20' },
  complete:      { bg: 'bg-emerald-500/10', text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-500/20' },
  archived:      { bg: 'bg-slate-500/10',   text: 'text-slate-500 dark:text-slate-400',   border: 'border-slate-500/20' },
  abandoned:     { bg: 'bg-red-500/10',     text: 'text-red-600 dark:text-red-400',       border: 'border-red-500/20' },
  superseded:    { bg: 'bg-orange-500/10',  text: 'text-orange-600 dark:text-orange-400', border: 'border-orange-500/20' },
  draft:         { bg: 'bg-purple-500/10',  text: 'text-purple-600 dark:text-purple-400', border: 'border-purple-500/20' },
  blocked:       { bg: 'bg-rose-500/10',    text: 'text-rose-600 dark:text-rose-400',     border: 'border-rose-500/20' },
  parked:        { bg: 'bg-zinc-500/10',    text: 'text-zinc-500 dark:text-zinc-400',     border: 'border-zinc-500/20' },
};

function getStatusStyle(status: string) {
  const key = status.toLowerCase().replace(/\s+/g, '-');
  return STATUS_STYLES[key] ?? { bg: 'bg-muted/60', text: 'text-muted-foreground', border: 'border-border/40' };
}

interface CodeRenderState {
  highlightedCode: Record<string, string>;
  copiedCodeId: string | null;
  setCopiedCodeId: (value: string | null) => void;
  enableMermaid: boolean;
  requestHighlight: (request: { hash: string; code: string; lang: string }) => void;
}

const CodeRenderContext = createContext<CodeRenderState | null>(null);

function HighlightRequest({ hash, code, lang, target }: { hash: string; code: string; lang: string; target: RefObject<HTMLDivElement | null> }) {
  const state = useContext(CodeRenderContext);
  if (!state) throw new Error('Highlight requests require MarkdownRenderer');
  const { staticRender } = useDocsEnvironment();
  const [nearViewport, setNearViewport] = useState(false);
  const { highlightedCode, requestHighlight } = state;

  useMountEffect(() => {
    const element = target.current;
    if (staticRender || !element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      const entry = entries.at(-1);
      setNearViewport(!!entry?.isIntersecting && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0);
    }, { rootMargin: '200px 0px', threshold: [0, 0.001] });
    observer.observe(element);
    return () => observer.disconnect();
  });

  // The formatter follows changing code and cache/theme resets, not just mount.
  useEffect(() => {
    if (nearViewport && code && !highlightedCode[hash]) requestHighlight({ hash, code, lang });
  }, [nearViewport, hash, code, lang, highlightedCode, requestHighlight]);
  return null;
}

// Only code blocks subscribe to asynchronous highlighting and copy feedback.
function MarkdownPre({ children, ...props }: MarkdownPreProps) {
  const state = useContext(CodeRenderContext);
  if (!state) throw new Error('Code blocks require MarkdownRenderer');
  const { highlightedCode, copiedCodeId, setCopiedCodeId, enableMermaid } = state;
  const scrollPane = useRef<HTMLDivElement>(null);
  // ReactMarkdown wraps code blocks as <pre><code>...</code></pre>
  // Extract code text and language to look up highlighted version
  // children can be a single React element (code) or an array

  // Handle single child (most common case)
  let child: ReactNode = children;
  if (Array.isArray(children) && children.length === 1) {
    child = children[0] as ReactNode;
  }

  // Helper to check if node is a React element-like object
  const isReactElement = (node: ReactNode): boolean => {
    return typeof node === 'object' && node !== null;
  };

  if (isReactElement(child)) {
    const childElement = child as unknown as ReactElementLike;
    // If child is already a shiki-wrapper div, return it directly (no pre wrapper)
    const childType = typeof childElement.type === 'string' ? childElement.type :
                     (typeof childElement.type === 'object' && childElement.type !== null && 'name' in childElement.type ? childElement.type.name : '');
    const childClassName = typeof childElement.props?.className === 'string' ? childElement.props.className : '';

    if (childType === 'div' && childClassName.includes('shiki-wrapper')) {
      return child;
    }

    // Check if child is a code element (single child or array element)
    // child.type could be the string 'code' or the React component function
    const isCodeElement = childType === 'code' ||
      (typeof childElement.type === 'function' && childElement.type.name === 'code') ||
      childClassName.includes('language-') ||
      (isRecord(childElement.props?.node) && childElement.props.node.tagName === 'code');

    if (isCodeElement) {
      // Extract code text from children
      const extractCodeText = (node: ReactNode): string => {
        if (typeof node === 'string') {
          return node;
        }
        if (Array.isArray(node)) {
          return node.map(extractCodeText).join('');
        }
        if (typeof node === 'object' && node !== null && 'props' in node) {
          const nodeProps = node.props as { children?: ReactNode };
          return extractCodeText(nodeProps.children || '');
        }
        // Handle primitive types safely - avoid String() on objects
        if (node == null) {
          return '';
        }
        return typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean'
          ? String(node)
          : '';
      };

      const codeText = extractCodeText(childElement.props?.children);
      const codeTextTrimmed = codeText.trim();

      // Extract language from className
      const className = typeof childElement.props?.className === 'string' ? childElement.props.className :
                       Array.isArray(childElement.props?.className) ? childElement.props.className.join(' ') :
                       String(childElement.props?.className || '');
      let lang = className.replace('language-', '').split(' ')[0] || 'text';
      // Map common language aliases to Shiki language identifiers
      if (lang === 'env') {
        lang = 'dotenv';
      }

      // For Mermaid, render diagram (do not use Shiki)
      if (lang === 'mermaid' && enableMermaid) {
        return <MermaidDiagram code={codeTextTrimmed} />;
      }

      // For tree / filetree, render interactive file tree visualization
      if (lang === 'tree' || lang === 'filetree') {
        return <FileTreeViewer content={codeTextTrimmed} />;
      }

      // Display language label (use original lang before mapping for display)
      const displayLang = lang === 'dotenv' ? 'env' : lang;

      // For JSON/JSONC, use our existing JsonSyntaxHighlighter instead of Shiki
      if (lang === 'json' || lang === 'jsonc') {
        const codeId = `code-json-${hashCode(`${lang}-${codeTextTrimmed}`)}`;
        const handleCopy = async () => {
          try {
            await navigator.clipboard.writeText(codeTextTrimmed);
            setCopiedCodeId(codeId);
            setTimeout(() => setCopiedCodeId(null), 2000);
          } catch (err) {
            console.error('Failed to copy code:', err);
          }
        };

        return (
          <DocsCodeBlock language={displayLang} copied={copiedCodeId === codeId} onCopy={handleCopy}>
            <JsonSyntaxHighlighter
              json={codeTextTrimmed}
              maxHeight="none"
              className="docs-code-json border-0 bg-transparent"
              stringColor="green"
            />
          </DocsCodeBlock>
        );
      }

      // For other languages, use Shiki
      // Ordinary fences pass the same whitespace to plain text and Shiki.
      const plainChildren = childElement.props?.children;
      const displayCode = typeof plainChildren === 'string' ? plainChildren : codeTextTrimmed;
      const codeHash = hashCode(`${lang}-${displayCode}`);
      // Check for shiki marker in className OR check highlightedCode state directly
      const hasShikiMarker = className.includes('shiki-code-render');
      const dataShikiHtml = (childElement.props?.['data-shiki-html'] as string | undefined);
      const html = hasShikiMarker ? (dataShikiHtml || highlightedCode[codeHash]) : highlightedCode[codeHash];

      const codeId = `code-${codeHash}`;
      const handleCopy = async () => {
        try {
          await navigator.clipboard.writeText(codeTextTrimmed);
          setCopiedCodeId(codeId);
          setTimeout(() => setCopiedCodeId(null), 2000);
        } catch (err) {
          console.error('Failed to copy code:', err);
        }
      };

      // Only a code child of pre is a block. Inline code never enters
      // this path, including when react-markdown omits the inline prop.
      const codeProps = { ...childElement.props };
      delete codeProps.node;
      return (
        <DocsCodeBlock language={lang === 'text' ? '' : displayLang} copied={copiedCodeId === codeId} onCopy={handleCopy}>
          <div ref={scrollPane} className="docs-code-scroll" tabIndex={0}>
            {html && typeof html === 'string' && html.length > 0 ? (
              <div dangerouslySetInnerHTML={{ __html: html }} />
            ) : (
              <>
                <HighlightRequest hash={codeHash} code={displayCode} lang={lang} target={scrollPane} />
                <pre {...props} className={cn(typeof props.className === 'string' ? props.className : undefined, 'docs-code-fallback')}>
                  <code {...codeProps} className={`language-${lang} ${className}`}>{plainChildren}</code>
                </pre>
              </>
            )}
          </div>
        </DocsCodeBlock>
      );
    }
  }

  // Regular pre (not a code block with shiki) - render normally
  return <pre {...props}>{children}</pre>;
}

export function MarkdownRenderer({
  content,
  className,
  hideTitle = false,
  brandLogos = 'permitted',
  enableCallouts = true,
  enableCodeGroups = true,
  enableMermaid = true,
  docPath = '',
  docsBase = '/docs',
  isDirectoryPage = false,
  onLinkClick,
  trustedHtml = false,
}: MarkdownRendererProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { staticRender, assetUrl, codeBlocks, tables } = useDocsEnvironment();
  const [highlightedCode, setHighlightedCode] = useState<Record<string, string>>({});
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [lightboxAlt, setLightboxAlt] = useState<string>('');

  // Collect requests from mounted code blocks and batch them in one microtask.
  const pendingHighlightsRef = useRef<Array<{ hash: string; code: string; lang: string }>>([]);
  const flushScheduledRef = useRef(false);

  const requestHighlight = useCallback((request: { hash: string; code: string; lang: string }) => {
    if (staticRender) return;
    pendingHighlightsRef.current.push(request);
    if (flushScheduledRef.current) return;
    flushScheduledRef.current = true;
    queueMicrotask(() => {
      flushScheduledRef.current = false;
      const pending = pendingHighlightsRef.current;
      if (pending.length === 0) return;
      pendingHighlightsRef.current = [];

      void (async () => {
        try {
          const { codeToHtml, isUnknownLanguageError } = await import('@/lib/highlighter');
          const currentMode: 'dark' | 'light' =
            typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light';
          const theme = currentMode === 'dark' ? 'github-dark' : 'github-light';

          const results: Record<string, string> = {};
          for (const { hash, code, lang } of pending) {
            const highlightLang = lang === 'text' ? 'plaintext' : lang;
            try {
              results[hash] = await codeToHtml(code, { lang: highlightLang, theme, tabindex: false });
            } catch (langError: unknown) {
              if (isUnknownLanguageError(langError) && highlightLang !== 'plaintext') {
                try {
                  results[hash] = await codeToHtml(code, { lang: 'plaintext', theme, tabindex: false });
                } catch {
                  // Ignore - will render as plain text
                }
              }
            }
          }
          if (Object.keys(results).length > 0) {
            setHighlightedCode((prev) => ({ ...prev, ...results }));
          }
        } catch {
          // Ignore - will render as plain text
        }
      })();
    });
  }, [staticRender]);

  // Parse frontmatter from content
  const { meta, body: markdownBody } = useMemo(() => parseFrontmatter(content), [content]);
  const pageBrand = brandById(typeof meta.icon === 'string' ? meta.icon : undefined, brandLogos);
  const headingIcons = meta.heading_icons !== 'false';

  // Track theme changes (html.dark class) so Shiki uses matching colors
  useMountEffect(() => {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    let previousTheme: 'dark' | 'light' = el.classList.contains('dark') ? 'dark' : 'light';
    
    const observer = new MutationObserver(() => {
      const currentTheme: 'dark' | 'light' = el.classList.contains('dark') ? 'dark' : 'light';
      if (previousTheme !== currentTheme) {
        // Clear highlighted code cache when theme changes so it re-highlights with new theme
        setHighlightedCode({});
        previousTheme = currentTheme;
      }
    });
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  });

  // Compute current directory for relative path resolution (used by img and a handlers)
  const currentDir = (() => {
    if (!docPath || docPath === 'README') return '';
    if (isDirectoryPage) return docPath;
    const lastSlash = docPath.lastIndexOf('/');
    return lastSlash >= 0 ? docPath.substring(0, lastSlash) : '';
  })();

  // Keep component types stable while code consumers receive fresh context.
  const markdownComponents = useMemo(() => {
    const extractTextFromChildren = (children: ReactNode): string => {
      if (typeof children === 'string' || typeof children === 'number') {
        return String(children);
      }
      if (Array.isArray(children)) {
        return children.map(extractTextFromChildren).join('');
      }
      if (isValidElement<{ children?: ReactNode }>(children)) {
        return extractTextFromChildren(children.props.children);
      }
      return '';
    };

    // A heading about one brand gets its logo: the page title takes the `icon` frontmatter first, any
    // h1-h4 starting with a brand name gets that brand. `heading_icons: false` turns the automatic match off.
    const heading = (Tag: 'h1' | 'h2' | 'h3' | 'h4', props: MarkdownHeadingProps) => {
      const text = extractTextFromChildren(props.children);
      const id = text.toLowerCase().replace(/\s+/g, '-').replace(/[^\w-]/g, '');
      const brand = (Tag === 'h1' ? pageBrand : undefined) ?? (headingIcons ? brandForHeading(text, brandLogos) : undefined);
      if (!brand) return <Tag id={id} {...props} />;
      const { children, className, ...rest } = props;
      return <Tag id={id} {...rest} className={cn('brand-heading', typeof className === 'string' ? className : undefined)}><BrandIcon brand={brand}/><span>{children}</span></Tag>;
    };

    return {
      // Headings with IDs for anchor links and TOC
      h1: (props: MarkdownHeadingProps) => hideTitle ? null : heading('h1', props),
      h2: (props: MarkdownHeadingProps) => heading('h2', props),
      h3: (props: MarkdownHeadingProps) => heading('h3', props),
      h4: (props: MarkdownHeadingProps) => heading('h4', props),
      h5: ({ ...props }: MarkdownHeadingProps) => {
        const children = props.children;
        const text = extractTextFromChildren(children);
        const id = text.toLowerCase().replace(/\s+/g, '-').replace(/[^\w-]/g, '');
        return <h5 id={id} {...props} />;
      },
      h6: ({ ...props }: MarkdownHeadingProps) => {
        const children = props.children;
        const text = extractTextFromChildren(children);
        const id = text.toLowerCase().replace(/\s+/g, '-').replace(/[^\w-]/g, '');
        return <h6 id={id} {...props} />;
      },
      // Blockquote - Parse for callout boxes
      blockquote: ({ ...props }) => {
        if (!enableCallouts) {
          return <blockquote className="border-l-4 border-primary pl-4 italic my-4 text-muted-foreground" {...props} />;
        }
        const callout = parseCallout(props.children as ReactNode);
        if (callout.type) {
          return (
            <div className="my-4">
              <CalloutBox type={callout.type} title={callout.title}>
                {callout.content}
              </CalloutBox>
            </div>
          );
        }
        // Regular blockquote
        return <blockquote className="border-l-4 border-primary pl-4 italic my-4 text-muted-foreground" {...props} />;
      },
      // GitHub-style <details>/<summary> collapsible sections (raw HTML via rehype-raw)
      details: ({ className: detailsClassName, children, ...props }: MarkdownBlockProps) => {
        const blocks = Children.toArray(children);
        const summaryIndex = blocks.findIndex(child => isValidElement<{ node?: { tagName?: string } }>(child) &&
          (child.type === 'summary' || child.props.node?.tagName === 'summary'));
        return <details className={cn(glassSurface, 'docs-disclosure my-5 overflow-clip rounded-xl', detailsClassName)} {...props}>
          {summaryIndex >= 0 ? blocks[summaryIndex] : null}
          <div className="docs-disclosure-body min-w-0">{blocks.filter((_, index) => index !== summaryIndex)}</div>
        </details>;
      },
      summary: ({ className: summaryClassName, children, ...props }: MarkdownBlockProps) => (
        <summary
          className={cn(
            'flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 font-medium [&::-webkit-details-marker]:hidden',
            summaryClassName
          )}
          {...props}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-purple-500/20 bg-purple-500/5 text-purple-600 dark:text-purple-300">
            <ChevronRight aria-hidden="true" className="docs-disclosure-chevron h-4 w-4" />
          </span>
          <span className="min-w-0">{children}</span>
        </summary>
      ),
      codegroup: ({ ...props }: MarkdownBlockProps) => {
        if (!enableCodeGroups) {
          return <div {...props} />;
        }
        const itemsJson = (props['data-code-group-items'] as string | undefined) || '[]';
        let items: CodeGroupItem[] = [];
        try {
          const parsed = JSON.parse(itemsJson) as CodeGroupItem[];
          if (Array.isArray(parsed)) items = parsed;
        } catch {
          // ignore
        }

        const labels = items.map((i) => i.label || i.lang || 'text');

        return (
          <CodeGroup languages={labels}>
            {items.map((i, idx) => (
              <code key={idx} className={`language-${String(i.lang || 'text')}`}>
                {i.value}
              </code>
            ))}
          </CodeGroup>
        );
      },
      codeexplorer: (props: MarkdownBlockProps) => {
        const rawPath = (props['data-path'] as string) ?? '';
        const defaultFile = (props['data-default'] as string) ?? '';
        let explorerPath = rawPath;
        if (rawPath.startsWith('github:')) {
          // Build-time fetch: resolve to _github/<org>/<repo>/<ref>/<path>
          // Supports both github:org/repo/path@ref and github:org/repo@ref (repo root)
          let ghMatch = /^github:([^/]+)\/([^/]+)\/(.+?)(?:@(.+))?$/.exec(rawPath);
          if (ghMatch) {
            const org = ghMatch[1], repo = ghMatch[2], ghPath = ghMatch[3], ref = ghMatch[4] ?? 'main';
            explorerPath = `_github/${org}/${repo}/${ref}/${ghPath}`;
          } else {
            // Repo root: github:org/repo@ref or github:org/repo
            ghMatch = /^github:([^/]+)\/([^@]+?)(?:@(.+))?$/.exec(rawPath);
            if (ghMatch) {
              const org = ghMatch[1], repo = ghMatch[2], ref = ghMatch[3] ?? 'main';
              explorerPath = `_github/${org}/${repo}/${ref}`;
            }
          }
        } else if (rawPath.startsWith('./')) {
          explorerPath = currentDir ? `${currentDir}/${rawPath.slice(2)}` : rawPath.slice(2);
        } else if (rawPath.startsWith('../')) {
          const upLevels = (rawPath.match(/\.\.\//g) ?? []).length;
          const dirParts = currentDir ? currentDir.split('/') : [];
          const targetDir = dirParts.slice(0, Math.max(0, dirParts.length - upLevels)).join('/');
          explorerPath = rawPath.replace(/^(\.\.\/)+/, '');
          explorerPath = targetDir ? `${targetDir}/${explorerPath}` : explorerPath;
        }
        return <CodeExplorer path={explorerPath} defaultFile={defaultFile} docsBase={docsBase} />;
      },
      codesnippet: (props: MarkdownBlockProps) => {
        const url = (props['data-url'] as string) ?? '';
        return <GitHubSnippet url={url} docsBase={docsBase} />;
      },
      pre: MarkdownPre,
      // Fenced code is handled structurally by pre; remaining code is inline.
      code: ({ className, children, ...props }: MarkdownCodeProps) => {
        // The syntax tree node is renderer metadata, not an HTML attribute.
        delete props.node;
        return (
          <code {...props} className={cn('bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-700/30 text-indigo-800 dark:text-indigo-200 px-1.5 py-0.5 rounded-md text-sm font-mono whitespace-nowrap', className)}>
            {children}
          </code>
        );
      },
      // Links - convert internal .md links to /docs/* paths without .md extension
      a: ({ href, ...props }: MarkdownLinkProps) => {
        // If custom link handler provided, use it
        if (onLinkClick && href) {
          return (
            <a
              {...props}
              href={href?assetUrl(href):href}
              onClick={(e) => {
                e.preventDefault();
                onLinkClick(href);
              }}
              className="text-primary underline hover:text-primary/80"
            />
          );
        }

        // Only relative document URLs enter the collection router. A remote .md file
        // is still external; keep its origin and fragment intact.
        const isInternalLink = href && docPath && !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(href);

        if (isInternalLink && href) {
          const suffixAt = href.search(/[?#]/);
          const suffix = suffixAt < 0 ? '' : href.slice(suffixAt);
          let path = suffixAt < 0 ? href : href.slice(0, suffixAt);

          // currentDir is computed once outside useMemo and closed over here.
          
          // Resolve relative prefixes
          if (path.startsWith('./')) {
            path = path.slice(2);
            path = currentDir ? `${currentDir}/${path}` : path;
          } else if (path.startsWith('../')) {
            // Count how many ../ we have
            const upLevels = (path.match(/\.\.\//g) || []).length;
            const dirParts = currentDir ? currentDir.split('/') : [];
            const targetDir = dirParts.slice(0, Math.max(0, dirParts.length - upLevels)).join('/');
            path = path.replace(/^(\.\.\/)+/, '');
            path = targetDir ? `${targetDir}/${path}` : path;
          } else {
            // Bare relative path (no ./ or ../), resolve relative to current dir
            path = currentDir ? `${currentDir}/${path}` : path;
          }
          
          // Remove .md extension
          path = path.replace(/\.md$/, '');
          
          // Handle README files (case-insensitive)
          if (/\/?readme$/i.test(path)) {
            path = path.replace(/\/?readme$/i, '');
          }
          
          // Build the /docs/* path
          const to = (path === '' || path === 'README' ? docsBase : `${docsBase}/${path}`) + suffix;
          
          return (
            <a
              {...props}
              href={assetUrl(to)}
              onClick={(e) => {
                if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return;
                e.preventDefault();
                void Promise.resolve(navigate(to));
              }}
              className="text-primary underline hover:text-primary/80"
            />
          );
        }
        
        // External link or anchor link - render normally
        return (
          <a
            {...props}
            href={href?.startsWith('#')?assetUrl(location.pathname)+href:href?assetUrl(href):href}
            target={href?.startsWith('http://') || href?.startsWith('https://') ? '_blank' : undefined}
            rel={href?.startsWith('http://') || href?.startsWith('https://') ? 'noopener noreferrer' : undefined}
            className="text-primary underline hover:text-primary/80"
          />
        );
      },
      // Unwrap images from <p> to avoid invalid nesting (<figure> inside <p>).
      // Markdown wraps standalone images in <p> by default, but DocImage may
      // render a <figure> (when the image has a title), which is not valid inside <p>.
      p: ({ children, ...props }: MarkdownBlockProps) => {
        const childArray = Array.isArray(children) ? children : [children];
        // If the paragraph contains only image(s) (ignoring whitespace strings), unwrap them
        const nonWhitespace = childArray.filter(
          (c) => !(typeof c === 'string' && c.trim() === ''),
        );
        const allImages = nonWhitespace.length > 0 && nonWhitespace.every((c) => {
          if (typeof c !== 'object' || c === null) return false;
          const el = c as ReactElementLike;
          // Check for image elements by props (src is unique to images in markdown)
          return el.props != null && typeof el.props === 'object' && 'src' in el.props;
        });
        if (allImages) return <>{children}</>;
        return <p {...props}>{children}</p>;
      },
      img: (props: MarkdownImageProps) => (
        <DocImage
          {...props}
          currentDir={currentDir}
          docsBase={docsBase}
          onLightbox={(src, alt) => { setLightboxSrc(src); setLightboxAlt(alt); }}
        />
      ),
      iframe: ({ src, title }: React.IframeHTMLAttributes<HTMLIFrameElement>) => {
        if (!trustedHtml || !title || !src || !/^\/docs\/architecture\/diagrams\/[a-z0-9-]+\.html$/.test(src)) return null;
        return <iframe
          className="my-5 block h-[27rem] w-full rounded-xl border border-border sm:h-[32rem]"
          src={assetUrl(`${src}?inline=1`)}
          title={title}
          loading="lazy"
          sandbox="allow-scripts allow-downloads"
        />;
      },
      table: ({ children, ...props }: React.HTMLAttributes<HTMLTableElement>) => (
        <div className="docs-table">
          <table {...props}>{children}</table>
        </div>
      ),
    };
  }, [assetUrl, location.pathname, docPath, docsBase, navigate, hideTitle, enableCallouts, enableCodeGroups, onLinkClick, currentDir, pageBrand, headingIcons, brandLogos, trustedHtml]);

  const codeRenderState = useMemo<CodeRenderState>(() => ({
    highlightedCode, copiedCodeId, setCopiedCodeId, enableMermaid,
    requestHighlight,
  }), [highlightedCode, copiedCodeId, setCopiedCodeId, enableMermaid, requestHighlight]);

  const renderedMarkdown = useMemo(() => (
    <ReactMarkdown
      remarkPlugins={remarkGfm ? [remarkGfm, remarkCodeGroup] : [remarkCodeGroup]}
      remarkRehypeOptions={
        {
          handlers: {
            codeGroup: (_state: unknown, node: unknown) => codeGroupToHast(node),
            codeExplorer: (_state: unknown, node: unknown) => codeExplorerToHast(node),
            codeSnippet: (_state: unknown, node: unknown) => codeSnippetToHast(node),
          },
        } as unknown as Record<string, unknown>
      }
      rehypePlugins={trustedHtml ? trustedRehypePlugins : untrustedRehypePlugins}
      // @ts-expect-error - react-markdown component types are complex and our custom components work correctly
      components={markdownComponents}
    >
      {markdownBody}
    </ReactMarkdown>
  ), [markdownBody, markdownComponents, trustedHtml]);

  // Frontmatter metadata table - only rendered for internal docs (plans, analyses, etc.)
  // User-facing docs use frontmatter for search/indexing only, not for display.
  const isInternalDoc = docPath.startsWith('internal/');
  const hasMetaHeader = isInternalDoc && (meta.status || meta.priority || meta.created || meta.updated || meta.author || meta.issue || meta.goal || meta['superseded-by']);
  const metaHeader = hasMetaHeader ? (() => {
    const s = meta.status ? getStatusStyle(String(meta.status)) : null;
    const statusLabel = meta.status ? String(meta.status).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : null;
    const desc = meta.status_description ? String(meta.status_description) : null;

    const priorityStyles: Record<string, string> = {
      high: 'text-red-600 dark:text-red-400',
      medium: 'text-amber-600 dark:text-amber-400',
      low: 'text-blue-600 dark:text-blue-400',
    };
    const priorityColor = meta.priority
      ? (priorityStyles[String(meta.priority).toLowerCase()] ?? 'text-muted-foreground')
      : '';

    const issueUrl = meta.issue ? String(meta.issue) : null;
    // Extract a short label from the URL (e.g. "org/repo#123" or just the URL)
    const issueLabel = issueUrl ? (() => {
      const ghMatch = /github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)/.exec(issueUrl);
      if (ghMatch) return `${ghMatch[1]}#${ghMatch[2]}`;
      return issueUrl;
    })() : null;

    type MetaRow = { label: string; value: React.ReactNode };
    const rows: MetaRow[] = [];

    if (typeof meta['superseded-by'] === 'string' && meta['superseded-by']) {
      const rawPath = meta['superseded-by'];
      // Strip leading "docs/" prefix and ".md" extension to build the route
      const routePath = rawPath.replace(/^docs\//, '').replace(/\.md$/, '');
      const to = `${docsBase}/${routePath}`;
      // Display label: last path segment without extension
      const displayLabel = routePath.split('/').pop() ?? routePath;
      rows.push({
        label: 'Superseded By',
        value: (
          <span className="inline-flex items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-semibold tracking-wide uppercase border bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700/40">
              Superseded
            </span>
            <a
              href={assetUrl(to)}
              onClick={(e) => { e.preventDefault(); void navigate(to); }}
              className="text-primary underline hover:text-primary/80 font-mono text-xs"
            >
              {displayLabel}
            </a>
          </span>
        ),
      });
    }
    if (s && statusLabel) {
      rows.push({
        label: 'Status',
        value: (
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-semibold tracking-wide uppercase border ${s.bg} ${s.text} ${s.border}`}>
              {statusLabel}
            </span>
            {desc && <span className="text-muted-foreground">{desc}</span>}
          </div>
        ),
      });
    }
    if (meta.priority) {
      rows.push({
        label: 'Priority',
        value: <span className={`font-medium ${priorityColor}`}>{String(meta.priority).charAt(0).toUpperCase() + String(meta.priority).slice(1)}</span>,
      });
    }
    if (meta.author) {
      rows.push({ label: 'Author', value: <span className="text-foreground/80">{String(meta.author)}</span> });
    }
    if (issueUrl && issueLabel) {
      rows.push({
        label: 'Issue',
        value: <a href={issueUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">{issueLabel}</a>,
      });
    }
    if (meta.goal) {
      rows.push({ label: 'Goal', value: <span className="text-foreground/80">{String(meta.goal)}</span> });
    }
    if (meta.created) {
      rows.push({ label: 'Created', value: <span className="text-foreground/70">{String(meta.created)}</span> });
    }
    if (meta.updated) {
      rows.push({ label: 'Updated', value: <span className="text-foreground/70">{String(meta.updated)}</span> });
    }

    return (
      <div className="mb-6 not-prose rounded-md border border-border/40 overflow-hidden text-sm">
        <table className="w-full">
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.label} className={i % 2 === 0 ? 'bg-muted/20' : ''}>
                <td className="px-3 py-1.5 text-xs font-medium text-muted-foreground w-24 align-middle">{row.label}</td>
                <td className="px-3 py-1.5 align-middle">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  })() : null;

  return (
    // Code frame presentation is CSS only: frames read it from these attributes, so frames
    // stay free of context and prerendered pages carry the host's choice too.
    <div className={cn('markdown-content', className)} data-docs-code-style={codeBlocks?.style} data-docs-code-tone={codeBlocks?.tone} data-docs-table-style={tables?.style}>
      {metaHeader}
      <CodeRenderContext.Provider value={codeRenderState}>
        {renderedMarkdown}
      </CodeRenderContext.Provider>

      <Dialog open={lightboxSrc !== null} onOpenChange={() => { setLightboxSrc(null); }}>
        <DialogContent aria-describedby={undefined} className="max-w-[90vw] max-h-[90vh] p-2 flex items-center justify-center bg-background/95 backdrop-blur-xs">
          <DialogTitle className="sr-only">{lightboxAlt || 'Documentation image'}</DialogTitle>
          {lightboxSrc && (
            <img
              src={lightboxSrc}
              alt={lightboxAlt}
              className="max-w-full max-h-[86vh] object-contain rounded-md"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { useMemo, type ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { DocsEnvironmentProvider, type DocsEnvironment, type DocsLinkProps } from 'vhcopress/renderer';
import { useTheme } from '@/contexts/ThemeContext';
import { config } from '@/config';
import { stackweaverDocsCodeBlocks } from '@/lib/docsPresentation';

/** A router link, so a link in a README navigates without a page load and takes the router's base path. */
function Link({ to, ...props }: DocsLinkProps) {
  return <RouterLink to={to} {...props} />;
}

/**
 * Connects vhcopress to the product's router and theme, for the Markdown the product renders:
 * module and workspace READMEs, which are untrusted content (#1143).
 */
export function ProductDocsEnvironment({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { resolvedTheme } = useTheme();
  const value = useMemo<Partial<DocsEnvironment>>(() => ({
    codeBlocks: stackweaverDocsCodeBlocks,
    basePath: config.basePath,
    staticRender: false,
    theme: resolvedTheme === 'dark' ? 'dark' : 'light',
    location: { pathname: location.pathname, hash: location.hash, key: location.key },
    navigate: (to: string, options?: { replace?: boolean }) => { void navigate(to, options); },
    Link,
  }), [location.pathname, location.hash, location.key, navigate, resolvedTheme]);
  return <DocsEnvironmentProvider value={value}>{children}</DocsEnvironmentProvider>;
}

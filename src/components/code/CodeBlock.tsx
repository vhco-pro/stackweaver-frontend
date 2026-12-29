// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type CSSProperties } from 'react';
import { toast } from '@/lib/toast';
import { DocsCodeBlock } from 'vhcopress/renderer';
import { JsonTokens } from '@/components/code/JsonSyntaxHighlighter';
import { InventoryOutputTokens } from '@/components/code/InventoryOutputTokens';
import { cn } from '@/lib/utils';

export interface CodeBlockProps {
  /** The exact text shown and copied. */
  code: string;
  /** Shown lowercase in the header. `json` and `ansible-inventory` output are coloured with the platform palette. */
  language?: string;
  /** Any CSS length. The body scrolls beyond it. `none` removes the limit. */
  maxHeight?: string;
  /** Names the scroll region for assistive technology. */
  label?: string;
  className?: string;
}

/**
 * The application's read-only code block. The frame, header and copy button are the docs code
 * frame (DocsCodeBlock and code-blocks.css, the same presentation as the vhcopress code blocks).
 * JSON is coloured by the same tokenizer and palette as the OpenTofu run and state viewers
 * (JsonTokens, lib/jsonTokenColors.ts), so a value reads the same wherever the platform shows it.
 * Other languages show as plain text.
 */
export function CodeBlock({ code, language = 'text', maxHeight = '24rem', label, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => { setCopied(false); }, 1500);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  const style = { '--app-code-max-height': maxHeight } as CSSProperties;

  return (
    <div className={cn('app-code-block', className)} style={style}>
      <DocsCodeBlock language={language} copied={copied} onCopy={handleCopy}>
        <div
          className="app-code-scroll"
          role="region"
          aria-label={label ?? `${language} code`}
          tabIndex={0}
        >
          <pre className={cn('text-foreground', language === 'ansible-inventory' && 'w-full! whitespace-pre-wrap! wrap-anywhere')}><code>{language === 'json' ? <JsonTokens json={code} /> : language === 'ansible-inventory' ? <InventoryOutputTokens output={code} /> : code}</code></pre>
        </div>
      </DocsCodeBlock>
    </div>
  );
}

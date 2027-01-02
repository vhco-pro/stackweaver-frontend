// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { tokenizeYaml, yamlTokenColors } from '@/lib/yamlTokens';
import { toast } from '@/lib/toast';
import { Copy, Check, WrapText } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface YamlViewerProps {
  content: string;
  className?: string;
  maxHeight?: string;
  showLineNumbers?: boolean;
  showCopyButton?: boolean;
  showWrapToggle?: boolean;
}

export function YamlViewer({
  content,
  className,
  maxHeight = '600px',
  showLineNumbers = true,
  showCopyButton = true,
  showWrapToggle = true,
}: YamlViewerProps) {
  const [copied, setCopied] = useState(false);
  const [wordWrap, setWordWrap] = useState(true);
  
  // A trailing newline ends the last line; it does not start an empty one.
  const tokenizedLines = useMemo(() => tokenizeYaml(content.replace(/\n$/, '')), [content]);

  const handleCopy = async () => {
    setCopied(false);
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Copying YAML failed');
    }
  };
  
  return (
    <div className={cn('relative overflow-hidden rounded-lg bg-slate-50 dark:bg-black/25', className)}>
      {/* Toolbar */}
      {(showCopyButton || showWrapToggle) && (
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
          {showWrapToggle && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle word wrap"
              className={cn(
                "h-7 w-7 max-sm:h-11 max-sm:w-11 text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-100",
                wordWrap && "bg-slate-900/5 text-slate-900 dark:bg-white/10 dark:text-slate-100"
              )}
              onClick={() => setWordWrap(!wordWrap)}
              title={wordWrap ? 'Disable word wrap' : 'Enable word wrap'}
            >
              <WrapText className="h-4 w-4" />
            </Button>
          )}
          {showCopyButton && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Copy to clipboard"
              className="h-7 w-7 max-sm:h-11 max-sm:w-11 text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-100"
              onClick={() => { void handleCopy(); }}
              title="Copy to clipboard"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
          )}
        </div>
      )}
      
      {/* Code content */}
      <div 
        className="overflow-auto"
        style={{ maxHeight }}
      >
        <div className="py-3 pr-4 font-[ui-monospace,SFMono-Regular,'JetBrains_Mono',Menlo,Consolas,monospace] text-sm font-normal leading-[1.65]">
          {tokenizedLines.map((tokens, index) => (
            <div 
              key={index} 
              className={cn(
                "flex",
                !wordWrap && "whitespace-nowrap"
              )}
            >
              {showLineNumbers && (
                <span className="w-[38px] shrink-0 select-none pr-3 text-right text-slate-500">
                  {index + 1}
                </span>
              )}
              <span className={wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>
                {tokens.map((token, tokenIndex) => (
                  <span key={tokenIndex} className={yamlTokenColors[token.type]}>
                    {token.value}
                  </span>
                ))}
                {tokens.length === 0 && '\n'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

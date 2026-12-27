// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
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

interface TokenizedLine {
  lineNumber: number;
  tokens: Token[];
}

interface Token {
  type: 'key' | 'value' | 'string' | 'number' | 'boolean' | 'null' | 'comment' | 'anchor' | 'alias' | 'tag' | 'punctuation' | 'indent' | 'text';
  value: string;
}

// Tokenize a YAML line for syntax highlighting
function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  
  // Handle empty lines
  if (line.trim() === '') {
    tokens.push({ type: 'text', value: line });
    return tokens;
  }
  
  // Capture leading whitespace
  const indentMatch = line.match(/^(\s*)/);
  if (indentMatch && indentMatch[1]) {
    tokens.push({ type: 'indent', value: indentMatch[1] });
    line = line.slice(indentMatch[1].length);
  }
  
  // Handle comments (full line)
  if (line.startsWith('#')) {
    tokens.push({ type: 'comment', value: line });
    return tokens;
  }
  
  // Handle document markers
  if (line === '---' || line === '...') {
    tokens.push({ type: 'punctuation', value: line });
    return tokens;
  }
  
  // Handle list items
  if (line.startsWith('- ') || line === '-') {
    tokens.push({ type: 'punctuation', value: '-' });
    if (line.length > 1) {
      line = line.slice(1);
      // Continue processing the rest
    } else {
      return tokens;
    }
  }
  
  // Check for key: value pattern
  const keyValueMatch = line.match(/^(\s*)([^\s:]+)(\s*:\s*)(.*)$/);
  if (keyValueMatch) {
    const [, leadingSpace, key, colon, value] = keyValueMatch;
    
    if (leadingSpace) {
      tokens.push({ type: 'indent', value: leadingSpace });
    }
    
    tokens.push({ type: 'key', value: key });
    tokens.push({ type: 'punctuation', value: colon.trim() });
    
    if (value) {
      // Add space before value
      const spaceMatch = colon.match(/:(\s+)/);
      if (spaceMatch) {
        tokens.push({ type: 'text', value: ' ' });
      }
      
      // Tokenize value
      tokenizeValue(value.trim(), tokens);
    }
    
    return tokens;
  }
  
  // Handle quoted strings at start
  if (line.startsWith('"') || line.startsWith("'")) {
    tokens.push({ type: 'string', value: line });
    return tokens;
  }
  
  // Default: just add as text
  tokenizeValue(line, tokens);
  return tokens;
}

function tokenizeValue(value: string, tokens: Token[]): void {
  // Handle inline comments
  const commentIdx = value.indexOf(' #');
  let mainValue = value;
  let comment = '';
  
  if (commentIdx > -1) {
    mainValue = value.slice(0, commentIdx);
    comment = value.slice(commentIdx);
  }
  
  // Handle different value types
  if (mainValue.startsWith('"') || mainValue.startsWith("'")) {
    // Quoted string
    tokens.push({ type: 'string', value: mainValue });
  } else if (mainValue.startsWith('&')) {
    // Anchor
    tokens.push({ type: 'anchor', value: mainValue });
  } else if (mainValue.startsWith('*')) {
    // Alias
    tokens.push({ type: 'alias', value: mainValue });
  } else if (mainValue.startsWith('!')) {
    // Tag
    const spaceIdx = mainValue.indexOf(' ');
    if (spaceIdx > -1) {
      tokens.push({ type: 'tag', value: mainValue.slice(0, spaceIdx) });
      tokens.push({ type: 'text', value: ' ' });
      tokenizeValue(mainValue.slice(spaceIdx + 1), tokens);
    } else {
      tokens.push({ type: 'tag', value: mainValue });
    }
  } else if (/^-?\d+(\.\d+)?$/.test(mainValue)) {
    // Number
    tokens.push({ type: 'number', value: mainValue });
  } else if (/^(true|false|yes|no|on|off)$/i.test(mainValue)) {
    // Boolean
    tokens.push({ type: 'boolean', value: mainValue });
  } else if (/^(null|~)$/i.test(mainValue)) {
    // Null
    tokens.push({ type: 'null', value: mainValue });
  } else if (mainValue.startsWith('[') || mainValue.startsWith('{')) {
    // Inline array or object - highlight as value
    tokens.push({ type: 'value', value: mainValue });
  } else if (mainValue.startsWith('|') || mainValue.startsWith('>')) {
    // Multi-line string indicator
    tokens.push({ type: 'punctuation', value: mainValue.charAt(0) });
    if (mainValue.length > 1) {
      tokens.push({ type: 'text', value: mainValue.slice(1) });
    }
  } else if (mainValue) {
    // Regular string value (unquoted)
    tokens.push({ type: 'value', value: mainValue });
  }
  
  // Add comment if present
  if (comment) {
    tokens.push({ type: 'comment', value: comment });
  }
}

// Token colours, from the design lab (docs/internal/design/prototypes/playbook-detail-lab): muted
// violet keys, readable values, and every colour paired for the light and dark themes.
const tokenColors: Record<Token['type'], string> = {
  key: 'text-violet-600 dark:text-violet-400',
  value: 'text-slate-900 dark:text-slate-100',
  string: 'text-emerald-600 dark:text-emerald-400',
  number: 'text-blue-600 dark:text-blue-400',
  boolean: 'text-blue-600 dark:text-blue-400',
  null: 'text-blue-600 dark:text-blue-400',
  comment: 'text-slate-500 italic',
  anchor: 'text-fuchsia-600 dark:text-fuchsia-400',
  alias: 'text-fuchsia-600 dark:text-fuchsia-400',
  tag: 'text-violet-600 dark:text-violet-400',
  punctuation: 'text-slate-500 dark:text-slate-400',
  indent: '',
  text: 'text-slate-900 dark:text-slate-100',
};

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
  
  const tokenizedLines = useMemo<TokenizedLine[]>(() => {
    // A trailing newline ends the last line; it does not start an empty one.
    const lines = content.replace(/\n$/, '').split('\n');
    return lines.map((line, index) => ({
      lineNumber: index + 1,
      tokens: tokenizeLine(line),
    }));
  }, [content]);
  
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
          {tokenizedLines.map((line) => (
            <div 
              key={line.lineNumber} 
              className={cn(
                "flex",
                !wordWrap && "whitespace-nowrap"
              )}
            >
              {showLineNumbers && (
                <span className="w-[38px] shrink-0 select-none pr-3 text-right text-slate-500">
                  {line.lineNumber}
                </span>
              )}
              <span className={wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>
                {line.tokens.map((token, tokenIndex) => (
                  <span key={tokenIndex} className={tokenColors[token.type]}>
                    {token.value}
                  </span>
                ))}
                {line.tokens.length === 0 && '\n'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { JsonSyntaxHighlighter } from '@/components/code/JsonSyntaxHighlighter';
import { jsonTokenColors } from '@/lib/jsonTokenColors';
import { planValueJson, presentPlanValues, sameValue, UNKNOWN, UNKNOWN_TEXT } from './planValues';

interface ResourceDiffViewProps {
  before: unknown;
  after: unknown;
  afterUnknown?: unknown;
  beforeSensitive?: unknown;
  afterSensitive?: unknown;
  isCreate?: boolean;
  isDelete?: boolean;
  resourceAddress?: string;
}

interface DiffLine {
  type: 'normal' | 'changed' | 'unknown' | 'unchanged-marker';
  line: string;
  indent: string;
  key?: string;
  beforeValue?: string;
  afterValue?: string;
  unchangedKeys?: string[];
  unchangedCount?: number;
  unchangedValues?: Array<{ key: string; value: unknown }>;
  isCreate?: boolean; // Track if this is a create operation (no tilde needed)
}

/**
 * Build diff lines with metadata for rendering, from values presentPlanValues prepared: an unknown
 * value is the UNKNOWN marker, so comparing the two sides is enough to find every change.
 */
function buildDiffLines(
  before: unknown,
  after: unknown,
  indent: number = 0,
  showUnchanged: boolean = false,
  isCreate: boolean = false
): DiffLine[] {
  const indentStr = '  '.repeat(indent);

  // Handle create (only after exists)
  if ((before === null || before === undefined) && after !== null && after !== undefined) {
    return formatObjectLines(after, indent, isCreate);
  }

  // Handle delete (only before exists)
  if ((after === null || after === undefined) && before !== null && before !== undefined) {
    return [{ type: 'normal', line: planValueJson(before), indent: '' }];
  }

  if (!isPlainObject(before) || !isPlainObject(after)) {
    return [{ type: 'normal', line: planValueJson(after), indent: indentStr }];
  }

  const lines: DiffLine[] = [{ type: 'normal', line: '{', indent: indentStr }];
  const unchangedValues: Array<{ key: string; value: unknown }> = [];
  const keyIndent = indentStr + '  ';

  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const beforeVal = before[key];
    const afterVal = after[key];

    if (key in before && key in after && sameValue(beforeVal, afterVal)) {
      unchangedValues.push({ key, value: beforeVal });
      if (showUnchanged) {
        lines.push({ type: 'normal', line: `"${key}": ${formatValue(beforeVal, indent + 1)}`, indent: keyIndent, isCreate });
      }
    } else if (!(key in before)) {
      lines.push(afterVal === UNKNOWN
        ? { type: 'unknown', line: `"${key}": → ${UNKNOWN_TEXT}`, indent: keyIndent, key }
        : { type: 'normal', line: `"${key}": ${formatValue(afterVal, indent + 1)}`, indent: keyIndent });
    } else if (!(key in after)) {
      lines.push({ type: 'normal', line: `"${key}": ${formatValue(beforeVal, indent + 1)}`, indent: keyIndent });
    } else if (isPrimitive(beforeVal) && isPrimitive(afterVal)) {
      const beforeStr = formatPrimitive(beforeVal);
      const afterStr = formatPrimitive(afterVal);
      lines.push({
        type: 'changed',
        line: `"${key}": ${beforeStr} → ${afterStr}`,
        indent: keyIndent,
        key,
        beforeValue: beforeStr,
        afterValue: afterStr,
        isCreate,
      });
    } else if (isPlainObject(beforeVal) && isPlainObject(afterVal)) {
      lines.push({ type: isCreate ? 'normal' : 'changed', line: `"${key}": {`, indent: keyIndent, key, isCreate });
      // The nested lines bring their own braces; the key line replaces the opening one.
      lines.push(...buildDiffLines(beforeVal, afterVal, indent + 1, showUnchanged, isCreate).slice(1));
    } else {
      // A list, or a value that changes shape or becomes unknown as a whole: the old value, then the new.
      const [opening, ...rest] = `${planValueJson(beforeVal)} → ${planValueJson(afterVal)}`.split('\n');
      lines.push({ type: isCreate ? 'normal' : 'changed', line: `"${key}": ${opening}`, indent: keyIndent, key, isCreate });
      lines.push(...rest.map((line): DiffLine => ({ type: 'normal', line, indent: keyIndent, isCreate })));
    }
  }

  // Add unchanged marker if there are hidden unchanged keys
  if (unchangedValues.length > 0 && !showUnchanged) {
    lines.push({
      type: 'unchanged-marker',
      line: `... ${unchangedValues.length} unchanged attribute${unchangedValues.length !== 1 ? 's' : ''} hidden`,
      indent: keyIndent,
      unchangedKeys: unchangedValues.map(({ key }) => key),
      unchangedCount: unchangedValues.length,
      unchangedValues,
    });
  }

  lines.push({ type: 'normal', line: '}', indent: indentStr });
  return lines;
}

/**
 * Format an object into lines with unknown markers
 */
function formatObjectLines(obj: unknown, indent: number = 0, isCreate: boolean = false): DiffLine[] {
  const indentStr = '  '.repeat(indent);
  if (!isPlainObject(obj)) return [{ type: 'normal', line: planValueJson(obj), indent: '' }];

  // Sort keys for consistent display
  const keys = Object.keys(obj).sort();
  if (keys.length === 0) return [{ type: 'normal', line: '{}', indent: indentStr }];

  return [
    { type: 'normal', line: '{', indent: indentStr },
    ...keys.map((key): DiffLine => obj[key] === UNKNOWN
      ? { type: 'unknown', line: `"${key}": → ${UNKNOWN_TEXT}`, indent: indentStr + '  ', key, isCreate }
      : { type: 'normal', line: `"${key}": ${formatValue(obj[key], indent + 1)}`, indent: indentStr + '  ', isCreate }),
    { type: 'normal', line: '}', indent: indentStr },
  ];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrimitive(value: unknown): boolean {
  return value === null || value === undefined || 
         typeof value === 'string' || typeof value === 'number' || 
         typeof value === 'boolean';
}

function formatPrimitive(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return planValueJson(value);
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  return String(value);
}

function formatValue(value: unknown, indent: number): string {
  if (isPrimitive(value)) {
    return formatPrimitive(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const indentStr = '  '.repeat(indent);
    const items = value.map(item => `${indentStr}  ${formatValue(item, indent + 1)}`).join(',\n');
    return `[\n${items}\n${indentStr}]`;
  }
  if (typeof value === 'object' && value !== null) {
    return planValueJson(value);
  }
  return String(value);
}

/**
 * Render diff lines with syntax highlighting and interactive elements
 */
function DiffLinesRenderer({ 
  lines, 
  onToggleUnchanged
}: { 
  lines: DiffLine[];
  onToggleUnchanged: () => void;
}) {
  const [expandedUnchanged, setExpandedUnchanged] = useState<Set<string>>(new Set());

  const handleToggleUnchanged = (markerKey: string) => {
    const newExpanded = new Set(expandedUnchanged);
    if (newExpanded.has(markerKey)) {
      newExpanded.delete(markerKey);
    } else {
      newExpanded.add(markerKey);
    }
    setExpandedUnchanged(newExpanded);
    onToggleUnchanged();
  };

  // Build expanded lines including unchanged attributes when expanded
  const expandedLines: DiffLine[] = [];
  lines.forEach((line) => {
    if (line.type === 'unchanged-marker' && line.unchangedKeys && line.unchangedValues) {
      const markerKey = line.unchangedKeys.join(',');
      const isExpanded = expandedUnchanged.has(markerKey);
      
      // Add the marker line
      expandedLines.push(line);
      
      // If expanded, add the unchanged attributes inline with proper indentation
      if (isExpanded) {
        line.unchangedValues.forEach(({ key, value }) => {
          // Use the same indent as the marker line (which is already at the correct level)
          const valueIndent = line.indent;

            // For primitive values, format inline; for complex, use JSON.stringify with proper indentation
            if (isPrimitive(value)) {
              expandedLines.push({
                type: 'normal',
                line: `"${key}": ${formatPrimitive(value)}`,
                indent: valueIndent
              });
            } else {
              // For complex values, format them with proper indentation
              const indentLevel = valueIndent.length / 2;
              const formattedValue = formatValue(value, indentLevel + 1);
              // Split the formatted value into lines
              const valueLines = formattedValue.split('\n');
              if (valueLines.length === 1) {
                // Single line value
                expandedLines.push({
                  type: 'normal',
                  line: `"${key}": ${formattedValue}`,
                  indent: valueIndent
                });
              } else {
                // Multi-line value - format it properly using JSON.stringify
                const jsonString = planValueJson(value);
                const jsonLines = jsonString.split('\n');
                
                if (jsonLines.length === 1) {
                  // Single line
                  expandedLines.push({
                    type: 'normal',
                    line: `"${key}": ${jsonString}`,
                    indent: valueIndent
                  });
                } else {
                  // Multi-line: first line with key and opening brace/bracket
                  expandedLines.push({
                    type: 'normal',
                    line: `"${key}": ${jsonLines[0]}`,
                    indent: valueIndent
                  });
                  // Add remaining lines - JSON.stringify already provides proper 2-space indentation
                  // Each line will have the base indent (valueIndent) plus its JSON indentation
                  jsonLines.slice(1).forEach(jsonLine => {
                    expandedLines.push({
                      type: 'normal',
                      line: jsonLine, // jsonLine already has its own indentation from JSON.stringify
                      indent: valueIndent // base indent is added separately in rendering
                    });
                  });
                }
              }
            }
        });
      }
    } else {
      expandedLines.push(line);
    }
  });

  return (
    <div className="font-mono text-sm">
      <pre className="whitespace-pre">
        {expandedLines.map((line, idx) => {
          // Unchanged marker - make it clickable
          if (line.type === 'unchanged-marker' && line.unchangedKeys) {
            const markerKey = line.unchangedKeys.join(',');
            const isExpanded = expandedUnchanged.has(markerKey);
            return (
              <button
                type="button"
                key={idx}
                aria-expanded={isExpanded}
                className="flex w-full max-sm:min-w-11 items-center text-left cursor-pointer hover:bg-muted/50 px-1 max-sm:min-h-12 rounded-sm group focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleUnchanged(markerKey);
                }}
              >
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3 text-muted-foreground mr-1" />
                ) : (
                  <ChevronRight className="h-3 w-3 text-muted-foreground mr-1" />
                )}
                <span className="text-muted-foreground italic">{line.indent}{line.line}</span>
              </button>
            );
          }

          // Unknown value line
          if (line.type === 'unknown') {
            const keyMatch = line.line.match(/^"([^"]+)":\s*→\s*unknown \(computed at apply time\)/);
            if (keyMatch) {
              const [, key] = keyMatch;
              const showTilde = !line.isCreate;
              return (
                <div key={idx} className="flex items-center">
                  <span className="text-muted-foreground whitespace-pre">{line.indent}</span>
                  {/* Reserve space for tilde - always show space, tilde only when needed */}
                  <span className="inline-block w-3 mr-2 text-right">
                    {showTilde && (
                      <span className="text-blue-400 dark:text-blue-300 font-mono">~</span>
                    )}
                  </span>
                  <span className={jsonTokenColors.key}>"{key}"</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="text-blue-500 dark:text-blue-400 mx-1">→</span>
                  <span className="text-yellow-600 dark:text-yellow-400 italic">unknown (computed at apply time)</span>
                </div>
              );
            }
          }

          // Changed line - check if it's a key with opening brace first (parent blocks)
          if (line.type === 'changed' && line.line.match(/^"([^"]+)":\s*[{[]$/)) {
            const keyMatch = line.line.match(/^"([^"]+)":\s*([{[])$/);
            if (keyMatch) {
              const [, key, bracket] = keyMatch;
              const showTilde = !line.isCreate;
              return (
                <div key={idx} className="flex items-center">
                  <span className="text-muted-foreground whitespace-pre">{line.indent}</span>
                  {/* Reserve space for tilde - always show space, tilde only when needed */}
                  <span className="inline-block w-3 mr-2 text-right">
                    {showTilde && (
                      <span className="text-blue-400 dark:text-blue-300 font-mono">~</span>
                    )}
                  </span>
                  <span className={jsonTokenColors.key}>"{key}"</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="text-blue-600 dark:text-blue-400">{bracket}</span>
                </div>
              );
            }
          }

          // Changed line with arrow
          if (line.type === 'changed') {
            // Show tilde character for change diffs (not creates)
            const showTilde = !line.isCreate;
            
            // Always try to parse from line first (most reliable)
            // Match pattern: "key": beforeValue → afterValue
            const match = line.line.match(/^"([^"]+)":\s*(.+?)\s*→\s*(.+)$/);
            if (match) {
              const [, key, beforeVal, afterVal] = match;
              return (
                <div key={idx} className="flex items-center flex-wrap">
                  <span className="text-muted-foreground whitespace-pre">{line.indent}</span>
                  {/* Reserve space for tilde - always show space, tilde only when needed */}
                  <span className="inline-block w-3 mr-2 text-right">
                    {showTilde && (
                      <span className="text-blue-400 dark:text-blue-300 font-mono">~</span>
                    )}
                  </span>
                  <span className={jsonTokenColors.key}>"{key}"</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="inline-block">
                    <JsonSyntaxHighlighter 
                      json={beforeVal.trim()} 
                      maxHeight="none"
                      className="bg-transparent p-0 inline"
                    />
                  </span>
                  <span className="text-blue-500 dark:text-blue-400 mx-1">→</span>
                  <span className="inline-block">
                    {afterVal.includes(UNKNOWN_TEXT) ? (
                      <span className="text-yellow-600 dark:text-yellow-400 italic">{afterVal}</span>
                    ) : (
                      <JsonSyntaxHighlighter 
                        json={afterVal.trim()} 
                        maxHeight="none"
                        className="bg-transparent p-0 inline"
                      />
                    )}
                  </span>
                </div>
              );
            }
            // Fallback: use stored values if available
            if (line.beforeValue !== undefined && line.afterValue !== undefined && line.key) {
              return (
                <div key={idx} className="flex items-center flex-wrap">
                  <span className="text-muted-foreground whitespace-pre">{line.indent}</span>
                  {/* Reserve space for tilde - always show space, tilde only when needed */}
                  <span className="inline-block w-3 mr-2 text-right">
                    {showTilde && (
                      <span className="text-blue-400 dark:text-blue-300 font-mono">~</span>
                    )}
                  </span>
                  <span className={jsonTokenColors.key}>"{line.key}"</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="inline-block">
                    <JsonSyntaxHighlighter 
                      json={line.beforeValue.trim()} 
                      maxHeight="none"
                      className="bg-transparent p-0 inline"
                    />
                  </span>
                  <span className="text-blue-500 dark:text-blue-400 mx-1">→</span>
                  <span className="inline-block">
                    {line.afterValue.includes(UNKNOWN_TEXT) ? (
                      <span className="text-yellow-600 dark:text-yellow-400 italic">{line.afterValue}</span>
                    ) : (
                      <JsonSyntaxHighlighter 
                        json={line.afterValue.trim()} 
                        maxHeight="none"
                        className="bg-transparent p-0 inline"
                      />
                    )}
                  </span>
                </div>
              );
            }
            // Final fallback: render the whole line (shouldn't happen)
            return (
              <div key={idx} className="flex items-center">
                <span className="text-muted-foreground">{line.indent}</span>
                <JsonSyntaxHighlighter 
                  json={line.line} 
                  maxHeight="none"
                  className="bg-transparent p-0"
                />
              </div>
            );
          }

          // Regular line - check if it contains an arrow for inline diff
          // Check if line has format: "key": value or just value
          const keyValueMatch = line.line.match(/^"([^"]+)":\s*(.+)$/);
          if (keyValueMatch) {
            const [, key, value] = keyValueMatch;
            // Check if value contains arrow (for changed values)
            if (value.includes('→')) {
              const parts = value.split('→').map(s => s.trim());
              if (parts.length === 2) {
                // Show tilde for change diffs (not creates)
                const showTilde = !line.isCreate;
                return (
                  <div key={idx} className="flex items-center flex-wrap">
                    <span className="text-muted-foreground whitespace-pre">{line.indent}</span>
                    {/* Reserve space for tilde - always show space, tilde only when needed */}
                    <span className="inline-block w-3 mr-1 text-right">
                      {showTilde && (
                        <span className="text-blue-400 dark:text-blue-300 font-mono">~</span>
                      )}
                    </span>
                    <span className={jsonTokenColors.key}>"{key}"</span>
                    <span className="text-muted-foreground">: </span>
                    <span className="inline-block">
                      <JsonSyntaxHighlighter 
                        json={parts[0].trim()} 
                        maxHeight="none"
                        className="bg-transparent p-0 inline"
                      />
                    </span>
                    <span className="text-blue-500 dark:text-blue-400 mx-1">→</span>
                    <span className="inline-block">
                      {parts[1].includes(UNKNOWN_TEXT) ? (
                        <span className="text-yellow-600 dark:text-yellow-400 italic">{parts[1]}</span>
                      ) : (
                        <JsonSyntaxHighlighter 
                          json={parts[1].trim()} 
                          maxHeight="none"
                          className="bg-transparent p-0 inline"
                        />
                      )}
                    </span>
                  </div>
                );
              }
            }
          }
          
          // Regular line - check if it starts with a key (to reserve tilde space)
          const keyMatch = (line.line).match(/^"([^"]+)":/);
          const isKeyLine = keyMatch !== null;
          
          return (
            <div key={idx} className="flex items-start">
              <span className="text-muted-foreground whitespace-pre">{line.indent}</span>
              {/* Reserve space for tilde on key lines to maintain alignment */}
              {isKeyLine && (
                <span className="inline-block w-3 mr-2"></span>
              )}
              <div className="flex-1">
                <JsonSyntaxHighlighter 
                  json={line.line} 
                  maxHeight="none"
                  className="bg-transparent p-0"
                />
              </div>
            </div>
          );
        })}
      </pre>
    </div>
  );
}

export function ResourceDiffView({ 
  before, 
  after, 
  afterUnknown,
  beforeSensitive,
  afterSensitive,
  isCreate = false
}: ResourceDiffViewProps) {
  const [showUnchanged, setShowUnchanged] = useState(false);

  const diffLines = useMemo(() => {
    const [shownBefore, shownAfter] = presentPlanValues(before, after, { afterUnknown, beforeSensitive, afterSensitive });
    return buildDiffLines(shownBefore, shownAfter, 0, showUnchanged, isCreate);
  }, [before, after, afterUnknown, beforeSensitive, afterSensitive, showUnchanged, isCreate]);

  const handleToggleUnchanged = () => {
    // Toggle showUnchanged to show/hide the unchanged attributes
    setShowUnchanged(!showUnchanged);
  };

  // Only render if there's actual content to show
  if (!before && !after) {
    return null;
  }

  return (
    <div className="mt-3">
      {/* Diff Content with Syntax Highlighting - No header, always expanded */}
      <div className="bg-muted/30 border rounded-md overflow-hidden">
        <div className="p-4 overflow-auto max-h-[500px] relative">
          <DiffLinesRenderer
            lines={diffLines}
            onToggleUnchanged={handleToggleUnchanged}
          />
        </div>
      </div>
    </div>
  );
}

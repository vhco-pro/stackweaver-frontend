// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The accessibility guard (#490, items 2 and 3). eslint-plugin-jsx-a11y would hold these two rules,
// but it has no release for ESLint 10 yet, so this test reads the source with the TypeScript parser
// and holds them itself:
//
// 1. Nothing a mouse can click is out of reach of a keyboard. An element that is not a control
//    (a div, span, p, li, tr, a Card or Badge) carries no click handler unless it is a real
//    control in disguise (an interactive role, a tabIndex and a key handler), is hidden from
//    assistive technology (a dialog backdrop), only stops a click reaching a parent control, or
//    repeats a control inside it that a keyboard reaches (marked `// a11y: pointer shortcut for ...`).
// 2. Every label names something. A label points at its control with htmlFor, wraps it, or names
//    a group or widget that refers back to it with aria-labelledby.
//
// The bug report is docs/internal/bug-reports/frontend/keyboard-and-label-accessibility-gaps.md.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.tsx') && !name.includes('.test.') ? [path] : [];
  });
}

/** Elements that are controls already: a click on them is reachable from the keyboard. */
const CONTROL_TAGS = new Set(['button', 'a', 'input', 'select', 'textarea', 'summary', 'option', 'label']);
/**
 * Components that are controls, so a click handler on them is reachable from the keyboard. Any
 * other component with a click handler (a Card, a Badge, an icon, a chart mark) is checked like a div.
 */
const CONTROL_COMPONENTS = new Set([
  'Button', 'ButtonPrimitive', 'GradientButton', 'InputAction', 'Input', 'Link', 'NavLink', 'SidebarItemLink', 'MetaChip',
  'StatusFilterChip', 'DropdownMenuItem', 'DropdownMenuCheckboxItem', 'DropdownMenuRadioItem', 'TabsTrigger', 'PickerBox',
  'SelectItem', 'Switch', 'Checkbox', 'OptionHeader',
  // The welcome page's own buttons (pages/Welcome), each of which renders a <button>.
  'ChoiceCard', 'JoinButton', 'TextButton',
]);
const SLOT_COMPONENTS = new Set([
  'Surface', 'Button', 'DropdownMenuItem', 'DropdownMenuCheckboxItem', 'DropdownMenuRadioItem',
  'DialogTrigger', 'DropdownMenuTrigger',
]);
/** Roles that make an element a control, when it also takes focus and keys. */
const CONTROL_ROLES = new Set([
  'button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
  'option', 'treeitem', 'separator', 'slider', 'gridcell',
]);
const CLICK_HANDLERS = ['onClick', 'onDoubleClick', 'onMouseDown'];
/** The naming comment points to a real control with a matching data-a11y-control attribute. */
const POINTER_SHORTCUT = /\/\/ a11y: pointer shortcut for ([\w-]+)/;
/** Components that are, or render, the control a label names. */
const LABELLED_CONTROLS = new Set([
  'input', 'select', 'textarea', 'button', 'Input', 'Textarea', 'Checkbox', 'Switch', 'RadioGroupItem', 'SelectTrigger', 'SearchField',
]);

interface Finding {
  file: string;
  line: number;
  what: string;
}

function tagName(node: ts.JsxOpeningLikeElement): string {
  return node.tagName.getText();
}

function attribute(node: ts.JsxOpeningLikeElement, name: string): ts.JsxAttribute | undefined {
  return node.attributes.properties.find(
    (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name,
  );
}

/** Whether an element is a container rather than a control: a lowercase tag, a motion.div, or a container component. */
function isContainer(tag: string): boolean {
  const base = tag.startsWith('motion.') ? tag.slice('motion.'.length) : tag;
  if (/^[a-z]/.test(base)) return !CONTROL_TAGS.has(base);
  return !CONTROL_COMPONENTS.has(base);
}

/** An arrow function whose body does nothing but stop the event (stopPropagation, preventDefault). */
function onlyStopsTheEvent(attr: ts.JsxAttribute): boolean {
  const init = attr.initializer;
  if (!init || !ts.isJsxExpression(init) || !init.expression || !ts.isArrowFunction(init.expression)) return false;
  const body = init.expression.body;
  const calls = ts.isBlock(body)
    ? body.statements.map((s) => (ts.isExpressionStatement(s) ? s.expression : undefined))
    : [body];
  return calls.length > 0 && calls.every((c) => c !== undefined && /^\w+\.(stopPropagation|preventDefault)\(\)$/.test(c.getText()));
}

function isTrue(attr: ts.JsxAttribute | undefined): boolean {
  if (!attr) return false;
  if (!attr.initializer) return true;
  const text = attr.initializer.getText();
  return text === '"true"' || text === "'true'" || text === '{true}';
}

function literal(node: ts.JsxOpeningLikeElement, name: string) {
  const value = attribute(node, name)?.initializer;
  return value && ts.isStringLiteral(value) ? value.text : undefined;
}

function hasValue(node: ts.JsxOpeningLikeElement, name: string) {
  const value = attribute(node, name)?.initializer?.getText();
  return value !== undefined && value !== '""' && value !== "''" && !/^\{\s*(undefined|null|false)\s*\}$/.test(value);
}

function asChildControl(node: ts.JsxOpeningLikeElement): boolean {
  if (!ts.isJsxOpeningElement(node) || !ts.isJsxElement(node.parent)) return false;
  const children = node.parent.children.filter((child) => !ts.isJsxText(child) || child.getText().trim());
  const child = children.length === 1 ? children[0] : undefined;
  if (!child) return false;
  if (ts.isJsxElement(child)) return realControl(child.openingElement);
  return ts.isJsxSelfClosingElement(child) && realControl(child);
}

function realControl(node: ts.JsxOpeningLikeElement): boolean {
  if (isTrue(attribute(node, 'disabled')) || isTrue(attribute(node, 'aria-disabled')) ||
    isTrue(attribute(node, 'aria-hidden')) || isTrue(attribute(node, 'inert')) ||
    /^\{?\s*["']?-\d+["']?\s*\}?$/.test(attribute(node, 'tabIndex')?.initializer?.getText() ?? '')) return false;
  if (isTrue(attribute(node, 'asChild'))) return SLOT_COMPONENTS.has(tagName(node)) && asChildControl(node);
  const tag = literal(node, 'as') ?? tagName(node);
  if (tag === 'a') return hasValue(node, 'href');
  if (tag === 'Link' || tag === 'NavLink') return hasValue(node, 'to');
  if (tag === 'input') return literal(node, 'type') !== 'hidden';
  return !isContainer(tag) && tag !== 'label' && tag !== 'option';
}

function hasShortcutControl(node: ts.JsxOpeningLikeElement, key: string): boolean {
  // A chart mark can sit inside a map callback, with its control beside the chart in the same JSX.
  let scope: ts.Node = node;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isReturnStatement(parent) || ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent)) break;
    if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) scope = parent;
  }
  function find(candidate: ts.Node): boolean {
    if (candidate !== node && (ts.isJsxOpeningElement(candidate) || ts.isJsxSelfClosingElement(candidate)) &&
      literal(candidate, 'data-a11y-control') === key && realControl(candidate)) {
      const tag = tagName(candidate);
      if (tag === 'OptionHeader') return hasValue(candidate, 'onPress');
      if (tag.startsWith('DropdownMenu') && hasValue(candidate, 'onSelect')) return true;
      return ['onClick', 'onChange', 'href', 'to'].some(name => hasValue(candidate, name));
    }
    return ts.forEachChild(candidate, find) ?? false;
  }
  return find(scope);
}

function scan(file: string, text: string): { clicks: Finding[]; labels: Finding[] } {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const clicks: Finding[] = [];
  const labels: Finding[] = [];
  const line = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const labelledBy = new Set<string>();

  const pendingIds: { id: string; node: ts.Node }[] = [];
  const pendingFor: { id: string; node: ts.Node }[] = [];
  const ids = new Set<string>();

  function visit(node: ts.Node) {
    if (ts.isJsxAttribute(node) && node.name.getText() === 'aria-labelledby' && node.initializer) {
      // Every id the attribute can name: a literal, or the text of the expression that makes it.
      const init = node.initializer;
      const value = ts.isStringLiteral(init) ? init.text : init.getText();
      for (const part of value.split(/\s+/)) labelledBy.add(part);
      labelledBy.add(value);
    }

    if (ts.isJsxAttribute(node) && node.name.getText() === 'id' && node.initializer && ts.isStringLiteral(node.initializer)) {
      ids.add(node.initializer.text);
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = tagName(node);

      const asChild = isTrue(attribute(node, 'asChild'));
      const deadLink = tag === 'a' && !hasValue(node, 'href');
      if ((isContainer(tag) || asChild || deadLink) && !realControl(node)) {
        for (const handler of CLICK_HANDLERS) {
          const attr = attribute(node, handler);
          if (!attr) continue;
          // A full-screen backdrop: hidden from assistive technology, closed by its own control.
          const cls = attribute(node, 'className')?.initializer?.getText() ?? '';
          if (isTrue(attribute(node, 'aria-hidden')) && /\bfixed\b/.test(cls) && /\binset-0\b/.test(cls)) continue;
          if (onlyStopsTheEvent(attr)) continue;
          const shortcut = POINTER_SHORTCUT.exec(text.slice(node.getStart(), attr.getStart()))?.[1];
          if (shortcut && hasShortcutControl(node, shortcut)) continue;
          const role = attribute(node, 'role')?.initializer;
          const roleText = role && ts.isStringLiteral(role) ? role.text : '';
          const keyboard =
            CONTROL_ROLES.has(roleText) &&
            attribute(node, 'tabIndex') !== undefined &&
            !/^(\{\s*-1\s*\}|["']-1["'])$/.test(attribute(node, 'tabIndex')?.initializer?.getText() ?? '') &&
            (attribute(node, 'onKeyDown') !== undefined || attribute(node, 'onKeyUp') !== undefined);
          if (!keyboard) clicks.push({ file, line: line(node), what: `<${tag} ${handler}>` });
        }
      }

      if (tag === 'label' || tag === 'Label') {
        const htmlFor = attribute(node, 'htmlFor')?.initializer;
        const named = htmlFor !== undefined;
        if (htmlFor && ts.isStringLiteral(htmlFor)) pendingFor.push({ id: htmlFor.text, node });
        const parent = node.parent;
        let wraps = false;
        if (ts.isJsxOpeningElement(node) && ts.isJsxElement(parent)) {
          const find = (n: ts.Node): boolean => {
            if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && LABELLED_CONTROLS.has(tagName(n))) return true;
            return ts.forEachChild(n, find) ?? false;
          };
          wraps = parent.children.some(find);
        }
        const id = attribute(node, 'id')?.initializer;
        if (!named && !wraps) {
          if (id) pendingIds.push({ id: ts.isStringLiteral(id) ? id.text : id.getText(), node });
          else labels.push({ file, line: line(node), what: `<${tag}> names no control` });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  // A literal htmlFor names an id written in the same file; one computed at runtime is not checked.
  for (const { id, node } of pendingFor) {
    if (!ids.has(id)) labels.push({ file, line: line(node), what: `<label htmlFor=${id}> names no element in this file` });
  }
  for (const { id, node } of pendingIds) {
    if (!labelledBy.has(id)) labels.push({ file, line: line(node), what: `<label id=${id}> is not referenced by aria-labelledby` });
  }
  return { clicks, labels };
}

const results = sources(SRC).map((path) => scan(relative(SRC, path), readFileSync(path, 'utf8')));
const clickFindings = results.flatMap((r) => r.clicks);
const show = (findings: Finding[]) => findings.map((f) => `${f.file}:${f.line} ${f.what}`);

describe('accessibility guard', () => {
  it('reaches every clickable element from the keyboard', () => {
    expect(show(clickFindings)).toEqual([]);
  });

  it('ties every label to the control or group it names', () => {
    expect(show(results.flatMap((r) => r.labels))).toEqual([]);
  });

  it('requires a keyboard control for a pointer shortcut or an asChild click', () => {
    const sample = `
      const A = () => <div
        // a11y: pointer shortcut for show
        onClick={show}><span>Details</span></div>;
      const B = () => <Surface asChild onClick={show}><div>Details</div></Surface>;
      const C = () => <Surface asChild onClick={show}><button>Details</button></Surface>;
      const D = () => <div
        // a11y: pointer shortcut for show
        onClick={show}><button data-a11y-control="show" onClick={show}>Details</button></div>;
      const E = () => <div
        // a11y: pointer shortcut for show
        onClick={show}><button data-a11y-control="show" disabled onClick={show}>Details</button></div>;
      const F = () => <div
        // a11y: pointer shortcut for show
        onClick={show}><span data-a11y-control="show">Details</span></div>;
      const G = () => <div asChild onClick={show}><button>Details</button></div>;
    `;
    expect(scan('sample.tsx', sample).clicks.map((finding) => finding.what))
      .toEqual(['<div onClick>', '<Surface onClick>', '<div onClick>', '<div onClick>', '<div onClick>']);
  });

  it('catches what it is meant to catch', () => {
    // A canary, so a parser change cannot turn the guard into a silent pass.
    const sample = `
      const A = () => <div onClick={go}>x</div>;
      const B = () => <Card onClick={go}>x</Card>;
      const B2 = () => <Surface variant="card" onClick={go}>x</Surface>;
      const B3 = () => <Surface as="button" onClick={go}>x</Surface>;
      const C = () => <div onClick={(e) => e.stopPropagation()}>x</div>;
      const D = () => <div role="button" tabIndex={0} onKeyDown={k} onClick={go}>x</div>;
      const E = () => <div aria-hidden="true" className="fixed inset-0" onClick={close} />;
      const E4 = () => <span aria-hidden="true" onClick={go}>x</span>;
      const E5 = () => <Copy className="h-4 w-4" onClick={copy} />;
      const E6 = () => <Button onClick={go}>ok</Button>;
      const E7 = () => <a onClick={go}>no href</a>;
      const E9 = () => <a href={undefined} onClick={go}>undefined href</a>;
      const E10 = () => <div role="button" tabIndex="-1" onKeyDown={k} onClick={go}>x</div>;
      const E8 = () => <div role="button" tabIndex={-1} onKeyDown={k} onClick={go}>x</div>;
      const E2 = () => <div
        // a11y: pointer shortcut for expand
        onClick={toggle}><button data-a11y-control="expand" onClick={toggle}>Expand</button></div>;
      const E3 = () => <div
        // a shortcut, but naming nothing
        onClick={toggle}>x</div>;
      const F = () => <Label>Name</Label>;
      const G = () => <><Label htmlFor="n">Name</Label><Input id="n" /></>;
      const G2 = () => <Label htmlFor="missing">Name</Label>;
      const H = () => <Label id="g">Group</Label>;
      const I = () => <div role="group" aria-labelledby="g" />;
      const J = () => <label><Checkbox />Pick</label>;
      const J2 = () => <label><button type="button">Pick</button></label>;
      const K = () => <Label id="orphan">Nothing refers to me</Label>;
    `;
    const found = scan('sample.tsx', sample);
    expect(found.clicks.map((f) => f.what)).toEqual(['<div onClick>', '<Card onClick>', '<Surface onClick>', '<span onClick>', '<Copy onClick>', '<a onClick>', '<a onClick>', '<div onClick>', '<div onClick>', '<div onClick>']);
    expect(found.labels.map((f) => f.what)).toEqual(['<Label> names no control', '<label htmlFor=missing> names no element in this file', '<label id=orphan> is not referenced by aria-labelledby']);
  });
});

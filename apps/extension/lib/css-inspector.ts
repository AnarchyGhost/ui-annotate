/**
 * Data of the CSS Inspector panel: computed styles in groups, the box model, and the CSS rules that
 * match the element, read from the page's stylesheets. Everything here is page data, shown as text.
 */

export interface StyleProperty {
  name: string;
  value: string;
}

export interface StyleGroup {
  title: string;
  properties: StyleProperty[];
}

export interface Sides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BoxModel {
  margin: Sides;
  border: Sides;
  padding: Sides;
  /** Content box, in CSS pixels. */
  width: number;
  height: number;
}

export interface RuleDeclaration {
  name: string;
  /** As written in the stylesheet, var() included. */
  value: string;
  important: boolean;
  /** Computed value of the property when the written one uses var(). */
  resolved: string | null;
  /** A matching rule with a higher priority sets the same property. */
  overridden: boolean;
}

export interface MatchedRule {
  selector: string;
  /** File of the stylesheet (path or URL), "<style>" or "style attribute". */
  source: string;
  /** Conditions of the enclosing @media / @supports / @container / @layer rules. */
  conditions: string[];
  declarations: RuleDeclaration[];
  /** The live declaration block, to edit the rule (or the element's style attribute). */
  style: CSSStyleDeclaration;
}

export interface MatchedRules {
  /** Highest priority first, as in DevTools. */
  rules: MatchedRule[];
  /** Stylesheets of another origin, which the browser does not let scripts read. */
  unreadable: number;
}

const MAX_RULES = 80;
const MAX_DECLARATIONS = 60;
const MAX_VALUE = 300;

const clip = (value: string, max = MAX_VALUE) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

/** Values that say "nothing set": a property showing one of them is left out of its group. */
const DEFAULTISH = new Set(["none", "normal", "auto", "0px", "0s", "static", "visible", "rgba(0, 0, 0, 0)", "start", "baseline", "stretch", "nowrap", "row", "content-box", "0px none rgb(0, 0, 0)", "0% 0%"]);
/** Shown even with a default value: they are what one looks at first. */
const ALWAYS = new Set(["display", "position", "width", "height", "font-size", "font-family", "font-weight", "line-height", "color"]);

const LAYOUT = ["display", "position", "top", "right", "bottom", "left", "z-index", "float", "overflow-x", "overflow-y", "box-sizing"];
const FLEX = ["flex-direction", "flex-wrap", "justify-content", "align-items", "align-content", "gap"];
const GRID = ["grid-template-columns", "grid-template-rows", "grid-auto-flow", "justify-items", "align-items", "gap"];
const ITEM = ["flex-grow", "flex-shrink", "flex-basis", "align-self", "justify-self", "order", "grid-column", "grid-row"];
const BOX = ["width", "height", "min-width", "max-width", "min-height", "max-height", "margin", "padding", "border", "border-radius", "outline"];
const TEXT = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-transform", "text-decoration-line", "white-space", "color"];
const EFFECTS = ["background-color", "background-image", "opacity", "box-shadow", "filter", "transform", "transition", "cursor", "visibility", "pointer-events"];

/** Computed styles of `element` in groups, without the properties left at a default value. */
export function computedGroups(element: Element): StyleGroup[] {
  const style = getComputedStyle(element);
  const parent = element.parentElement ? getComputedStyle(element.parentElement).display : "";
  const layout = [...LAYOUT];
  if (style.display.includes("flex")) layout.push(...FLEX);
  if (style.display.includes("grid")) layout.push(...GRID);
  if (parent.includes("flex") || parent.includes("grid")) layout.push(...ITEM);
  const group = (title: string, names: string[]): StyleGroup => ({
    title,
    properties: [...new Set(names)].flatMap((name) => {
      const value = readProperty(style, name);
      if (!value || (!ALWAYS.has(name) && DEFAULTISH.has(value))) return [];
      return [{ name, value: clip(value) }];
    }),
  });
  return [group("Layout", layout), group("Box", BOX), group("Text", TEXT), group("Colors & effects", EFFECTS)].filter((item) => item.properties.length > 0);
}

/** Computed shorthands (margin, border…) are empty when their sides differ: then list the sides. */
function readProperty(style: CSSStyleDeclaration, name: string): string {
  const value = style.getPropertyValue(name);
  if (value || !["margin", "padding", "border", "border-radius", "outline"].includes(name)) return value;
  if (name === "border-radius") {
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => style.getPropertyValue(`border-${corner}-radius`));
    return corners.every((corner) => corner === corners[0]) ? (corners[0] ?? "") : corners.join(" ");
  }
  const sides = ["top", "right", "bottom", "left"];
  if (name === "border" || name === "outline") {
    const widths = sides.map((side) => style.getPropertyValue(`${name}-${side}-width`));
    return widths.every((width) => width === "0px") ? "" : sides.map((side, index) => `${side} ${widths[index]}`).join(", ");
  }
  return sides.map((side) => style.getPropertyValue(`${name}-${side}`)).join(" ");
}

export function boxModel(element: Element): BoxModel {
  const style = getComputedStyle(element);
  const sides = (prefix: string, suffix = ""): Sides => ({
    top: px(style.getPropertyValue(`${prefix}-top${suffix}`)),
    right: px(style.getPropertyValue(`${prefix}-right${suffix}`)),
    bottom: px(style.getPropertyValue(`${prefix}-bottom${suffix}`)),
    left: px(style.getPropertyValue(`${prefix}-left${suffix}`)),
  });
  const border = sides("border", "-width");
  const padding = sides("padding");
  const rect = element.getBoundingClientRect();
  return {
    margin: sides("margin"),
    border,
    padding,
    width: round(Math.max(0, rect.width - border.left - border.right - padding.left - padding.right)),
    height: round(Math.max(0, rect.height - border.top - border.bottom - padding.top - padding.bottom)),
  };
}

const px = (value: string) => round(Number.parseFloat(value) || 0);
const round = (value: number) => Math.round(value * 100) / 100;

type Specificity = [number, number, number];

/**
 * Specificity of one complex selector (no top-level comma). :where() counts nothing; :is(), :not()
 * and :has() count their most specific argument; legacy pseudo-elements (:before) count as ones.
 */
export function specificity(selector: string): Specificity {
  const result: Specificity = [0, 0, 0];
  const add = (other: Specificity) => other.forEach((value, index) => (result[index as 0 | 1 | 2] += value));
  // Attribute values and strings could hold any character: count the bracket, drop the inside.
  const source = selector.replace(/\[[^\]]*\]/g, "[]").replace(/(["'])(?:\\.|(?!\1).)*\1/g, "");
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const functional = rest.match(/^:(where|is|not|has|matches|-webkit-any|nth-child|nth-last-child)\(/i);
    if (functional) {
      const end = closingParen(source, index + functional[0].length - 1);
      const inner = source.slice(index + functional[0].length, end);
      const name = functional[1]!.toLowerCase();
      if (name === "nth-child" || name === "nth-last-child") {
        result[1] += 1;
        const of = inner.match(/\bof\s+(.+)$/i);
        if (of?.[1]) add(maxSpecificity(splitSelectorList(of[1])));
      } else if (name !== "where") {
        add(maxSpecificity(splitSelectorList(inner)));
      }
      index = end + 1;
      continue;
    }
    const token = rest.match(/^(::?[\w-]+(\([^)]*\))?|#[\w-]+|\.[\w-]+|\[\]|\*|[a-zA-Z][\w-]*|.)/);
    const text = token?.[0] ?? rest[0]!;
    if (text.startsWith("::") || /^:(before|after|first-line|first-letter)$/i.test(text)) result[2] += 1;
    else if (text.startsWith(":") || text.startsWith(".") || text === "[]") result[1] += 1;
    else if (text.startsWith("#")) result[0] += 1;
    else if (/^[a-zA-Z]/.test(text)) result[2] += 1;
    index += text.length;
  }
  return result;
}

function closingParen(source: string, open: number): number {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "(") depth += 1;
    else if (source[index] === ")" && --depth === 0) return index;
  }
  return source.length;
}

/** Splits "a, b:is(c, d)" at its top-level commas. */
export function splitSelectorList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const char = list[index];
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts.filter(Boolean);
}

function maxSpecificity(selectors: string[]): Specificity {
  return selectors.map(specificity).reduce<Specificity>((best, next) => (compare(next, best) > 0 ? next : best), [0, 0, 0]);
}

const compare = (a: Specificity, b: Specificity) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

interface Candidate {
  rule: MatchedRule;
  specificity: Specificity;
  order: number;
  inline: boolean;
}

/**
 * CSS rules of the page that match `element`, highest priority first, with the declarations that a
 * higher-priority rule overrides marked.
 * shortcut: cascade layers, @scope and nested rules are not ranked (layered rules count as
 * unlayered, nested rules are skipped) and @container conditions are not evaluated; upgrade if
 * pages using them show wrong overrides.
 */
export function matchedRules(element: Element): MatchedRules {
  const candidates: Candidate[] = [];
  let unreadable = 0;
  let order = 0;
  const visit = (rules: CSSRuleList, source: string, conditions: string[]) => {
    for (const rule of Array.from(rules)) {
      if (candidates.length >= MAX_RULES) return;
      if (isStyleRule(rule)) {
        const matching = splitSelectorList(rule.selectorText).filter((selector) => safeMatches(element, selector));
        if (matching.length > 0) {
          candidates.push({ rule: toRule(rule.selectorText, rule.style, source, conditions, element), specificity: maxSpecificity(matching), order: order++, inline: false });
        }
      } else if (isMediaRule(rule)) {
        if (safeMatchMedia(rule.conditionText)) visit(rule.cssRules, source, [...conditions, `@media ${rule.conditionText}`]);
      } else if (isSupportsRule(rule)) {
        if (safeSupports(rule.conditionText)) visit(rule.cssRules, source, [...conditions, `@supports ${rule.conditionText}`]);
      } else if (isGroupingRule(rule)) {
        const label = rule.cssText.slice(0, rule.cssText.indexOf("{")).trim();
        visit(rule.cssRules, source, [...conditions, clip(label, 120)]);
      }
    }
  };
  for (const sheet of sheetsFor(element)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      unreadable += 1;
      continue;
    }
    if (sheet.disabled || (sheet.media.mediaText && !safeMatchMedia(sheet.media.mediaText))) continue;
    visit(rules, sheetSource(sheet), []);
  }
  const inlineStyle = (element as HTMLElement).style;
  if (inlineStyle && inlineStyle.length > 0) {
    candidates.push({ rule: toRule("element.style", inlineStyle, "style attribute", [], element), specificity: [0, 0, 0], order: order++, inline: true });
  }
  // Priority: inline over rules, then specificity, then the later rule. !important flips it per property.
  candidates.sort((a, b) => Number(b.inline) - Number(a.inline) || compare(b.specificity, a.specificity) || b.order - a.order);
  markOverridden(candidates.map((candidate) => candidate.rule));
  return { rules: candidates.map((candidate) => candidate.rule), unreadable };
}

/** Rules come highest priority first: a property is set by its first !important, else its first declaration. */
function markOverridden(rules: MatchedRule[]): void {
  const winner = new Map<string, RuleDeclaration>();
  for (const important of [true, false]) {
    for (const rule of rules) {
      for (const declaration of rule.declarations) {
        if (declaration.important === important && !winner.has(declaration.name)) winner.set(declaration.name, declaration);
      }
    }
  }
  for (const rule of rules) for (const declaration of rule.declarations) declaration.overridden = winner.get(declaration.name) !== declaration;
}

function toRule(selector: string, style: CSSStyleDeclaration, source: string, conditions: string[], element: Element): MatchedRule {
  const computed = getComputedStyle(element);
  const declarations = parseDeclarations(style.cssText).map(({ name, value, important }) => ({
    name,
    value: clip(value),
    important,
    resolved: value.includes("var(") ? clip(computed.getPropertyValue(name).trim()) || null : null,
    overridden: false,
  }));
  return { selector: clip(selector, 200), source, conditions, declarations, style };
}

/**
 * Declarations as written, from the block's cssText. Not style.item(): it expands shorthands into
 * longhands, and a shorthand with var() leaves every longhand empty ("pending substitution").
 * shortcut: overrides compare property names, so a shorthand and its longhands (padding vs
 * padding-top) do not override each other; upgrade if that misleads.
 */
export function parseDeclarations(cssText: string): Array<{ name: string; value: string; important: boolean }> {
  const result: Array<{ name: string; value: string; important: boolean }> = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  const push = (text: string) => {
    const colon = text.indexOf(":");
    if (colon < 1) return;
    const name = text.slice(0, colon).trim();
    let value = text.slice(colon + 1).trim();
    const important = /!\s*important$/i.test(value);
    if (important) value = value.replace(/\s*!\s*important$/i, "");
    if (name && value && result.length < MAX_DECLARATIONS) result.push({ name: name.startsWith("--") ? name : name.toLowerCase(), value, important });
  };
  for (let index = 0; index < cssText.length; index += 1) {
    const char = cssText[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === ";" && depth === 0) {
      push(cssText.slice(start, index));
      start = index + 1;
    }
  }
  push(cssText.slice(start));
  return result;
}

/** The document's sheets, and those of the shadow roots between the element and the document. */
function sheetsFor(element: Element): CSSStyleSheet[] {
  const sheets: CSSStyleSheet[] = [];
  const roots: Array<Document | ShadowRoot> = [];
  for (let root = element.getRootNode() as Document | ShadowRoot; ; ) {
    roots.unshift(root);
    if (!(root instanceof ShadowRoot)) break;
    root = root.host.getRootNode() as Document | ShadowRoot;
  }
  for (const root of roots) {
    sheets.push(...Array.from(root.styleSheets ?? []), ...(root.adoptedStyleSheets ?? []));
  }
  return sheets;
}

/** Vite serves each CSS file of the app as a <style data-vite-dev-id="/abs/path.css">. */
function sheetSource(sheet: CSSStyleSheet): string {
  const node = sheet.ownerNode;
  const viteFile = node instanceof Element ? node.getAttribute("data-vite-dev-id") : null;
  if (viteFile) return clip(viteFile.split("?")[0]!, 200);
  if (sheet.href) {
    try {
      const url = new URL(sheet.href);
      return clip(url.origin === location.origin ? url.pathname : url.href, 200);
    } catch {
      return clip(sheet.href, 200);
    }
  }
  return "<style>";
}

const isStyleRule = (rule: CSSRule): rule is CSSStyleRule => "selectorText" in rule && "style" in rule;
const isMediaRule = (rule: CSSRule): rule is CSSMediaRule => typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule;
const isSupportsRule = (rule: CSSRule): rule is CSSSupportsRule => typeof CSSSupportsRule !== "undefined" && rule instanceof CSSSupportsRule;
const isGroupingRule = (rule: CSSRule): rule is CSSGroupingRule => "cssRules" in rule && !("selectorText" in rule);

function safeMatches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}

function safeMatchMedia(query: string): boolean {
  try {
    return window.matchMedia(query).matches;
  } catch {
    return true;
  }
}

function safeSupports(condition: string): boolean {
  try {
    return CSS.supports(condition);
  } catch {
    return true;
  }
}

/** One line for the comment or the clipboard. */
export const declarationText = (name: string, value: string) => `${name}: ${value};`;

/** A value edited in the inspector, applied live to the page until reverted. */
export interface StyleEdit {
  style: CSSStyleDeclaration;
  name: string;
  /** Where the edit applies: a selector and its file, or the element. */
  target: string;
  from: string;
  to: string;
  /** The declaration as it was in `style`, to put back. */
  before: { value: string; priority: string };
}

/**
 * Sets `name: value` on a declaration block and returns the edit, or null when the browser rejects
 * the value (the block is then left as it was). "!important" at the end of the value is kept as priority.
 */
export function applyEdit(style: CSSStyleDeclaration, name: string, input: string, target: string, from: string, previous?: StyleEdit): StyleEdit | null {
  const before = previous?.before ?? { value: style.getPropertyValue(name), priority: style.getPropertyPriority(name) };
  const important = /!\s*important\s*$/i.test(input);
  const value = input.replace(/\s*!\s*important\s*$/i, "").trim();
  if (!value) return null;
  const current = { value: style.getPropertyValue(name), priority: style.getPropertyPriority(name) };
  style.setProperty(name, value, important ? "important" : before.priority);
  // An invalid value is ignored by setProperty; an unchanged block means the browser refused it.
  if (style.getPropertyValue(name) === current.value && style.getPropertyPriority(name) === current.priority && value !== current.value) return null;
  return { style, name, target, from: previous?.from ?? from, to: important ? `${value} !important` : value, before };
}

export function revertEdit(edit: StyleEdit): void {
  if (edit.before.value) edit.style.setProperty(edit.name, edit.before.value, edit.before.priority);
  else edit.style.removeProperty(edit.name);
}

/** The edits as note text, grouped by where they apply. */
export function editsText(edits: StyleEdit[]): string {
  const groups = new Map<string, string[]>();
  for (const edit of edits) {
    const lines = groups.get(edit.target) ?? [];
    lines.push(`  ${edit.name}: ${edit.from || "(unset)"} → ${edit.to};`);
    groups.set(edit.target, lines);
  }
  return [...groups].map(([target, lines]) => `${target}\n${lines.join("\n")}`).join("\n");
}

/**
 * Where the inspector goes next to the editor: on its right, else on its left; on a screen too
 * narrow for both side by side, along the top or bottom edge, away from the editor.
 */
export function placeInspector(
  editor: { left: number; top: number; right: number; bottom: number },
  width: number,
  viewport = { width: window.innerWidth, height: window.innerHeight },
): { left: number; top: number; width: number; maxHeight: number } {
  const gap = 8;
  const edge = 12;
  const fullHeight = viewport.height - 2 * edge;
  // Level with the editor, raised when that leaves less than 520px (or the whole height) below.
  const top = Math.max(edge, Math.min(editor.top, viewport.height - edge - Math.min(fullHeight, 520)));
  const maxHeight = viewport.height - edge - top;
  if (editor.right + gap + width <= viewport.width - edge) return { left: editor.right + gap, top, width, maxHeight };
  if (editor.left - gap - width >= edge) return { left: editor.left - gap - width, top, width, maxHeight };
  const narrow = Math.min(width, viewport.width - 2 * edge);
  const left = Math.max(edge, (viewport.width - narrow) / 2);
  const spaceBelow = viewport.height - edge - (editor.bottom + gap);
  const spaceAbove = editor.top - gap - edge;
  if (spaceBelow >= spaceAbove) return { left, top: editor.bottom + gap, width: narrow, maxHeight: Math.max(spaceBelow, 120) };
  const aboveHeight = Math.max(spaceAbove, 120);
  return { left, top: Math.max(edge, editor.top - gap - aboveHeight), width: narrow, maxHeight: aboveHeight };
}

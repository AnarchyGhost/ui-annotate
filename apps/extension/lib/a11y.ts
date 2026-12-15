/**
 * Accessibility checks of one element for the inspector: contrast (WCAG 1.4.3 / 1.4.6), role, name,
 * keyboard access and target size (2.5.8 / 2.5.5). Approximations of what a screen reader or an
 * audit tool computes, enough to spot a problem from the page.
 */

export type Rgba = [number, number, number, number];

export interface A11yCheck {
  name: string;
  value: string;
  /** pass: meets AAA (or no issue); warn: AA only or worth a look; fail: below AA; info: nothing to grade. */
  status: "pass" | "warn" | "fail" | "info";
}

const INTERACTIVE = new Set(["link", "button", "checkbox", "radio", "switch", "slider", "textbox", "combobox", "searchbox", "tab", "menuitem", "option", "spinbutton"]);

export function a11yChecks(element: Element): A11yCheck[] {
  const checks: A11yCheck[] = [];
  const style = getComputedStyle(element);
  const role = roleOf(element);
  const interactive = INTERACTIVE.has(role);

  if (element.textContent?.trim()) checks.push(contrastCheck(element, style));
  checks.push({ name: "role", value: role || "none (generic)", status: "info" });

  // Name and keyboard matter for controls and images; on plain text they are noise.
  if (interactive || role === "img" || element.hasAttribute("aria-label") || element.hasAttribute("aria-labelledby")) {
    const name = accessibleName(element);
    checks.push(name ? { name: "accessible name", value: `"${name}"`, status: "info" } : { name: "accessible name", value: "missing", status: "fail" });
  }
  if (interactive || element.hasAttribute("tabindex")) {
    const focus = keyboardAccess(element);
    checks.push({ name: "keyboard", value: focus, status: interactive && focus !== "in tab order" ? "fail" : "info" });
  }

  if (interactive) {
    const rect = element.getBoundingClientRect();
    const smallest = Math.min(rect.width, rect.height);
    checks.push({
      name: "target size",
      value: `${round(rect.width)} × ${round(rect.height)} px: AA ${smallest >= 24 ? "✓" : "✗"} (24), AAA ${smallest >= 44 ? "✓" : "✗"} (44)`,
      status: smallest >= 44 ? "pass" : smallest >= 24 ? "warn" : "fail",
    });
  }
  if (element.closest("[aria-hidden=true]")) checks.push({ name: "aria-hidden", value: "hidden from screen readers", status: interactive ? "fail" : "warn" });
  return checks;
}

function contrastCheck(element: Element, style: CSSStyleDeclaration): A11yCheck {
  const background = effectiveBackground(element);
  const foreground = parseColor(style.color);
  if (!foreground) return { name: "contrast", value: `unknown text color ${style.color}`, status: "info" };
  if (!background.exact) return { name: "contrast", value: `not measured: ${background.reason}, check it by eye`, status: "warn" };
  const ratio = contrastRatio(composite(foreground, background.color), background.color);
  const large = isLargeText(style);
  const [aa, aaa] = large ? [3, 4.5] : [4.5, 7];
  return {
    name: "contrast",
    value: `${ratio.toFixed(2)}:1, ${hex(composite(foreground, background.color))} on ${hex(background.color)}, ${large ? "large" : "normal"} text: AA ${ratio >= aa ? "✓" : "✗"} (${aa}), AAA ${ratio >= aaa ? "✓" : "✗"} (${aaa})`,
    status: ratio >= aaa ? "pass" : ratio >= aa ? "warn" : "fail",
  };
}

/** WCAG large text: 24px, or 18.66px (14pt) bold. */
export const isLargeText = (style: Pick<CSSStyleDeclaration, "fontSize" | "fontWeight">) => {
  const size = parseFloat(style.fontSize);
  return size >= 24 || (size >= 18.66 && (parseInt(style.fontWeight, 10) || 400) >= 700);
};

/**
 * The color behind the element's text: its own and its ancestors' background colors, composited up
 * to the first opaque one, over white. An image or gradient on the way makes it unknown.
 * shortcut: ignores positioned siblings drawn behind the text and opacity; upgrade with
 * elementsFromPoint if pages rely on them.
 */
export function effectiveBackground(element: Element): { color: Rgba; exact: true } | { exact: false; reason: string } {
  const layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const color = parseColor(style.backgroundColor);
    if (color && color[3] > 0) layers.push(color);
    if (color && color[3] >= 1) break;
    if (style.backgroundImage && style.backgroundImage !== "none") return { exact: false, reason: "background image or gradient" };
  }
  return { color: layers.reduceRight<Rgba>((below, layer) => composite(layer, below), [255, 255, 255, 1]), exact: true };
}

/** `top` drawn over `bottom` (source-over). */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const alpha = top[3] + bottom[3] * (1 - top[3]);
  if (alpha === 0) return [0, 0, 0, 0];
  const channel = (index: number) => (top[index]! * top[3] + bottom[index]! * bottom[3] * (1 - top[3])) / alpha;
  return [channel(0), channel(1), channel(2), alpha];
}

export function contrastRatio(a: Rgba, b: Rgba): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

function luminance([r, g, b]: Rgba): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** rgb()/rgba() as computed styles give them; other syntaxes (oklch, color()) through a canvas. */
export function parseColor(value: string): Rgba | null {
  const match = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i);
  if (match) {
    const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1);
    return [Number(match[1]), Number(match[2]), Number(match[3]), alpha];
  }
  if (value === "transparent") return [0, 0, 0, 0];
  if (typeof OffscreenCanvas === "undefined") return null;
  const context = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

const hex = ([r, g, b]: Rgba) => `#${[r, g, b].map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
const round = (value: number) => Math.round(value * 10) / 10;

export function roleOf(element: Element): string {
  const explicit = element.getAttribute("role")?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  const tag = element.localName;
  if (tag === "a" || tag === "area") return element.hasAttribute("href") ? "link" : "";
  if (tag === "input") {
    const type = (element as HTMLInputElement).type;
    if (["button", "submit", "reset", "image"].includes(type)) return "button";
    if (type === "range") return "slider";
    if (type === "number") return "spinbutton";
    if (type === "search") return "searchbox";
    if (type === "checkbox" || type === "radio") return type;
    return type === "hidden" ? "" : "textbox";
  }
  if (tag === "img") return element.getAttribute("alt") === "" ? "presentation" : "img";
  if (/^h[1-6]$/.test(tag)) return "heading";
  const implicit: Record<string, string> = {
    button: "button", summary: "button", select: "combobox", textarea: "textbox", nav: "navigation", main: "main",
    header: "banner", footer: "contentinfo", aside: "complementary", ul: "list", ol: "list", li: "listitem",
    form: "form", dialog: "dialog", table: "table", section: "region", article: "article", p: "paragraph",
  };
  return implicit[tag] ?? "";
}

/** aria-labelledby, aria-label, label, alt, content, title: the usual order, simplified. */
export function accessibleName(element: Element): string {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    const root = element.getRootNode() as Document | ShadowRoot;
    const text = clean(labelledBy.split(/\s+/).map((id) => root.getElementById?.(id)?.textContent).join(" "));
    if (text) return text;
  }
  const label = clean(element.getAttribute("aria-label"));
  if (label) return label;
  const labels = (element as HTMLInputElement).labels;
  if (labels && labels.length > 0) return clean(Array.from(labels, (node) => node.textContent).join(" "));
  if (element.localName === "img" || (element.localName === "input" && (element as HTMLInputElement).type === "image")) return clean(element.getAttribute("alt")) || clean(element.getAttribute("title"));
  if (element.localName === "input" && ["button", "submit", "reset"].includes((element as HTMLInputElement).type)) return clean((element as HTMLInputElement).value);
  if (!["input", "select", "textarea"].includes(element.localName)) {
    const text = clean(element.textContent);
    if (text) return text;
  }
  return clean(element.getAttribute("title")) || clean(element.getAttribute("placeholder"));
}

function keyboardAccess(element: Element): string {
  if ((element as HTMLButtonElement).disabled) return "disabled";
  const tabIndex = (element as HTMLElement).tabIndex;
  if (tabIndex === undefined) return "not focusable";
  if (tabIndex >= 0) return "in tab order";
  return element.hasAttribute("tabindex") ? "focusable by script only (tabindex=-1)" : "not focusable";
}

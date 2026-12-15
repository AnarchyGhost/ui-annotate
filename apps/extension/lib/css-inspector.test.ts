import { afterEach, describe, expect, it } from "vitest";
import { applyEdit, computedGroups, editsText, matchedRules, parseDeclarations, placeInspector, revertEdit, specificity, splitSelectorList } from "./css-inspector";

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("specificity", () => {
  it.each([
    ["button", [0, 0, 1]],
    [".save", [0, 1, 0]],
    ["#app .toolbar > button.save:hover", [1, 3, 1]],
    ["a[href^='http']::before", [0, 1, 2]],
    ["p:before", [0, 0, 2]],
    [":where(#app) .x", [0, 1, 0]],
    [":is(#app, .x) p", [1, 0, 1]],
    [":not(.a, .b.c) span", [0, 2, 1]],
    ["li:nth-child(2n of .item)", [0, 2, 1]],
    ["*", [0, 0, 0]],
  ])("%s", (selector, expected) => {
    expect(specificity(selector)).toEqual(expected);
  });
});

describe("splitSelectorList", () => {
  it("splits at top-level commas only", () => {
    expect(splitSelectorList("a, b:is(c, d), [data-x='1,2']")).toEqual(["a", "b:is(c, d)", "[data-x='1,2']"]);
  });
});

describe("matchedRules", () => {
  // jsdom has no matchMedia: the test viewport is wider than 1px.
  window.matchMedia = ((query: string) => ({ matches: query.includes("min-width") })) as unknown as typeof window.matchMedia;

  it("lists matching rules by priority and marks overridden declarations", () => {
    document.head.innerHTML = `<style>
      button { color: red; padding: 4px; }
      .save { color: blue; }
      #save { padding: 8px; }
      .other { color: green; }
      @media (min-width: 1px) { .save { margin: 2px; } }
      @media (max-width: 1px) { .save { margin: 9px; } }
      button { border-width: 1px !important; }
      #save { border-width: 3px; }
    </style>`;
    document.body.innerHTML = `<button id="save" class="save" style="font-weight: 700">Save</button>`;
    const { rules, unreadable } = matchedRules(document.querySelector("#save")!);
    expect(unreadable).toBe(0);
    expect(rules.map((rule) => rule.selector)).toEqual(["element.style", "#save", "#save", ".save", ".save", "button", "button"]);
    expect(rules[0]!.source).toBe("style attribute");
    expect(rules.find((rule) => rule.conditions.length > 0)?.conditions).toEqual(["@media (min-width: 1px)"]);
    const declaration = (selector: string, name: string, nth = 0) =>
      rules.filter((rule) => rule.selector === selector).flatMap((rule) => rule.declarations).filter((item) => item.name === name)[nth];
    expect(declaration(".save", "color")?.overridden).toBe(false);
    expect(declaration("button", "color")?.overridden).toBe(true);
    expect(declaration("#save", "padding")?.overridden).toBe(false);
    expect(declaration("button", "padding")?.overridden).toBe(true);
    // !important wins over a more specific rule.
    expect(declaration("button", "border-width")?.overridden).toBe(false);
    expect(declaration("#save", "border-width")?.overridden).toBe(true);
  });

  it("names the Vite file of a stylesheet", () => {
    document.head.innerHTML = `<style data-vite-dev-id="/work/app/src/Button.css">.save { color: blue; }</style>`;
    document.body.innerHTML = `<button class="save">Save</button>`;
    expect(matchedRules(document.querySelector(".save")!).rules[0]?.source).toBe("/work/app/src/Button.css");
  });
});

describe("computedGroups", () => {
  it("groups computed styles and leaves out default values", () => {
    document.body.innerHTML = `<div style="display: flex; justify-content: center; color: rgb(255, 0, 0)">x</div>`;
    const groups = computedGroups(document.querySelector("div")!);
    const layout = groups.find((group) => group.title === "Layout")!.properties.map((property) => property.name);
    expect(layout).toContain("display");
    expect(layout).toContain("justify-content");
    expect(layout).not.toContain("z-index");
  });
});

describe("placeInspector", () => {
  const viewport = { width: 1400, height: 800 };
  it("goes on the right of the editor when it fits, else on its left", () => {
    expect(placeInspector({ left: 100, top: 200, right: 440, bottom: 480 }, 320, viewport)).toMatchObject({ left: 448, width: 320 });
    expect(placeInspector({ left: 900, top: 200, right: 1240, bottom: 480 }, 320, viewport)).toMatchObject({ left: 572, width: 320 });
  });
  it("keeps its bottom on screen next to an editor low on the page", () => {
    const low = placeInspector({ left: 100, top: 480, right: 440, bottom: 690 }, 320, { width: 1500, height: 773 });
    expect(low.top).toBe(773 - 12 - 520);
    expect(low.top + low.maxHeight).toBe(773 - 12);
  });
  it("goes along the edge away from the editor on a narrow screen, inside the screen", () => {
    const phone = { width: 390, height: 800 };
    const below = placeInspector({ left: 12, top: 20, right: 352, bottom: 300 }, 320, phone);
    expect(below.top).toBe(308);
    expect(below.left + below.width).toBeLessThanOrEqual(390 - 12);
    const above = placeInspector({ left: 12, top: 480, right: 352, bottom: 760 }, 320, phone);
    expect(above.top).toBeGreaterThanOrEqual(12);
    expect(above.top + above.maxHeight).toBeLessThanOrEqual(480 - 8);
  });
});

describe("parseDeclarations", () => {
  it("keeps shorthands, var(), strings and !important as written", () => {
    expect(parseDeclarations(`background: linear-gradient(90deg, var(--a), red); content: "a;b"; color: blue !important`)).toEqual([
      { name: "background", value: "linear-gradient(90deg, var(--a), red)", important: false },
      { name: "content", value: '"a;b"', important: false },
      { name: "color", value: "blue", important: true },
    ]);
  });
});

describe("applyEdit", () => {
  it("edits a rule live, keeps its priority, rejects invalid values and reverts", () => {
    document.head.innerHTML = `<style>.box { padding: 4px; color: red !important; }</style>`;
    document.body.innerHTML = `<div class="box"></div>`;
    const box = document.querySelector(".box")!;
    const rule = matchedRules(box).rules.find((candidate) => candidate.selector === ".box")!;
    const padding = applyEdit(rule.style, "padding", "8px 2px", ".box (app.css)", "4px")!;
    const color = applyEdit(rule.style, "color", "blue", ".box (app.css)", "red")!;
    expect(getComputedStyle(box).paddingLeft).toBe("2px");
    expect(rule.style.getPropertyPriority("color")).toBe("important");
    expect(applyEdit(rule.style, "padding", "nonsense", ".box (app.css)", "4px")).toBeNull();
    expect(rule.style.getPropertyValue("padding")).toBe("8px 2px");
    // A second edit of the same property keeps the original value to revert to.
    const again = applyEdit(rule.style, "padding", "1px", ".box (app.css)", "4px", padding)!;
    expect(editsText([again, color])).toBe(".box (app.css)\n  padding: 4px → 1px;\n  color: red → blue;");
    revertEdit(again);
    revertEdit(color);
    expect(rule.style.getPropertyValue("padding")).toBe("4px");
    expect(rule.style.getPropertyValue("color")).toBe("red");
    expect(rule.style.getPropertyPriority("color")).toBe("important");
  });

  it("removes an inline property that was not set before", () => {
    const element = document.createElement("div");
    const edit = applyEdit(element.style, "opacity", "0.5", "div", "1")!;
    expect(element.getAttribute("style")).toBe("opacity: 0.5;");
    revertEdit(edit);
    expect(element.style.length).toBe(0);
  });
});

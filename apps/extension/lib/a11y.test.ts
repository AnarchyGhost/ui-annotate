import { describe, expect, it } from "vitest";
import { a11yChecks, accessibleName, composite, contrastRatio, effectiveBackground, isLargeText, parseColor, roleOf } from "./a11y";

const check = (element: Element, name: string) => a11yChecks(element).find((item) => item.name === name);

describe("contrast", () => {
  it("follows the WCAG formula", () => {
    expect(contrastRatio([0, 0, 0, 1], [255, 255, 255, 1])).toBeCloseTo(21);
    expect(contrastRatio([119, 119, 119, 1], [255, 255, 255, 1])).toBeCloseTo(4.48, 2);
    expect(composite([0, 0, 0, 0.5], [255, 255, 255, 1])).toEqual([127.5, 127.5, 127.5, 1]);
  });

  it("parses computed colors, slash alpha included", () => {
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3, 1]);
    expect(parseColor("rgba(1, 2, 3, 0.5)")).toEqual([1, 2, 3, 0.5]);
    expect(parseColor("rgb(1 2 3 / 50%)")).toEqual([1, 2, 3, 0.5]);
  });

  it("composites translucent backgrounds up to an opaque one and grades AA / AAA", () => {
    document.body.innerHTML = `<div style="background-color: rgb(0, 0, 0)"><p style="background-color: rgba(255, 255, 255, 0.5)"><span id="t" style="color: rgb(255, 255, 255)">Hi</span></p></div>`;
    const span = document.getElementById("t")!;
    expect(effectiveBackground(span)).toEqual({ color: [127.5, 127.5, 127.5, 1], exact: true });
    expect(check(span, "contrast")).toMatchObject({ status: "fail", value: expect.stringMatching(/^3\.\d\d:1, #ffffff on #808080, normal text: AA ✗ \(4\.5\), AAA ✗ \(7\)$/) });
  });

  it("does not grade text over a gradient", () => {
    document.body.innerHTML = `<div style="background-image: linear-gradient(red, blue)"><span id="t" style="color: rgb(255, 255, 255)">Hi</span></div>`;
    expect(check(document.getElementById("t")!, "contrast")?.status).toBe("warn");
  });

  it("knows large text", () => {
    expect(isLargeText({ fontSize: "24px", fontWeight: "400" })).toBe(true);
    expect(isLargeText({ fontSize: "19px", fontWeight: "700" })).toBe(true);
    expect(isLargeText({ fontSize: "19px", fontWeight: "400" })).toBe(false);
  });
});

describe("role, name, keyboard", () => {
  it("reads implicit roles and names", () => {
    document.body.innerHTML = `<a href="/">Home</a><label for="e">Email</label><input id="e"><img src="x.png"><div role="button" aria-label="Close"></div><span id="l">Save</span><button aria-labelledby="l">💾</button>`;
    const [link, , input, img, div, , button] = Array.from(document.body.children);
    expect([roleOf(link!), roleOf(input!), roleOf(img!), roleOf(div!)]).toEqual(["link", "textbox", "img", "button"]);
    expect([accessibleName(link!), accessibleName(input!), accessibleName(div!), accessibleName(button!)]).toEqual(["Home", "Email", "Close", "Save"]);
    expect(check(img!, "accessible name")?.status).toBe("fail");
    // A div with a button role but no tabindex cannot be reached with the keyboard.
    expect(check(div!, "keyboard")).toMatchObject({ value: "not focusable", status: "fail" });
    expect(check(link!, "keyboard")).toMatchObject({ value: "in tab order", status: "info" });
  });

  it("grades the target size of controls only", () => {
    document.body.innerHTML = `<button>OK</button><p>Text</p>`;
    const [button, paragraph] = Array.from(document.body.children);
    button!.getBoundingClientRect = () => ({ width: 30, height: 20 }) as DOMRect;
    expect(check(button!, "target size")).toMatchObject({ status: "fail", value: "30 × 20 px: AA ✗ (24), AAA ✗ (44)" });
    expect(check(paragraph!, "target size")).toBeUndefined();
    expect(a11yChecks(paragraph!).map((item) => item.name)).toEqual(["contrast", "role"]);
  });
});

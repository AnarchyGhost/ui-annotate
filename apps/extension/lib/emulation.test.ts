import { describe, expect, it, vi } from "vitest";

vi.mock("wxt/browser", () => ({ browser: {} }));
const { fitToTab } = await import("./emulation");

describe("fitToTab", () => {
  it("keeps the device width and caps the height to the tab, so the page scrolls", () => {
    expect(fitToTab({ width: 820, height: 1180 }, 1512, 741)).toEqual({ width: 820, height: 741, scale: 1 });
    expect(fitToTab({ width: 390, height: 844 }, 1512, 1200)).toEqual({ width: 390, height: 844, scale: 1 });
  });

  it("scales down only a screen wider than the tab", () => {
    expect(fitToTab({ width: 1180, height: 820 }, 1000, 700)).toEqual({ width: 1180, height: 820, scale: 0.84 });
  });

  it("leaves the screen alone when the tab size is unknown", () => {
    expect(fitToTab({ width: 390, height: 844 })).toEqual({ width: 390, height: 844, scale: 1 });
  });
});

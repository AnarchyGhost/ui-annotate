import { describe, expect, it } from "vitest";
import { panelMaxHeight, panelPosition } from "./panel-position";

describe("panelPosition", () => {
  it("keeps a panel of the tallest height fully on screen, even anchored at the bottom", () => {
    const height = panelMaxHeight();
    const { top } = panelPosition({ x: 100, y: window.innerHeight - 20 }, height);
    expect(Number.parseFloat(top) + height).toBeLessThanOrEqual(window.innerHeight - 12);
  });
});

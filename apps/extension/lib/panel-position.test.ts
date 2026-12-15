import { describe, expect, it } from "vitest";
import { EDGE, placeMenu } from "./panel-position";

describe("placeMenu", () => {
  const viewport = { width: 390, height: 700 };
  const menu = { width: 160, height: 110 };
  it("opens above the button, centred on it", () => {
    expect(placeMenu({ left: 200, top: 600, bottom: 628, width: 28 }, menu, viewport)).toEqual({ left: 134, top: 484 });
  });
  it("opens below when there is no room above, and stays inside the right edge", () => {
    expect(placeMenu({ left: 370, top: 20, bottom: 48, width: 28 }, menu, viewport)).toEqual({ left: 390 - 160 - EDGE, top: 54 });
  });
  it("stays inside the left edge", () => {
    expect(placeMenu({ left: 0, top: 600, bottom: 628, width: 28 }, menu, viewport).left).toBe(EDGE);
  });
});

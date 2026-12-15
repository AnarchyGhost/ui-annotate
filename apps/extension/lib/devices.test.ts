import { describe, expect, it } from "vitest";
import { nextDevice, PRESETS, viewportOf } from "./devices";

describe("devices", () => {
  it("cycles desktop → tablet → mobile → desktop", () => {
    expect([nextDevice("desktop"), nextDevice("tablet"), nextDevice("mobile")]).toEqual(["tablet", "mobile", "desktop"]);
  });

  it("swaps width and height in landscape", () => {
    expect(viewportOf(PRESETS.mobile, false)).toEqual({ width: 390, height: 844 });
    expect(viewportOf(PRESETS.mobile, true)).toEqual({ width: 844, height: 390 });
  });
});

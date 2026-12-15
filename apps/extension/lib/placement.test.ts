import { AnnotationInput, type Annotation } from "@ui-annotate/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { placeAnnotation, storedBoxUsable } from "./placement";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function annotation(selector: string, box = { x: 100, y: 200, width: 80, height: 30 }): Annotation {
  const input = AnnotationInput.parse({
    kind: "element",
    comment: "c",
    targets: [{ element: "button", selector, elementPath: "", boundingBox: box, source: {} }],
    url: "http://localhost/",
    viewport: { width: window.innerWidth, height: 1 },
  });
  return { ...input, delivery: { mode: "off" }, id: "a", sessionId: "s", number: 1, status: "pending", resolvedBy: null, createdAt: "", updatedAt: "", thread: [] };
}

function fakeRect(element: Element, rect: { left: number; top: number; width: number; height: number }) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => rect } as DOMRect);
}

describe("placeAnnotation", () => {
  it("follows the live element", () => {
    document.body.innerHTML = `<button id="b">x</button>`;
    fakeRect(document.getElementById("b")!, { left: 10, top: 500, width: 82, height: 31 });
    expect(placeAnnotation(annotation("#b"))).toEqual({ rect: { x: 10, y: 500, width: 82, height: 31 }, attached: true });
  });

  it("falls back to the stored box when the selector now hits a different-sized element", () => {
    document.body.innerHTML = `<div id="b">x</div>`;
    fakeRect(document.getElementById("b")!, { left: 0, top: 0, width: 1200, height: 900 });
    expect(placeAnnotation(annotation("#b"))).toEqual({ rect: { x: 100, y: 200, width: 80, height: 30 }, attached: false });
  });

  it("follows a resized element when the note was taken at another viewport width", () => {
    document.body.innerHTML = `<div id="b">x</div>`;
    fakeRect(document.getElementById("b")!, { left: 300, top: 20, width: 32, height: 32 });
    const note = { ...annotation("#b", { x: 1320, y: 64, width: 128, height: 128 }), viewport: { width: window.innerWidth + 1122, height: 828 } };
    expect(placeAnnotation(note)).toEqual({ rect: { x: 300, y: 20, width: 32, height: 32 }, attached: true });
  });

  it("falls back when the element is gone or the selector is invalid", () => {
    expect(placeAnnotation(annotation("#missing")).attached).toBe(false);
    expect(placeAnnotation(annotation(":::")).attached).toBe(false);
  });
});

describe("storedBoxUsable", () => {
  it("keeps the stored box only at the viewport width the note was taken at", () => {
    const note = { ...annotation("#missing"), viewport: { width: window.innerWidth, height: 800 } };
    expect(storedBoxUsable(note)).toBe(true);
    expect(storedBoxUsable({ ...note, viewport: { width: window.innerWidth + 1122, height: 800 } })).toBe(false);
  });
});

describe("placeAnnotation for an area", () => {
  const area = (width: number) => ({
    ...annotation("#b", { x: 1320, y: 64, width: 128, height: 128 }),
    kind: "area" as const,
    area: { x: 1296, y: 63, width: 172, height: 140 },
    viewport: { width, height: 828 },
  });

  it("keeps the drawn rectangle at the viewport width it was drawn at", () => {
    expect(placeAnnotation(area(window.innerWidth))).toEqual({ rect: { x: 1296, y: 63, width: 172, height: 140 }, attached: false });
  });

  it("follows the contained elements at another viewport width", () => {
    document.body.innerHTML = `<div id="b">x</div>`;
    fakeRect(document.getElementById("b")!, { left: 254, top: 40, width: 96, height: 96 });
    expect(placeAnnotation(area(window.innerWidth + 1122))).toEqual({ rect: { x: 254, y: 40, width: 96, height: 96 }, attached: true });
  });
});

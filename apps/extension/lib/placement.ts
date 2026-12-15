import type { Annotation, Rect } from "@ui-annotate/protocol";
import { querySelectorDeep } from "./dom-context";

export interface Placement {
  /** Document coordinates of the annotated region. */
  rect: Rect;
  /** False when the element was not found and the stored box is used. */
  attached: boolean;
}

/** Same element if the live box is within a factor of two of the stored one in both dimensions. */
function similarSize(live: DOMRect, stored: Rect): boolean {
  if (stored.width === 0 || stored.height === 0) return true;
  const ratio = (a: number, b: number) => (a === 0 || b === 0 ? 0 : Math.min(a, b) / Math.max(a, b));
  return ratio(live.width, stored.width) >= 0.5 && ratio(live.height, stored.height) >= 0.5;
}

/**
 * The marker follows its element: re-find it by selector and check the size against the stored
 * box, so a selector that now matches a different element does not move the marker. The stored
 * coordinates are the fallback.
 */
export function placeAnnotation(annotation: Annotation): Placement {
  if (annotation.kind === "area" && annotation.area) return placeArea(annotation, annotation.area);
  const target = annotation.targets[0];
  if (!target) return { rect: { x: 0, y: 0, width: 0, height: 0 }, attached: false };
  const element = querySelectorDeep(target.selector);
  if (element) {
    const live = element.getBoundingClientRect();
    // At another viewport width a responsive element legitimately changes size, so the size check
    // would reject the right element (desktop note seen in device mode); the selector was unique.
    const sameViewport = annotation.viewport.width === window.innerWidth;
    if (live.width + live.height > 0 && (!sameViewport || similarSize(live, target.boundingBox))) {
      return { rect: { x: live.left + window.scrollX, y: live.top + window.scrollY, width: live.width, height: live.height }, attached: true };
    }
  }
  return { rect: target.boundingBox, attached: false };
}

/**
 * An area keeps its drawn rectangle at the viewport width it was drawn at. Elsewhere the rectangle
 * points at nothing, so the marker follows the box around the elements it contained, when found.
 */
function placeArea(annotation: Annotation, area: Rect): Placement {
  if (storedBoxUsable(annotation)) return { rect: area, attached: false };
  const boxes = annotation.targets
    .map((target) => querySelectorDeep(target.selector)?.getBoundingClientRect())
    .filter((box): box is DOMRect => box !== undefined && box.width + box.height > 0);
  if (boxes.length === 0) return { rect: area, attached: false };
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  return { rect: { x: left + window.scrollX, y: top + window.scrollY, width: right - left, height: bottom - top }, attached: true };
}

/**
 * Stored coordinates only mean something at the viewport width the note was taken at. Elsewhere
 * (device mode, narrow window) they point at nothing, and past the page edge they widen a mobile
 * layout viewport, which zooms the page out and moves everything again.
 */
export function storedBoxUsable(annotation: Annotation): boolean {
  return annotation.viewport.width === window.innerWidth;
}

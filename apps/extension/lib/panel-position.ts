const PANEL_WIDTH = 340;
const GAP = 12;
export const EDGE = 12;

/** Fixed position for a floating panel next to a viewport point, kept inside the viewport. */
export function panelPosition(anchor: { x: number; y: number }, height = 260): { left: string; top: string } {
  let left = anchor.x + GAP;
  if (left + PANEL_WIDTH > window.innerWidth - EDGE) left = anchor.x - PANEL_WIDTH - GAP;
  left = Math.max(EDGE, Math.min(left, window.innerWidth - PANEL_WIDTH - EDGE));
  let top = anchor.y + GAP;
  if (top + height > window.innerHeight - EDGE) top = window.innerHeight - height - EDGE;
  top = Math.max(EDGE, top);
  return { left: `${left}px`, top: `${top}px` };
}

/**
 * Where a menu opened from a toolbar button goes: above the button when it fits, else below,
 * centred on it, and always kept inside the viewport (the toolbar can sit at any edge).
 */
export function placeMenu(
  button: { left: number; top: number; bottom: number; width: number },
  menu: { width: number; height: number },
  viewport = { width: window.innerWidth, height: window.innerHeight },
): { left: number; top: number } {
  const gap = 6;
  const clamp = (value: number, max: number) => Math.max(Math.min(value, max), EDGE);
  const above = button.top - gap - menu.height;
  const top = above >= EDGE ? above : button.bottom + gap;
  return {
    left: clamp(button.left + button.width / 2 - menu.width / 2, viewport.width - menu.width - EDGE),
    top: clamp(top, viewport.height - menu.height - EDGE),
  };
}

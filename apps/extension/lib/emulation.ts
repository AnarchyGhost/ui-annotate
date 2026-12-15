import { browser } from "wxt/browser";
import { DEVICE_ORDER, PRESETS, viewportOf, type DeviceId, type DeviceState } from "./devices";

/**
 * Device emulation of a tab through chrome.debugger, the protocol DevTools' device mode uses.
 * Background only. While attached, Chrome shows its "started debugging this browser" bar; the
 * extension stays attached back on desktop (see setDevice), and closing the bar detaches, which
 * `onDetach` reports. The state lives in storage.session so
 * a restarted service worker still knows it; Chrome keeps the debugger attached meanwhile.
 */
const PROTOCOL_VERSION = "1.3";
const key = (tabId: number) => `device:${tabId}`;

export const emulationSupported = () => typeof browser.debugger?.attach === "function";

export async function deviceOf(tabId: number): Promise<DeviceState> {
  if (!emulationSupported()) return { supported: false, device: "desktop", landscape: false };
  const stored = (await browser.storage.session.get(key(tabId)))[key(tabId)] as Omit<DeviceState, "supported"> | undefined;
  return { supported: true, device: stored?.device ?? "desktop", landscape: stored?.landscape ?? false, attached: stored !== undefined };
}

/**
 * Whether this extension is attached: a stored state means it is, desktop included. getTargets().attached is no use,
 * it is also true when DevTools or another client debugs the tab.
 */
async function attached(tabId: number): Promise<boolean> {
  return (await browser.storage.session.get(key(tabId)))[key(tabId)] !== undefined;
}

/**
 * Changes of one tab run one after the other: two quick clicks (or the toolbar and the popup) would
 * otherwise both attach, and the second fails with "Another debugger is already attached".
 */
const queues = new Map<number, Promise<unknown>>();

function queued<T>(tabId: number, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(tabId) ?? Promise.resolve()).catch(() => {}).then(task);
  queues.set(tabId, run);
  // Forget a drained queue, so closed tabs do not keep an entry.
  void run.catch(() => {}).then(() => queues.get(tabId) === run && queues.delete(tabId));
  return run;
}

export function setDevice(tabId: number, device: DeviceId, landscape: boolean): Promise<DeviceState> {
  if (!emulationSupported()) return Promise.reject(new Error("device emulation needs a Chromium browser (chrome.debugger)"));
  // Messages are typed, not checked: only known devices reach the debugger.
  if (!DEVICE_ORDER.includes(device) || typeof landscape !== "boolean") return Promise.reject(new Error(`unknown device: ${String(device)}`));
  return queued(tabId, () => applyDevice(tabId, device, landscape));
}

async function applyDevice(tabId: number, device: DeviceId, landscape: boolean): Promise<DeviceState> {
  const target = { tabId };
  if (device === "desktop") {
    if (await attached(tabId)) {
      // Clear the overrides but stay attached. After a detach, Chrome keeps its debugging bar for
      // about 5 s while the page is laid out as if the bar were gone: the bottom 56px, toolbar
      // included, sit under the tab's edge. Attached, the page follows the bar, and switching again
      // is instant. Debugging ends when the user closes the bar (onDetach) or the tab.
      // `send` swallows errors: the user may have closed the bar meanwhile.
      const send = (method: string, params: Record<string, unknown> = {}) => browser.debugger.sendCommand(target, method, params).catch(() => {});
      await Promise.all([
        // Not clearDeviceMetricsOverride: that lays the page out at its height before the bar,
        // 56px taller than what shows. A desktop screen the size of the tab fits it.
        fitScreen(tabId, "desktop", false).catch(() => {}),
        send("Emulation.setTouchEmulationEnabled", { enabled: false }),
        send("Emulation.setEmitTouchEventsForMouse", { enabled: false }),
        // An empty user agent drops the override, client hints included.
        send("Emulation.setUserAgentOverride", { userAgent: "" }),
      ]);
      await browser.storage.session.set({ [key(tabId)]: { device, landscape: false } });
      return { supported: true, device, landscape: false, attached: true };
    }
    return { supported: true, device, landscape: false, attached: false };
  }
  const fresh = !(await attached(tabId));
  const heightBefore = fresh ? (await browser.tabs.get(tabId)).height : undefined;
  if (fresh) await browser.debugger.attach(target, PROTOCOL_VERSION);
  const preset = PRESETS[device];
  const send = (method: string, params: Record<string, unknown>) => browser.debugger.sendCommand(target, method, params);
  try {
    await fitScreen(tabId, device, landscape);
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    // Mouse input becomes touch, as in DevTools: no hover, taps and the double-tap picker.
    await send("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" });
    // Applies to requests from now on: a reload makes servers that sniff the UA see the device.
    // The client hints follow, so navigator.userAgentData.mobile and Sec-CH-UA-Mobile say mobile too.
    await send("Emulation.setUserAgentOverride", {
      userAgent: preset.userAgent,
      platform: preset.platform,
      userAgentMetadata: { platform: "iOS", platformVersion: "17.0", architecture: "", model: preset.platform, mobile: true },
    });
    await browser.storage.session.set({ [key(tabId)]: { device, landscape } });
  } catch (error) {
    // Attached but not recorded, every later attach would fail: let go of the tab.
    if (fresh) await browser.debugger.detach(target).catch(() => {});
    throw error;
  }
  // Switch at once, then refit once Chrome's debugging bar has taken its height from the tab.
  if (fresh) void refitAfterDebuggingBar(tabId, heightBefore).catch(() => {});
  return { supported: true, device, landscape, attached: true };
}

/**
 * Screen size of the device in the tab. Chrome paints the emulated screen from the top-left corner
 * of the tab and clips what does not fit: a 1180px tablet in a 740px tab loses its bottom (toolbar
 * included) and the page cannot scroll there. So the height is capped to the tab, as DevTools'
 * responsive mode does; the width, which decides the CSS breakpoints, is kept. Desktop takes the
 * tab's size, with the real pixel ratio (deviceScaleFactor 0) and no mobile viewport.
 */
async function fitScreen(tabId: number, device: DeviceId, landscape: boolean): Promise<void> {
  const tab = await browser.tabs.get(tabId);
  if (device === "desktop") {
    if (!tab.width || !tab.height) return;
    await browser.debugger.sendCommand({ tabId }, "Emulation.setDeviceMetricsOverride", { width: tab.width, height: tab.height, deviceScaleFactor: 0, mobile: false });
    return;
  }
  const preset = PRESETS[device];
  const { width, height, scale } = fitToTab(viewportOf(preset, landscape), tab.width, tab.height);
  await browser.debugger.sendCommand({ tabId }, "Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: preset.deviceScaleFactor,
    mobile: true,
    scale,
    screenOrientation: landscape ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 },
  });
}

/** Refits the emulated screen of every tab of the window this extension emulates (window resized). */
export async function refitWindow(windowId: number): Promise<void> {
  for (const tab of await browser.tabs.query({ windowId })) {
    if (tab.id !== undefined) await refit(tab.id).catch(() => {});
  }
}

/** Refits the screen once the debugging bar has settled, unless the device changed meanwhile. */
async function refitAfterDebuggingBar(tabId: number, heightBefore: number | undefined): Promise<void> {
  await debuggingBarShown(tabId, heightBefore);
  await refit(tabId);
}

/** Fits the current device to the tab again, in the tab's queue; nothing when not attached. */
function refit(tabId: number): Promise<void> {
  return queued(tabId, async () => {
    if (!(await attached(tabId))) return;
    const current = await deviceOf(tabId);
    await fitScreen(tabId, current.device, current.landscape);
  });
}

/**
 * Chrome shows its "started debugging this browser" bar a moment after attach, and the bar takes its
 * height from the tab as it slides in. Resolves once the tab has shrunk and settled, or after a second
 * without change (bar already shown, or none).
 */
async function debuggingBarShown(tabId: number, heightBefore: number | undefined): Promise<void> {
  const height = async () => (await browser.tabs.get(tabId)).height;
  const pause = () => new Promise((resolve) => setTimeout(resolve, 50));
  let last = heightBefore;
  let stable = 0;
  for (let waited = 0; waited < 1500; waited += 50) {
    await pause();
    const now = await height();
    // The bar slides in: wait for the first change, then for three equal readings in a row.
    stable = now === last ? stable + 1 : 0;
    last = now;
    if (now !== heightBefore && stable >= 3) return;
    if (now === heightBefore && waited >= 1000) return;
  }
}

/** The tab left emulation without us: debugging bar closed, DevTools took over, tab closed. */
export async function forgetDevice(tabId: number): Promise<void> {
  await browser.storage.session.remove(key(tabId));
}

/**
 * Screen that fits the tab: same width, height capped to the tab. Scaled down only when the width
 * itself is wider than the tab (tablet landscape in a narrow window). Unknown tab size: unchanged.
 */
export function fitToTab(screen: { width: number; height: number }, tabWidth?: number, tabHeight?: number): { width: number; height: number; scale: number } {
  if (!tabWidth || !tabHeight) return { ...screen, scale: 1 };
  const scale = Math.min(1, Math.floor((tabWidth / screen.width) * 100) / 100);
  return { width: screen.width, height: Math.min(screen.height, Math.floor(tabHeight / scale)), scale };
}

/** Devices the extension emulates in a tab through chrome.debugger (Chrome DevTools Protocol). */
export type DeviceId = "desktop" | "tablet" | "mobile";

export interface DeviceState {
  /** chrome.debugger exists (Chromium only; Firefox has no equivalent). */
  supported: boolean;
  device: DeviceId;
  landscape: boolean;
  /** This extension debugs the tab: Chrome's debugging bar shows, on desktop too, until its Cancel. */
  attached?: boolean;
}

export interface DevicePreset {
  label: string;
  /** Portrait size in CSS pixels. */
  width: number;
  height: number;
  deviceScaleFactor: number;
  userAgent: string;
  /** navigator.platform and the model of the client hints (navigator.userAgentData, Sec-CH-UA-*). */
  platform: string;
}

/** The sizes of Chrome DevTools' iPad Air and iPhone 14 presets. */
export const PRESETS: Record<Exclude<DeviceId, "desktop">, DevicePreset> = {
  tablet: {
    label: "iPad Air",
    width: 820,
    height: 1180,
    deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    platform: "iPad",
  },
  mobile: {
    label: "iPhone 14",
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    platform: "iPhone",
  },
};

export const DEVICE_ORDER: DeviceId[] = ["desktop", "tablet", "mobile"];

export const DEVICE_LABEL: Record<DeviceId, string> = { desktop: "Desktop", tablet: "Tablet", mobile: "Mobile" };

/** Next device of the toolbar button: desktop → tablet → mobile → desktop. */
export const nextDevice = (device: DeviceId): DeviceId => DEVICE_ORDER[(DEVICE_ORDER.indexOf(device) + 1) % DEVICE_ORDER.length]!;

/** Viewport of a preset in the chosen orientation. */
export function viewportOf(preset: DevicePreset, landscape: boolean): { width: number; height: number } {
  return landscape ? { width: preset.height, height: preset.width } : { width: preset.width, height: preset.height };
}

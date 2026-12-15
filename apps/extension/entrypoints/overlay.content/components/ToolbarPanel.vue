<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import type { OverlayAction, Shortcuts } from "../../../lib/messages";
import type { OverlayState } from "../../../lib/overlay-state";
import type { Prefs } from "../../../lib/prefs";
import { trusted } from "../../../lib/trusted";
import { DEVICE_LABEL, DEVICE_ORDER, nextDevice, PRESETS, type DeviceId, type DeviceState } from "../../../lib/devices";
import { placeMenu } from "../../../lib/panel-position";
import Icon from "./Icon.vue";

const props = defineProps<{
  state: OverlayState;
  prefs: Prefs;
  hideResolved: boolean;
  theme: string;
  shortcuts: Shortcuts | null;
  /** Emulated device of the tab; null until known, unsupported in Firefox. */
  device: DeviceState | null;
}>();

/** Tooltip with the key the user bound to this action in the browser, if any. */
const hint = (label: string, action: OverlayAction) => {
  const key = props.shortcuts?.[action];
  return key ? `${label} (${key})` : label;
};
const emit = defineEmits<{
  toggleAnnotate: [];
  toggleMarkers: [];
  toggleResolved: [];
  cycleTheme: [];
  commitMulti: [];
  retry: [];
  updatePrefs: [patch: Partial<Prefs>];
  setDevice: [device: DeviceId, landscape: boolean];
}>();

const click = {
  annotate: trusted(() => emit("toggleAnnotate")),
  commitMulti: trusted(() => emit("commitMulti")),
  markers: trusted(() => emit("toggleMarkers")),
  resolved: trusted(() => emit("toggleResolved")),
  theme: trusted(() => emit("cycleTheme")),
  retry: trusted(() => emit("retry")),
  collapse: trusted(() => emit("updatePrefs", { collapsed: !props.prefs.collapsed })),
  // A finger has no hover: a tap opens the menu. Mouse and keyboard cycle, the menu shows on hover.
  device: trusted((event: MouseEvent) => {
    if ((event as PointerEvent).pointerType === "touch") return menu.value ? closeMenu() : openMenu();
    if (props.device) emit("setDevice", nextDevice(props.device.device), props.device.landscape);
  }),
  pick: (device: DeviceId) =>
    trusted(() => {
      closeMenu();
      if (props.device && device !== props.device.device) emit("setDevice", device, props.device.landscape);
    }),
  rotate: trusted(() => props.device && emit("setDevice", props.device.device, !props.device.landscape)),
};

const deviceTitle = computed(() => {
  const device = props.device?.device ?? "desktop";
  const current = device === "desktop" ? "Desktop" : `${DEVICE_LABEL[device]} (${PRESETS[device].label})`;
  return `Device: ${current}. Click for ${DEVICE_LABEL[nextDevice(device)]}`;
});

const deviceButton = ref<HTMLElement | null>(null);
const menuPanel = ref<HTMLElement | null>(null);
const menu = ref<{ left: number; top: number } | null>(null);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

async function openMenu() {
  clearTimeout(closeTimer);
  if (menu.value || !deviceButton.value) return;
  // Rendered off-screen first to measure it, then placed where it fits.
  menu.value = { left: -9999, top: -9999 };
  await nextTick();
  if (!deviceButton.value || !menuPanel.value) return;
  menu.value = placeMenu(deviceButton.value.getBoundingClientRect(), menuPanel.value.getBoundingClientRect());
}

function closeMenu() {
  clearTimeout(closeTimer);
  menu.value = null;
}

const deviceGroup = ref<HTMLElement | null>(null);
// A tap or click outside the button and its menu closes it (a finger never "leaves" it).
// composedPath() sees inside the overlay's shadow root, event.target would be its host.
// On window from mount on: the picker of annotation mode blocks pointerdown on window, and only a
// listener added before its own (each time annotation mode starts) still runs.
const onOutside = (event: PointerEvent) => {
  if (menu.value && deviceGroup.value && !event.composedPath().includes(deviceGroup.value)) closeMenu();
};
onMounted(() => {
  window.addEventListener("pointerdown", onOutside, true);
  window.addEventListener("keydown", onEscape, true);
});
onBeforeUnmount(() => {
  window.removeEventListener("pointerdown", onOutside, true);
  window.removeEventListener("keydown", onEscape, true);
});
// Escape closes the menu first, the innermost thing open, and stops there: annotation mode stays on.
// Added at mount, before the overlay's own Escape handler (a child mounts before its parent).
const onEscape = (event: KeyboardEvent) => {
  if (!menu.value || !event.isTrusted || event.key !== "Escape") return;
  event.stopImmediatePropagation();
  closeMenu();
};
onBeforeUnmount(closeMenu);

/** Leaving the button for the menu crosses a small gap: wait before closing. */
function closeMenuSoon(event: PointerEvent) {
  if (event.pointerType !== "mouse") return;
  clearTimeout(closeTimer);
  closeTimer = setTimeout(closeMenu, 200);
}

function hoverMenu(event: PointerEvent) {
  if (event.pointerType === "mouse") void openMenu();
}

const MARGIN = 16;
const panel = ref<HTMLElement | null>(null);
const dragOffset = ref<{ x: number; y: number } | null>(null);
const livePosition = ref<{ x: number; y: number } | null>(null);
// window.innerWidth is not reactive: without this, a position saved on desktop stays off-screen
// after the viewport shrinks (DevTools device mode, narrow window).
const viewport = ref({ width: window.innerWidth, height: window.innerHeight });
const onResize = () => (viewport.value = { width: window.innerWidth, height: window.innerHeight });
// Device emulation applies the page's mobile viewport after its last resize event (1480px wide, then
// 820px without event): the <html> box still changes size, so watch it too.
const htmlBox = new ResizeObserver(onResize);
onMounted(() => {
  window.addEventListener("resize", onResize, { passive: true });
  htmlBox.observe(document.documentElement);
});
onBeforeUnmount(() => {
  window.removeEventListener("resize", onResize);
  htmlBox.disconnect();
});

const openCount = computed(() => props.state.annotations.filter((item) => item.status === "pending" || item.status === "acknowledged").length);

const style = computed(() => {
  const position = livePosition.value ?? props.prefs.position;
  if (!position) return { right: `${MARGIN}px`, bottom: `${MARGIN}px` };
  const width = panel.value?.offsetWidth ?? 200;
  const height = panel.value?.offsetHeight ?? 40;
  // Clamp to the viewport last, then to 0, so a panel wider than the viewport stays reachable.
  const x = Math.max(Math.min(position.x, viewport.value.width - width), 0);
  const y = Math.max(Math.min(position.y, viewport.value.height - height), 0);
  return { left: `${x}px`, top: `${y}px` };
});

const statusTitle = computed(() => {
  if (props.state.connection === "online") return "Connected to ui-annotate server";
  if (props.state.connection === "offline") return props.state.error ?? "Server offline";
  return "Connecting…";
});

function startDrag(event: PointerEvent) {
  const rect = panel.value?.getBoundingClientRect();
  if (!rect) return;
  dragOffset.value = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  (event.target as HTMLElement).setPointerCapture(event.pointerId);
}

function drag(event: PointerEvent) {
  if (!dragOffset.value) return;
  livePosition.value = { x: event.clientX - dragOffset.value.x, y: event.clientY - dragOffset.value.y };
}

function endDrag() {
  if (!dragOffset.value) return;
  dragOffset.value = null;
  if (livePosition.value) emit("updatePrefs", { position: livePosition.value });
  livePosition.value = null;
}
</script>

<template>
  <div
    ref="panel"
    class="ua-toolbar ua-interactive"
    :style="style"
    data-testid="ua-toolbar"
    role="toolbar"
    aria-label="ui-annotate"
  >
    <div
      class="ua-toolbar__handle"
      title="Drag"
      @pointerdown="startDrag"
      @pointermove="drag"
      @pointerup="endDrag"
      @pointercancel="endDrag"
    />
    <span class="ua-status" :data-state="state.connection" :title="statusTitle" data-testid="ua-status" />
    <template v-if="!prefs.collapsed">
      <button
        class="ua-button"
        :aria-pressed="state.annotating"
        data-testid="ua-annotate"
        :title="hint('Annotation mode: click elements, select text or drag an area', 'annotate')"
        aria-label="Annotate"
        @click="click.annotate"
      >
        <Icon name="annotate" /><span class="ua-button__label">Annotate</span>
      </button>
      <button
        v-if="state.multiRects.length > 0"
        class="ua-button ua-button--primary"
        data-testid="ua-commit-multi"
        title="Annotate the selected elements (Enter)"
        :aria-label="`${state.multiRects.length} selected`"
        @click="click.commitMulti"
      >
        {{ state.multiRects.length }}<span class="ua-button__label"> selected</span>
      </button>
      <button
        class="ua-button"
        :aria-pressed="state.markersHidden"
        data-testid="ua-hide-markers"
        :title="hint('Hide the numbered markers on the page', 'markers')"
        aria-label="Hide markers"
        @click="click.markers"
      >
        <Icon name="markersOff" /><span class="ua-button__label">Hide markers</span>
      </button>
      <button
        class="ua-button"
        :aria-pressed="hideResolved"
        data-testid="ua-hide-resolved"
        :title="hint('Hide annotations the agent resolved or dismissed', 'resolved')"
        aria-label="Hide resolved"
        @click="click.resolved"
      >
        <Icon name="resolved" /><span class="ua-button__label">Hide resolved</span>
      </button>
      <template v-if="device?.supported">
        <span ref="deviceGroup" class="ua-device" @pointerenter="hoverMenu" @pointerleave="closeMenuSoon">
        <button
          ref="deviceButton"
          class="ua-button"
          aria-haspopup="menu"
          :aria-expanded="menu !== null"
          :aria-pressed="device.device !== 'desktop'"
          :title="deviceTitle"
          :aria-label="deviceTitle"
          data-testid="ua-device"
          @click="click.device"
        >
          <Icon :name="device.device" />
        </button>
        <div
          v-if="menu"
          ref="menuPanel"
          class="ua-menu"
          role="menu"
          aria-label="Device"
          :style="{ left: `${menu.left}px`, top: `${menu.top}px` }"
          data-testid="ua-device-menu"
        >
          <button
            v-for="id in DEVICE_ORDER"
            :key="id"
            class="ua-menu__item"
            role="menuitemradio"
            :aria-checked="device.device === id"
            :data-testid="`ua-device-${id}`"
            @click="click.pick(id)($event)"
          >
            <Icon :name="id" />{{ DEVICE_LABEL[id] }}<span v-if="id !== 'desktop'" class="ua-menu__hint">{{ PRESETS[id].label }}</span>
          </button>
        </div>
        </span>
        <button
          v-if="device.device !== 'desktop'"
          class="ua-button"
          :title="device.landscape ? 'Portrait' : 'Landscape'"
          :aria-label="device.landscape ? 'Portrait' : 'Landscape'"
          data-testid="ua-rotate"
          @click="click.rotate"
        >
          <Icon name="rotate" />
        </button>
      </template>
      <button class="ua-button" :title="`Theme: ${prefs.theme}`" :aria-label="`Theme: ${prefs.theme}`" @click="click.theme">
        <Icon :name="theme === 'dark' ? 'moon' : 'sun'" />
      </button>
      <button v-if="state.connection === 'offline'" class="ua-button" title="Reconnect" aria-label="Retry" @click="click.retry">
        <Icon name="retry" /><span class="ua-button__label">Retry</span>
      </button>
    </template>
    <span class="ua-count" :title="`${openCount} open annotation(s)`" data-testid="ua-count">{{ openCount }}</span>
    <button
      class="ua-button"
      :title="prefs.collapsed ? 'Expand' : 'Collapse'"
      :aria-label="prefs.collapsed ? 'Expand' : 'Collapse'"
      @click="click.collapse"
    >
      <Icon :name="prefs.collapsed ? 'chevronLeft' : 'chevronRight'" />
    </button>
  </div>
  <div
    v-if="state.connection === 'offline' && state.error"
    class="ua-toast ua-interactive"
    :style="{ right: '16px', bottom: '72px' }"
    data-testid="ua-error"
  >
    {{ state.error }}
  </div>
</template>

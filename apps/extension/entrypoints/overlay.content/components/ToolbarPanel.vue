<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { OverlayAction, Shortcuts } from "../../../lib/messages";
import type { OverlayState } from "../../../lib/overlay-state";
import type { Prefs } from "../../../lib/prefs";
import { trusted } from "../../../lib/trusted";
import Icon from "./Icon.vue";

const props = defineProps<{
  state: OverlayState;
  prefs: Prefs;
  hideResolved: boolean;
  theme: string;
  shortcuts: Shortcuts | null;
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
}>();

const click = {
  annotate: trusted(() => emit("toggleAnnotate")),
  commitMulti: trusted(() => emit("commitMulti")),
  markers: trusted(() => emit("toggleMarkers")),
  resolved: trusted(() => emit("toggleResolved")),
  theme: trusted(() => emit("cycleTheme")),
  retry: trusted(() => emit("retry")),
  collapse: trusted(() => emit("updatePrefs", { collapsed: !props.prefs.collapsed })),
};

const MARGIN = 16;
const panel = ref<HTMLElement | null>(null);
const dragOffset = ref<{ x: number; y: number } | null>(null);
const livePosition = ref<{ x: number; y: number } | null>(null);
// window.innerWidth is not reactive: without this, a position saved on desktop stays off-screen
// after the viewport shrinks (DevTools device mode, narrow window).
const viewport = ref({ width: window.innerWidth, height: window.innerHeight });
const onResize = () => (viewport.value = { width: window.innerWidth, height: window.innerHeight });
onMounted(() => window.addEventListener("resize", onResize, { passive: true }));
onBeforeUnmount(() => window.removeEventListener("resize", onResize));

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

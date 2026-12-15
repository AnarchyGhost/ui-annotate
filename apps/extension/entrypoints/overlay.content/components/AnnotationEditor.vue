<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import type { Draft } from "../../../lib/overlay-state";
import { panelPosition } from "../../../lib/panel-position";
import { trusted } from "../../../lib/trusted";
import InspectorPanel from "./InspectorPanel.vue";

const props = defineProps<{ draft: Draft }>();
const emit = defineEmits<{ save: []; cancel: [] }>();

const textarea = ref<HTMLTextAreaElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const inspecting = ref(false);
const toggleInspector = trusted(() => (inspecting.value = !inspecting.value));

/** Puts `text` at the cursor of the note, on its own line when the note already has text there. */
function insertInComment(text: string) {
  const area = textarea.value;
  const comment = props.draft.comment;
  const start = area?.selectionStart ?? comment.length;
  const end = area?.selectionEnd ?? comment.length;
  const before = comment.slice(0, start);
  const separator = before && !/\s$/.test(before) ? "\n" : "";
  props.draft.comment = `${before}${separator}${text}${comment.slice(end)}`;
  const cursor = start + separator.length + text.length;
  void nextTick(() => {
    area?.focus();
    area?.setSelectionRange(cursor, cursor);
  });
}
const position = computed(() => panelPosition(props.draft.pick.anchor, 280));
const save = trusted(() => emit("save"));
const cancel = trusted(() => emit("cancel"));
// v-model would also accept synthetic `input` events dispatched by the page.
const onInput = trusted((event: Event) => (props.draft.comment = (event.target as HTMLTextAreaElement).value));
const onSelect = (key: "intent" | "severity") =>
  trusted((event: Event) => {
    const value = (event.target as HTMLSelectElement).value;
    if (key === "intent") props.draft.intent = value as Draft["intent"];
    else props.draft.severity = value as Draft["severity"];
  });
const onIntent = onSelect("intent");
const onSeverity = onSelect("severity");

onMounted(() => void nextTick(() => textarea.value?.focus()));

function onKeydown(event: KeyboardEvent) {
  if (!event.isTrusted) return;
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (props.draft.comment.trim()) emit("save");
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    emit("cancel");
  }
}
</script>

<template>
  <div ref="panel" class="ua-panel ua-interactive" :style="position" data-testid="ua-editor" role="dialog" aria-label="New annotation">
    <div class="ua-panel__title">
      <span class="ua-panel__target" :title="draft.label" data-testid="ua-editor-target">{{ draft.label }}</span>
      <span class="ua-badge">{{ draft.pick.kind }}</span>
      <button
        v-if="draft.pick.elements.length > 0"
        class="ua-button ua-inspector-toggle"
        :aria-pressed="inspecting"
        title="Show the CSS of the element"
        data-testid="ua-inspector-toggle"
        @click="toggleInspector"
      >
        <!-- Lucide square-dashed-mouse-pointer (ISC license) -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12.034 12.681a.498.498 0 0 1 .647-.647l9 3.5a.5.5 0 0 1-.033.943l-3.444 1.068a1 1 0 0 0-.66.66l-1.067 3.443a.5.5 0 0 1-.943.033z" />
          <path d="M5 3a2 2 0 0 0-2 2" />
          <path d="M19 3a2 2 0 0 1 2 2" />
          <path d="M5 21a2 2 0 0 1-2-2" />
          <path d="M9 3h1" />
          <path d="M9 21h2" />
          <path d="M14 3h1" />
          <path d="M3 9v1" />
          <path d="M21 9v2" />
          <path d="M3 14v1" />
        </svg>
        Inspector
      </button>
    </div>
    <blockquote v-if="draft.pick.selectedText" class="ua-quote" data-testid="ua-editor-quote">{{ draft.pick.selectedText }}</blockquote>
    <div class="ua-row">
      <select :value="draft.intent" class="ua-select" aria-label="Intent" data-testid="ua-intent" @change="onIntent">
        <option value="fix">Fix</option>
        <option value="change">Change</option>
        <option value="question">Question</option>
        <option value="approve">Approve</option>
      </select>
      <select :value="draft.severity" class="ua-select" aria-label="Severity" data-testid="ua-severity" @change="onSeverity">
        <option value="blocking">Blocking</option>
        <option value="important">Important</option>
        <option value="minor">Minor</option>
      </select>
    </div>
    <textarea
      ref="textarea"
      :value="draft.comment"
      class="ua-textarea"
      placeholder="What should change?"
      data-testid="ua-comment"
      :disabled="draft.saving"
      @input="onInput"
      @keydown="onKeydown"
    />
    <div v-if="draft.error" class="ua-error" data-testid="ua-editor-error">{{ draft.error }}</div>
    <div class="ua-actions">
      <span class="ua-hint">Enter to save · Shift+Enter newline</span>
      <button class="ua-button" @click="cancel">Cancel</button>
      <button
        class="ua-button ua-button--primary"
        data-testid="ua-save"
        :disabled="!draft.comment.trim() || draft.saving"
        @click="save"
      >
        {{ draft.saving ? "Saving…" : "Save" }}
      </button>
    </div>
  </div>
  <InspectorPanel
    v-if="inspecting"
    :elements="draft.pick.elements"
    :editor="panel"
    @insert="insertInComment"
    @close="inspecting = false"
  />

</template>

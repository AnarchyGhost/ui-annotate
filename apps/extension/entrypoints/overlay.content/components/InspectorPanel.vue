<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { applyEdit, boxModel, computedGroups, declarationText, editsText, matchedRules, placeInspector, revertEdit, type StyleEdit } from "../../../lib/css-inspector";
import { a11yChecks } from "../../../lib/a11y";
import { describeElement } from "../../../lib/dom-context";
import { trusted } from "../../../lib/trusted";

const props = defineProps<{
  elements: Element[];
  /** The editor panel, which the inspector sits next to. */
  editor: HTMLElement | null;
}>();
const emit = defineEmits<{ insert: [text: string]; close: [] }>();

const WIDTH = 330;
const index = ref(0);
const tab = ref<"styles" | "rules" | "a11y">("styles");
const copied = ref<string | null>(null);
// Read per element and again after each edit, not on every page change.
const revision = ref(0);
const element = computed(() => props.elements[index.value] ?? null);
const groups = computed(() => (revision.value, element.value ? computedGroups(element.value) : []));
const box = computed(() => (revision.value, element.value ? boxModel(element.value) : null));
const rules = computed(() => (revision.value, element.value ? matchedRules(element.value) : { rules: [], unreadable: 0 }));
const label = computed(() => (element.value ? describeElement(element.value) : ""));
const checks = computed(() => (revision.value, tab.value === "a11y" && element.value ? a11yChecks(element.value) : []));
const STATUS = { pass: "✓", warn: "!", fail: "✗", info: "" } as const;
const inlineStyle = computed(() => (element.value as HTMLElement | null)?.style ?? null);

// shallowRef: a reactive proxy around CSSStyleDeclaration breaks its native methods.
const edits = shallowRef<StyleEdit[]>([]);
const editing = ref<string | null>(null);
const draft = ref("");
const invalid = ref(false);
const editOf = (style: CSSStyleDeclaration, name: string) => edits.value.find((edit) => edit.style === style && edit.name === name);

const startEdit = (key: string, value: string) =>
  trusted(() => {
    editing.value = key;
    draft.value = value;
    invalid.value = false;
  });
/** v-focus: the value field takes the keyboard as soon as it appears. */
const vFocus = { mounted: (input: HTMLInputElement) => (input.focus(), input.select()) };
/** Applies the typed value; `keepOpen` leaves an invalid value in the field to fix (Enter), blur drops it. */
function commit(style: CSSStyleDeclaration, name: string, target: string, from: string, keepOpen: boolean) {
  if (editing.value === null) return;
  const previous = editOf(style, name);
  if (draft.value.trim() === (previous?.to ?? from)) return void (editing.value = null);
  const edit = applyEdit(style, name, draft.value, target, from, previous);
  if (!edit && keepOpen) return void (invalid.value = true);
  editing.value = null;
  if (!edit) return;
  edits.value = previous ? edits.value.map((item) => (item === previous ? edit : item)) : [...edits.value, edit];
  revision.value += 1;
}
const onEditKey = (style: CSSStyleDeclaration, name: string, target: string, from: string) =>
  trusted((event: KeyboardEvent) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      commit(style, name, target, from, true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      editing.value = null;
    }
  });
const onEditInput = trusted((event: Event) => {
  draft.value = (event.target as HTMLInputElement).value;
  invalid.value = false;
});
const revert = (style: CSSStyleDeclaration, name: string) =>
  trusted(() => {
    const edit = editOf(style, name);
    if (!edit) return;
    revertEdit(edit);
    edits.value = edits.value.filter((item) => item !== edit);
    revision.value += 1;
  });
const insertEdits = trusted(() => emit("insert", editsText(edits.value)));
const insertCheck = (text: string) => trusted(() => emit("insert", text));
// Edits are a preview: the page gets its own CSS back when the inspector or the note closes.
onBeforeUnmount(() => [...edits.value].reverse().forEach(revertEdit));

const inlineTarget = computed(() => `${label.value} (style attribute)`);
const ruleTarget = (rule: { selector: string; source: string }) => (rule.selector === "element.style" ? inlineTarget.value : `${rule.selector} (${rule.source})`);
const written = (declaration: { value: string; important: boolean }) => `${declaration.value}${declaration.important ? " !important" : ""}`;

const placement = ref({ left: 12, top: 12, width: WIDTH, maxHeight: 400 });
const place = () => {
  if (props.editor) placement.value = placeInspector(props.editor.getBoundingClientRect(), WIDTH);
};
onMounted(() => {
  place();
  window.addEventListener("resize", place, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener("resize", place));

const close = trusted(() => emit("close"));
const show = (next: "styles" | "rules" | "a11y") => trusted(() => (tab.value = next));
const step = (delta: number) => trusted(() => (index.value = (index.value + delta + props.elements.length) % props.elements.length));

const copy = (name: string, value: string) =>
  trusted(async () => {
    const text = declarationText(name, value);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // The Clipboard API needs a secure context: plain http pages other than localhost.
      const area = document.createElement("textarea");
      area.value = text;
      props.editor?.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    copied.value = `${name}:${value}`;
    setTimeout(() => copied.value === `${name}:${value}` && (copied.value = null), 1200);
  });

/** The last two segments of a path or URL; the whole one shows on hover. */
const shortSource = (source: string) => (source.includes("/") ? source.replace(/\/+$/, "").split("/").slice(-2).join("/") : source);

const sides = (value: { top: number; right: number; bottom: number; left: number }) => [value.top, value.right, value.bottom, value.left].map((side) => (side === 0 ? "–" : String(side)));
</script>

<template>
  <div
    class="ua-panel ua-interactive ua-inspector"
    :style="{ left: `${placement.left}px`, top: `${placement.top}px`, width: `${placement.width}px`, maxHeight: `${placement.maxHeight}px` }"
    role="dialog"
    aria-label="CSS inspector"
    data-testid="ua-inspector"
  >
    <div class="ua-panel__title">
      <span class="ua-panel__target" :title="label" data-testid="ua-inspector-target">{{ label }}</span>
      <template v-if="elements.length > 1">
        <button class="ua-button" aria-label="Previous element" @click="step(-1)($event)">‹</button>
        <span class="ua-hint">{{ index + 1 }}/{{ elements.length }}</span>
        <button class="ua-button" aria-label="Next element" @click="step(1)($event)">›</button>
      </template>
      <button class="ua-button" aria-label="Close inspector" title="Close" data-testid="ua-inspector-close" @click="close">×</button>
    </div>
    <div class="ua-tabs" role="tablist">
      <button role="tab" class="ua-tab" :aria-selected="tab === 'styles'" data-testid="ua-inspector-styles" @click="show('styles')($event)">Computed</button>
      <button role="tab" class="ua-tab" :aria-selected="tab === 'rules'" data-testid="ua-inspector-rules" @click="show('rules')($event)">
        Rules <span class="ua-hint">{{ rules.rules.length }}</span>
      </button>
      <button role="tab" class="ua-tab" :aria-selected="tab === 'a11y'" title="Accessibility" data-testid="ua-inspector-a11y" @click="show('a11y')($event)">A11y</button>
    </div>
    <p v-if="tab === 'a11y'" class="ua-hint ua-inspector__help">Click a line to add it to the note. WCAG checks, approximated from the page.</p>
    <p v-else class="ua-hint ua-inspector__help">
      Click a value to try another one on the page.<template v-if="tab === 'rules'"> A rule changes every element it matches.</template>
    </p>
    <div v-if="edits.length > 0" class="ua-inspector__edits">
      <span class="ua-hint">{{ edits.length }} change(s), undone when the note closes</span>
      <button class="ua-button ua-button--primary" data-testid="ua-inspector-insert" @click="insertEdits">Add to note</button>
    </div>

    <template v-if="tab === 'styles'">
      <div v-if="box" class="ua-box" data-testid="ua-inspector-box" aria-label="Box model">
        <div class="ua-box__layer ua-box__margin">
          <span class="ua-box__name">margin</span>
          <span class="ua-box__t">{{ sides(box.margin)[0] }}</span><span class="ua-box__r">{{ sides(box.margin)[1] }}</span
          ><span class="ua-box__b">{{ sides(box.margin)[2] }}</span><span class="ua-box__l">{{ sides(box.margin)[3] }}</span>
          <div class="ua-box__layer ua-box__border">
            <span class="ua-box__name">border</span>
            <span class="ua-box__t">{{ sides(box.border)[0] }}</span><span class="ua-box__r">{{ sides(box.border)[1] }}</span
            ><span class="ua-box__b">{{ sides(box.border)[2] }}</span><span class="ua-box__l">{{ sides(box.border)[3] }}</span>
            <div class="ua-box__layer ua-box__padding">
              <span class="ua-box__name">padding</span>
              <span class="ua-box__t">{{ sides(box.padding)[0] }}</span><span class="ua-box__r">{{ sides(box.padding)[1] }}</span
              ><span class="ua-box__b">{{ sides(box.padding)[2] }}</span><span class="ua-box__l">{{ sides(box.padding)[3] }}</span>
              <div class="ua-box__content">{{ box.width }} × {{ box.height }}</div>
            </div>
          </div>
        </div>
      </div>
      <section v-for="group in groups" :key="group.title" class="ua-inspector__group">
        <h4 class="ua-inspector__heading">{{ group.title }}</h4>
        <div v-for="property in group.properties" :key="property.name" class="ua-prop" :class="{ 'ua-prop--changed': inlineStyle && editOf(inlineStyle, property.name) }">
          <label v-if="inlineStyle && editing === `computed:${property.name}`" class="ua-prop__main">
            <span class="ua-prop__name">{{ property.name }}</span>
            <input
              class="ua-prop__input"
              :class="{ 'ua-prop__input--invalid': invalid }"
              :value="draft"
              :aria-invalid="invalid"
              v-focus
              data-ua-keys
              data-testid="ua-inspector-input"
              @input="onEditInput"
              @keydown="onEditKey(inlineStyle, property.name, inlineTarget, property.value)($event)"
              @blur="commit(inlineStyle, property.name, inlineTarget, property.value, false)"
            />
          </label>
          <button v-else class="ua-prop__main" :disabled="!inlineStyle" title="Edit on the page" data-testid="ua-inspector-prop" @click="startEdit(`computed:${property.name}`, property.value)($event)">
            <span class="ua-prop__name">{{ property.name }}</span><span class="ua-prop__value">{{ property.value }}</span>
          </button>
          <button v-if="inlineStyle && editOf(inlineStyle, property.name)" class="ua-prop__copy" :aria-label="`Undo ${property.name}`" title="Undo" data-testid="ua-inspector-revert" @click="revert(inlineStyle, property.name)($event)">↺</button>
          <button class="ua-prop__copy" :aria-label="`Copy ${property.name}`" title="Copy" data-testid="ua-inspector-copy" @click="copy(property.name, property.value)($event)">
            {{ copied === `${property.name}:${property.value}` ? "✓" : "⧉" }}
          </button>
        </div>
      </section>
    </template>

    <template v-else-if="tab === 'a11y'">
      <div v-for="check in checks" :key="check.name" class="ua-prop" :class="`ua-check--${check.status}`" data-testid="ua-inspector-check">
        <button class="ua-prop__main" @click="insertCheck(`${check.name}: ${check.value}`)($event)">
          <span class="ua-prop__name">{{ check.name }}</span><span class="ua-prop__value">{{ check.value }}</span>
        </button>
        <span class="ua-check__status" :aria-label="check.status">{{ STATUS[check.status] }}</span>
      </div>
    </template>

    <template v-else>
      <p v-if="rules.rules.length === 0" class="ua-hint">No CSS rule of the page matches this element.</p>
      <section v-for="(rule, ruleIndex) in rules.rules" :key="ruleIndex" class="ua-inspector__group" data-testid="ua-inspector-rule">
        <div class="ua-rule__head">
          <code class="ua-rule__selector">{{ rule.selector }}</code>
          <span class="ua-rule__source" :title="rule.source">{{ shortSource(rule.source) }}</span>
        </div>
        <div v-for="condition in rule.conditions" :key="condition" class="ua-hint">{{ condition }}</div>
        <div
          v-for="(declaration, declarationIndex) in rule.declarations"
          :key="declarationIndex"
          class="ua-prop"
          :class="{ 'ua-prop--overridden': declaration.overridden, 'ua-prop--changed': editOf(rule.style, declaration.name) }"
        >
          <label v-if="editing === `${ruleIndex}:${declaration.name}`" class="ua-prop__main">
            <span class="ua-prop__name">{{ declaration.name }}</span>
            <input
              class="ua-prop__input"
              :class="{ 'ua-prop__input--invalid': invalid }"
              :value="draft"
              :aria-invalid="invalid"
              v-focus
              data-ua-keys
              data-testid="ua-inspector-input"
              @input="onEditInput"
              @keydown="onEditKey(rule.style, declaration.name, ruleTarget(rule), written(declaration))($event)"
              @blur="commit(rule.style, declaration.name, ruleTarget(rule), written(declaration), false)"
            />
          </label>
          <button
            v-else
            class="ua-prop__main"
            :title="declaration.overridden ? 'Overridden by a rule above; click to edit' : 'Edit on the page'"
            data-testid="ua-inspector-decl"
            @click="startEdit(`${ruleIndex}:${declaration.name}`, written(declaration))($event)"
          >
            <span class="ua-prop__name">{{ declaration.name }}</span><span class="ua-prop__value">{{ written(declaration) }}</span>
            <span v-if="declaration.resolved" class="ua-prop__resolved">= {{ declaration.resolved }}</span>
          </button>
          <button v-if="editOf(rule.style, declaration.name)" class="ua-prop__copy" :aria-label="`Undo ${declaration.name}`" title="Undo" data-testid="ua-inspector-revert" @click="revert(rule.style, declaration.name)($event)">↺</button>
          <button class="ua-prop__copy" :aria-label="`Copy ${declaration.name}`" title="Copy" @click="copy(declaration.name, declaration.value)($event)">
            {{ copied === `${declaration.name}:${declaration.value}` ? "✓" : "⧉" }}
          </button>
        </div>
      </section>
      <p v-if="rules.unreadable > 0" class="ua-hint" data-testid="ua-inspector-unreadable">
        {{ rules.unreadable }} stylesheet(s) from another origin cannot be read; their rules are not listed.
      </p>
    </template>
  </div>
</template>

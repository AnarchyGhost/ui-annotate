/**
 * Errors seen by the page, kept for the overlay: uncaught errors, unhandled rejections,
 * console.error and failed requests. Requests come from Resource Timing, so fetch and XHR are
 * never wrapped. Locations are mapped through source maps only when the overlay attaches the
 * errors to an annotation, not on every error.
 */
import { BRIDGE, LIMITS } from "@ui-annotate/protocol/constants";
import { parseStack } from "bippy/source";
import { mapPosition } from "./sourcemap.js";

type Kind = "error" | "rejection" | "console" | "request";

interface Frame {
  url: string;
  line: number;
  column: number;
}

interface Entry {
  id: number;
  key: string;
  kind: Kind;
  message: string;
  /** Script that raised the error or URL of the request, query and fragment removed. */
  url: string | null;
  status: number | null;
  frame: Frame | null;
  count: number;
  time: number;
}

/** Collection started after load (resolver injected when the overlay opened): errors before it are lost. */
const LATE_START_MS = 1000;
const CHANGE_DELAY_MS = 200;

const entries: Entry[] = [];
let nextId = 0;
let since: number | null = null;
let changeTimer: ReturnType<typeof setTimeout> | null = null;

export const stripQuery = (url: string): string => url.replace(/[?#].*$/, "");

const isHttp = (url: string | undefined): url is string => !!url && /^https?:\/\//.test(url);
/** Dependencies bundled by the dev server; the first frame outside them is the app's own code. */
const isDependency = (url: string): boolean => /\/node_modules\/|\/\.vite\/deps\//.test(url);

/** Script of this collector: its frames (the console.error wrapper) are not the page's. */
let ownScript: string | undefined;

/** First app frame of a stack, else the first http frame; and the URL of the topmost script. */
export function locate(stack: string | undefined): { url: string | null; frame: Frame | null } {
  if (!stack) return { url: null, frame: null };
  const frames = parseStack(stack).filter(
    (frame) => frame.fileName && frame.lineNumber !== undefined && frame.fileName !== ownScript,
  );
  const http = frames.filter((frame) => isHttp(frame.fileName));
  const chosen = http.find((frame) => !isDependency(frame.fileName!)) ?? http[0];
  // Frames of eval'd or inline code have no URL (`<anonymous>`, `:370`).
  const top = frames.find((frame) => /^[a-z][\w+.-]*:\/\//i.test(frame.fileName!))?.fileName;
  return {
    url: top ? stripQuery(top) : null,
    frame: chosen ? { url: chosen.fileName!, line: chosen.lineNumber!, column: chosen.columnNumber ?? 1 } : null,
  };
}

export function describe(value: unknown): string {
  try {
    if (typeof value === "string") return value;
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    return JSON.stringify(value) ?? String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

function announce(): void {
  if (changeTimer) return;
  changeTimer = setTimeout(() => {
    changeTimer = null;
    document.dispatchEvent(new CustomEvent(BRIDGE.errorsChangedEvent));
  }, CHANGE_DELAY_MS);
}

export function record(kind: Kind, message: string, url: string | null, frame: Frame | null, status: number | null = null): void {
  const text = message.slice(0, LIMITS.pageErrorMessage);
  const key = [kind, text, url, status, frame?.line, frame?.column].join("|");
  const existing = entries.findIndex((entry) => entry.key === key);
  const entry =
    existing === -1
      ? { id: nextId++, key, kind, message: text, url, status, frame, count: 0, time: 0 }
      : entries.splice(existing, 1)[0]!;
  entry.count += 1;
  entry.time = Date.now();
  entries.push(entry);
  if (entries.length > LIMITS.pageErrors) entries.shift();
  announce();
}

function onError(event: Event): void {
  // Failed <img>/<script> loads also fire `error` in the capture phase; Resource Timing reports them.
  if (!(event instanceof ErrorEvent)) return;
  const error: unknown = event.error;
  const located = locate(error instanceof Error ? error.stack : undefined);
  const fallback = isHttp(event.filename) ? { url: event.filename, line: event.lineno || 1, column: event.colno || 1 } : null;
  const url = located.url ?? (event.filename ? stripQuery(event.filename) : null);
  record("error", error instanceof Error ? describe(error) : event.message, url, located.frame ?? fallback);
}

function onRejection(event: PromiseRejectionEvent): void {
  const reason: unknown = event.reason;
  const located = locate(reason instanceof Error ? reason.stack : undefined);
  record("rejection", describe(reason), located.url, located.frame);
}

let inConsole = false;

/**
 * Calls the previous console.error unchanged, with the same `this` and arguments, so tools that
 * wrapped it before (Sentry, Vue devtools) still see every call, and tools that wrap it later wrap
 * this one. Chrome and Firefox hide extension frames in the console, so the logged location stays
 * the app's.
 */
function wrapConsoleError(): void {
  const previous = console.error;
  console.error = function (this: unknown, ...args: unknown[]) {
    if (!inConsole) {
      inConsole = true;
      try {
        const error = args.find((arg): arg is Error => arg instanceof Error);
        const located = locate(error?.stack ?? new Error().stack);
        record("console", args.map(describe).join(" "), located.url, located.frame);
      } catch {
        // Never break the page's logging.
      } finally {
        inConsole = false;
      }
    }
    return Reflect.apply(previous, this, args) as unknown;
  };
}

/**
 * 4xx and 5xx responses, and same-origin requests with no response (network error, CORS).
 * A cross-origin request without CORS also reports status 0, so status 0 counts only on the
 * page's origin. Browsers without `responseStatus` report nothing.
 */
export function onResource(entry: PerformanceResourceTiming): void {
  const status: unknown = Reflect.get(entry, "responseStatus");
  if (typeof status !== "number" || !isHttp(entry.name)) return;
  const url = new URL(entry.name);
  const failed = status >= 400 || (status === 0 && url.origin === location.origin);
  // The browser asks for /favicon.ico on its own; most dev apps have none.
  if (!failed || url.pathname === "/favicon.ico") return;
  record("request", entry.initiatorType || "request", stripQuery(entry.name), null, status);
}

function observeResources(): void {
  if (typeof PerformanceObserver === "undefined") return;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) onResource(entry as PerformanceResourceTiming);
    }).observe({ type: "resource", buffered: true });
  } catch {
    // Old engine without typed observers.
  }
}

async function present(entry: Entry, map: boolean) {
  const mapped = map && entry.frame ? await mapPosition(entry.frame.url, entry.frame.line, entry.frame.column).catch(() => null) : null;
  const generated = entry.frame ? { file: stripQuery(entry.frame.url), line: entry.frame.line, column: entry.frame.column } : null;
  const place = mapped ?? generated;
  return {
    id: entry.id,
    kind: entry.kind,
    message: entry.message,
    url: entry.url,
    status: entry.status,
    file: place?.file ?? null,
    line: place?.line ?? null,
    column: place?.column ?? null,
    count: entry.count,
    time: entry.time,
  };
}

async function handleRequest(event: Event): Promise<void> {
  const raw = (event as CustomEvent<unknown>).detail;
  if (typeof raw !== "string") return;
  let request: { requestId?: unknown; map?: unknown };
  try {
    request = JSON.parse(raw) as typeof request;
  } catch {
    return;
  }
  if (typeof request.requestId !== "string" || request.requestId.length > 64) return;
  const errors = await Promise.all(entries.map((entry) => present(entry, request.map === true)));
  const detail = JSON.stringify({ requestId: request.requestId, errors, since });
  document.dispatchEvent(new CustomEvent(BRIDGE.errorsResponseEvent, { detail }));
}

export function installErrorCollector(): void {
  ownScript = parseStack(new Error().stack ?? "")[0]?.fileName;
  since = performance.now() > LATE_START_MS ? Date.now() : null;
  window.addEventListener("error", onError, true);
  window.addEventListener("unhandledrejection", onRejection);
  wrapConsoleError();
  observeResources();
  document.addEventListener(BRIDGE.errorsRequestEvent, (event) => void handleRequest(event));
}

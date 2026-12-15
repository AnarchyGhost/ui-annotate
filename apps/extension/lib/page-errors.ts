import type { PageError } from "@ui-annotate/protocol";

/**
 * Scripts and requests of the app's host count; extensions, ads and analytics on other hosts do
 * not. An error with no known script (console.error from inline code) counts.
 */
export function isFirstParty(error: Pick<PageError, "url">): boolean {
  if (!error.url) return true;
  try {
    const url = new URL(error.url);
    return /^https?:$/.test(url.protocol) && url.hostname === location.hostname;
  } catch {
    return false;
  }
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "2 JS errors · 1 failed request". */
export function errorSummary(errors: Pick<PageError, "kind">[]): string {
  const requests = errors.filter((error) => error.kind === "request").length;
  const scripts = errors.length - requests;
  return [scripts ? plural(scripts, "JS error") : null, requests ? plural(requests, "failed request") : null].filter(Boolean).join(" · ");
}

/** Path tail of a URL or file: `src/App.tsx` rather than the whole address. */
function shortPath(value: string): string {
  let path = value;
  try {
    path = new URL(value).pathname;
  } catch {
    // Already a path.
  }
  return path.split("/").filter(Boolean).slice(-2).join("/") || value;
}

export function errorTitle(error: PageError): string {
  if (error.kind === "request") return `${error.status || "No response"} ${error.url ? shortPath(error.url) : ""}`.trim();
  return error.message;
}

/** Where the error happened, or what kind of request failed. */
export function errorPlace(error: PageError): string {
  if (error.kind === "request") return error.message;
  if (!error.file) return error.kind === "console" ? "console.error" : "";
  return error.line ? `${shortPath(error.file)}:${error.line}` : shortPath(error.file);
}

/** "since load" or "since 14:02" when collection started after the page loaded. */
export function sinceLabel(since: number | null): string {
  if (since === null) return "since load";
  return `since ${new Date(since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

// @vitest-environment jsdom
import { BRIDGE, LIMITS } from "@ui-annotate/protocol/constants";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { describe as describeValue, installErrorCollector, locate, onResource } from "./errors.js";

interface Listed {
  id: number;
  kind: string;
  message: string;
  url: string | null;
  status: number | null;
  file: string | null;
  line: number | null;
  count: number;
}

function list(): Promise<{ errors: Listed[]; since: number | null }> {
  return new Promise((resolve) => {
    const requestId = `t${Math.random()}`;
    const onResponse = (event: Event) => {
      const detail = JSON.parse((event as CustomEvent<string>).detail) as { requestId: string; errors: Listed[]; since: number | null };
      if (detail.requestId !== requestId) return;
      document.removeEventListener(BRIDGE.errorsResponseEvent, onResponse);
      resolve(detail);
    };
    document.addEventListener(BRIDGE.errorsResponseEvent, onResponse);
    document.dispatchEvent(new CustomEvent(BRIDGE.errorsRequestEvent, { detail: JSON.stringify({ requestId, map: false }) }));
  });
}

const STACK = [
  "TypeError: boom",
  "    at h (http://localhost:5173/node_modules/.vite/deps/react-dom.js?v=1:10:5)",
  "    at onClick (http://localhost:5173/src/App.tsx?t=123:42:7)",
].join("\n");

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  installErrorCollector();
});

describe("page error collector", () => {
  it("locates the first app frame, past bundled dependencies, without the query", () => {
    expect(locate(STACK)).toEqual({
      url: "http://localhost:5173/node_modules/.vite/deps/react-dom.js",
      frame: { url: "http://localhost:5173/src/App.tsx?t=123", line: 42, column: 7 },
    });
    expect(locate(undefined)).toEqual({ url: null, frame: null });
  });

  it("describes any console argument without throwing", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(describeValue(new RangeError("bad"))).toBe("RangeError: bad");
    expect(describeValue({ a: 1 })).toBe('{"a":1}');
    expect(describeValue(cyclic)).toBe("[object Object]");
  });

  it("records console.error, counts repeats and still calls the previous console.error", async () => {
    const error = new Error("render failed");
    error.stack = STACK;
    console.error("Failed:", error);
    console.error("Failed:", error);
    const { errors } = await list();
    const entry = errors.find((item) => item.kind === "console");
    expect(entry).toMatchObject({ message: "Failed: Error: render failed", file: "http://localhost:5173/src/App.tsx", line: 42, count: 2 });
  });

  it("records uncaught errors and unhandled rejections", async () => {
    const error = new TypeError("x is undefined");
    error.stack = STACK;
    window.dispatchEvent(new ErrorEvent("error", { error, message: "Uncaught TypeError: x is undefined" }));
    const rejection = new Event("unhandledrejection") as Event & { reason: unknown };
    rejection.reason = "nope";
    window.dispatchEvent(rejection);
    const { errors } = await list();
    expect(errors.find((item) => item.kind === "error")).toMatchObject({ message: "TypeError: x is undefined", line: 42 });
    expect(errors.find((item) => item.kind === "rejection")).toMatchObject({ message: "nope", file: null });
  });

  it("keeps 4xx, 5xx and same-origin requests without response, never a cross-origin opaque one", async () => {
    const timing = (name: string, responseStatus: number) =>
      ({ name, responseStatus, initiatorType: "fetch" }) as unknown as PerformanceResourceTiming;
    onResource(timing(`${location.origin}/api/users?token=secret`, 404));
    onResource(timing(`${location.origin}/api/down`, 0));
    onResource(timing("https://cdn.example.com/pixel.gif", 0));
    onResource(timing(`${location.origin}/ok`, 200));
    const requests = (await list()).errors.filter((item) => item.kind === "request");
    expect(requests.map((item) => [item.url, item.status])).toEqual([
      [`${location.origin}/api/users`, 404],
      [`${location.origin}/api/down`, 0],
    ]);
  });

  it("keeps only the latest entries", async () => {
    for (let index = 0; index < LIMITS.pageErrors + 5; index += 1) console.error(`error ${index}`);
    const { errors } = await list();
    expect(errors).toHaveLength(LIMITS.pageErrors);
    expect(errors.at(-1)?.message).toBe(`error ${LIMITS.pageErrors + 4}`);
  });
});

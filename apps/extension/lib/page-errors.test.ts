import { describe, expect, it } from "vitest";
import { errorPlace, errorSummary, errorTitle, isFirstParty } from "./page-errors";

const base = { message: "m", url: null, status: null, file: null, line: null, column: null, count: 1, time: 0 };

describe("page errors", () => {
  it("counts the app's host only, any port, and errors with no script", () => {
    const host = location.hostname;
    expect(isFirstParty({ url: null })).toBe(true);
    expect(isFirstParty({ url: `http://${host}:3000/api/users` })).toBe(true);
    expect(isFirstParty({ url: "https://www.google-analytics.com/collect" })).toBe(false);
    expect(isFirstParty({ url: "chrome-extension://abc/content.js" })).toBe(false);
    expect(isFirstParty({ url: "not a url" })).toBe(false);
  });

  it("summarizes scripts and requests", () => {
    expect(errorSummary([{ kind: "error" }, { kind: "console" }, { kind: "request" }])).toBe("2 JS errors · 1 failed request");
    expect(errorSummary([{ kind: "rejection" }])).toBe("1 JS error");
  });

  it("titles a request by status and path, an error by message and place", () => {
    const request = { ...base, kind: "request" as const, message: "fetch", url: "http://localhost:5173/api/v1/users", status: 0 };
    expect(errorTitle(request)).toBe("No response v1/users");
    expect(errorPlace(request)).toBe("fetch");
    const error = { ...base, kind: "error" as const, file: "http://localhost:5173/src/pages/Home.vue", line: 9 };
    expect(errorTitle(error)).toBe("m");
    expect(errorPlace(error)).toBe("pages/Home.vue:9");
  });
});

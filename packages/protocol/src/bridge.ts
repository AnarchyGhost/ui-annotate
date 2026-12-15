import { z } from "zod";
import { LIMITS } from "./limits.js";
import { PageError, SourceInfo } from "./schema.js";

export { BRIDGE } from "./constants.js";

export const BridgeRequest = z.object({
  requestId: z.string().max(64),
});
export type BridgeRequest = z.infer<typeof BridgeRequest>;

export const BridgeResponse = z.object({
  requestId: z.string().max(64),
  source: SourceInfo,
});
export type BridgeResponse = z.infer<typeof BridgeResponse>;

/** `map`: resolve locations through source maps (slower, fetches modules); the badge does not need it. */
export const PageErrorsRequest = z.object({
  requestId: z.string().max(64),
  map: z.boolean(),
});
export type PageErrorsRequest = z.infer<typeof PageErrorsRequest>;

/** Entry of the page's error history; `id` stays the same when the error occurs again. */
export const PageErrorEntry = PageError.extend({ id: z.number().int().nonnegative() });
export type PageErrorEntry = z.infer<typeof PageErrorEntry>;

export const PageErrorsResponse = z.object({
  requestId: z.string().max(64),
  errors: z
    .array(PageErrorEntry)
    .transform((errors) => errors.slice(-LIMITS.pageErrors))
    .default([]),
  /** Epoch ms when collection started, when that was after the page loaded; null: since load. */
  since: z.number().finite().nullable().default(null),
});
export type PageErrorsResponse = z.infer<typeof PageErrorsResponse>;

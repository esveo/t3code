import * as Predicate from "effect/Predicate";

/**
 * Fork: a settings file saved while the fork's own idle auto-compact was on moves
 * to upstream's `beforeCacheExpires`, unless it already picks another mode. Any
 * save wrote upstream's default `onReturn`, so that value is no choice. The old
 * key is gone from the schema, so the next save drops it and this applies once.
 */
export function carryOverForkIdleAutoCompact(raw: unknown): unknown {
  if (!Predicate.isObject(raw) || raw.enableIdleAutoCompact !== true) return raw;
  const { enableIdleAutoCompact: _carried, ...rest } = raw;
  const mode = rest.idleCompaction ?? rest.compactIdleThreads;
  return mode === undefined || mode === false || mode === "onReturn"
    ? { ...rest, idleCompaction: "beforeCacheExpires" }
    : rest;
}

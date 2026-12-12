import {
  assessCacheExpiry,
  resolveCacheTtl,
  type CacheExpiryStatus,
  type CacheTouch,
} from "@abukhaled/gg-engine/internal/core/cache-expiry.js";

export interface CacheRoute {
  provider: string;
  model: string;
  baseUrl?: string;
  accountId?: string;
}

/** Record a successful request: the prefix is warm for this route's TTL. */
export function cacheTouchFor(route: CacheRoute, at: number): CacheTouch | null {
  const policy = resolveCacheTtl({ ...route, cacheRetention: "short" });
  return policy ? { at, provider: route.provider, model: route.model, policy } : null;
}

export function assessTuiCacheExpiry(
  route: CacheRoute,
  lastTouch: CacheTouch | null,
  prefixTokens: number,
  hasHistory: boolean,
  now: number,
): CacheExpiryStatus | null {
  return assessCacheExpiry({
    current: {
      provider: route.provider,
      model: route.model,
      policy: resolveCacheTtl({ ...route, cacheRetention: "short" }),
    },
    lastTouch,
    now,
    prefixTokens,
    hasHistory,
  });
}

/** One key per lapse, so the note shows once per lapse. */
export function cacheExpiryKey(status: CacheExpiryStatus): string {
  return `${status.provider}:${status.lastRequestAt ?? "unknown"}:${status.reason ?? ""}`;
}

function ago(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function tokens(n: number): string {
  if (n >= 1_000_000) return `~${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  return `~${Math.round(n / 1000)}k`;
}

/**
 * A one-line note, shown as the message goes out, saying why this request
 * re-read the prompt at full price. It never holds the send: a second Enter
 * was easy to miss, and pew2's iTerm mirror types Enter once. Null when the
 * lapse is not worth a note (`notable` is false) or the chat was just resumed,
 * where every first message re-reads and the note says nothing new.
 */
export function cacheExpiryWarning(status: CacheExpiryStatus | null, now: number): string | null {
  if (!status?.notable || status.reason === "age_unknown") return null;
  const verb = status.confidence === "may_be_cold" ? "may have expired" : "expired";
  const when = status.expiresAt ? ` ${ago(now - status.expiresAt)} ago` : "";
  const lead =
    status.reason === "identity_changed"
      ? "The model changed since the last request, so the prompt cache can't be reused."
      : `The prompt cache ${verb}${when}.`;
  return (
    `${lead} This message re-reads ${tokens(status.prefixTokens)} tokens at full price. ` +
    "Run /compact before the next long pause to make that cheaper."
  );
}

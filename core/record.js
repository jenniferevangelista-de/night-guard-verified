// The audit record of one verdict: what was asked, what the registry said, what the guardian decided
// and what the people did. Only its SHA-256 goes on chain, so no personal data is published,
// and anyone holding the record can prove later that it was not changed.
// Works in Node 20+ and in the browser (WebCrypto).

export const RECORD_VERSION = 1;

/** JSON with keys sorted at every level, so the same record always gives the same bytes. */
export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

export async function sha256Hex(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Builds the record for one verdict.
 * @param request  { from, amount, currency, payee? }   what was asked (the message text is NOT kept)
 * @param found    result of registry.lookUp
 * @param result   result of trust.judge
 * @param decision { by: "lucy"|"ana", action: "sent"|"not_sent"|"asked_family"|"approved"|"refused" } or null
 * @param at       ISO time of the verdict
 */
export function buildRecord(request, found, result, decision, at) {
  return {
    v: RECORD_VERSION,
    at,
    guardian: "night-guard",
    request: { from: request.from, amount: request.amount, currency: request.currency, payee: request.payee ?? null },
    evidence: {
      network: found.check?.network ?? "testnet",
      asked: found.asked,
      kind: found.kind,
      linked: found.linked,
      badge: found.badge,
      agent: found.check?.token_id ?? null,
      owner: found.check?.on_chain?.owner_account ?? null,
      status: found.check?.on_chain?.status ?? null,
      card_sha256: found.check?.card_sha256 ?? null,
      pinned_sha256: found.check?.on_chain?.metadata_hash_hex ?? null,
      badge_valid: found.check?.badge_valid ?? false,
    },
    verdict: result.verdict,
    reasons: result.reasons.map((r) => ({ id: r.id, ok: r.ok })),
    decision: decision ?? null,
  };
}

/** The 32-byte hash that is written on chain for this record. */
export const recordHash = (record) => sha256Hex(canonical(record));

/** True when `record` is exactly the one whose hash was written on chain. */
export async function verifyRecord(record, onChainHashHex) {
  return (await recordHash(record)) === String(onChainHashHex).toLowerCase();
}

/**
 * From the runs recorded on chain (docs/flows.json), the one that shows what happens after a verdict:
 * same verdict, money actually moved (Ana approved, or Lucy sent), the same amount if there is one,
 * otherwise the latest. Null when no recorded run fits.
 */
export function pickRecordedRun(flows, verdict, amount, currency) {
  const paid = (flows ?? []).filter((f) => f.record?.verdict === verdict && ["approved", "sent"].includes(f.record?.decision?.action));
  const same = paid.filter((f) => f.record.request?.amount === amount && f.record.request?.currency === currency);
  return (same.length ? same : paid).at(-1) ?? null;
}

// x402 on Concordium, as documented by Concordium: the server answers 402 with what it wants,
// the client pays on chain and comes back with the transaction hash in the X-PAYMENT header,
// and the payment is verified against the chain. Pure functions plus one public read; no keys here.

export const X402_VERSION = 1;
export const CCD_TESTNET = "ccd:4221332d34e1694168c2a0c0b3fd0f27"; // CAIP-2 id of Concordium testnet
export const WALLET_PROXY = "https://wallet-proxy.testnet.concordium.com";
export const MICRO = 1_000_000; // 1 CCD = 1,000,000 microCCD

const b64 = {
  enc: (text) => (typeof btoa === "function" ? btoa(text) : Buffer.from(text, "utf8").toString("base64")),
  dec: (text) => (typeof atob === "function" ? atob(text) : Buffer.from(text, "base64").toString("utf8")),
};

/** The body of a 402 answer: one accepted way to pay. `badge` says which registered agent is asking. */
export function paymentRequired({ resource, description, payTo, microCcd, nonce, badge }) {
  return {
    x402Version: X402_VERSION,
    error: "Payment required",
    accepts: [{
      scheme: "exact", network: CCD_TESTNET, asset: "CCD",
      maxAmountRequired: String(microCcd), payTo, resource, description,
      maxTimeoutSeconds: 600,
      extra: { memo: nonce, badge: badge ?? null },
    }],
  };
}

/** Reads a 402 body and returns the Concordium testnet way to pay, or null. */
export function pickRequirement(body) {
  const list = Array.isArray(body?.accepts) ? body.accepts : [];
  return list.find((a) => a.scheme === "exact" && a.network === CCD_TESTNET && a.asset === "CCD" && a.payTo) ?? null;
}

export const encodePayment = (txHash) =>
  b64.enc(JSON.stringify({ x402Version: X402_VERSION, scheme: "exact", network: CCD_TESTNET, payload: { txHash } }));

/** Decodes an X-PAYMENT header. Returns the transaction hash, or null when it is not a valid one. */
export function decodePayment(header) {
  try {
    const p = JSON.parse(b64.dec(String(header)));
    const h = p?.payload?.txHash;
    return p.network === CCD_TESTNET && typeof h === "string" && /^[0-9a-f]{64}$/.test(h) ? h : null;
  } catch { return null; }
}

/** A transfer memo on chain is CBOR. Returns the text of a CBOR text string given as hex, or null. */
export function memoText(hex) {
  if (typeof hex !== "string" || !/^([0-9a-f]{2})+$/i.test(hex)) return null;
  const bytes = Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));
  const major = bytes[0] >> 5, info = bytes[0] & 31;
  if (major !== 3) return null;
  let start = 1, len = info;
  if (info === 24) { len = bytes[1]; start = 2; } else if (info === 25) { len = (bytes[1] << 8) | bytes[2]; start = 3; } else if (info > 23) return null;
  if (bytes.length !== start + len) return null;
  return new TextDecoder().decode(bytes.slice(start));
}

/**
 * Checks one transaction status (as returned by the chain) against what was asked.
 * Returns { ok, why }. It passes only when the payment is final, successful, to the right account,
 * for at least the amount, and carries the reference of this very request in its memo.
 */
export function verifyPayment(status, requirement) {
  const fail = (why) => ({ ok: false, why });
  if (!status || status.status !== "finalized") return fail(status?.status ? `payment is ${status.status}, not final yet` : "payment not found on chain");
  if (status.outcome !== "success") return fail("payment failed on chain");
  if (status.to !== requirement.payTo) return fail("payment went to another account");
  if (BigInt(status.amount ?? 0) < BigInt(requirement.maxAmountRequired)) return fail("payment is smaller than the price");
  if (memoText(status.memo) !== requirement.extra?.memo) return fail("payment does not carry the reference of this request");
  return { ok: true, why: "paid", payer: status.sender, sponsoredBy: status.sponsor?.sponsor ?? null };
}

/** Reads the status of a transaction from the public testnet endpoint. No key needed. */
export async function fetchStatus(txHash, fetchImpl = fetch) {
  const res = await fetchImpl(`${WALLET_PROXY}/v0/submissionStatus/${txHash}`);
  if (!res.ok) throw new Error(`chain status answered ${res.status}`);
  return res.json();
}

export const explorerTx = (txHash) => `https://ccdexplorer.io/testnet/transaction/${txHash}`;

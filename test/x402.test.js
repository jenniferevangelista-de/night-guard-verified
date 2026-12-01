// Known-answer tests for the x402 payment check. The fixture is a real, final, sponsored
// transfer with a memo on Concordium testnet, saved on 15 Nov 2026.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { judge } from "../core/trust.js";
import { CCD_TESTNET, decodePayment, encodePayment, memoText, paymentRequired, pickRequirement, verifyPayment } from "../core/x402.js";

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const paid = load("payment_with_memo");
const active = load("active_1181");
const memo = memoText(paid.memo);
const requirement = (over = {}) => pickRequirement(paymentRequired({
  resource: "/order/42", description: "Refill", payTo: paid.to, microCcd: 4_300_000, nonce: memo, badge: "JyP9WrFnp62SuD2Gdquuv", ...over,
}));

test("the memo of the real payment decodes to text", () => {
  assert.match(memo, /^signet:[0-9a-f]{64}$/);
  assert.equal(memoText("6568656c6c6f"), "hello");
  assert.equal(memoText("zz"), null);
  assert.equal(memoText("0a"), null); // a CBOR number, not text
});

test("the real payment is accepted for exactly what was asked", () => {
  const r = verifyPayment(paid, requirement());
  assert.equal(r.ok, true);
  assert.equal(r.payer, "4UYEuowPxPRBVzuHsECy4UwMxprgyTQd74B7HRuFsCYPohJEM3");
  assert.equal(r.sponsoredBy, paid.to); // on this real transfer the fee was sponsored
});

test("a payment to another account, too small, or for another request is refused", () => {
  assert.equal(verifyPayment(paid, requirement({ payTo: "3mC9tNFNDhTLJNjHHEdrjkqvcCDLDbff1ceA1b9xah9cfxeCKA" })).why, "payment went to another account");
  assert.equal(verifyPayment(paid, requirement({ microCcd: 4_300_001 })).why, "payment is smaller than the price");
  assert.equal(verifyPayment(paid, requirement({ nonce: "another-order" })).ok, false);
});

test("a payment that is not final, failed or missing is refused", () => {
  assert.equal(verifyPayment({ ...paid, status: "committed" }, requirement()).ok, false);
  assert.equal(verifyPayment({ ...paid, outcome: "reject" }, requirement()).ok, false);
  assert.equal(verifyPayment(null, requirement()).why, "payment not found on chain");
  assert.equal(verifyPayment({ status: "absent" }, requirement()).ok, false);
});

test("the X-PAYMENT header round-trips and rejects garbage", () => {
  assert.equal(decodePayment(encodePayment(paid.transactionHash)), paid.transactionHash);
  assert.equal(decodePayment("not base64 json"), null);
  assert.equal(decodePayment(Buffer.from(JSON.stringify({ network: "eip155:1", payload: { txHash: paid.transactionHash } })).toString("base64")), null);
  assert.equal(decodePayment(Buffer.from(JSON.stringify({ network: CCD_TESTNET, payload: { txHash: "abc" } })).toString("base64")), null);
});

test("only a Concordium testnet CCD offer is picked from a 402 answer", () => {
  assert.equal(pickRequirement({ accepts: [{ scheme: "exact", network: "eip155:8453", asset: "USDC", payTo: "0x1" }] }), null);
  assert.equal(pickRequirement({}), null);
  assert.equal(requirement().extra.badge, "JyP9WrFnp62SuD2Gdquuv");
});

// The guardian's rule for an x402 request: the badge must be valid AND the money must go to that agent's wallet.
const OLD = { registeredAt: "2026-01-01T00:00:00Z", now: Date.parse("2026-11-15T00:00:00Z") };
const ask = { from: "PharmaBot", amount: 4.3, currency: "CCD" };
const payee = (linked) => ({ asked: active.token_address, payTo: "acct", kind: "ccd", linked, badge: active.token_address, check: active });

test("a real badge with the money going to the agent's own wallet is OK", () => {
  const r = judge(ask, payee(true), OLD);
  assert.equal(r.verdict, "OK");
  assert.ok(r.reasons.some((x) => x.id === "key_linked" && x.ok));
});

test("a real badge with the money going to another wallet is stopped: copied badge", () => {
  const r = judge(ask, payee(false), OLD);
  assert.equal(r.verdict, "STOP");
  assert.equal(r.reasons.at(-1).id, "wrong_wallet");
});

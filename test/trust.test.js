// Known-answer tests for the trust rule. The three fixtures are real answers of the testnet
// Agent Registry, saved on 15 Nov 2026; the other cases are built from them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { base58ToHex, isSolanaAddress } from "../core/registry.js";
import { FAMILY_LIMIT, judge } from "../core/trust.js";

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const active = load("active_1181");
const revoked = load("revoked_11");
const unregistered = load("unregistered_999999");
const SOL = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const ask = (amount = 20) => ({ from: "ShopBot", amount, currency: "USDC", payee: SOL });
const byKey = (check, more = {}) => ({ asked: SOL, kind: "solana", linked: true, badge: check.token_address, check, ...more });
const byBadge = (check) => ({ asked: check?.token_address ?? "x", kind: "badge", linked: null, badge: check?.token_address ?? null, check });
const OLD = { registeredAt: "2026-01-01T00:00:00Z", now: Date.parse("2026-11-15T00:00:00Z") };

test("an address that no agent has linked is stopped", () => {
  const r = judge(ask(), { asked: SOL, kind: "solana", linked: false, badge: null, check: null });
  assert.equal(r.verdict, "STOP");
  assert.equal(r.reasons[0].id, "not_linked");
});

test("text that is not a badge is stopped", () => {
  assert.equal(judge(ask(), byBadge(null)).verdict, "STOP");
});

test("a badge the registry does not know is stopped (real answer)", () => {
  const r = judge(ask(), byBadge(unregistered));
  assert.equal(r.verdict, "STOP");
  assert.equal(r.reasons.at(-1).id, "not_registered");
});

test("a revoked agent is stopped (real answer)", () => {
  const r = judge(ask(), byKey(revoked), OLD);
  assert.equal(r.verdict, "STOP");
  assert.equal(r.reasons.at(-1).id, "revoked");
});

test("a card that cannot be read is stopped", () => {
  const c = structuredClone(active); c.checks.card_fetched = false; c.badge_valid = false;
  assert.equal(judge(ask(), byKey(c), OLD).reasons.at(-1).id, "card_missing");
});

test("a card changed after registration is stopped", () => {
  const c = structuredClone(active); c.checks.hash_matches_on_chain = false; c.badge_valid = false;
  const r = judge(ask(), byKey(c), OLD);
  assert.equal(r.verdict, "STOP");
  assert.equal(r.reasons.at(-1).id, "card_changed");
});

test("an incomplete badge goes to the family", () => {
  const c = structuredClone(active); c.badge_valid = false; c.issues = [{ severity: "error", field: "badge", message: "owner does not match" }];
  const r = judge(ask(), byKey(c), OLD);
  assert.equal(r.verdict, "ASK");
  assert.match(r.reasons.at(-1).text, /owner does not match/);
});

test("a valid badge shown without a linked address goes to the family: a badge can be copied", () => {
  const r = judge(ask(), byBadge(active), OLD);
  assert.equal(r.verdict, "ASK");
  assert.ok(r.reasons.some((x) => x.id === "key_not_checked"));
});

test("valid badge, linked address, small amount, old agent: OK (real answer)", () => {
  const r = judge(ask(20), byKey(active), OLD);
  assert.equal(r.verdict, "OK");
  assert.equal(r.owner, "4Mk8CZ3QSgRmvRVfnurx8a1WcLgwyS9dfkJU63eAPJf5JQMDsu");
  assert.ok(r.reasons.every((x) => x.ok));
});

test("the identity link from the badge check is shown as its own reason (real answer)", () => {
  const r = judge(ask(20), byKey(active), OLD);
  const line = r.reasons.find((x) => x.id === "identity_link");
  assert.ok(line?.ok);
  assert.match(line.text, /identity provider/);
  assert.ok(r.reasons.findIndex((x) => x.id === "identity_link") > r.reasons.findIndex((x) => x.id === "badge_valid"));
});

test("a badge whose verify link points elsewhere goes to the family, even if the registry calls it valid", () => {
  const c = structuredClone(active); c.checks.verify_url_matches = false;
  const r = judge(ask(20), byKey(c), OLD);
  assert.equal(r.verdict, "ASK");
  assert.match(r.reasons.at(-1).text, /verify link/);
  assert.ok(!r.reasons.some((x) => x.id === "identity_link"));
});

test("a badge check without the identity fields is judged as before, with no identity line", () => {
  const c = structuredClone(active); delete c.checks.verification_present; delete c.checks.verify_url_matches;
  const r = judge(ask(20), byKey(c), OLD);
  assert.equal(r.verdict, "OK");
  assert.ok(!r.reasons.some((x) => x.id === "identity_link"));
});

test("a verified agent above the limit still needs the family", () => {
  const r = judge(ask(FAMILY_LIMIT + 1), byKey(active), OLD);
  assert.equal(r.verdict, "ASK");
  assert.ok(r.reasons.some((x) => x.id === "large_amount"));
});

test("a verified agent registered two days ago still needs the family", () => {
  const r = judge(ask(5), byKey(active), { registeredAt: "2026-11-13T00:00:00Z", now: Date.parse("2026-11-15T00:00:00Z") });
  assert.equal(r.verdict, "ASK");
  assert.ok(r.reasons.some((x) => x.id === "new_agent"));
});

test("the amount never turns a STOP into something else", () => {
  for (const amount of [0, 1, 1000]) assert.equal(judge(ask(amount), byKey(revoked), OLD).verdict, "STOP");
});

test("Solana addresses are told apart from badges", () => {
  assert.equal(isSolanaAddress(SOL), true);
  assert.equal(isSolanaAddress("JyP9WrFnp62SuD2Gdquuv"), false);
  assert.equal(isSolanaAddress("not base58 0OIl"), false);
  assert.equal(base58ToHex("11111111111111111111111111111111"), "00".repeat(32));
});

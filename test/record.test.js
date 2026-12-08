// Known-answer tests for the audit record.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildRecord, canonical, pickRecordedRun, recordHash, sha256Hex, verifyRecord } from "../core/record.js";
import { judge } from "../core/trust.js";

const revoked = JSON.parse(readFileSync(new URL("./fixtures/revoked_11.json", import.meta.url), "utf8"));
const request = { from: "SupportBot", amount: 40, currency: "USDC", msg: "Your account is at risk." };
const found = { asked: revoked.token_address, kind: "badge", linked: null, badge: revoked.token_address, check: revoked };
const AT = "2026-11-15T17:00:00.000Z";
const make = (decision = { by: "lucy", action: "not_sent" }) => buildRecord(request, found, judge(request, found), decision, AT);

test("SHA-256 matches the published test vector", async () => {
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("canonical JSON does not depend on key order", () => {
  assert.equal(canonical({ b: 1, a: [{ d: null, c: "x" }] }), canonical({ a: [{ c: "x", d: null }], b: 1 }));
  assert.equal(canonical({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test("the same verdict always gives the same hash", async () => {
  assert.equal(await recordHash(make()), await recordHash(make()));
  assert.match(await recordHash(make()), /^[0-9a-f]{64}$/);
});

test("the record keeps the evidence and the verdict, not the message text", () => {
  const r = make();
  assert.equal(r.verdict, "STOP");
  assert.equal(r.evidence.status, "Revoked");
  assert.equal(r.evidence.agent, 11);
  assert.ok(!JSON.stringify(r).includes("at risk"));
});

test("changing anything in the record breaks the proof", async () => {
  const r = make();
  const h = await recordHash(r);
  assert.equal(await verifyRecord(r, h), true);
  assert.equal(await verifyRecord(r, h.toUpperCase()), true);
  for (const edit of [(x) => (x.verdict = "OK"), (x) => (x.request.amount = 4), (x) => (x.decision.action = "sent"), (x) => (x.evidence.status = "Active")]) {
    const copy = structuredClone(r); edit(copy);
    assert.equal(await verifyRecord(copy, h), false);
  }
});

test("the page shows a recorded run with the same verdict in which money really moved", () => {
  const flows = JSON.parse(readFileSync(new URL("../docs/flows.json", import.meta.url), "utf8"));
  const ok = pickRecordedRun(flows, "OK", 5, "USDC");
  assert.equal(ok.record.decision.action, "sent");
  assert.ok(ok.steps.some((s) => /fingerprint on chain/.test(s.what) && s.explorer?.startsWith("https://ccdexplorer.io/testnet/transaction/")));
  const big = pickRecordedRun(flows, "ASK", 60, "CCD");
  assert.equal(big.record.request.amount, 60);
  assert.equal(big.record.decision.action, "approved"); // not the run where Ana refused
  assert.ok(big.steps.some((s) => /Ana approved/.test(s.what) && s.explorer));
  assert.equal(pickRecordedRun(flows, "STOP", 2, "CCD"), null);
});

// The complete flow on Concordium testnet, with our own disposable accounts and no manual step:
//   merchant agent asks over x402 → Night Guard checks the badge and the wallet in the Agent Registry →
//   verdict → STOP: nothing moves | ASK: Ana decides and signs her answer | OK: Lucy pays →
//   the merchant verifies on chain and delivers → the fingerprint of the whole record is written on chain.
// The guardian's verdict is never overridden here: a STOP ends the flow.
// Run: node scripts/flow-onchain.js --go [--amount 2] [--ana approve|refuse] [--sponsored]
import { writeFileSync, readFileSync } from "node:fs";
import { loadAgent, registerData, sponsoredTransferWithMemo, transferWithMemo } from "../agents/chain.js";
import { checkAgent } from "../agents/guardian.js";
import { createMerchant } from "../agents/merchant.js";
import { recordHash } from "../core/record.js";
import { encodePayment, pickRequirement } from "../core/x402.js";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
if (!process.argv.includes("--go")) { console.error("this writes on Concordium testnet; add --go"); process.exit(2); }
const amount = Number(arg("amount", "2")), anaSays = arg("ana", "approve"), sponsored = process.argv.includes("--sponsored");
const registered = JSON.parse(readFileSync(new URL("../agent/registered.json", import.meta.url), "utf8"));
const guard = loadAgent("night-guard"), lucy = loadAgent("lucy"), ana = loadAgent("ana"), shop = loadAgent("merchant"), sponsorAcc = sponsored ? loadAgent("sponsor") : null;

const server = createMerchant({ name: "PharmaBot", item: "refill #1042", payTo: shop.address, badge: registered.merchant?.badge ?? null, priceMicroCcd: Math.round(amount * 1e6) });
const base = await new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${server.address().port}`)));
const steps = [];
const log = (what, more = {}) => { steps.push({ what, ...more }); console.log(`• ${what}${more.explorer ? `  ${more.explorer}` : ""}`); };

const order = `demo-${Date.now()}`;
const offer = pickRequirement(await (await fetch(`${base}/order/${order}`)).json());
log(`PharmaBot answered 402: ${amount} CCD to ${offer.payTo.slice(0, 6)}…, badge ${offer.extra.badge ?? "none"}`);

const check = await checkAgent({ from: "PharmaBot", amount, currency: "CCD", badge: offer.extra.badge, payTo: offer.payTo });
log(`Night Guard: ${check.verdict} — ${check.headline} (${check.checked_in_ms} ms)`, { verdict: check.verdict, reasons: check.reasons.filter((r) => !r.ok).map((r) => r.id) });

let decision, payment = null;
if (check.verdict === "STOP") decision = { by: "lucy", action: "not_sent" };
else if (check.verdict === "ASK") {
  decision = { by: "ana", action: anaSays === "approve" ? "approved" : "refused" };
  // Ana's answer is her own signature on chain: the fingerprint of the verdict she was shown plus her answer.
  const answer = await registerData(ana, await recordHash({ verdict_record: check.record_sha256, answer: decision.action }));
  log(`Ana ${decision.action} with her own signature`, { explorer: answer.explorer, tx: answer.hash });
} else decision = { by: "lucy", action: "sent" };

if (decision.action === "sent" || decision.action === "approved") {
  const paid = sponsored ? await sponsoredTransferWithMemo(lucy, sponsorAcc, offer.payTo, BigInt(offer.maxAmountRequired), offer.extra.memo)
    : await transferWithMemo(lucy, offer.payTo, BigInt(offer.maxAmountRequired), offer.extra.memo);
  log(sponsored ? "Lucy paid, the sponsor account paid the fee" : "Lucy paid", { explorer: paid.explorer, tx: paid.hash });
  let res, body;
  for (let i = 0; i < 10; i++) {
    res = await fetch(`${base}/order/${order}`, { headers: { "X-PAYMENT": encodePayment(paid.hash) } }); body = await res.json();
    if (res.status === 200) break; await new Promise((r) => setTimeout(r, 3000));
  }
  if (res.status !== 200) throw new Error(`merchant did not deliver: ${body.error}`);
  payment = { tx: paid.hash, delivered: body.delivered };
  log(`PharmaBot verified the payment on chain and delivered: ${body.delivered}`);
} else log("No payment was made");

const record = { ...check.record, decision, payment };
const fingerprint = await recordHash(record);
const anchored = await registerData(guard, fingerprint);
log(`Night Guard wrote the record's fingerprint on chain: ${fingerprint.slice(0, 12)}…`, { explorer: anchored.explorer, tx: anchored.hash });

server.close();
const out = { at: new Date().toISOString(), network: "testnet", record, fingerprint, anchorTx: anchored.hash, steps };
const file = new URL("../docs/flows.json", import.meta.url);
let all = []; try { all = JSON.parse(readFileSync(file, "utf8")); } catch {}
all.push(out); writeFileSync(file, JSON.stringify(all, null, 1) + "\n");
console.log("saved in docs/flows.json");
setTimeout(() => process.exit(0), 500);

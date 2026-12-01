// A real x402 payment on Concordium testnet between our own disposable accounts:
// the merchant agent answers 402, Lucy's account pays with the order reference in the memo,
// the merchant reads the chain and delivers exactly once.
// This script tests the payment mechanics only; the guardian's decision is exercised in flow-onchain.js.
// Run: node scripts/live-pay.js --go      (spends test CCD)
import { loadAgent, transferWithMemo } from "../agents/chain.js";
import { createMerchant } from "../agents/merchant.js";
import { encodePayment, pickRequirement } from "../core/x402.js";

if (!process.argv.includes("--go")) { console.error("this sends a testnet payment; add --go"); process.exit(2); }
const lucy = loadAgent("lucy"), merchantAccount = loadAgent("merchant");
const server = createMerchant({ name: "PharmaBot", item: "refill #1042", payTo: merchantAccount.address, badge: null, priceMicroCcd: 2_000_000 });
const base = await new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${server.address().port}`)));

let pass = 0, total = 0;
const expect = (name, ok, extra = "") => { total++; pass += ok ? 1 : 0; console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`); };

const first = await fetch(`${base}/order/1042`);
const offer = pickRequirement(await first.json());
expect("402 with price, account and one-time reference", first.status === 402 && offer.payTo === merchantAccount.address, `(${Number(offer.maxAmountRequired) / 1e6} CCD, ref ${offer.extra.memo})`);

const t0 = performance.now();
const paid = await transferWithMemo(lucy, offer.payTo, BigInt(offer.maxAmountRequired), offer.extra.memo);
console.log(`paid on testnet in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${paid.explorer}`);

let res, body;
for (let i = 0; i < 10; i++) { // the public status endpoint can lag a few seconds behind the node
  res = await fetch(`${base}/order/1042`, { headers: { "X-PAYMENT": encodePayment(paid.hash) } });
  body = await res.json();
  if (res.status === 200) break;
  await new Promise((r) => setTimeout(r, 3000));
}
expect("merchant verified the payment on chain and delivered", res.status === 200 && body.receipt?.txHash === paid.hash && body.receipt.payer === lucy.address, body.error ?? "");
const again = await fetch(`${base}/order/1042`, { headers: { "X-PAYMENT": encodePayment(paid.hash) } });
expect("the same payment cannot be used twice", again.status === 402);
server.close();
console.log(`${pass}/${total} as expected`);
process.exit(pass === total ? 0 : 1);

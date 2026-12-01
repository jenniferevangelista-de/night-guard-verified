// Live end-to-end check of the x402 flow, with no key: the merchant agent runs locally, and the payment
// shown to it is a REAL final transfer with a memo that already exists on Concordium testnet.
// It proves: 402 offer → payment proof in X-PAYMENT → the merchant reads the chain → 200 once, and never twice.
// Run: npm run live:x402
import { createMerchant } from "../agents/merchant.js";
import { encodePayment, fetchStatus, memoText, pickRequirement } from "../core/x402.js";

const TX = "55f657bf8be9993a713480532fd914340e849c4474d7334edc453d135735e539"; // sponsored transfer of 4.3 CCD with a memo
const real = await fetchStatus(TX);
const reference = memoText(real.memo);

const start = (cfg) => new Promise((ok) => { const s = createMerchant(cfg); s.listen(0, "127.0.0.1", () => ok(s)); });
const base = { name: "PharmaBot", item: "refill #1042", badge: null, priceMicroCcd: Number(real.amount) };
const good = await start({ ...base, payTo: real.to, newReference: () => reference });
const other = await start({ ...base, payTo: real.to }); // issues its own fresh reference
const url = (s, id) => `http://127.0.0.1:${s.address().port}/order/${id}`;

let pass = 0, total = 0;
const expect = (name, ok, extra = "") => { total++; pass += ok ? 1 : 0; console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`); };

const first = await fetch(url(good, "1042"));
const offer = pickRequirement(await first.json());
expect("no payment → 402 with a Concordium testnet offer", first.status === 402 && offer?.payTo === real.to && offer.extra.memo === reference);

const t0 = performance.now();
const paid = await fetch(url(good, "1042"), { headers: { "X-PAYMENT": encodePayment(TX) } });
const body = await paid.json();
expect("real on-chain payment → 200 and delivery", paid.status === 200 && body.receipt?.txHash === TX, `in ${Math.round(performance.now() - t0)} ms, fee sponsored by ${body.receipt?.sponsoredBy?.slice(0, 6)}…`);
expect("receipt header present", Boolean(paid.headers.get("x-payment-response")));

const again = await fetch(url(good, "1042"), { headers: { "X-PAYMENT": encodePayment(TX) } });
expect("same payment shown twice → refused", again.status === 402 && (await again.json()).error === "this payment was already used");

const replay = await fetch(url(other, "7"), { headers: { "X-PAYMENT": encodePayment(TX) } });
expect("payment of another order → refused", replay.status === 402 && /reference/.test((await replay.json()).error));

const fake = await fetch(url(other, "8"), { headers: { "X-PAYMENT": encodePayment("0".repeat(64)) } });
expect("transaction that does not exist → refused", fake.status === 402);

good.close(); other.close();
console.log(`${pass}/${total} as expected`);
process.exit(pass === total ? 0 : 1);

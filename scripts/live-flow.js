// Live check of the whole decision flow, with no key: a merchant agent asks for money over x402,
// the guardian (called over its MCP endpoint) checks the badge AND that the money goes to that
// agent's registered wallet, on Concordium testnet, and answers.
// The badge used is a public testnet agent (#1181) and its real registered wallet.
// Run: npm run live:flow
import { createGuardian } from "../agents/guardian.js";
import { createMerchant } from "../agents/merchant.js";
import { pickRequirement } from "../core/x402.js";

const BADGE = "JyP9WrFnp62SuD2Gdquuv";
const ITS_WALLET = "4Mk8CZ3QSgRmvRVfnurx8a1WcLgwyS9dfkJU63eAPJf5JQMDsu";
const ANOTHER_WALLET = "3mC9tNFNDhTLJNjHHEdrjkqvcCDLDbff1ceA1b9xah9cfxeCKA";

const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${s.address().port}`)));
const guardian = createGuardian();
const g = await listen(guardian);
const mcp = async (method, params) => (await (await fetch(`${g}/mcp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;

let pass = 0, total = 0;
const expect = (name, ok, extra = "") => { total++; pass += ok ? 1 : 0; console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`); };

const tools = await mcp("tools/list");
expect("the guardian offers check_agent over MCP", tools.tools?.[0]?.name === "check_agent");

async function ask(name, merchantCfg, amountCcd) {
  const merchant = createMerchant({ name, item: "refill #1042", priceMicroCcd: amountCcd * 1_000_000, ...merchantCfg });
  const m = await listen(merchant);
  const res = await fetch(`${m}/order/1042`);
  const offer = pickRequirement(await res.json());
  const out = await mcp("tools/call", { name: "check_agent", arguments: { from: name, amount: amountCcd, currency: "CCD", badge: offer.extra.badge, payTo: offer.payTo } });
  merchant.close();
  return { status: res.status, ...JSON.parse(out.content[0].text) };
}

const honest = await ask("PharmaBot", { payTo: ITS_WALLET, badge: BADGE }, 2);
expect("real badge, money to that agent's own wallet → not stopped", honest.status === 402 && honest.verdict !== "STOP" && honest.reasons.some((r) => r.id === "key_linked" && r.ok),
  `${honest.verdict} in ${honest.checked_in_ms} ms (${honest.reasons.filter((r) => !r.ok).map((r) => r.id).join(",") || "all clear"})`);

const thief = await ask("PharmaBot", { payTo: ANOTHER_WALLET, badge: BADGE }, 2);
expect("same real badge, money to another wallet → STOP", thief.verdict === "STOP" && thief.reasons.at(-1).id === "wrong_wallet", `in ${thief.checked_in_ms} ms`);

const nobody = await ask("SupportBot", { payTo: ANOTHER_WALLET, badge: null }, 2);
expect("no badge at all → STOP", nobody.verdict === "STOP");

const big = await ask("TravelBot", { payTo: ITS_WALLET, badge: BADGE }, 320);
expect("verified agent, amount above the limit → the family decides", big.verdict === "ASK" && big.reasons.some((r) => r.id === "large_amount"));

expect("every answer carries a record fingerprint", [honest, thief, nobody, big].every((x) => /^[0-9a-f]{64}$/.test(x.record_sha256)));

guardian.close();
console.log(`${pass}/${total} as expected`);
process.exit(pass === total ? 0 : 1);

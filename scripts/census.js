// Census of the Concordium testnet Agent Registry: runs the full badge check on every registered agent
// and counts how many would pass the guardian's rule. Four requests at a time, with a pause, to be polite.
// Run: npm run census            (writes docs/census.json)
import { writeFileSync } from "node:fs";
import { checkBadge, mcpCall, REGISTRY } from "../core/registry.js";
import { judge } from "../core/trust.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIMIT = Number(process.argv[2] ?? 0); // 0 = all
const PAUSE = 250;

const agents = [];
for (let offset = 0; ; offset += 200) {
  const page = await mcpCall("list_agents", { network: REGISTRY.network, limit: 200, offset });
  agents.push(...page.agents);
  if (agents.length >= page.total || page.agents.length === 0) break;
}
const todo = LIMIT ? agents.slice(-LIMIT) : agents;
console.log(`${agents.length} agents registered on ${REGISTRY.network}; checking ${todo.length}`);

const rows = [];
const count = {};
const bump = (k) => (count[k] = (count[k] ?? 0) + 1);
const WORKERS = 4;
let next = 0;
async function one(a) {
  let check = null, error = null;
  for (let attempt = 0; attempt < 3 && !check; attempt++) {
    try {
      const badge = (await mcpCall("token_address", { contract_index: REGISTRY.cis8004.index, contract_subindex: 0, token_id: a.token_id })).token_address;
      check = await checkBadge(badge);
    } catch (e) { error = String(e.message ?? e); await sleep(2000 * (attempt + 1)); }
  }
  if (!check) { bump("error"); rows.push({ token_id: a.token_id, error }); return; }
  // Judged as if the address to be paid were linked: this isolates what the registry itself says.
  const r = judge({ from: "agent", amount: 1, currency: "USDC" }, { asked: "", kind: "solana", linked: true, badge: check.token_address, check }, { registeredAt: "2000-01-01" });
  const last = r.reasons.findLast((x) => !x.ok)?.id ?? "badge_valid";
  bump(r.verdict); bump(`why:${last}`);
  rows.push({ token_id: a.token_id, status: a.status, verdict: r.verdict, why: last, ms: check.ms, registered_at: a.registered_at });
}
await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (next < todo.length) {
    const a = todo[next++];
    await one(a);
    if (rows.length % 100 === 0) console.log(`${rows.length}/${todo.length}`, JSON.stringify(count));
    await sleep(PAUSE);
  }
}));
rows.sort((x, y) => Number(x.token_id) - Number(y.token_id));
const times = rows.map((r) => r.ms).filter(Boolean).sort((x, y) => x - y);
const summary = {
  measured_at: new Date().toISOString(), network: REGISTRY.network, registry_contract: REGISTRY.cis8004.index,
  registered: agents.length, checked: rows.length, count,
  median_ms: times[Math.floor(times.length / 2)] ?? null, p95_ms: times[Math.floor(times.length * 0.95)] ?? null,
};
writeFileSync(new URL("../docs/census.json", import.meta.url), JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary, null, 1));

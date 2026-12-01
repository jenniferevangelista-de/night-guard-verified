// Live check against the Concordium testnet Agent Registry: four requests with a known answer.
// Run: npm run live
import { agentByExternalKey, lookUp, mcpCall, REGISTRY } from "../core/registry.js";
import { judge } from "../core/trust.js";

const cases = [
  { name: "valid badge, shown without a linked address", who: "JyP9WrFnp62SuD2Gdquuv", expect: "ASK" },
  { name: "revoked agent", who: "JyP9U6SVHZgayqA5XfHfA", expect: "STOP" },
  { name: "badge the registry does not know", who: "JyP9V5dupAgxNyUmSS4CG", expect: "STOP" },
  { name: "Solana address nobody has linked", who: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", expect: "STOP" },
];

const status = await mcpCall("network_status", { network: REGISTRY.network });
console.log(`testnet block ${status.latest_block_height}`);
let pass = 0;
for (const c of cases) {
  const found = await lookUp(c.who);
  const r = judge({ from: "ShopBot", amount: 20, currency: "USDC" }, found, { registeredAt: found.registeredAt });
  const ok = r.verdict === c.expect;
  pass += ok ? 1 : 0;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}: ${r.verdict} in ${found.ms} ms — ${r.headline}`);
}
// The external-key lookup itself, on a key that a public testnet agent really linked (agent #1181).
const linked = await agentByExternalKey("tgtrust:v1", "ed25519", "dbc55639df6bfeef7366bd3c0436d0b75842ff63c3701625d818cbb7022aee26");
const okKey = String(linked?.token_id) === "1181";
pass += okKey ? 1 : 0; cases.push({});
console.log(`${okKey ? "PASS" : "FAIL"}  linked key resolves to its agent: #${linked?.token_id}`);
console.log(`${pass}/${cases.length} as expected`);
process.exit(pass === cases.length ? 0 : 1);

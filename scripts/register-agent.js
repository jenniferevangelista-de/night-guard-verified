// Registers an agent account in the Concordium testnet Agent Registry (CIS-8004), signed by the agent's own
// disposable account. Without a card it only mints the registration; the Agent Card is pinned later.
// Run: node scripts/register-agent.js <name> --go
import { writeFileSync, readFileSync } from "node:fs";
import { loadAgent, updateContract } from "../agents/chain.js";
import { mcpCall, REGISTRY } from "../core/registry.js";

const name = process.argv[2];
if (!name || !process.argv.includes("--go")) { console.error("usage: node scripts/register-agent.js <name> --go   (writes on Concordium testnet)"); process.exit(2); }
const agent = loadAgent(name);
const before = await mcpCall("agents_by_owner", { network: REGISTRY.network, owner_account: agent.address }).catch(() => null);
const built = await mcpCall("build_register", { network: REGISTRY.network, sender: agent.address });
const tx = await updateContract(agent, built);
console.log("registered:", tx.explorer);
await new Promise((r) => setTimeout(r, 8000));
const mine = await mcpCall("check_badge", { network: REGISTRY.network, id: agent.address }).catch((e) => ({ error: String(e.message) }));
console.log(JSON.stringify({ before, mine }, null, 1).slice(0, 1500));
const file = new URL("../agent/registered.json", import.meta.url);
let all = {}; try { all = JSON.parse(readFileSync(file, "utf8")); } catch {}
all[name] = { account: agent.address, registerTx: tx.hash, network: REGISTRY.network, at: new Date().toISOString() };
writeFileSync(file, JSON.stringify(all, null, 1) + "\n");
process.exit(0);

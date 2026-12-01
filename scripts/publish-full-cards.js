// Replaces the neutral Agent Cards with the full ones, in the SAME gists (same agent_uri),
// and pins the new hash on Concordium testnet, signed by each agent's own account.
// Run only once the project is public (submission): node scripts/publish-full-cards.js --go
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { loadAgent, updateContract } from "../agents/chain.js";
import { lookUp, mcpCall, REGISTRY } from "../core/registry.js";

if (!process.argv.includes("--go")) { console.error("this edits public gists and writes on testnet; add --go"); process.exit(2); }
const regFile = new URL("../agent/registered.json", import.meta.url);
const registered = JSON.parse(readFileSync(regFile, "utf8"));
const REPO = "https://github.com/jenniferevangelista-de/concordium-trusted-agents";

const CARDS = [
  { key: "night-guard", file: "agent-card.json", name: "Night Guard Verified",
    description: "A family wallet guardian. Before an older person pays an AI agent, it asks the Concordium Agent Registry who answers for that agent and whether the account to be paid is theirs, and answers STOP, ASK the family, or OK. Every verdict leaves a record whose SHA-256 is written on chain.",
    skills: [{ id: "check-payee", name: "Check who answers for an agent before paying", description: "Badge check, linked-account check, card fingerprint check and a plain-words verdict.", tags: ["agent-registry", "wallet-safety", "x402"] }] },
  { key: "merchant", file: "merchant-card.json", name: "PharmaBot (test merchant)",
    description: "A test merchant agent for the Night Guard Verified demo. It sells over x402 on Concordium testnet: it answers 402 with price and reference, reads the payment on chain and delivers once.",
    skills: [{ id: "sell-x402", name: "Sell over x402", description: "402 with price and order reference, on-chain verification, single delivery.", tags: ["x402", "testnet"] }] },
];
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
const sha = (text) => createHash("sha256").update(text).digest("hex");
const winPath = (u) => u.pathname.replace(/^\/([A-Za-z]:)/, "$1");

for (const c of CARDS) {
  const agent = loadAgent(c.key), info = registered[c.key];
  const card = await mcpCall("build_agent_card", {
    network: REGISTRY.network, name: c.name, description: c.description, version: "1.0.0", agent_uri: info.agent_uri,
    owner_account: agent.address, token_id: info.token_id, skills: c.skills,
  });
  const path = new URL(`../agent/cards/${c.file}`, import.meta.url);
  writeFileSync(path, card.agent_card_json);
  const hash = sha(card.agent_card_json);
  if (hash !== card.metadata_hash_hex) throw new Error("builder hash differs from the bytes");
  gh("gist", "edit", info.gist.split("/").pop(), "--filename", c.file, winPath(path));
  const built = await mcpCall("build_set_agent_uri", { network: REGISTRY.network, token_id: info.token_id, agent_uri: info.agent_uri, metadata_hash_hex: hash, sender: agent.address });
  const tx = await updateContract(agent, built);
  Object.assign(info, { card_sha256: hash, setUriTx: tx.hash, full_card: true });
  writeFileSync(regFile, JSON.stringify(registered, null, 1) + "\n");
  console.log(`${c.name}: pinned ${hash.slice(0, 12)}… ${tx.explorer}`);
}
// The registry fetches the card itself; the raw gist URL can be cached for a few minutes.
for (const c of CARDS) {
  const r = await lookUp(registered[c.key].badge);
  console.log(`${c.name}: card on chain matches the published bytes: ${r.cardMatches ?? r.card_ok ?? JSON.stringify(r).slice(0, 120)}`);
}
process.exit(0);

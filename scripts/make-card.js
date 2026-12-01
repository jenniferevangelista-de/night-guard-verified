// Builds the guardian's Agent Card with the registry's own builder, and prints the SHA-256 to pin on chain.
// Run: node scripts/make-card.js <owner_account> <agent_uri> [token_id] [solana_address] [--write]
// Without --write it only prints, so it can be tried before the agent is registered.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { base58ToHex, mcpCall, REGISTRY, SOLANA_NAMESPACES } from "../core/registry.js";

const args = process.argv.slice(2).filter((a) => a !== "--write");
const write = process.argv.includes("--write");
const [owner_account, agent_uri, token_id, solana] = args;
if (!owner_account || !agent_uri) { console.error("usage: node scripts/make-card.js <owner_account> <agent_uri> [token_id] [solana_address] [--write]"); process.exit(2); }

const input = {
  network: REGISTRY.network,
  name: "Night Guard",
  description: "A wallet guardian for older people and their families. Before a payment to another agent, it asks the Concordium Agent Registry who answers for that agent and gives one verdict in plain words: STOP, ask the family, or OK. It never moves money by itself.",
  version: "0.1.0",
  agent_uri, owner_account,
  skills: [
    { id: "check-agent", name: "Check who answers for an agent", description: "Given a Concordium badge or the Solana address to be paid, returns STOP, ASK or OK with the reasons, read live from the Agent Registry.", tags: ["trust", "safety", "payments"] },
    { id: "explain-verdict", name: "Explain the verdict in plain words", description: "One or two short sentences an older person can read aloud.", tags: ["accessibility"] },
  ],
};
if (token_id) input.token_id = Number(token_id);
if (solana) input.external_reference = { contract_address: REGISTRY.cis8, kind: "Cis8", key: { namespace: SOLANA_NAMESPACES[0], key_type: "ed25519", public_key_hex: base58ToHex(solana) } };

const built = await mcpCall("build_agent_card", input);
const text = built.agent_card_json; // the exact bytes to host: the hash below is of these bytes
const sha = createHash("sha256").update(text).digest("hex");
if (sha !== built.metadata_hash_hex) { console.error("hash mismatch between the builder and these bytes"); process.exit(1); }
console.log(text);
console.log("badge:", built.token_address ?? "(register first)");
console.log("sha256 to pin on chain:", sha);
for (const n of built.notes ?? []) console.log("note:", n);
if (write) { writeFileSync(new URL("../agent/agent-card.json", import.meta.url), text); console.log("written to agent/agent-card.json"); }

// Publishes the NEUTRAL Agent Cards of our two testnet agents as unlisted GitHub gists and pins their hashes
// on Concordium testnet, signed by each agent's own account.
// Only this text is ever published here: name + one neutral sentence. Nothing about the idea.
// The full card replaces these on the eve of the submission.
// Run: node scripts/publish-cards.js --go
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadAgent, updateContract } from "../agents/chain.js";
import { mcpCall, REGISTRY } from "../core/registry.js";

if (!process.argv.includes("--go")) { console.error("this publishes unlisted gists and writes on testnet; add --go"); process.exit(2); }
const regFile = new URL("../agent/registered.json", import.meta.url);
const registered = JSON.parse(readFileSync(regFile, "utf8"));
const dir = new URL("../agent/cards/", import.meta.url);
mkdirSync(dir, { recursive: true });

const CARDS = [
  { key: "night-guard", file: "agent-card.json", name: "Wallet Safety Agent", description: "Testnet demo agent." },
  { key: "merchant", file: "merchant-card.json", name: "Demo merchant", description: "Testnet demo merchant." },
];
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
const user = gh("api", "user", "-q", ".login");
const sha = (text) => createHash("sha256").update(text).digest("hex");

for (const c of CARDS) {
  const agent = loadAgent(c.key), info = registered[c.key];
  const build = (agent_uri) => mcpCall("build_agent_card", {
    network: REGISTRY.network, name: c.name, description: c.description, version: "0.1.0", agent_uri,
    owner_account: agent.address, token_id: info.token_id,
    skills: [{ id: "demo", name: "Demo", description: c.description, tags: ["testnet"] }],
  });
  const path = new URL(c.file, dir);
  // 1. The card has to contain its own address, which is only known once the gist exists: create it, then rewrite it.
  writeFileSync(path, (await build("https://example.invalid/placeholder")).agent_card_json);
  const gistUrl = gh("gist", "create", path.pathname.replace(/^\/([A-Za-z]:)/, "$1"), "--desc", `${c.name} (Concordium testnet)`);
  const id = gistUrl.split("/").pop();
  const rawUrl = `https://gist.githubusercontent.com/${user}/${id}/raw/${c.file}`;
  const card = await build(rawUrl);
  writeFileSync(path, card.agent_card_json);
  gh("gist", "edit", id, "--filename", c.file, path.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  // 2. Pin the address and the hash of exactly these bytes on chain, signed by the agent itself.
  const hash = sha(card.agent_card_json);
  if (hash !== card.metadata_hash_hex) throw new Error("builder hash differs from the bytes");
  const built = await mcpCall("build_set_agent_uri", { network: REGISTRY.network, token_id: info.token_id, agent_uri: rawUrl, metadata_hash_hex: hash, sender: agent.address });
  const tx = await updateContract(agent, built);
  Object.assign(info, { gist: gistUrl, agent_uri: rawUrl, card_sha256: hash, setUriTx: tx.hash });
  writeFileSync(regFile, JSON.stringify(registered, null, 1) + "\n");
  console.log(`${c.name}: ${rawUrl}\n  pinned ${hash.slice(0, 12)}… ${tx.explorer}`);
}
process.exit(0);

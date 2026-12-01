// Links a Solana-style ed25519 key to Night Guard's agent record through the CIS-8 External Key Registry.
// The key is generated here, kept only in .secrets/ (git-ignored) and never printed. Testnet only; it holds no funds.
// Steps: 1) the key signs the canonical bytes   2) the guardian's account registers the key in CIS-8
//        3) the guardian's account points its agent record (external_reference) at that key.
// Run: node scripts/link-solana.js --go
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadAgent, updateContract } from "../agents/chain.js";
import { agentBySolanaKey, mcpCall, REGISTRY, SOLANA_NAMESPACES } from "../core/registry.js";

if (!process.argv.includes("--go")) { console.error("this writes on testnet; add --go"); process.exit(2); }
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const toB58 = (buf) => { let n = BigInt("0x" + buf.toString("hex")), s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of buf) { if (b) break; s = "1" + s; } return s; };

const keyFile = new URL("../.secrets/night-guard-solana.json", import.meta.url);
if (!existsSync(keyFile)) {
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(keyFile, JSON.stringify({ network: "testnet-only, no funds", pkcs8: privateKey.export({ format: "der", type: "pkcs8" }).toString("hex") }), { mode: 0o600 });
}
const priv = createPrivateKey({ key: Buffer.from(JSON.parse(readFileSync(keyFile, "utf8")).pkcs8, "hex"), format: "der", type: "pkcs8" });
const pub = createPublicKey(priv).export({ format: "der", type: "spki" }).subarray(-32);
const pubHex = pub.toString("hex"), address = toB58(pub);

const regFile = new URL("../agent/registered.json", import.meta.url);
const registered = JSON.parse(readFileSync(regFile, "utf8"));
const guard = loadAgent("night-guard"), tokenId = registered["night-guard"].token_id;
const namespace = SOLANA_NAMESPACES[0];
const net = REGISTRY.network;

const canon = await mcpCall("build_cis8_canonical_bytes", {
  network: net, concordium_account: guard.address, external_namespace: namespace, external_key_namespace: namespace,
  external_key_type: "ed25519", external_public_key_hex: pubHex, proof_scheme: "solana-ed25519",
});
const hexBytes = canon.canonical_bytes_hex ?? canon.bytes_hex ?? canon.canonical_hex ?? canon.message_hex;
if (!hexBytes) throw new Error(`unexpected canonical-bytes answer: ${Object.keys(canon)}`);
const signature = sign(null, Buffer.from(hexBytes, "hex"), priv).toString("hex");

const reg = await mcpCall("build_cis8_register", {
  network: net, sender: guard.address, external_key: { namespace, key_type: "ed25519", public_key_hex: pubHex },
  proof: { scheme: "solana-ed25519", signature_hex: signature }, metadata: [{ key: "purpose", value: "testnet demo key, holds no funds" }],
});
const tx1 = await updateContract(guard, reg);
console.log(`CIS-8 registered ${tx1.explorer}`);

const ref = await mcpCall("build_set_external_reference", {
  network: net, token_id: tokenId, sender: guard.address,
  external_reference: { contract_address: REGISTRY.cis8, kind: "Cis8", key: { namespace, key_type: "ed25519", public_key_hex: pubHex } },
});
const tx2 = await updateContract(guard, ref);
console.log(`agent #${tokenId} points at the key ${tx2.explorer}`);

const found = await agentBySolanaKey(address);
console.log(`lookup by Solana address ${address}: ${found.agent ? `agent #${found.agent.token_id ?? "?"} (${found.namespace})` : "NOT FOUND"}`);
Object.assign(registered["night-guard"], { solana_address: address, solana_namespace: namespace, cis8Tx: tx1.hash, externalRefTx: tx2.hash });
writeFileSync(regFile, JSON.stringify(registered, null, 1) + "\n");
process.exit(found.agent ? 0 : 1);

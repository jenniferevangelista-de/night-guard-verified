// Reads from the Concordium Agent Registry. No keys, no wallet: every call here is a public read.
// Works the same in Node 20+ and in the browser (the service allows cross-origin requests).

// The contract addresses are the ones the hosted registry reports itself (MCP tool `contract_info`, read 8 Dec 2026).
// Solana keys: CAIP-2 names under which a key may have been linked. The first one is the one we register with.
export const NETWORKS = {
  testnet: {
    network: "testnet",
    cis8004: { index: 12802, subindex: 0 }, // Agent Registry on testnet
    cis8: { index: 12801, subindex: 0 }, // External Key Registry on testnet
    explorer: "https://testnet.ccdscan.io",
    solanaNamespaces: ["solana:devnet", "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", "solana:mainnet"],
  },
  mainnet: {
    network: "mainnet",
    cis8004: { index: 10082, subindex: 0 }, // Agent Registry on mainnet
    cis8: { index: 10081, subindex: 0 }, // External Key Registry on mainnet
    explorer: "https://ccdscan.io",
    solanaNamespaces: ["solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", "solana:mainnet"],
  },
};

/** The registry settings for one network. Throws on a name it does not know, so a typo never falls back silently. */
export function registryFor(name = "testnet") {
  const net = NETWORKS[String(name).trim().toLowerCase()];
  if (!net) throw new Error(`unknown network "${name}": use testnet or mainnet`);
  return {
    rest: "https://agent-registry-mcp.concordium.com",
    mcp: "https://agent-registry-mcp.concordium.com/mcp",
    indexer: "https://agent-registry-indexer.concordium.com",
    ...net,
  };
}

// NG_NETWORK=mainnet|testnet picks the registry in Node (default testnet). The browser page always reads testnet.
export const REGISTRY = registryFor(globalThis.process?.env?.NG_NETWORK || "testnet");

export const SOLANA_NAMESPACES = REGISTRY.solanaNamespaces;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Base58 (Solana address) to hex. Throws on a character that is not Base58. */
export function base58ToHex(text) {
  let n = 0n;
  for (const ch of text) {
    const v = B58.indexOf(ch);
    if (v < 0) throw new Error(`not Base58: ${ch}`);
    n = n * 58n + BigInt(v);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  if (n === 0n) hex = "";
  let zeros = 0;
  for (const ch of text) { if (ch === "1") zeros++; else break; }
  return "00".repeat(zeros) + hex;
}

/** True when the text has the shape of a Solana address (32 bytes in Base58). */
export function isSolanaAddress(text) {
  try { return base58ToHex(text).length === 64; } catch { return false; }
}

async function timed(run) {
  const t0 = performance.now();
  const value = await run();
  return { value, ms: Math.round(performance.now() - t0) };
}

/** Calls one tool of the hosted Agent Registry MCP server (JSON-RPC 2.0) and returns its JSON result. */
export async function mcpCall(tool, args, fetchImpl = fetch) {
  const res = await fetchImpl(REGISTRY.mcp, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  if (!res.ok) throw new Error(`registry answered ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message ?? "registry error");
  const text = body.result?.content?.[0]?.text ?? "null";
  if (body.result?.isError) throw new Error(text);
  return JSON.parse(text);
}

/**
 * The full badge check for one agent: on-chain record, status, Agent Card fetched and hashed,
 * hash compared with the one pinned on chain, badge block well formed.
 * `badge` is the agent's token address (the "Verified by Concordium" badge string).
 * Returns null when the text is not a badge at all.
 */
export async function checkBadge(badge, fetchImpl = fetch) {
  const { value: res, ms } = await timed(() =>
    fetchImpl(`${REGISTRY.rest}/v1/check-badge/${encodeURIComponent(badge)}?network=${REGISTRY.network}`));
  if (res.status === 400) return null;
  if (!res.ok) throw new Error(`registry answered ${res.status}`);
  return { ...(await res.json()), ms };
}

/** Looks one external key up in the External Key Registry (CIS-8) through the Agent Registry. Agent record or null. */
export function agentByExternalKey(namespace, key_type, public_key_hex, fetchImpl = fetch) {
  return mcpCall("agent_by_external_reference", {
    network: REGISTRY.network,
    external_reference: { contract_address: REGISTRY.cis8, kind: "Cis8", key: { namespace, key_type, public_key_hex } },
  }, fetchImpl);
}

/**
 * "Who answers for this Solana address?" Returns the agent that linked this key with its own signature,
 * or null when no agent has.
 */
export async function agentBySolanaKey(address, fetchImpl = fetch) {
  const hex = base58ToHex(address);
  const t0 = performance.now();
  for (const namespace of SOLANA_NAMESPACES) {
    const agent = await agentByExternalKey(namespace, "ed25519", hex, fetchImpl);
    if (agent) return { agent, namespace, ms: Math.round(performance.now() - t0) };
  }
  return { agent: null, namespace: null, ms: Math.round(performance.now() - t0) };
}

/** The badge string (token address) of an agent, from its token id. */
export async function badgeOfToken(tokenId, fetchImpl = fetch) {
  const r = await mcpCall("token_address", { contract_index: REGISTRY.cis8004.index, contract_subindex: 0, token_id: tokenId }, fetchImpl);
  return r.token_address;
}

/**
 * Everything the guardian needs to know about who is asking for money.
 * `who` is what came with the request: a badge string, or the Solana address that would be paid.
 * Result: { asked, kind, linked, badge, registeredAt, check, ms } where `check` is the badge check or null.
 */
export async function lookUp(who, fetchImpl = fetch) {
  const asked = who.trim();
  const t0 = performance.now();
  const done = (more) => ({ asked, ...more, ms: Math.round(performance.now() - t0) });
  if (isSolanaAddress(asked)) {
    const { agent, namespace } = await agentBySolanaKey(asked, fetchImpl);
    if (!agent) return done({ kind: "solana", linked: false, badge: null, check: null });
    const badge = agent.token_address ?? (await badgeOfToken(agent.token_id, fetchImpl));
    return done({ kind: "solana", linked: true, namespace, badge, registeredAt: agent.registered_at ?? null, check: await checkBadge(badge, fetchImpl) });
  }
  const check = await checkBadge(asked, fetchImpl);
  let registeredAt = null;
  if (check?.checks?.on_chain_agent_found) {
    const agent = await mcpCall("agent_by_token_address", { network: REGISTRY.network, token_address: asked }, fetchImpl).catch(() => null);
    registeredAt = agent?.registered_at ?? null;
  }
  return done({ kind: "badge", linked: null, badge: check ? asked : null, registeredAt, check });
}

/**
 * For a payment request that names a Concordium account to be paid and shows a badge (an x402 request):
 * checks the badge and whether `payTo` is the wallet that agent registered on chain.
 */
export async function lookUpPayee(badge, payTo, fetchImpl = fetch) {
  const t0 = performance.now();
  const asked = String(badge ?? "").trim();
  const done = (more) => ({ asked, payTo, kind: "ccd", ...more, ms: Math.round(performance.now() - t0) });
  const check = asked ? await checkBadge(asked, fetchImpl) : null;
  if (!check?.checks?.on_chain_agent_found) return done({ linked: null, badge: check ? asked : null, registeredAt: null, check });
  const agent = await mcpCall("agent_by_token_address", { network: REGISTRY.network, token_address: asked }, fetchImpl);
  const wallets = [agent?.agent_wallet, agent?.owner_account].filter(Boolean);
  return done({ linked: wallets.includes(payTo), badge: asked, registeredAt: agent?.registered_at ?? null, agentWallet: agent?.agent_wallet ?? null, check });
}

// Night Guard as a service other agents and apps can call. It holds no key and moves no money:
// it only answers "who answers for this agent, and should this payment go ahead?".
//   POST /check            { from, amount, currency, badge?, payTo?, address? }  → verdict + reasons + record hash
//   POST /mcp              JSON-RPC 2.0: tools/list, tools/call (tool: check_agent)  — the same check over MCP
//   GET  /.well-known/agent-card.json   the Agent Card published on chain (agent/cards/agent-card.json)
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { lookUp, lookUpPayee } from "../core/registry.js";
import { buildRecord, recordHash } from "../core/record.js";
import { judge } from "../core/trust.js";

export const TOOL = {
  name: "check_agent",
  description: "Before paying an agent: checks on the Concordium Agent Registry who answers for it and returns STOP, ASK (a family member must decide) or OK, with the reasons. Give `badge` and `payTo` for a Concordium payment (x402), or `address` for a Solana address to be paid.",
  inputSchema: {
    type: "object",
    properties: {
      from: { type: "string", description: "Name the agent uses" },
      amount: { type: "number" }, currency: { type: "string" },
      badge: { type: "string", description: "Verified by Concordium badge (token address) the agent shows" },
      payTo: { type: "string", description: "Concordium account that would be paid" },
      address: { type: "string", description: "Solana address that would be paid" },
    },
    required: ["amount"],
  },
};

/** The whole check for one request. Never throws for a bad agent; throws only when the registry cannot be reached. */
export async function checkAgent(input, fetchImpl = fetch) {
  const request = { from: String(input.from ?? "This agent").slice(0, 80), amount: Number(input.amount), currency: String(input.currency ?? "CCD").slice(0, 12), payee: input.payTo ?? input.address ?? null };
  if (!Number.isFinite(request.amount) || request.amount < 0) throw Object.assign(new Error("amount must be a number"), { code: 400 });
  const found = input.address ? await lookUp(String(input.address), fetchImpl)
    : input.payTo ? await lookUpPayee(input.badge, String(input.payTo), fetchImpl)
    : await lookUp(String(input.badge ?? ""), fetchImpl);
  const result = judge(request, found, { registeredAt: found.registeredAt });
  const record = buildRecord(request, found, result, null, new Date().toISOString());
  return { verdict: result.verdict, headline: result.headline, say: result.say, reasons: result.reasons, owner: result.owner, badge: found.badge, checked_in_ms: found.ms, record, record_sha256: await recordHash(record) };
}

/**
 * One MCP JSON-RPC message in, one reply out (null for a notification, which gets no reply).
 * Shared by POST /mcp here and by the stdio entry point agents/guardian-mcp.js.
 */
export async function handleRpc(rpc, fetchImpl = fetch) {
  const id = rpc?.id ?? null;
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  if (rpc?.method === "initialize") return reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "night-guard", version: "0.1.0" } });
  if (rpc?.id === undefined && String(rpc?.method ?? "").startsWith("notifications/")) return null;
  if (rpc?.method === "ping") return reply({});
  if (rpc?.method === "tools/list") return reply({ tools: [TOOL] });
  if (rpc?.method === "tools/call" && rpc.params?.name === TOOL.name) {
    try { return reply({ content: [{ type: "text", text: JSON.stringify(await checkAgent(rpc.params.arguments ?? {}, fetchImpl)) }], isError: false }); }
    catch (e) { return reply({ content: [{ type: "text", text: String(e.message ?? e) }], isError: true }); }
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: "method not found" } };
}

const readBody = (req) => new Promise((ok, no) => {
  let data = ""; req.on("data", (c) => { data += c; if (data.length > 20_000) { no(Object.assign(new Error("too large"), { code: 413 })); req.destroy(); } });
  req.on("end", () => { try { ok(data ? JSON.parse(data) : {}); } catch { no(Object.assign(new Error("body is not JSON"), { code: 400 })); } });
});

export function createGuardian({ fetchImpl = fetch } = {}) {
  const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" }); res.end(JSON.stringify(body)); };
  return createServer(async (req, res) => {
    const path = new URL(req.url, "http://guardian").pathname;
    try {
      if (req.method === "OPTIONS") return send(res, 204, {});
      if (req.method === "GET" && path === "/.well-known/agent-card.json") {
        // The published card lives in agent/cards/; scripts/make-card.js can also write a local draft to agent/.
        const card = await readFile(new URL("../agent/cards/agent-card.json", import.meta.url), "utf8")
          .catch(() => readFile(new URL("../agent/agent-card.json", import.meta.url), "utf8")).catch(() => null);
        if (!card) return send(res, 404, { error: "the Agent Card is not published yet" });
        res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }); return res.end(card);
      }
      if (req.method === "POST" && path === "/check") return send(res, 200, await checkAgent(await readBody(req), fetchImpl));
      if (req.method === "POST" && path === "/mcp") {
        const out = await handleRpc(await readBody(req), fetchImpl);
        if (!out) { res.writeHead(202, { "Access-Control-Allow-Origin": "*" }); return res.end(); }
        return send(res, 200, out);
      }
      return send(res, 404, { error: "not found" });
    } catch (e) {
      // The registry could not be reached, or the request was malformed: say so, never guess a verdict.
      return send(res, e.code ?? 502, { error: String(e.message ?? e), verdict: e.code ? undefined : "STOP", say: e.code ? undefined : "I could not check this agent, so do not send for now." });
    }
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll("\\", "/").split("/").pop())) {
  const port = Number(process.env.PORT ?? 4181);
  createGuardian().listen(port, "127.0.0.1", () => console.log(`Night Guard on http://127.0.0.1:${port}  (POST /check, POST /mcp)`));
}

#!/usr/bin/env node
// Night Guard as a local MCP server over stdio, for agents that run tools as a subprocess
// (Claude Desktop, Claude Code, any MCP client). One tool: check_agent, the same check as POST /check.
// Newline-delimited JSON-RPC 2.0 on stdin/stdout; nothing else is ever written to stdout.
//   npx night-guard-mcp            (from a checkout: npm link, or node agents/guardian-mcp.js)
//   NG_NETWORK=mainnet night-guard-mcp   reads the mainnet registry instead of testnet
import { createInterface } from "node:readline";
import { handleRpc } from "./guardian.js";

const write = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let pending = Promise.resolve();

lines.on("line", (line) => {
  if (!line.trim()) return;
  let rpc;
  try { rpc = JSON.parse(line); } catch { return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  // Answer in order, one message at a time.
  pending = pending.then(() => handleRpc(rpc)).then((out) => { if (out) write(out); })
    .catch((e) => write({ jsonrpc: "2.0", id: rpc?.id ?? null, error: { code: -32603, message: String(e.message ?? e) } }));
});
lines.on("close", () => { pending.then(() => process.exit(0)); });

// The stdio MCP entry point, as an MCP client would start it: a subprocess speaking JSON-RPC on
// stdin/stdout. Only messages that need no registry are sent, so the test needs no network.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

test("stdio MCP: initialize, tools/list, a notification gets no answer, a bad amount is a tool error", async () => {
  const child = spawn(process.execPath, [new URL("../agents/guardian-mcp.js", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_agent", arguments: { badge: "JyP9XJXMAhzipCixSXGhm", amount: "lots" } } });
  child.stdin.end();
  const code = await new Promise((ok) => child.on("close", ok));
  assert.equal(code, 0);

  const replies = out.trim().split("\n").map((l) => JSON.parse(l)); // every stdout line is JSON-RPC
  assert.deepEqual(replies.map((r) => r.id), [1, 2, 3]);
  assert.equal(replies[0].result.serverInfo.name, "night-guard");
  assert.deepEqual(replies[1].result.tools.map((t) => t.name), ["check_agent"]);
  assert.equal(replies[2].result.isError, true);
  assert.match(replies[2].result.content[0].text, /amount must be a number/);
});

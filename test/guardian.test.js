// The guardian as a service: routes that need no network (the registry itself is covered by the
// known-answer tests in trust.test.js). Starts the real server on a free local port.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createGuardian } from "../agents/guardian.js";

let server, base;
before(async () => {
  // Any call to the registry would fail loudly here: these routes must not need it.
  server = createGuardian({ fetchImpl: () => Promise.reject(new Error("no network in this test")) });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const rpc = (body) => fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

test("the Agent Card is served at /.well-known/agent-card.json, byte for byte", async () => {
  const res = await fetch(`${base}/.well-known/agent-card.json`);
  assert.equal(res.status, 200);
  const published = readFileSync(new URL("../agent/cards/agent-card.json", import.meta.url), "utf8");
  assert.equal(await res.text(), published);
});

test("MCP: initialize and tools/list expose check_agent", async () => {
  const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(init.result.serverInfo.name, "night-guard");
  const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.deepEqual(list.result.tools.map((t) => t.name), ["check_agent"]);
  assert.deepEqual(list.result.tools[0].inputSchema.required, ["amount"]);
});

test("MCP: an unknown method is a JSON-RPC error, not a verdict", async () => {
  const r = await rpc({ jsonrpc: "2.0", id: 3, method: "nope" });
  assert.equal(r.error.code, -32601);
});

test("/check refuses a request without a valid amount (400), it never guesses", async () => {
  const res = await fetch(`${base}/check`, { method: "POST", body: JSON.stringify({ badge: "JyP9XJXMAhzipCixSXGhm", amount: "lots" }) });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).verdict, undefined);
});

test("/check fails closed when the registry cannot be reached: STOP, no payment", async () => {
  const res = await fetch(`${base}/check`, { method: "POST", body: JSON.stringify({ badge: "JyP9XJXMAhzipCixSXGhm", amount: 2 }) });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).verdict, "STOP");
});

test("a body that is not JSON is a 400", async () => {
  const res = await fetch(`${base}/check`, { method: "POST", body: "{not json" });
  assert.equal(res.status, 400);
});

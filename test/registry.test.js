// The network switch: NG_NETWORK picks the registry contracts. No network calls here; the mainnet
// addresses were read from the hosted registry's own `contract_info` on 8 Dec 2026.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { REGISTRY, registryFor } from "../core/registry.js";

const registryIn = (env) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
  `import { REGISTRY } from ${JSON.stringify(new URL("../core/registry.js", import.meta.url).href)}; console.log(JSON.stringify(REGISTRY));`],
  { env: { ...process.env, ...env }, encoding: "utf8" }));

test("without NG_NETWORK the guardian reads testnet (contracts 12802 and 12801)", () => {
  const r = registryIn({ NG_NETWORK: "" });
  assert.equal(r.network, "testnet");
  assert.deepEqual([r.cis8004.index, r.cis8.index], [12802, 12801]);
});

test("NG_NETWORK=mainnet points at the mainnet Agent Registry 10082 and External Key Registry 10081", () => {
  const r = registryIn({ NG_NETWORK: "mainnet" });
  assert.equal(r.network, "mainnet");
  assert.deepEqual([r.cis8004.index, r.cis8.index], [10082, 10081]);
  assert.equal(r.explorer, "https://ccdscan.io");
  assert.equal(r.rest, REGISTRY.rest);
});

test("an unknown network name is refused, never a silent fallback", () => {
  assert.throws(() => registryFor("mainet"), /unknown network/);
  assert.throws(() => registryIn({ NG_NETWORK: "prod" }));
});

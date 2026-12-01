// Opens a DISPOSABLE Concordium TESTNET account that belongs to an agent, in three steps.
// It never touches any person's wallet. The seed is generated here, saved only in .secrets/ (ignored by git)
// and never printed. Testnet only: the script refuses any other network.
//
//   node scripts/agent-account.js prepare <name>        local only: new seed + identity request. Sends nothing.
//   node scripts/agent-account.js identity <name> --go  asks the testnet identity provider for a test identity
//                                                       (opens its verifier page, which uses sample data)
//   node scripts/agent-account.js open <name> --go      deploys the account credential on testnet
//   node scripts/agent-account.js show <name>           prints the public address only
//
// Steps 2 and 3 create something outside this machine, so they need --go.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import {
  ConcordiumHdWallet, createCredentialPayload, createIdentityRequest, getAccountAddress,
  serializeCredentialDeploymentPayload, signCredentialTransaction, TransactionExpiry,
} from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";

const NET = "Testnet";
const WALLET_PROXY = "https://wallet-proxy.testnet.concordium.com";
const NODE = ["grpc.testnet.concordium.com", 20000];
const IDP_NAME = "Concordium testnet IP";
const IDENTITY_INDEX = 0, CRED_NUMBER = 0;
const DIR = new URL("../.secrets/", import.meta.url);

const [cmd, name] = process.argv.slice(2);
const go = process.argv.includes("--go");
if (!cmd || !/^[a-z0-9-]{1,30}$/.test(name ?? "")) { console.error("usage: node scripts/agent-account.js <prepare|identity|open|show> <name> [--go]"); process.exit(2); }
const file = new URL(`${name}.json`, DIR);
const load = () => JSON.parse(readFileSync(file, "utf8"));
const save = (state) => { mkdirSync(DIR, { recursive: true }); writeFileSync(file, JSON.stringify(state, null, 1), { mode: 0o600 }); };
const client = () => new ConcordiumGRPCNodeClient(NODE[0], NODE[1], credentials.createSsl());

async function chainInputs() {
  const providers = await (await fetch(`${WALLET_PROXY}/v1/ip_info`)).json();
  const idp = providers.find((p) => p.ipInfo.ipDescription.name === IDP_NAME);
  if (!idp) throw new Error(`identity provider "${IDP_NAME}" not found on testnet`);
  const globalContext = await client().getCryptographicParameters();
  return { ipInfo: idp.ipInfo, arsInfos: idp.arsInfos, metadata: idp.metadata, globalContext };
}

if (cmd === "prepare") {
  if (existsSync(file)) { console.error(`${name} already exists; refusing to overwrite its seed`); process.exit(1); }
  const seed = randomBytes(64).toString("hex"); // never printed
  const { ipInfo, arsInfos, globalContext } = await chainInputs();
  const arThreshold = Math.max(1, Object.keys(arsInfos).length - 1);
  const request = createIdentityRequest({ ipInfo, arsInfos, globalContext, arThreshold, seed, net: NET, identityIndex: IDENTITY_INDEX });
  save({ name, network: NET, seed, step: "prepared", request });
  console.log(`prepared "${name}": seed saved in .secrets/ (not shown), identity request built locally, nothing sent`);
  console.log(`identity provider: ${IDP_NAME} (#${ipInfo.ipIdentity}), anonymity revokers: ${Object.keys(arsInfos).length}, threshold ${arThreshold}`);
}

else if (cmd === "identity") {
  if (!go) { console.error("this asks the testnet identity provider to issue a test identity; add --go to do it"); process.exit(1); }
  const state = load();
  const { metadata } = await chainInputs();
  // The provider sends the browser back to redirect_uri with "#code_uri=<where to fetch the identity>".
  // A URL fragment never reaches a server, so the callback page posts it to us.
  const identity = await new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (url.pathname === "/callback") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<p id=s>Finishing…</p><script>fetch('/done?'+location.hash.slice(1)).then(()=>s.textContent='Done. You can close this tab.')</script>"); }
      if (url.pathname === "/done") {
        res.end("ok");
        const codeUri = url.searchParams.get("code_uri"); const error = url.searchParams.get("error");
        server.close();
        if (!codeUri) return reject(new Error(`provider answered: ${error ?? "no code_uri"}`));
        for (let i = 0; i < 60; i++) {
          const r = await (await fetch(codeUri)).json();
          if (r.status === "done") return resolve(r.token.identityObject.value);
          if (r.status === "error") return reject(new Error(r.detail ?? "identity refused"));
          await new Promise((ok) => setTimeout(ok, 5000));
        }
        reject(new Error("the identity was not ready after 5 minutes"));
      } else { res.writeHead(404); res.end(); }
    }).listen(0, "127.0.0.1", () => {
      const q = new URLSearchParams({ response_type: "code", redirect_uri: `http://127.0.0.1:${server.address().port}/callback`, scope: "identity", state: JSON.stringify({ idObjectRequest: state.request }) });
      console.log("Open this address in a browser and finish the test verifier page (sample data only):");
      console.log(`${metadata.issuanceStart}?${q}`);
    });
  });
  save({ ...state, step: "identity", identity });
  console.log(`test identity stored for "${name}"`);
}

else if (cmd === "open") {
  if (!go) { console.error("this creates an account on Concordium testnet; add --go to do it"); process.exit(1); }
  const state = load();
  if (!state.identity) { console.error("run the identity step first"); process.exit(1); }
  const { ipInfo, arsInfos, globalContext } = await chainInputs();
  const expiry = TransactionExpiry.futureMinutes(30);
  const payload = createCredentialPayload({ ipInfo, arsInfos, globalContext, idObject: state.identity, revealedAttributes: [], seedAsHex: state.seed, net: NET, identityIndex: IDENTITY_INDEX, credNumber: CRED_NUMBER }, expiry);
  const signingKey = ConcordiumHdWallet.fromHex(state.seed, NET).getAccountSigningKey(ipInfo.ipIdentity, IDENTITY_INDEX, CRED_NUMBER).toString("hex");
  const signature = await signCredentialTransaction(payload, signingKey);
  const raw = serializeCredentialDeploymentPayload([signature], payload);
  const address = getAccountAddress(payload.unsignedCdi.credId).address;
  const c = client();
  const hash = await c.sendCredentialDeploymentTransaction(raw, expiry);
  save({ ...state, step: "opening", address, openTx: hash.toString() });
  await c.waitForTransactionFinalization(hash, 120000);
  save({ ...state, step: "open", address, openTx: hash.toString() });
  console.log(`account open on testnet: ${address}`);
  console.log(`https://ccdexplorer.io/testnet/transaction/${hash.toString()}`);
}

else if (cmd === "show") {
  const s = load();
  console.log(JSON.stringify({ name: s.name, network: s.network, step: s.step, address: s.address ?? null, openTx: s.openTx ?? null }));
}

else { console.error(`unknown command ${cmd}`); process.exit(2); }

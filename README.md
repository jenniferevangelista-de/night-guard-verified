# 🌙 Night Guard Verified

[![tests](https://github.com/jenniferevangelista-de/night-guard-verified/actions/workflows/test.yml/badge.svg)](https://github.com/jenniferevangelista-de/night-guard-verified/actions/workflows/test.yml)

> **An agent can lie about who it is. Its registry record can't.**

**▶ Try it live: [jenniferevangelista-de.github.io/night-guard-verified/](https://jenniferevangelista-de.github.io/night-guard-verified/)** · no wallet, no install: every answer is read live from Concordium testnet in your browser.  
**▶ Demo video (2:30):** [youtu.be/fcVf8fx5y5s](https://youtu.be/fcVf8fx5y5s)

**Before Lucy, 74, pays an agent, Night Guard asks the Concordium Agent Registry one question: who answers for it?** The answer comes back in a fraction of a second, in plain words: **STOP**, **ASK ANA** (her daughter decides) or **OK**.

Built for the [Concordium Trusted Agents Hackathon](https://www.encodeclub.com/programmes/concordium-trusted-agents-hackathon). Night Guard is a wallet guardian that already runs on Solana; this project makes it accountable on Concordium and teaches it to demand the same from every agent that asks for money.

## Try to fool it

Every row is a button on the [live page](https://jenniferevangelista-de.github.io/night-guard-verified/), answered live by the testnet registry when you click.

| Attempt to get Lucy's money | What Night Guard checks | Verdict |
|---|---|---|
| Ask with just an address to pay, no badge | Has any registered agent linked this address with its own signature (CIS-8)? | **STOP** |
| Show the badge of an agent its owner switched off | Is the on-chain record Active? | **STOP** |
| Show a badge that is in no registry record | Does the CIS-8004 record exist? | **STOP** |
| Copy a real, valid badge but ask to be paid into another account | Is the account to be paid the owner on that record? | **STOP** |
| A real agent, but new, or asking more than Lucy's limit of 50 (60 CCD) | Age of the record and the family limit | **ASK ANA** |
| A real agent, more than 7 days old, its own account, 2 CCD | All of the above | **OK** |
| Night Guard itself (agent #1204) asks 5 USDC, showing only its Solana address | Did a registered agent link this address with its own signature (CIS-8)? Then the full badge check on that agent | **OK** |

After an OK or an ASK the page also shows a recorded testnet run with the same verdict from [docs/flows.json](docs/flows.json): Ana signs (for ASK), Lucy pays, the merchant checks the chain and delivers, and the record's fingerprint goes on chain, each step with its CCDExplorer link. It is labelled as a recorded run; the page itself never pays.

**What the chain guarantees, and what Night Guard adds** (stated plainly, so nobody has to guess):

| Rule | Where it is enforced |
|---|---|
| Who owns an agent, its status, the hash of its card, which external keys it linked | **On chain**: Agent Registry (CIS-8004) and External Key Registry (CIS-8); nobody can fake these |
| The served Agent Card matches the hash pinned on chain | Checked by Night Guard on every request (via the registry's badge check) |
| STOP / ASK ANA / OK, the 7-day age rule, the family limit | **Off chain**: a pure function in `core/trust.js`, the same in the browser and in the service |
| Every decision leaves a record | Its SHA-256 is **written on chain**; the content is not |
| Ana's approval | Signed by her account and written on chain as a hash; in this version it does not block a payment by itself (see "Where it breaks") |

## Measured on Concordium testnet

| **1,595** | **548** | **680** | **0.27 s** |
|:-:|:-:|:-:|:-:|
| agents registered on testnet, every one checked | pass the full check (34%) | would be stopped (43%) | median time of one full check (95% under 0.70 s) |

Census of 1 December 2026, registry contract 12802 (on 15 November: 1,191 agents, 307 passing). What the 1,047 that do not pass look like (680 stopped + 367 sent to Ana):

| Why | Agents | What Lucy is told |
|---|--:|---|
| Public card cannot be read | 363 | STOP: this agent hides who it is |
| Revoked by its owner | 289 | STOP: this agent was switched off |
| Card changed after registration | 25 | STOP: this agent changed its story |
| Listed by the registry's index, but the badge check found no on-chain record at that moment | 3 | STOP: nobody answers for this agent |
| *Stopped, in all* | *680* | |
| Badge missing or incomplete in the card | 367 | ASK ANA: registered, but its badge is incomplete |

Reproduce it: `npm run census` (tens of minutes, read-only, writes [docs/census.json](docs/census.json)). The census judges the registry record alone, as if the address to be paid were already linked.

## How it works

![Architecture](docs/architecture.svg)

1. **Look up.** The request comes with a badge, or just with the address to be paid. For an address, the guardian asks the External Key Registry (CIS-8) which agent linked that key with its own signature. Then it runs the full badge check: on-chain record, status, Agent Card fetched and hashed, hash compared with the one pinned on chain.
2. **Trust rule.** A small pure function turns that evidence into one verdict. A real badge shown without a linked address is never enough, because a badge can be copied. A verified owner is not the same as a safe payment: new agents and amounts above Lucy's limit go to her family. The limit is one number, 50 (`FAMILY_LIMIT` in `core/trust.js`), compared with the amount in whatever currency the request uses: 50 CCD and 50 USDC count the same. Limits per currency are part of milestone 1 below.
3. **One sentence.** Big letters, plain words, the reasons listed under it.
4. **Record.** Evidence, verdict and decision become one record. Only its SHA-256 is meant to go on chain, never the message or personal data.

If the registry does not answer, the guardian does not guess: no answer means no payment.

## Concordium components

| Component | What it does here | Status |
|---|---|---|
| Agent Registry (CIS-8004) and Verified by Concordium badge | every verdict is built on the agent's on-chain record and badge check | working, read live |
| Concordium ID (via the Verified by Concordium badge) | indirect: the badge ties the agent to its owner's Concordium account, and a Concordium account is opened from an identity issued by an identity provider. Night Guard reads the identity fields of the registry's badge check (`owner_matches`, `verification_present`, `verify_url_matches`), shows them as their own reason line, and sends a badge whose verify link points elsewhere to the family | working, read live. We do not call Concordium ID or Verify and Access ourselves, and on testnet the identities behind our accounts are the test provider's sample data |
| Agent Registry MCP server | the guardian's only source of truth: `agent_by_external_reference`, `check_badge`, `agent_by_token_address`. Night Guard is itself an MCP server too: `check_agent` over HTTP or stdio | working, read live |
| External Key Registry (CIS-8) | ties the Solana address that would be paid to a registered agent | working: Night Guard's Solana key is linked, and looking up that address returns agent #1204 |
| Night Guard's own registration, Agent Card and badge | the guardian holds itself to the same rule | working: agent #1204, card pinned, badge valid |
| Sponsored transactions (native, protocol 10 SDK) | a separate sponsor account signs and pays the fee, so Lucy needs no CCD for it | working: Lucy paid exactly 1 CCD and the sponsor paid the fee |
| x402 payment | 402 with price and one-time reference, pay on chain with the reference in the memo, merchant verifies on chain and delivers once | working, with and without the sponsor |
| Audit trail on testnet | one fingerprint per verdict | working: first fingerprint written on chain by the agent's own account |

## Run it

```bash
npm test
```

```bash
npm run live
```

```bash
npm run serve
```

- `npm test`: 40 tests, no network (also run by GitHub Actions on every push). 30 known-answer tests of the trust rule, the record (and which recorded run the page shows) and x402, where three fixtures are real answers of the testnet registry; 7 tests of the guardian service: Agent Card, MCP `check_agent` over HTTP and over stdio, and that it fails closed (STOP) when the registry cannot be reached; 3 tests of the `NG_NETWORK` switch.
- `npm run live`: 6 checks against testnet with a known answer, including Night Guard's own linked Solana address (OK).
- `npm run live:x402` and `npm run live:flow`: the x402 merchant and the whole decision flow, live, with no key.
- Node 20 or newer. The guardian's core has no dependencies; the agent's own account and signing use `@concordium/web-sdk`.

## Use it from your agent

One call before money moves. Start the service with `npm run guardian` (it listens on `127.0.0.1:4181`), then:

```bash
curl -s -X POST http://127.0.0.1:4181/check -H 'Content-Type: application/json' \
  -d '{"from":"PharmaBot","amount":2,"currency":"CCD","badge":"JyP9XJXMAhzipCixSXGhm","payTo":"4sPGmfGr257NUVUNo1wdJS8kpMrvw17dSE9Fi8xu8jsATzKLrt"}'
```

The answer, shortened (run on 8 December 2026 against testnet; `reasons` is shown by id here, the service sends each with its text):

```json
{
 "verdict": "OK",
 "headline": "A verified owner answers for this agent",
 "say": "A registered owner answers for PharmaBot, and the amount is within your limit. You can send.",
 "reasons": ["registered", "active", "card_intact", "badge_valid", "identity_link", "key_linked"],
 "owner": "4sPGmfGr257NUVUNo1wdJS8kpMrvw17dSE9Fi8xu8jsATzKLrt",
 "checked_in_ms": 791,
 "record_sha256": "2b91fde50b0099e2dcf8f50dcf59a3fd381d38f9c67083738dfd123596bb5d82"
}
```

Give `badge` and `payTo` for a Concordium (x402) payment, or `address` for a Solana address to be paid. If the registry cannot be reached the answer is a 502 with `"verdict": "STOP"`: no answer means no payment.

**Over MCP.** The same check is the tool `check_agent`, over HTTP at `POST /mcp` or as a local stdio server for any MCP client:

```json
{ "mcpServers": { "night-guard": { "command": "node", "args": ["/path/to/night-guard-verified/agents/guardian-mcp.js"] } } }
```

After `npm link` the same server is the command `night-guard-mcp`. Add `"env": { "NG_NETWORK": "mainnet" }` to read the mainnet registry instead of testnet.

## Accounts and keys

- **Every account the code uses is a disposable testnet account** opened in code by `scripts/agent-account.js` with a test identity from the official testnet identity provider (sample data, no real person). The seed is generated on the machine, lives only in `.secrets/` (ignored by git) and is never printed.
- **No person's wallet is used by the code.** In the recorded runs Lucy and Ana are disposable test accounts driven by scripts; in production they would approve and pay from the Concordium Browser Wallet.
- Every write is testnet only: the signing code refuses to run when `NG_NETWORK` is not `testnet`. With `NG_NETWORK=mainnet` the guardian only reads the mainnet registry.

### On chain so far (Concordium testnet, 16 November 2026)

Five disposable test accounts (the fifth is the fee sponsor, below), each opened in code with the sample identity of the official testnet identity provider and funded by the free faucet: Night Guard `4CGiHv…Rptt`, the demo merchant `4sPGmf…KLrt`, Lucy `3Azzou…MNct`, Ana `4YU7w4…bEnF`.

| What | Proof |
|---|---|
| First verdict on chain: fingerprint of a STOP on a revoked agent | [transaction](https://ccdexplorer.io/testnet/transaction/be225fe0eb73f03a8464acd9612aa359e7fa1f6ca845b539c3fa1c0e6802d880) |
| Night Guard registered in the Agent Registry: agent #1204, badge `JyP9XHRsEgVnz5VDioFFj` | [transaction](https://ccdexplorer.io/testnet/transaction/754564b2ae6b102cddf65c287833c7b62dc14a70084d960bc5d2763c09e1c064) |
| Demo merchant registered: agent #1205, badge `JyP9XJXMAhzipCixSXGhm` | [transaction](https://ccdexplorer.io/testnet/transaction/0b4a6479ee933d44396b2b23ff0b0deeabee5df60428ecf6e5c26738924307a1) |
| Real x402 payment: 402 → Lucy pays 2 CCD with the order reference → merchant verifies on chain and delivers once (`scripts/live-pay.js`, 3/3) | [transaction](https://ccdexplorer.io/testnet/transaction/0c4bc9af6c290bb067d68e61c8ffc07e5cc934a23d7c5d1b8570135cc45be75f) |
| Complete flow with no manual step (`scripts/flow-onchain.js`): 402 → Night Guard checks the registry → STOP "this agent hides who it is" → no payment → record fingerprint on chain | [transaction](https://ccdexplorer.io/testnet/transaction/c9c668ba9d6b2261a72a9deea6d3777cadb3186465c9eebb8d2bb5b29539df11) |

Every run of the complete flow is saved in [docs/flows.json](docs/flows.json).

**Agent Cards are published and pinned** (full cards published on 1 December 2026 and their new hash pinned on chain). The registry fetched each card, hashed it and confirmed the hash on chain (`verify_agent_card` match for both), and both badges are valid.

| Agent | Card (unlisted gist) | Pinned on chain |
|---|---|---|
| Night Guard, #1204 | [card](https://gist.githubusercontent.com/jenniferevangelista-de/be9fb5d633b290520a23f0c20a343411/raw/agent-card.json) | [transaction](https://ccdexplorer.io/testnet/transaction/d02431c6913c4d6be11d7b3cb307230659cc0027d4348f95afa435fd25a6b7c4) |
| Demo merchant, #1205 | [card](https://gist.githubusercontent.com/jenniferevangelista-de/7f80baf7d51831bec7c7b4d559e40bd0/raw/merchant-card.json) | [transaction](https://ccdexplorer.io/testnet/transaction/b093f26ae6d3fd87724b734eca9511ffe09d82faf0204281d2b0aafbf6374fda) |

The served bytes were compared with the pinned SHA-256 by opening each public address: both match.

**The branch where the guardian lets the payment through, end to end on testnet (16 November 2026):**

| Case | What happened | Proof |
|---|---|---|
| 2 CCD | Night Guard: ASK ("a verified owner answers for this agent", but the agent was registered today, so the family decides) → Ana approved with her own signature → Lucy paid → the merchant verified on chain and delivered once → record fingerprint on chain | [Ana](https://ccdexplorer.io/testnet/transaction/ec8fd13eebb42b91f85a307dba1b82c95e4d1df92789765646b534cb2d55beeb) · [payment](https://ccdexplorer.io/testnet/transaction/db6652e3c8e3f8686b3332245a68b0952eb91ec79e655eb81a6ca89041b446ec) · [record](https://ccdexplorer.io/testnet/transaction/686e178658c3aa110b8ba231013892a59dfe1a242bdc28d054135de5755d9dfb) |
| 60 CCD | same, above Lucy's limit of 50 | [Ana](https://ccdexplorer.io/testnet/transaction/204e6070ebcc65aecd233e0a3925ba6bd27e64d3f12033242882760fbbd6def9) · [payment](https://ccdexplorer.io/testnet/transaction/a4cb7c9845d63eb5cbd848c60c4720c3ae0af433e2d829d9f168678a2a0f8868) · [record](https://ccdexplorer.io/testnet/transaction/8bdac798d650c22441f36cbd969b52683b4272bafe2cc08f75ee68eb29af3414) |

An agent younger than 7 days is never a straight OK. On 25 November, with both agents more than a week old, the registry check returned OK on its own for a 2 CCD payment, with no question to Ana: Lucy paid (the sponsor account paid the fee, [payment](https://ccdexplorer.io/testnet/transaction/4b8050fa3cdbc61c829dbcf076283660e40948b7a5b012aee5709a21b1e2ae92)), PharmaBot read the chain and delivered, and the record fingerprint went on chain ([record](https://ccdexplorer.io/testnet/transaction/f62f2f9076390cf8b6d0b2f747373db2b43243f7c79b7e5265e5abd1a8fbe48f)). **Solana key linked (16 Nov):** a disposable ed25519 key (holds nothing, kept only in `.secrets/`) signed the canonical bytes, the guardian's account registered it in CIS-8 ([registration](https://ccdexplorer.io/testnet/transaction/4b13094c9176a93ac8c940e79e90ecff01753c8445779aa3cf7fe1d8cd1ed5e2)) and pointed agent #1204 at it ([external reference](https://ccdexplorer.io/testnet/transaction/f1a7045d2663f864d0181bbf70cadc056642a9b7cc11d489bcef6a46e0994af8)). The lookup by that Solana address returns agent #1204.

**On-screen demo:** it uses our own test agents: PharmaBot asking 2 CCD gives OK, asking 60 CCD gives ASK ANA, the same badge asking for another account gives STOP, and Night Guard's own linked Solana address gives OK for agent #1204. `?who=<badge or Solana address>` checks any agent and lists the real runs above with a link to every transaction. A browser holds no keys, so the payment itself is shown from the recorded runs, not made on the page.

**Sponsored fee (16 Nov):** a fifth test account (`456hUr…jgg`, funded by the free faucet) signs the same transaction as Lucy and pays its fee. Result measured from balances: Lucy −1 CCD exactly (the price), merchant +1 CCD, sponsor −4.46 CCD (the fee). [payment](https://ccdexplorer.io/testnet/transaction/41cc2fd582a1fdb3c147905b69b7ba2a40c797b5855f34174ef76eb7527bc3f5). The whole flow also ran with the sponsor: Ana approves, [Lucy pays with the sponsor covering the fee](https://ccdexplorer.io/testnet/transaction/20c8ef7501a52fb0ab896e377a62d45e0b01fd3700b39d3301324595f6f2a193), the merchant verifies on chain and delivers, [the record's fingerprint is written](https://ccdexplorer.io/testnet/transaction/096383ff7afe9f7c67f8239823ba3a9d92bedebd9094165e22e6400615224b84). In production whoever runs the sponsor key pays all fees, so it needs a per-payment cap; the testnet sponsor is a disposable account.



## Where it breaks

- **It answers "who is accountable", not "is this honest".** A registered owner can still run a scam. That is why large amounts and new agents go to the family even when everything checks out.
- **A badge alone proves nothing about the sender.** Without a linked address the guardian can only say "ask your family".
- **Almost nobody links an external key yet.** On testnet the indexer lists a single external key, so today most honest agents would land on ASK ANA, not OK.
- **It depends on one hosted service.** If the registry is down the guardian stops everything, which is safe but not useful.
- **One limit for every currency.** The family limit of 50 is compared with the amount as written, so 50 CCD and 50 USDC count the same.
- **Sample requests.** In the demo the payment requests are samples and no payment is made; the registry answers are live.
- **Ana's approval is a record, not a lock.** Her signed approval is on chain, but no contract yet refuses a payment without it; a wallet integration (or a small contract) would make it binding.
- **One sample case uses a public testnet record we do not own** (#11, revoked by its owner), only to show what a switched-off agent looks like; the request text is ours.

## Path to production

What exists today, what we measured, and what it would take to put this in front of real users.

**Mainnet is a setting, not a port.** The same two contracts are live on mainnet: the Agent Registry (CIS-8004) at index **10082** and the External Key Registry (CIS-8) at index **10081**, as the hosted registry reports them itself (MCP tool `contract_info`, read 8 December 2026, when 5,860 agents were registered on mainnet). `NG_NETWORK=mainnet` points every read of the guardian at them; the default is `testnet` (`core/registry.js`, covered by `test/registry.test.js`). We ran real mainnet reads through the same code: a public mainnet agent's badge check came back valid, and its linked Solana key resolved through contract 10081 back to that agent. Writes (payments, records, Ana's signature) stay on testnet in this version: the signing code refuses to run when `NG_NETWORK` is not `testnet`.

**What one check costs.** A check only reads: no transaction, no fee, no key.

| Measured | Result | Source |
|---|---|---|
| One lookup as the guardian does it, all cases | median 0.72 s | `npm run live`, 5 runs, 25 lookups, 8 Dec 2026 |
| The OK path: Solana address → linked agent → full badge check | 0.71 to 0.73 s | same runs |
| Slowest case: an address nobody linked (three Solana network names are tried) | median 1.06 s | same runs |
| The badge check alone | median 0.27 s, 95% under 0.70 s | census of all 1,595 testnet agents, 1 Dec 2026 |
| Writing one record's fingerprint on chain (optional) | 3.3 to 4.1 CCD | our seven record transactions on testnet, fee read from the wallet proxy |

Mainnet fees follow the same rule (a fixed price in euro per unit of energy). On 8 December the two networks' fee parameters were within 2% of each other, so a record should cost about the same number of CCD on mainnet, which at the chain's own CCD/EUR rate is under one euro cent. We have not written a record on mainnet.

**Who integrates it.** One call before money moves: `check_agent` over MCP or `POST /check` over HTTP, both served by `agents/guardian.js`.

- **Concordium wallets** (Browser Wallet, mobile wallet): when an agent or a dApp asks the user to pay, call the check and show STOP, ASK or OK above the confirm button.
- **x402 clients**: after a 402, pass the `badge` and `payTo` from the payment requirement to `check_agent` and pay only on OK, or on ASK once the family has said yes. `scripts/flow-onchain.js` does exactly this on testnet.
- **Agents that pay other agents**: the same call, over MCP.

Nobody has integrated it yet. This is the plan, not a partnership.

**How Ana's approval becomes binding (future work, not built).** Today her approval is signed by her account and written on chain, but nothing refuses a payment without it. Two ways to close that gap: a wallet integration, where the wallet will not sign a payment that Night Guard marked ASK until it sees Ana's approval for that record's fingerprint; or a protocol-level lock, where Lucy's money sits behind a contract or token rule that releases a payment above her limit only with Ana's co-signature.

**Three milestones.**

1. **Mainnet guardian, read only.** Run the guardian with `NG_NETWORK=mainnet` as a public `check_agent` endpoint, publish a mainnet census, and turn the family limit and the 7-day rule into settings per household (with the limit per currency).
2. **One real integration.** One Concordium wallet flow or one x402 client calls the check before paying. Ana gets the ASK on her phone; records go on mainnet; sponsored fees (already working on testnet) get a per-payment cap and a budget per household, so Lucy never needs CCD for fees. Concordium ID or Verify and Access for Ana, so her approval is tied to a verified person (not used in this version).
3. **Binding approval and no single point of dependency.** The wallet or a protocol-level lock enforces Ana's yes, and the guardian can read the chain directly when the hosted registry is down instead of only failing closed.

The value grows with every agent that links its address and keeps its card intact (on 1 December, 34% of testnet agents pass).

Limits we state openly: it proves accountability, not honesty, and one hosted registry is a single point of dependency (the guardian fails closed). See "Where it breaks" above.

## Status

Solo project by Jennifer Evangelista.

Every person here (Lucy, Ana) is fictional. Every payment and record is on testnet.

License: [MIT](LICENSE).

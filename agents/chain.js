// The agent's own hands on Concordium TESTNET: it signs with the key of its disposable account
// (derived from the seed in .secrets/, never printed) and sends three kinds of transaction:
// a data record (the fingerprint of a verdict), a contract call (Agent Registry), a transfer with a memo (x402 payment).
import { readFileSync } from "node:fs";
import {
  AccountAddress, AccountTransactionType, buildAccountSigner, CborMemo, CcdAmount, ConcordiumHdWallet, ContractAddress,
  DataBlob, Energy, Parameter, ReceiveName, signTransaction, Transaction, TransactionExpiry,
} from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { REGISTRY } from "../core/registry.js";

const NET = "Testnet";
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl());
export const explorerTx = (hash) => `https://ccdexplorer.io/testnet/transaction/${hash}`;

/** Loads an agent account opened by scripts/agent-account.js. Returns its address and a signer; the key stays inside. */
export function loadAgent(name) {
  // Reads may point at mainnet (NG_NETWORK=mainnet); every write here is signed for testnet only.
  if (REGISTRY.network !== "testnet") throw new Error(`writes are testnet only, but NG_NETWORK is ${REGISTRY.network}`);
  const s = JSON.parse(readFileSync(new URL(`../.secrets/${name}.json`, import.meta.url), "utf8"));
  if (s.network !== NET || s.step !== "open") throw new Error(`agent account "${name}" is not open on testnet`);
  const key = ConcordiumHdWallet.fromHex(s.seed, NET).getAccountSigningKey(0, 0, 0).toString("hex");
  return { name, address: s.address, signer: buildAccountSigner(key) };
}

async function send(agent, type, payload) {
  const sender = AccountAddress.fromBase58(agent.address);
  const { nonce } = await client.getNextAccountNonce(sender);
  const tx = { type, payload, header: { sender, nonce, expiry: TransactionExpiry.futureMinutes(10) } };
  const sent = await client.sendAccountTransaction(tx, await signTransaction(tx, agent.signer));
  const hash = sent.toString();
  const done = await client.waitForTransactionFinalization(sent, 120000);
  const reject = done.summary?.rejectReason ?? done.summary?.transactionType === "failed";
  if (reject) throw Object.assign(new Error(`transaction ${hash} was rejected: ${JSON.stringify(reject, (k, v) => (typeof v === "bigint" ? String(v) : v)).slice(0, 300)}`), { hash });
  return { hash, explorer: explorerTx(hash), summary: done.summary };
}

/** Writes up to 256 bytes of data on chain. Used for the 32-byte fingerprint of a verdict record. */
export const registerData = (agent, hex) =>
  send(agent, AccountTransactionType.RegisterData, { data: new DataBlob(Buffer.from(hex, "hex")) });

/** Calls a contract with a parameter already serialized by the registry's builder tools. */
export const updateContract = (agent, built, energy) =>
  send(agent, AccountTransactionType.Update, {
    amount: CcdAmount.zero(),
    address: ContractAddress.create(built.contract_address.index, built.contract_address.subindex),
    receiveName: ReceiveName.fromString(built.receive_name),
    message: Parameter.fromHexString(built.parameter_hex),
    maxContractExecutionEnergy: Energy.create(energy ?? built.suggested_energy ?? 30000),
  });

/** Pays `microCcd` to `to` with a text memo (the reference of an x402 order). */
export const transferWithMemo = (agent, to, microCcd, memo) =>
  send(agent, AccountTransactionType.TransferWithMemo, {
    amount: CcdAmount.fromMicroCcd(microCcd), toAddress: AccountAddress.fromBase58(to),
    memo: new DataBlob(Buffer.from(CborMemo.fromString(memo).content ?? CborMemo.fromString(memo))),
  });

export const balanceOf = async (address) =>
  (await client.getAccountInfo(AccountAddress.fromBase58(address))).accountAmount.microCcdAmount;

/**
 * Sponsored payment: `agent` signs a transfer with a memo, `sponsor` (another account) signs the same transaction and
 * pays its fee, so the payer needs no CCD for the fee. Same result shape as the other senders.
 */
export async function sponsoredTransferWithMemo(agent, sponsor, to, microCcd, memo) {
  const sender = AccountAddress.fromBase58(agent.address);
  const { nonce } = await client.getNextAccountNonce(sender);
  let tx = Transaction.transfer(
    { amount: CcdAmount.fromMicroCcd(microCcd), toAddress: AccountAddress.fromBase58(to) },
    new DataBlob(Buffer.from(CborMemo.fromString(memo).content ?? CborMemo.fromString(memo))))
    .addMetadata({ sender, nonce, expiry: TransactionExpiry.futureMinutes(10) })
    .addSponsor(AccountAddress.fromBase58(sponsor.address)).build();
  tx = await Transaction.sign(tx, agent.signer);
  tx = await Transaction.sponsor(tx, sponsor.signer);
  const sent = await client.sendTransaction(Transaction.finalize(tx));
  const hash = sent.toString();
  const done = await client.waitForTransactionFinalization(sent, 120000);
  if (done.summary?.type === "failed" || done.summary?.rejectReason) throw Object.assign(new Error(`transaction ${hash} was rejected`), { hash });
  return { hash, explorer: explorerTx(hash), summary: done.summary };
}

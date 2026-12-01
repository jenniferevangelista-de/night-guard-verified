// Sponsored transaction on Concordium testnet: Lucy signs a payment, a SEPARATE sponsor account signs the same
// transaction and pays its fee. Lucy needs no CCD for the fee. Test accounts only.
// Run: node scripts/live-sponsored.js --go
import { AccountAddress, CcdAmount, DataBlob, CborMemo, Transaction, TransactionExpiry } from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { balanceOf, explorerTx, loadAgent } from "../agents/chain.js";
import { writeFileSync, readFileSync } from "node:fs";

if (!process.argv.includes("--go")) { console.error("this writes on testnet; add --go"); process.exit(2); }
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl());
const lucy = loadAgent("lucy"), shop = loadAgent("merchant"), sponsor = loadAgent("sponsor");
const memo = `sponsored-${Date.now()}`, amount = 1_000_000n;

const before = { lucy: await balanceOf(lucy.address), sponsor: await balanceOf(sponsor.address), shop: await balanceOf(shop.address) };
const { nonce } = await client.getNextAccountNonce(AccountAddress.fromBase58(lucy.address));
let tx = Transaction.transfer({ amount: CcdAmount.fromMicroCcd(amount), toAddress: AccountAddress.fromBase58(shop.address) }, new DataBlob(Buffer.from(CborMemo.fromString(memo).content ?? CborMemo.fromString(memo))))
  .addMetadata({ sender: AccountAddress.fromBase58(lucy.address), nonce, expiry: TransactionExpiry.futureMinutes(10) })
  .addSponsor(AccountAddress.fromBase58(sponsor.address))
  .build();
tx = await Transaction.sign(tx, lucy.signer);     // the sender's signature
tx = await Transaction.sponsor(tx, sponsor.signer); // the sponsor's signature: it pays the fee
const sent = await client.sendTransaction(Transaction.finalize(tx));
const hash = sent.toString();
const done = await client.waitForTransactionFinalization(sent, 120000);
console.log(`sponsored payment ${explorerTx(hash)}  outcome: ${done.summary?.type ?? JSON.stringify(done.summary).slice(0, 200)}`);
const after = { lucy: await balanceOf(lucy.address), sponsor: await balanceOf(sponsor.address), shop: await balanceOf(shop.address) };
const d = (k) => Number(after[k] - before[k]) / 1e6;
const result = { at: new Date().toISOString(), hash, memo, lucy_delta_ccd: d("lucy"), shop_delta_ccd: d("shop"), sponsor_delta_ccd: d("sponsor") };
console.log(JSON.stringify(result));
const f = new URL("../docs/sponsored.json", import.meta.url);
let all = []; try { all = JSON.parse(readFileSync(f, "utf8")); } catch {}
writeFileSync(f, JSON.stringify([...all, result], null, 1) + "\n");
process.exit(0);

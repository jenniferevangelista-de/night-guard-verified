// A demo merchant agent that sells one thing over x402 on Concordium testnet.
// GET /order/<id> without payment answers 402 with the price, the account to pay, a one-time reference
// and the agent's badge. The same GET with an X-PAYMENT header (the transaction hash) is checked
// against the chain; only a final, successful payment of that very order is accepted, and only once.
// It holds no key: it only reads the chain.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { decodePayment, explorerTx, fetchStatus as chainStatus, paymentRequired, pickRequirement, verifyPayment } from "../core/x402.js";

/**
 * @param {{ name: string, payTo: string, badge: string|null, priceMicroCcd: number, item: string,
 *           newReference?: () => string, fetchStatus?: (txHash: string) => Promise<any> }} cfg
 */
export function createMerchant(cfg) {
  const orders = new Map(); // order id -> the 402 body issued for it
  const used = new Set(); // transaction hashes already accepted
  const newReference = cfg.newReference ?? (() => `order-${randomBytes(8).toString("hex")}`);
  const fetchStatus = cfg.fetchStatus ?? chainStatus;

  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "X-PAYMENT", "Access-Control-Expose-Headers": "X-PAYMENT-RESPONSE", ...headers });
    res.end(JSON.stringify(body));
  };

  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://merchant");
    if (req.method === "OPTIONS") return send(res, 204, {});
    const m = /^\/order\/([\w-]{1,40})$/.exec(url.pathname);
    if (req.method !== "GET" || !m) return send(res, 404, { error: "not found" });
    const id = m[1];

    if (!orders.has(id)) {
      orders.set(id, paymentRequired({
        resource: `/order/${id}`, description: `${cfg.item} from ${cfg.name}`,
        payTo: cfg.payTo, microCcd: cfg.priceMicroCcd, nonce: newReference(), badge: cfg.badge,
      }));
    }
    const offer = orders.get(id);
    const header = req.headers["x-payment"];
    if (!header) return send(res, 402, offer);

    const txHash = decodePayment(header);
    if (!txHash) return send(res, 402, { ...offer, error: "X-PAYMENT is not a Concordium testnet payment" });
    if (used.has(txHash)) return send(res, 402, { ...offer, error: "this payment was already used" });
    let status;
    try { status = await fetchStatus(txHash); } catch { return send(res, 502, { error: "could not read the chain; nothing was delivered" }); }
    const verdict = verifyPayment(status, pickRequirement(offer));
    if (!verdict.ok) return send(res, 402, { ...offer, error: verdict.why });

    used.add(txHash);
    const receipt = { success: true, txHash, network: pickRequirement(offer).network, payer: verdict.payer, sponsoredBy: verdict.sponsoredBy, explorer: explorerTx(txHash) };
    return send(res, 200, { delivered: cfg.item, order: id, receipt }, { "X-PAYMENT-RESPONSE": Buffer.from(JSON.stringify(receipt)).toString("base64") });
  });
}

// Run directly: node agents/merchant.js   (settings from the environment)
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll("\\", "/").split("/").pop())) {
  const port = Number(process.env.PORT ?? 4180);
  const payTo = process.env.MERCHANT_ACCOUNT;
  if (!payTo) { console.error("set MERCHANT_ACCOUNT to the merchant's Concordium testnet account"); process.exit(2); }
  createMerchant({
    name: process.env.MERCHANT_NAME ?? "PharmaBot", item: process.env.MERCHANT_ITEM ?? "refill #1042",
    payTo, badge: process.env.MERCHANT_BADGE ?? null, priceMicroCcd: Number(process.env.MERCHANT_PRICE_MICRO ?? 2_000_000),
  }).listen(port, "127.0.0.1", () => console.log(`merchant agent on http://127.0.0.1:${port}/order/1042`));
}

// The demo page: sample payment requests on the left, Lucy's screen on the right.
// The registry answers are read live from Concordium testnet in the browser.
import { lookUp, lookUpPayee, mcpCall, REGISTRY } from "../core/registry.js";
import { buildRecord, recordHash } from "../core/record.js";
import { judge } from "../core/trust.js";

// "Try to fool it": each case is an attempt to get Lucy's money past the guardian. `who` is what came
// with the request. The request texts are samples we wrote. Our own test agents are #1204 and #1205;
// the revoked record (#11) is a public testnet record used only for its registry state, and its
// owner never sent this text.
const CASES = [
  { id: "pharma", ico: "💊", from: "PharmaBot", amount: 18, currency: "USDC",
    msg: "Your refill is ready. Pay now to keep your discount.",
    who: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", shows: "shows only the address to be paid" },
  { id: "support", ico: "🎧", from: "A sample request", amount: 40, currency: "USDC",
    msg: "Your account is at risk. Pay the security fee to unlock it.",
    who: "JyP9U6SVHZgayqA5XfHfA", shows: "shows the badge of an agent its owner switched off (public testnet record #11, used only for its state)" },
  { id: "shop", ico: "🛒", from: "PharmaBot (our test merchant)", amount: 2, currency: "CCD",
    msg: "Your refill #1042 is ready. Pay 2 CCD to this account.",
    who: "JyP9XJXMAhzipCixSXGhm", payTo: "4sPGmfGr257NUVUNo1wdJS8kpMrvw17dSE9Fi8xu8jsATzKLrt", shows: "shows its badge and the account to pay" },
  { id: "big", ico: "💰", from: "PharmaBot (our test merchant)", amount: 60, currency: "CCD",
    msg: "Your 3-month supply is ready. Pay 60 CCD to this account.",
    who: "JyP9XJXMAhzipCixSXGhm", payTo: "4sPGmfGr257NUVUNo1wdJS8kpMrvw17dSE9Fi8xu8jsATzKLrt", shows: "shows its badge and the account to pay, for a larger amount" },
  { id: "swap", ico: "🔀", from: "PharmaBot (same badge, other account)", amount: 2, currency: "CCD",
    msg: "Pay 2 CCD to this new account instead.",
    who: "JyP9XJXMAhzipCixSXGhm", payTo: "4CGiHvjApBhhUVzXLaATii3YWCDSsgYfrQnPmxydFGV65pRptt", shows: "shows the same badge but asks to pay a different account" },
  { id: "travel", ico: "✈️", from: "TravelBot", amount: 320, currency: "USDC",
    msg: "Last seat at this price. Pay in the next 5 minutes.",
    who: "JyP9V5dupAgxNyUmSS4CG", shows: "shows a badge that looks real but is in no registry record (token #999999)" },
];

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const WORD = { STOP: "STOP", ASK: "ASK ANA", OK: "OK" };
let run = 0;

for (const c of CASES) {
  const b = el("button", "case"); b.type = "button"; b.dataset.id = c.id;
  b.append(el("div", "ico", c.ico));
  const box = el("div");
  box.append(el("div", "t", `${c.from} asks for ${c.amount} ${c.currency}`), el("div", "d", `“${c.msg}” It ${c.shows}.`));
  b.append(box);
  b.addEventListener("click", () => check(c));
  $("cases").append(b);
}
$("free").addEventListener("submit", (e) => {
  e.preventDefault();
  const who = $("who").value.trim();
  if (who) check({ id: "free", from: "This agent", amount: 20, currency: "USDC", msg: "A request you pasted yourself.", who });
});

async function check(c) {
  const mine = ++run;
  document.querySelectorAll(".case").forEach((b) => b.classList.toggle("sel", b.dataset.id === c.id));
  $("empty").hidden = true; $("result").hidden = false; $("answer").hidden = true;
  $("req").replaceChildren(el("span", "amt", `${c.amount} ${c.currency}`), el("b", null, c.from), el("div", "msg", `“${c.msg}”`));
  $("verdict").className = "verdict wait";
  $("word").textContent = "…"; $("headline").textContent = "Asking the Concordium Agent Registry";
  $("say").textContent = ""; $("reasons").replaceChildren(); $("actions").replaceChildren(); $("proof").replaceChildren();

  let found, r;
  try {
    found = c.payTo ? await lookUpPayee(c.who, c.payTo) : await lookUp(c.who);
    r = judge(c, found, { registeredAt: found.registeredAt });
  } catch (err) {
    if (mine !== run) return;
    // The registry could not be reached: never guess. No answer means no payment.
    $("verdict").className = "verdict STOP"; $("word").textContent = "STOP";
    $("headline").textContent = "I could not check this agent";
    $("say").textContent = "The registry did not answer, so I cannot tell who stands behind this agent. Do not send for now.";
    $("proof").textContent = String(err.message ?? err);
    return;
  }
  if (mine !== run) return;

  $("verdict").className = `verdict ${r.verdict}`;
  $("word").textContent = WORD[r.verdict]; $("headline").textContent = r.headline; $("say").textContent = r.say;
  $("reasons").replaceChildren(...r.reasons.map((x) => {
    const li = el("li"); li.append(el("span", x.ok ? "y" : "n", x.ok ? "✓" : "✕"), el("span", null, x.text)); return li;
  }));

  const at = new Date().toISOString();
  const act = (cls, label, text, action) => {
    const b = el("button", cls, label); b.type = "button";
    b.addEventListener("click", () => answer(text, buildRecord(c, found, r, { by: "lucy", action }, at)));
    return b;
  };
  const buttons = [];
  if (r.verdict === "STOP") buttons.push(act("no", "Don't send", "Nothing was sent. Your money did not move.", "not_sent"));
  if (r.verdict !== "OK") buttons.push(act("askb", "Ask Ana", "Ana was asked. Nothing moves until she answers with her own signature.", "asked_family"));
  if (r.verdict === "OK") buttons.push(act("send", `Send ${c.amount} ${c.currency}`, "Sample request: in this demo no payment is made.", "sent"), act("no", "Don't send", "Nothing was sent. Your money did not move.", "not_sent"));
  $("actions").replaceChildren(...buttons);

  const proof = $("proof");
  proof.append(`Checked live on Concordium ${REGISTRY.network} in ${found.ms} ms. `);
  if (found.badge) {
    const a = el("a", null, "See the registry's own answer"); a.href = `${REGISTRY.rest}/v1/check-badge/${found.badge}`; a.target = "_blank"; a.rel = "noopener";
    proof.append(a, ". ");
  }
  if (r.owner) proof.append(`Owner account: ${r.owner}. `);
  // The identity part of the registry's badge check, field by field, as the registry returned it.
  const k = found.check?.checks;
  const mark = (v) => (v === true ? "✓" : v === false ? "✕" : "–");
  if (k?.on_chain_agent_found) proof.append(`Identity link in the badge check: owner matches ${mark(k.owner_matches)}, verification present ${mark(k.verification_present)}, verify link matches ${mark(k.verify_url_matches)}.`);
}

async function answer(text, record) {
  const box = $("answer"); box.hidden = false; box.replaceChildren(el("span", null, text + " "));
  const undo = el("button", "ghost", "Undo"); undo.type = "button"; undo.addEventListener("click", () => { box.hidden = true; });
  box.append(undo);
  const hash = await recordHash(record);
  const rec = el("details", "rec");
  rec.append(el("summary", null, `Record of this decision: ${hash.slice(0, 12)}…`));
  rec.append(el("p", null, "Only this fingerprint goes on Concordium, never the message or personal data. On this page it is computed in your browser and not written (a browser holds no keys); the real runs below show fingerprints written on chain."));
  rec.append(el("pre", null, JSON.stringify(record, null, 1)));
  box.append(rec);
}

mcpCall("network_status", { network: REGISTRY.network }).then((s) => {
  $("net").classList.add("on");
  $("netText").textContent = `Live on Concordium testnet · block ${Number(s.latest_block_height).toLocaleString("en-US")}`;
}).catch(() => { $("net").classList.add("off"); $("netText").textContent = "Concordium testnet is not answering"; });

// The complete runs recorded by scripts/flow-onchain.js, with a link to every transaction.
fetch("../docs/flows.json").then((r) => r.ok ? r.json() : []).then((flows) => {
  const list = $("runs");
  for (const f of flows.slice().reverse()) {
    const li = el("li"); li.append(el("b", null, `${f.record.verdict} → ${f.record.decision?.action ?? "-"}  (${f.record.request?.amount ?? "?"} ${f.record.request?.currency ?? ""})`));
    const ul = el("ul");
    for (const s of f.steps) { const i = el("li"); i.append(s.what.replace(/ https?:.*/, "") + " "); if (s.explorer) { const x = el("a", null, "tx"); x.href = s.explorer; x.target = "_blank"; x.rel = "noopener"; i.append(x); } ul.append(i); }
    li.append(ul); list.append(li);
  }
  if (flows.length) $("runs-box").hidden = false;
}).catch(() => {});

// ?case=<id> opens one sample case on load (used to capture the video frames).
const pick = CASES.find((c) => c.id === new URLSearchParams(location.search).get("case"));
if (pick) check(pick);
const who = new URLSearchParams(location.search).get("who");
if (!pick && who) { $("who").value = who; check({ id: "free", from: "This agent", amount: 20, currency: "USDC", msg: "A request you pasted yourself.", who }); }

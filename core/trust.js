// The trust rule: turns what the Agent Registry says about an agent into one verdict in plain words.
// Pure function, no network: the same input always gives the same verdict, so it can be tested.

/** Above this amount (in the request's own currency) even a verified agent needs the family's yes. */
export const FAMILY_LIMIT = 50;
/** An agent registered less than this many days ago is called "new" out loud. */
export const NEW_AGENT_DAYS = 7;

const short = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a ?? "");

/**
 * @param {{ from: string, amount: number, currency: string, payee?: string }} request  what is being asked
 * @param {{ kind: string, linked: boolean|null, badge: string|null, check: any }} found  result of registry.lookUp
 * @param {{ now?: number, registeredAt?: string|null }} [ctx]
 * @returns {{ verdict: "STOP"|"ASK"|"OK", headline: string, say: string, reasons: {id:string, ok:boolean, text:string}[], owner: string|null }}
 */
export function judge(request, found, ctx = {}) {
  const reasons = [];
  const add = (id, ok, text) => reasons.push({ id, ok, text });
  const out = (verdict, headline, say) => ({ verdict, headline, say, reasons, owner: found.check?.on_chain?.owner_account ?? null });
  const who = request.from || "This agent";
  const c = found.check;

  // 1. Nobody answers for it.
  if (found.kind === "solana" && found.linked === false) {
    add("not_linked", false, `No registered agent has linked the address ${short(found.asked)}.`);
    return out("STOP", "Nobody answers for this agent",
      `${who} is asking for money, but no registered owner stands behind the address it wants paid. Do not send.`);
  }
  if (!c && !found.asked) {
    add("no_badge", false, "It showed no badge at all.");
    return out("STOP", "Nobody answers for this agent",
      `${who} is asking for money and shows nothing that says who stands behind it. Do not send.`);
  }
  if (!c) {
    add("not_a_badge", false, "What it showed is not a Concordium badge.");
    return out("STOP", "This badge is not real",
      `${who} showed a badge that does not exist. Do not send.`);
  }
  if (!c.checks?.on_chain_agent_found) {
    add("not_registered", false, "The Agent Registry has no record of this badge.");
    return out("STOP", "Nobody answers for this agent",
      `${who} showed a badge, but the registry has no record of it. Do not send.`);
  }
  add("registered", true, `Registered in the Concordium Agent Registry (agent #${c.token_id}).`);

  // 2. Its owner switched it off.
  if (!c.checks.status_active) {
    add("revoked", false, "Its owner revoked it.");
    return out("STOP", "This agent was switched off",
      `${who} was registered once, but its owner switched it off. Someone may be using its name. Do not send.`);
  }
  add("active", true, "Active on chain.");

  // 3. The card it shows is not the card its owner signed for.
  if (!c.checks.card_fetched) {
    add("card_missing", false, "Its public card cannot be read.");
    return out("STOP", "This agent hides who it is",
      `${who} is registered, but the public card that says what it does cannot be read. Do not send.`);
  }
  if (!c.checks.hash_matches_on_chain) {
    add("card_changed", false, "Its public card was changed after its owner registered it.");
    return out("STOP", "This agent changed its story",
      `${who} is registered, but its public card is not the one its owner registered. Do not send.`);
  }
  add("card_intact", true, "Its public card is exactly the one pinned on chain.");

  // 4. The badge inside the card does not point back to this agent and this owner.
  //    The identity link is part of it: the badge must name the registry as verifier and its verify link
  //    must point at this very agent. A field the registry did not send is not counted against the agent.
  const linkOk = c.checks.verification_present !== false && c.checks.verify_url_matches !== false;
  const badgeOk = c.badge_valid === true && linkOk;
  if (!badgeOk) {
    const why = (c.issues ?? []).filter((i) => i.severity === "error").map((i) => i.message).join("; ")
      || (linkOk ? "the badge block is incomplete" : "its verify link does not point to this agent's own registry check");
    add("badge_incomplete", false, `Its badge does not check out: ${why}.`);
    return out("ASK", "Registered, but its badge is incomplete",
      `${who} is registered and its card is intact, but its badge does not fully check out. Ask your family before you send.`);
  }
  add("badge_valid", true, `Verified by Concordium: the account ${short(c.on_chain.owner_account)} answers for it.`);
  if (c.checks.verification_present && c.checks.verify_url_matches) {
    add("identity_link", true, "Its badge's verify link leads to this agent's own registry check, and the owner is a Concordium account, which is opened from an identity issued by an identity provider.");
  }

  // 5. A badge can be copied: the money must go to the address this agent registered or linked.
  if (found.linked === false) {
    add("wrong_wallet", false, `The money would go to ${short(found.payTo ?? found.asked)}, which is not the wallet this agent registered.`);
    return out("STOP", "This badge belongs to someone else",
      `${who} showed a real badge, but the money would go to a different wallet than the one that agent registered. Do not send.`);
  }
  if (found.linked === true) add("key_linked", true, found.kind === "solana"
    ? "The address to be paid is linked to this agent with its own signature."
    : "The address to be paid is the wallet this agent registered.");
  else add("key_not_checked", false, "It showed a badge, but the address to be paid was not checked against it.");

  // 6. A verified owner is not the same as a safe payment: new agents and large amounts go to the family.
  const ageDays = ctx.registeredAt ? ((ctx.now ?? Date.now()) - Date.parse(ctx.registeredAt)) / 86400000 : null;
  const isNew = ageDays !== null && ageDays < NEW_AGENT_DAYS;
  if (isNew) add("new_agent", false, `Registered ${Math.max(0, Math.floor(ageDays))} day(s) ago.`);
  const large = request.amount > FAMILY_LIMIT;
  if (large) add("large_amount", false, `${request.amount} ${request.currency} is above your limit of ${FAMILY_LIMIT}.`);

  if (found.linked !== true) {
    return out("ASK", "Real badge, but is it theirs?",
      `The badge ${who} showed is real, but anyone can copy a badge. Ask your family before you send.`);
  }
  if (isNew || large) {
    return out("ASK", "A verified owner answers for this agent",
      `A registered owner answers for ${who}. ${large ? "The amount is above your limit" : "It is a new agent"}, so your family decides.`);
  }
  return out("OK", "A verified owner answers for this agent",
    `A registered owner answers for ${who}, and the amount is within your limit. You can send.`);
}

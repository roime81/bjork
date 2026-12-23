import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import {
  check,
  env,
  origin,
  settings,
  one,
  run,
  audit,
  tx,
  entitled,
} from "./store.mjs";
export const enabled = () =>
  !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
function stripe() {
  check(enabled(), 503, "Payments have not been configured");
  return new Stripe(env.STRIPE_SECRET_KEY, {
    timeout: 12000,
    maxNetworkRetries: 1,
  });
}
export async function onboard(u) {
  const client = stripe();
  let account = u.account;
  if (!account) {
    const a = await client.accounts.create(
      {
        type: "express",
        country: env.SELLER_COUNTRY || "MY",
        capabilities: { transfers: { requested: true } },
      },
      { idempotencyKey: "account-" + u.id },
    );
    account = a.id;
    run("UPDATE users SET account=? WHERE id=?", account, u.id);
    audit(u.id, "connect", account);
  }
  const url = origin() + "/#studio";
  return {
    url: (
      await client.accountLinks.create({
        account,
        refresh_url: url,
        return_url: url,
        type: "account_onboarding",
      })
    ).url,
  };
}
export async function ready(account) {
  check(account, 409, "Connect a Stripe account first");
  const a = await stripe().accounts.retrieve(account);
  check(
    a.payouts_enabled && a.capabilities?.transfers === "active",
    409,
    "Complete Stripe onboarding first",
  );
}
export async function buy(u, p) {
  check(settings().sales && p?.state === "live", 409, "Sales unavailable");
  check(!entitled(u, p), 409, "Already acquired");
  const oid = randomUUID();
  if (!p.price) {
    tx(() => {
      run(
        "INSERT INTO orders(id,uid,pid,amount,status) VALUES(?,?,?,0,'paid')",
        oid,
        u.id,
        p.id,
      );
      audit(u.id, "acquire", p.id);
    });
    return {};
  }
  const account = one(
    "SELECT account FROM users WHERE id=? AND blocked=0",
    p.owner,
  )?.account;
  await ready(account);
  const order = tx(() => {
    const existing = one(
      "SELECT * FROM orders WHERE uid=? AND pid=? AND status IN ('paid','pending')",
      u.id,
      p.id,
    );
    check(existing?.status !== "paid", 409, "Already acquired");
    if (existing) return existing;
    run(
      "INSERT INTO orders(id,uid,pid,amount,destination,status) VALUES(?,?,?,?,?,'pending')",
      oid,
      u.id,
      p.id,
      p.price,
      account,
    );
    audit(u.id, "checkout", oid);
    return one("SELECT * FROM orders WHERE id=?", oid);
  });
  const client = stripe();
  const session = order.checkout
    ? await client.checkout.sessions.retrieve(order.checkout)
    : await client.checkout.sessions.create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          metadata: { order: order.id },
          line_items: [
            {
              price_data: {
                currency: "usd",
                unit_amount: order.amount,
                product_data: { name: p.title },
              },
              quantity: 1,
            },
          ],
          payment_intent_data: { transfer_data: { destination: account } },
          success_url: origin() + "/#library",
          cancel_url: origin() + "/#market",
        },
        { idempotencyKey: order.id },
      );
  run("UPDATE orders SET checkout=? WHERE id=?", session.id, order.id);
  check(
    session.url,
    409,
    "Waiting for payment confirmation. Refresh your library shortly.",
  );
  return { url: session.url };
}
export function applyEvent(e) {
  return tx(() => {
    if (!run("INSERT OR IGNORE INTO events VALUES(?)", e.id).changes) return;
    const s = e.data.object;
    if (
      ["charge.refunded", "charge.dispute.created"].includes(e.type) &&
      s.payment_intent
    ) {
      run("INSERT OR IGNORE INTO revoked VALUES(?)", s.payment_intent);
      run(
        "UPDATE orders SET status='revoked' WHERE intent=?",
        s.payment_intent,
      );
      run(
        "DELETE FROM keys WHERE EXISTS (SELECT 1 FROM orders o WHERE o.intent=? AND o.uid=keys.uid AND o.pid=keys.pid)",
        s.payment_intent,
      );
      audit("stripe", e.type, s.payment_intent);
    }
    if (
      !["checkout.session.completed", "checkout.session.expired"].includes(
        e.type,
      )
    )
      return;
    const o = one("SELECT * FROM orders WHERE id=?", s.metadata?.order || "");
    if (!o || o.status !== "pending") return;
    check(o.checkout === s.id, 409, "Checkout not yet associated");
    if (e.type.endsWith("expired")) {
      run("UPDATE orders SET status='expired' WHERE id=?", o.id);
      return;
    }
    check(
      s.mode === "payment" &&
        s.currency === "usd" &&
        s.amount_total === o.amount &&
        s.payment_status === "paid" &&
        typeof s.payment_intent === "string",
    );
    const status = one("SELECT 1 FROM revoked WHERE intent=?", s.payment_intent)
      ? "revoked"
      : "paid";
    run(
      "UPDATE orders SET status=?,intent=? WHERE id=?",
      status,
      s.payment_intent,
      o.id,
    );
    audit("stripe", status, o.id);
  });
}
export function webhook(raw, sig) {
  const client = stripe();
  let event;
  try {
    event = client.webhooks.constructEvent(raw, sig, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    check(false, 400, "Invalid signature");
  }
  applyEvent(event);
  return {};
}

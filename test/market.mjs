import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server.js";
import Stripe from "stripe";
import { dispatch } from "../lib/api.mjs";
import { one, run, token, seal, open, origin, env } from "../lib/store.mjs";
import { destination, hosted } from "../lib/gateway.mjs";
import { webhook } from "../lib/billing.mjs";
Object.assign(env, {
  DB_FILE: ":memory:",
  APP_ORIGIN: "https://market.example",
  DATA_KEY: token(),
  STRIPE_SECRET_KEY: "sk_test_dummy",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
});
async function call(path, body, cookie = "", status = 200, extra = {}) {
  const req = new NextRequest(origin() + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      origin: origin(),
      cookie,
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await dispatch(req, { params: { path: path.split("/") } });
  const data = await res.json();
  assert.equal(res.status, status, path + " " + JSON.stringify(data));
  return { data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
test("independent approval, scoped access, trials, suspension and reporting", async () => {
  const register = async (name) =>
    (
      await call("register", {
        email: name + "@example.org",
        name,
        password: "a long test password",
      })
    ).cookie;
  const seller = await register("seller"),
    buyer = await register("buyer"),
    admin = await register("admin");
  run("UPDATE users SET role='admin' WHERE name='admin'");
  const publish = {
    title: "Airports",
    kind: "API",
    category: "Travel",
    description: "IATA",
    mode: "hosted",
    price: 0,
    data: { KUL: "Kuala Lumpur" },
    example: { key: "KUL" },
  };
  await call("publish", publish, seller, 403, {
    origin: "https://foreign.example",
  });
  await call("publish", publish, seller);
  const { id, owner } = one("SELECT * FROM products");
  assert.equal((await call("state")).data.products.length, 0);
  await call("approve", { id }, seller, 403);
  await call("approve", { id }, admin);
  assert.ok(
    !JSON.stringify((await call("state")).data).includes("Kuala Lumpur"),
  );
  for (let i = 0; i < 3; i++)
    assert.equal(
      (await call("test", { id, body: publish.example }, buyer)).data.result,
      "Kuala Lumpur",
    );
  await call("test", { id, body: publish.example }, buyer, 429);
  await call("key", { id, label: "client" }, buyer, 403);
  await call("buy", { id }, buyer);
  await call("buy", { id }, buyer, 409);
  const {
    data: { key },
  } = await call("key", { id, label: "client" }, buyer);
  const access = { Authorization: "Bearer " + key };
  await call("v1/other", publish.example, "", 401, access);
  await call("v1/" + id, publish.example, "", 200, access);
  const ref = (await call("state", undefined, buyer)).data.keys[0].ref;
  await call("revoke", { id: ref }, seller, 404);
  await call("revoke", { id: ref }, buyer);
  await call("v1/" + id, publish.example, "", 401, access);
  assert.equal(
    (await call("reports", undefined, seller)).data.usage[0].requests,
    4,
  );
  await call("pause", { id }, seller);
  assert.equal(
    (await call("state", undefined, buyer)).data.products[0].state,
    "paused",
  );
  await call("revise", { ...publish, id }, buyer, 403);
  await call("revise", { ...publish, id }, seller);
  await call("approve", { id }, admin);
  await call("block", { id: owner }, admin);
  await call("reports", undefined, seller, 401);
  await call("test", { id, body: publish.example }, buyer, 404);
  assert.throws(() => run("DELETE FROM audit"));
});
test("hosted MCP lifecycle and tool execution", () => {
  const rpc = (method, params) =>
    hosted(
      { kind: "MCP", title: "Example" },
      { a: 12 },
      { jsonrpc: "2.0", id: 1, method, params },
    );
  assert.ok(rpc("initialize").result.capabilities.tools);
  assert.equal(rpc("tools/list").result.tools[0].name, "lookup");
  assert.equal(
    rpc("tools/call", { name: "lookup", arguments: { key: "a" } }).result
      .content[0].text,
    "12",
  );
  assert.ok(
    rpc("tools/call", { name: "lookup", arguments: { key: "constructor" } })
      .result.isError,
  );
});
test("encrypted config cannot be swapped between products and unapproved destinations fail", () => {
  const box = seal({ secret: "protected" }, "one");
  assert.equal(open(box, "one").secret, "protected");
  assert.throws(() => open(box, "two"));
  env.UPSTREAM_HOSTS = "api.example";
  for (const url of [
    "http://api.example",
    "https://localhost",
    "https://api.example:8443",
    "https://api.example@other.example",
  ])
    assert.throws(() => destination(url));
  assert.equal(destination("https://api.example/lookup").pathname, "/lookup");
});
test("signed checkout is amount-bound, replay-safe and revoked by refund", () => {
  const stripe = new Stripe(env.STRIPE_SECRET_KEY);
  const deliver = (id, type, object) => {
    const payload = JSON.stringify({ id, type, data: { object } });
    webhook(
      payload,
      stripe.webhooks.generateTestHeaderString({
        payload,
        secret: env.STRIPE_WEBHOOK_SECRET,
      }),
    );
  };
  assert.throws(() => webhook("{}", "forged"));
  run(
    "INSERT INTO users(id,email,name) VALUES('payer','payer@example.org','Payer')",
  );
  run(
    "INSERT INTO products(id,owner,price) VALUES('paid-product','payer',500)",
  );
  run(
    "INSERT INTO orders(id,uid,pid,amount,status,checkout) VALUES('order','payer','paid-product',500,'pending','cs_1')",
  );
  const s = {
    id: "cs_1",
    mode: "payment",
    payment_status: "paid",
    payment_intent: "pi_1",
    metadata: { order: "order" },
    currency: "usd",
    amount_total: 500,
  };
  const pay = "checkout.session.completed";
  assert.throws(() => deliver("bad", pay, { ...s, amount_total: 1 }));
  deliver("ok", pay, s);
  deliver("ok", pay, s);
  const status = () => one("SELECT status FROM orders WHERE id='order'").status;
  assert.equal(status(), "paid");
  deliver("refund", "charge.refunded", { payment_intent: "pi_1" });
  assert.equal(status(), "revoked");
});

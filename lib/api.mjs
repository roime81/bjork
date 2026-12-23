import { z } from "zod";
import { randomUUID } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import {
  check,
  env,
  origin,
  one,
  all,
  run,
  tx,
  limit,
  settings,
  audit,
  digest,
  token,
  password,
  member,
  seal,
  entitled,
} from "./store.mjs";
import { destination, invoke } from "./gateway.mjs";
import { buy, onboard, ready, enabled, webhook } from "./billing.mjs";

const text = (n) => z.string().trim().min(1).max(n);
const email = z.email().max(254).toLowerCase();
const pass = z.string().min(12).max(128);
const record = z.record(z.string(), z.unknown());
const listing = z.object({
  title: text(70),
  kind: z.enum(["API", "MCP"]),
  category: text(30),
  description: text(1600),
  price: z
    .number()
    .int()
    .min(0)
    .max(1000000)
    .refine((n) => !n || n >= 100),
  example: record,
  mode: z.enum(["hosted", "proxy"]),
  data: record.optional(),
  url: text(512).optional(),
  secret: z
    .string()
    .max(2048)
    .regex(/^[ -~]*$/)
    .optional(),
});
const secure = () => origin().startsWith("https:");
const cookie = (name, v, age) =>
  name +
  "=" +
  v +
  "; Max-Age=" +
  age +
  "; HttpOnly; Path=/; SameSite=Lax" +
  (secure() ? "; Secure" : "");
const google = () => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const json = (v, status = 200) =>
  v === undefined
    ? new Response(null, { status: 202 })
    : Response.json(v, { status });
function login(u, redirect = false) {
  check(!u.blocked, 403, "Account suspended");
  const sid = token();
  run("INSERT INTO sessions VALUES(?,?,unixepoch()+43200)", digest(sid), u.id);
  audit(u.id, "login");
  const response = redirect
    ? new Response(null, { status: 303, headers: { Location: origin() } })
    : json({});
  response.headers.append("Set-Cookie", cookie("bjork", sid, 43200));
  if (redirect) response.headers.append("Set-Cookie", cookie("oauth", "", 0));
  return response;
}
async function oauth(req, action) {
  check(google(), 503, "Google sign-in is disabled");
  const client = new OAuth2Client(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    origin() + "/api/callback",
  );
  if (action === "google") {
    const state = token();
    return new Response(null, {
      status: 302,
      headers: {
        Location: client.generateAuthUrl({
          scope: ["openid", "email", "profile"],
          state,
        }),
        "Set-Cookie": cookie("oauth", state, 600),
      },
    });
  }
  const q = new URL(req.url).searchParams;
  check(
    q.get("state") &&
      q.get("state") === req.cookies.get("oauth")?.value &&
      q.get("code"),
    403,
    "Invalid sign-in state",
  );
  const { tokens } = await client.getToken(q.get("code"));
  const profile = (
    await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.GOOGLE_CLIENT_ID,
    })
  ).getPayload();
  check(profile?.email_verified && profile.sub, 403, "Verified email required");
  const addr = email.parse(profile.email);
  let u = one("SELECT * FROM users WHERE google=?", profile.sub);
  if (!u) {
    check(
      !one("SELECT 1 FROM users WHERE email=?", addr),
      409,
      "Use your existing password login",
    );
    const id = randomUUID();
    run(
      "INSERT INTO users(id,email,name,google) VALUES(?,?,?,?)",
      id,
      addr,
      (profile.name || "Member").slice(0, 60),
      profile.sub,
    );
    audit(id, "register.google");
    u = one("SELECT * FROM users WHERE id=?", id);
  }
  return login(u, true);
}
function dashboard(u) {
  const admin = u?.role === "admin",
    uid = u?.id || "";
  const products = all(
    `SELECT p.id,p.title,p.kind,p.category,p.description,p.price,p.example,p.mode,p.host,CASE WHEN u.blocked=1 THEN 'suspended' ELSE p.state END AS state,p.featured,p.created,u.name AS seller,p.owner=? AS mine,
 EXISTS(SELECT 1 FROM orders o WHERE o.pid=p.id AND o.uid=? AND o.status='paid') AS owned
 FROM products p JOIN users u ON u.id=p.owner WHERE (p.state='live' AND u.blocked=0) OR p.owner=? OR EXISTS(SELECT 1 FROM orders o WHERE o.uid=? AND o.pid=p.id AND o.status='paid') OR ? ORDER BY p.featured DESC,p.created DESC,p.rowid DESC`,
    uid,
    uid,
    uid,
    uid,
    +admin,
  );
  return {
    products,
    google: google(),
    billing: enabled(),
    policy: settings(),
    user: u
      ? {
          name: u.name,
          email: u.email,
          role: u.role,
          local: !!u.pass,
          connected: !!u.account,
        }
      : null,
    keys: u
      ? all(
          "SELECT label,pid,created,substr(hash,1,16) AS ref FROM keys WHERE uid=?",
          uid,
        )
      : [],
    users: admin
      ? all(
          "SELECT id,email,name,role,blocked FROM users ORDER BY created DESC",
        )
      : [],
  };
}
function reports(u) {
  const admin = +(u.role === "admin");
  const scope = [u.id, u.id, admin];
  return {
    usage: all(
      `SELECT p.title,count(*) AS requests,sum(c.code>=400) AS errors,round(avg(c.ms)) AS latency FROM calls c JOIN products p ON p.id=c.pid WHERE (c.uid=? OR p.owner=? OR ?) AND c.at>=unixepoch()-2592000 GROUP BY p.id ORDER BY requests DESC`,
      ...scope,
    ),
    calls: all(
      "SELECT p.title,c.at,c.code,c.ms FROM calls c JOIN products p ON p.id=c.pid WHERE c.uid=? OR p.owner=? OR ? ORDER BY c.id DESC LIMIT 200",
      ...scope,
    ),
    orders: all(
      "SELECT p.title,o.amount,o.status,o.created,o.id,CASE WHEN o.uid=? THEN 'Purchase' ELSE 'Sale' END AS direction FROM orders o JOIN products p ON p.id=o.pid WHERE o.uid=? OR p.owner=? OR ? ORDER BY o.rowid DESC LIMIT 500",
      u.id,
      ...scope,
    ),
    audit: all(
      "SELECT * FROM audit WHERE actor=? OR ? ORDER BY seq DESC LIMIT 200",
      u.id,
      admin,
    ),
  };
}
async function action(name, b, u, session) {
  const id = typeof b.id === "string" ? b.id : "";
  const p = one(
    "SELECT p.* FROM products p JOIN users u ON p.owner=u.id WHERE p.id=? AND u.blocked=0",
    id,
  );
  const admin = u.role === "admin";
  if (name === "logout" || name === "revokeSessions") {
    if (name === "logout") run("DELETE FROM sessions WHERE hash=?", session);
    else run("DELETE FROM sessions WHERE uid=?", u.id);
    audit(u.id, name);
    const response = json({});
    response.headers.append("Set-Cookie", cookie("bjork", "", 0));
    return response;
  }
  if (name === "profile") {
    run("UPDATE users SET name=? WHERE id=?", text(60).parse(b.name), u.id);
    audit(u.id, "profile");
    return json({});
  }
  if (name === "password") {
    limit("pw:" + u.id, 5, 900);
    check(
      u.pass && (await password(pass.parse(b.current), u.pass)),
      403,
      "Invalid password",
    );
    const hash = await password(pass.parse(b.password));
    tx(() => {
      check(
        run("UPDATE users SET pass=? WHERE id=? AND pass=?", hash, u.id, u.pass)
          .changes,
        409,
      );
      run("DELETE FROM sessions WHERE uid=?", u.id);
      audit(u.id, "password");
    });
    return json({});
  }
  if (name === "connect") return json(await onboard(u));
  if (name === "publish" || name === "revise") {
    const revision = name === "revise";
    if (revision)
      check(
        p?.owner === u.id && p.state !== "live",
        403,
        "Pause a live listing before replacing its configuration",
      );
    limit("publish:" + u.id, 15, 3600);
    check(settings().publishing, 403, "Submissions paused");
    const x = listing.parse(b);
    const pid = revision ? p.id : randomUUID();
    if (revision)
      check(
        x.kind === p.kind,
        409,
        "Protocol changes require a separate listing",
      );
    let host = "";
    if (x.mode === "proxy") host = destination(x.url).hostname;
    else
      check(
        x.data && Object.keys(x.data).length,
        400,
        "Provide a nonempty JSON object",
      );
    if (x.price) await ready(u.account);
    const config = seal(
      x.mode === "proxy" ? { url: x.url, secret: x.secret } : { data: x.data },
      pid,
    );
    tx(() => {
      if (revision) {
        check(
          run(
            "UPDATE products SET title=?,category=?,description=?,example=?,price=?,mode=?,host=?,config=?,state='pending',featured=0 WHERE id=? AND owner=? AND state!='live'",
            x.title,
            x.category,
            x.description,
            JSON.stringify(x.example),
            x.price,
            x.mode,
            host,
            config,
            pid,
            u.id,
          ).changes,
          409,
        );
        audit(u.id, "revise", pid);
        return;
      }
      run(
        "INSERT INTO products(id,owner,title,kind,category,description,example,price,mode,host,config) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        pid,
        u.id,
        x.title,
        x.kind,
        x.category,
        x.description,
        JSON.stringify(x.example),
        x.price,
        x.mode,
        host,
        config,
      );
      audit(u.id, "submit", pid);
    });
    return json({});
  }
  if (name === "buy") return json(await buy(u, p));
  if (name === "test")
    return json({ result: await invoke(u, p, record.parse(b.body), false) });
  if (name === "key") {
    check(
      p?.state === "live" && entitled(u, p),
      403,
      "Acquire this listing first",
    );
    limit("keys:" + u.id, 20);
    const key = "bj_" + token();
    run(
      "INSERT INTO keys(hash,uid,pid,label) VALUES(?,?,?,?)",
      digest(key),
      u.id,
      id,
      text(60).parse(b.label),
    );
    audit(u.id, "key.create", id);
    return json({ key });
  }
  if (name === "revoke") {
    check(
      /^[a-f0-9]{16}$/.test(id) &&
        run("DELETE FROM keys WHERE uid=? AND substr(hash,1,16)=?", u.id, id)
          .changes,
      404,
    );
    audit(u.id, "key.revoke", id);
    return json({});
  }
  if (name === "pause" && p?.owner === u.id && p.state === "live") {
    run("UPDATE products SET state='paused',featured=0 WHERE id=?", id);
    audit(u.id, name, id);
    return json({});
  }
  check(admin, 403, "Administrator required");
  tx(() => {
    if (["approve", "reject", "pause", "feature"].includes(name)) {
      check(p, 404, "Listing unavailable");
      if (name === "feature") {
        check(p.state === "live");
        run("UPDATE products SET featured=1-featured WHERE id=?", id);
      } else {
        check(
          name !== "approve" || p.owner !== u.id,
          403,
          "Another administrator must approve your listing",
        );
        run(
          "UPDATE products SET state=?,featured=0 WHERE id=?",
          { approve: "live", reject: "rejected", pause: "paused" }[name],
          id,
        );
      }
    } else if (name === "block") {
      check(
        id !== u.id &&
          run(
            "UPDATE users SET blocked=1-blocked WHERE id=? AND role!='admin'",
            id,
          ).changes,
        403,
      );
      run("DELETE FROM sessions WHERE uid=?", id);
      run("DELETE FROM keys WHERE uid=?", id);
    } else if (name === "policy") {
      const policy = z
        .object({
          trials: z.number().int().min(0).max(100),
          sales: z.boolean(),
          publishing: z.boolean(),
        })
        .parse(b);
      for (const [k, v] of Object.entries(policy))
        run("UPDATE settings SET value=? WHERE name=?", +v, k);
      audit(u.id, name, JSON.stringify(policy));
      return;
    } else check(false, 404);
    audit(u.id, name, id);
  });
  return json({});
}

async function read(req, max) {
  const chunks = [];
  let size = 0;
  if (req.body)
    for await (const c of req.body) {
      size += c.length;
      check(size <= max, 413, "Request too large");
      chunks.push(c);
    }
  return Buffer.concat(chunks).toString();
}
async function handle(req, path) {
  const [name, pid] = path;
  if (name === "health") {
    one("SELECT 1");
    return json({ ok: true });
  }
  const session = digest(req.cookies.get("bjork")?.value || "");
  const u = member(session);
  const ip =
    env.TRUST_PROXY === "1"
      ? req.headers.get("x-real-ip") || "unknown"
      : "shared";
  if (req.method === "GET") {
    if (name === "state") return json(dashboard(u));
    if (name === "reports") {
      check(u, 401);
      return json(reports(u));
    }
    if (name === "google" || name === "callback") {
      limit("oauth:" + ip, 60);
      return oauth(req, name);
    }
    check(false, 405);
  }
  if (name === "webhook")
    return json(
      webhook(await read(req, 1048576), req.headers.get("stripe-signature")),
    );
  const from = req.headers.get("origin");
  if (name === "v1") check(!from || from === origin(), 403);
  else check(from === origin(), 403, "Origin rejected");
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
  );
  const raw = await read(req, 131072);
  let b;
  try {
    b = record.parse(JSON.parse(raw));
  } catch {
    check(false, 400, "Invalid JSON object");
  }
  if (name === "v1") {
    const auth = req.headers.get("authorization") || "";
    check(pid && auth.startsWith("Bearer "), 401, "Bearer key required");
    const caller = one(
      "SELECT u.* FROM keys k JOIN users u ON u.id=k.uid WHERE k.hash=? AND k.pid=? AND u.blocked=0",
      digest(auth.slice(7)),
      pid,
    );
    check(caller, 401, "Invalid key");
    return json(
      await invoke(
        caller,
        one(
          "SELECT p.* FROM products p JOIN users u ON u.id=p.owner WHERE p.id=? AND u.blocked=0",
          pid,
        ),
        b,
        true,
      ),
    );
  }
  if (name === "login" || name === "register") {
    const addr = email.parse(b.email),
      value = pass.parse(b.password);
    limit("access:" + ip, 30, 900);
    limit("email:" + digest(addr), 8, 900);
    if (name === "register") {
      const display = text(60).parse(b.name),
        hash = await password(value),
        id = randomUUID();
      check(
        run(
          "INSERT OR IGNORE INTO users(id,email,name,pass) VALUES(?,?,?,?)",
          id,
          addr,
          display,
          hash,
        ).changes,
        409,
        "Email unavailable",
      );
      audit(id, "register");
      return login({ id });
    }
    const user = one("SELECT * FROM users WHERE email=?", addr);
    const match = await password(value, user?.pass);
    if (!user?.pass || match !== true) {
      audit(user?.id || "anonymous", "login.failed");
      check(false, 401, "Invalid email or password");
    }
    check(memberCurrent(user), 401);
    return login(user);
  }
  check(u, 401, "Sign in first");
  limit("manage:" + u.id, 120);
  return action(name, b, u, session);
}
function memberCurrent(u) {
  return one(
    "SELECT 1 FROM users WHERE id=? AND pass=? AND blocked=0",
    u.id,
    u.pass,
  );
}
export async function dispatch(req, ctx) {
  const { path } = await ctx.params;
  let response;
  try {
    response = await handle(req, path);
  } catch (e) {
    const status = e instanceof z.ZodError ? 400 : e.httpCode || 500;
    if (status === 500)
      console.error(
        JSON.stringify({ error: e.name, code: e.code || "internal" }),
      );
    response = json(
      {
        error:
          status === 500
            ? "Service error. Check configuration or retry."
            : e instanceof z.ZodError
              ? "Check " +
                (e.issues[0].path.join(".") || "input") +
                " — " +
                e.issues[0].message
              : e.message,
      },
      status,
    );
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}

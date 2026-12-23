import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  randomBytes,
  createHash,
  createCipheriv,
  createDecipheriv,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

export function check(ok, status = 400, message = "Invalid request") {
  if (!ok) throw Object.assign(new Error(message), { httpCode: status });
}
export const token = () => randomBytes(32).toString("base64url");
export const digest = (s) => createHash("sha256").update(s).digest("hex");
export const env = process.env;
export const origin = () => env.APP_ORIGIN || "http://localhost:3000";
export function master() {
  const key = Buffer.from(env.DATA_KEY || "", "base64");
  check(key.length === 32, 503, "Configure DATA_KEY");
  return key;
}
export function seal(data, id) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", master(), iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([
    cipher.update(JSON.stringify(data)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
export function open(data, id) {
  const buf = Buffer.from(data, "base64"),
    cipher = createDecipheriv("aes-256-gcm", master(), buf.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString(),
  );
}
export async function password(value, encoded) {
  const [salt, expected] = (encoded || token()).split(".");
  const buf = await promisify(scrypt)(value, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 160 * 1024 * 1024,
  });
  return expected
    ? timingSafeEqual(buf, Buffer.from(expected, "hex"))
    : salt + "." + buf.toString("hex");
}

let db;
export function connect() {
  if (db) return db;
  master();
  if (env.NODE_ENV === "production")
    check(
      origin().startsWith("https://") && new URL(origin()).origin === origin(),
      503,
      "Set HTTPS APP_ORIGIN",
    );
  const file = env.DB_FILE || "data/bjork.sqlite";
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const instance = new DatabaseSync(file);
  instance.exec(`
 PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,pass TEXT,google TEXT UNIQUE,role TEXT DEFAULT 'member',blocked INTEGER DEFAULT 0,account TEXT,created INTEGER DEFAULT(unixepoch()));
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,uid TEXT REFERENCES users,expires INTEGER);
 CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,owner TEXT REFERENCES users,title TEXT,kind TEXT,category TEXT,description TEXT,example TEXT,price INTEGER,mode TEXT,host TEXT,config TEXT,state TEXT DEFAULT 'pending',featured INTEGER DEFAULT 0,created INTEGER DEFAULT(unixepoch()));
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,uid TEXT REFERENCES users,pid TEXT REFERENCES products,amount INTEGER,destination TEXT,status TEXT,checkout TEXT UNIQUE,intent TEXT UNIQUE,created INTEGER DEFAULT(unixepoch()));
 CREATE UNIQUE INDEX IF NOT EXISTS active ON orders(uid,pid) WHERE status in ('paid','pending');
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS revoked(intent TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS keys(hash TEXT PRIMARY KEY,uid TEXT REFERENCES users,pid TEXT REFERENCES products,label TEXT,created INTEGER DEFAULT(unixepoch()));
 CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY,actor TEXT,action TEXT,target TEXT,at INTEGER DEFAULT(unixepoch()));
 CREATE TRIGGER IF NOT EXISTS preserve BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable');END;
 CREATE TRIGGER IF NOT EXISTS frozen BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable');END;
 CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY,uid TEXT,pid TEXT,code INTEGER,ms INTEGER,at INTEGER DEFAULT(unixepoch()));
 CREATE INDEX IF NOT EXISTS usage ON calls(uid,pid,at);
 CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY,n INTEGER,until INTEGER);
 CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY,value INTEGER);
 INSERT OR IGNORE INTO settings VALUES('publishing',1),('trials',3),('sales',1);
 `);
  db = instance;
  return db;
}
export const one = (sql, ...args) =>
  connect()
    .prepare(sql)
    .get(...args);
export const all = (sql, ...args) =>
  connect()
    .prepare(sql)
    .all(...args);
export const run = (sql, ...args) =>
  connect()
    .prepare(sql)
    .run(...args);
export function tx(fn) {
  const d = connect();
  d.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    d.exec("COMMIT");
    return result;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
export const audit = (actor, action, target = "") =>
  run(
    "INSERT INTO audit(actor,action,target) VALUES (?,?,?)",
    actor,
    action,
    target,
  );
export const settings = () =>
  Object.fromEntries(
    all("SELECT * FROM settings").map((x) => [x.name, x.value]),
  );
export function limit(name, max, seconds = 60) {
  const now = Math.floor(Date.now() / 1000);
  if (Math.random() < 0.03) {
    run("DELETE FROM limits WHERE until<=?", now);
    run("DELETE FROM sessions WHERE expires<=?", now);
  }
  const { n } = one(
    "INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=CASE WHEN until<=? THEN 1 ELSE n+1 END,until=CASE WHEN until<=? THEN excluded.until ELSE until END RETURNING n",
    name,
    now + seconds,
    now,
    now,
  );
  check(n <= max, 429, "Limit reached. Try again later.");
}
export function member(hash) {
  return one(
    "SELECT u.* FROM users u JOIN sessions s ON s.uid=u.id WHERE s.hash=? AND s.expires>unixepoch() AND u.blocked=0",
    hash,
  );
}
export const entitled = (u, p) =>
  p.owner === u.id ||
  !!one(
    "SELECT 1 FROM orders WHERE uid=? AND pid=? AND status='paid'",
    u.id,
    p.id,
  );

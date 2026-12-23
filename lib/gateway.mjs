import https from "node:https";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { check, env, open, limit, entitled, run, settings } from "./store.mjs";

export function destination(raw) {
  const url = URL.parse(raw);
  check(
    url &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      !url.search &&
      /^[a-z0-9.-]+$/.test(url.hostname) &&
      !ipaddr.isValid(url.hostname) &&
      (env.UPSTREAM_HOSTS || "").split(",").includes(url.hostname),
    400,
    "Use an approved HTTPS host and a path without query parameters.",
  );
  return url;
}
async function forward(config, body) {
  const url = destination(config.url);
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  check(
    addresses.length &&
      addresses.every((a) => ipaddr.parse(a.address).range() === "unicast"),
    502,
    "Unavailable destination",
  );
  return new Promise((resolve, reject) => {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (config.secret) headers.Authorization = "Bearer " + config.secret;
    const req = https.request(
      url,
      {
        agent: false,
        method: "POST",
        family: 4,
        lookup: (_h, _opts, cb) => cb(null, addresses[0].address, 4),
        signal: AbortSignal.timeout(8000),
        headers,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("error", reject);
        if (res.statusCode < 200 || res.statusCode > 299) {
          res.destroy();
          reject(new Error("upstream"));
          return;
        }
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > 262144) res.destroy(new Error("size"));
          else chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString()));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}
export function hosted(p, data, body) {
  function get(input) {
    check(typeof input?.key === "string", 400, "Supply a string key");
    check(Object.hasOwn(data, input.key), 404, "Unknown key");
    return data[input.key];
  }
  if (p.kind === "API") return get(body);
  const { id, method, params } = body;
  check(
    body.jsonrpc === "2.0" && typeof method === "string",
    400,
    "Expected JSON-RPC 2.0",
  );
  if (method === "notifications/initialized" && id === undefined)
    return undefined;
  check(typeof id === "string" || Number.isSafeInteger(id));
  const result = (value) => ({ jsonrpc: "2.0", id, result: value });
  if (method === "initialize")
    return result({
      protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26"].includes(
        params?.protocolVersion,
      )
        ? params.protocolVersion
        : "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: p.title, version: "1.0.0" },
    });
  if (method === "ping") return result({});
  if (method === "tools/list")
    return result({
      tools: [
        {
          name: "lookup",
          description: p.description,
          inputSchema: {
            type: "object",
            properties: { key: { type: "string" } },
            required: ["key"],
          },
        },
      ],
    });
  if (method === "tools/call" && params?.name === "lookup") {
    try {
      return result({
        content: [
          { type: "text", text: JSON.stringify(get(params.arguments)) },
        ],
      });
    } catch {
      return result({
        isError: true,
        content: [{ type: "text", text: "Missing or unknown key" }],
      });
    }
  }
  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: "Unknown method or tool" },
  };
}
export async function invoke(u, p, body, viaKey) {
  check(p && p.state === "live", 404, "Listing unavailable");
  limit("calls:" + u.id, 60);
  if (!entitled(u, p)) {
    check(!viaKey, 403, "Access required");
    limit("trial:" + u.id + ":" + p.id, settings().trials, 86400);
  }
  const start = Date.now();
  let code = 200;
  try {
    const config = open(p.config, p.id);
    const value =
      p.mode === "hosted"
        ? hosted(p, config.data, body)
        : await forward(config, body);
    if (value === undefined) code = 202;
    return value;
  } catch (e) {
    code = e.httpCode || 502;
    check(false, code, e.httpCode ? e.message : "Upstream request failed");
  } finally {
    run(
      "INSERT INTO calls(uid,pid,code,ms) VALUES(?,?,?,?)",
      u.id,
      p.id,
      code,
      Date.now() - start,
    );
  }
}

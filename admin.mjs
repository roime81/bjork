import { connect, run, one, tx, audit, seal } from "./lib/store.mjs";
import { randomUUID } from "node:crypto";
process.loadEnvFile &&
  (() => {
    try {
      process.loadEnvFile();
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  })();
const [, , cmd, id] = process.argv;
connect();
if (cmd === "promote" || cmd === "demote") {
  tx(() => {
    if (
      !run(
        "UPDATE users SET role=? WHERE id=?",
        cmd === "promote" ? "admin" : "member",
        id,
      ).changes
    )
      throw Error("Verify user ID first");
    run("DELETE FROM sessions WHERE uid=?", id);
    audit("operator", cmd, id);
  });
} else if (cmd === "users") {
  console.table(
    connect()
      .prepare(
        "SELECT id,email,role,google IS NOT NULL AS verified_google FROM users",
      )
      .all(),
  );
} else if (cmd === "examples") {
  tx(() => {
    if (one("SELECT 1 FROM users WHERE id='catalog'")) return;
    run(
      "INSERT INTO users(id,name,email) VALUES('catalog','Björk Labs','examples@bjork.invalid')",
    );
    for (const [title, kind, category, description, data] of [
      [
        "Airport Atlas",
        "API",
        "Travel",
        "Look up airport names and cities by IATA code. Includes KUL, SIN and LHR.",
        {
          KUL: { city: "Kuala Lumpur", airport: "Kuala Lumpur International" },
          SIN: { city: "Singapore", airport: "Changi" },
          LHR: { city: "London", airport: "Heathrow" },
        },
      ],
      [
        "HTTP Companion",
        "MCP",
        "Developer tools",
        "Give your agent a guide to HTTP status codes 200, 201, 400, 401, 403, 404, 429 and 500.",
        {
          200: "OK",
          201: "Created",
          400: "Bad Request",
          401: "Unauthorized",
          403: "Forbidden",
          404: "Not Found",
          429: "Too Many Requests",
          500: "Internal Server Error",
        },
      ],
      [
        "Color Index",
        "API",
        "Design",
        "Fetch a named palette with accessible design tokens. Try dusk, forest or marine.",
        {
          dusk: ["#312e81", "#c7d2fe"],
          forest: ["#064e3b", "#a7f3d0"],
          marine: ["#0c4a6e", "#bae6fd"],
        },
      ],
      [
        "Time Zone Finder",
        "MCP",
        "Productivity",
        "Resolve Kuala Lumpur, London and Tokyo city codes to IANA zones using KUL, LON and TYO.",
        { KUL: "Asia/Kuala_Lumpur", LON: "Europe/London", TYO: "Asia/Tokyo" },
      ],
      [
        "Currency Codes",
        "API",
        "Finance",
        "Get ISO currency codes for MY, GB, US and SG from country abbreviations.",
        { MY: "MYR", GB: "GBP", US: "USD", SG: "SGD" },
      ],
      [
        "Format Guide",
        "MCP",
        "Developer tools",
        "Resolve json, csv, xml and pdf extensions to their media types.",
        {
          json: "application/json",
          csv: "text/csv",
          xml: "application/xml",
          pdf: "application/pdf",
        },
      ],
    ]) {
      const pid = randomUUID(),
        key = Object.keys(data)[0];
      const example =
        kind === "API"
          ? { key }
          : {
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: "lookup", arguments: { key } },
            };
      run(
        "INSERT INTO products(id,owner,title,kind,category,description,example,price,mode,host,config,state) VALUES(?,'catalog',?,?,?,?,?,0,'hosted','',?,'live')",
        pid,
        title,
        kind,
        category,
        description,
        JSON.stringify(example),
        seal({ data }, pid),
      );
      audit("operator", "example", pid);
    }
  });
} else throw Error("Use users, promote UUID, demote UUID or examples");

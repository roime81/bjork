"use client";
import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Search,
  Plane,
  Terminal,
  Palette,
  Clock,
  Coins,
  Braces,
  Boxes,
  Plus,
  KeyRound,
  Globe,
  ShieldCheck,
  X,
  Play,
  Copy,
  Check,
  ChartNoAxesCombined,
  Library,
  Settings,
  Store,
  Compass,
  ChevronDown,
  Layers,
  Download,
  LogOut,
} from "lucide-react";
const nav = {
  market: ["Explore", Compass],
  library: ["My library", Library],
  studio: ["Seller studio", Store],
  reports: ["Reports", ChartNoAxesCombined],
  governance: ["Governance", ShieldCheck],
  settings: ["Settings", Settings],
};
const money = (n) => (n ? "$" + (n / 100).toFixed(2) : "Free");
const fmt = (x) => JSON.stringify(x, null, 2);
const date = (n) => new Date(n * 1000).toLocaleString();
async function api(path, body) {
  const res = await fetch(
    "/api/" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function Field({ label, area, ...props }) {
  const Tag = area ? "textarea" : "input";
  return (
    <label>
      {label}
      <Tag required {...props} />
    </label>
  );
}
function Icon({ p }) {
  const icons = new Map(
    Object.entries({
      Travel: [Plane, "blue"],
      "Developer tools": [Terminal, "purple"],
      Design: [Palette, "pink"],
      Productivity: [Clock, "orange"],
      Finance: [Coins, "green"],
    }),
  );
  const [I, color] = icons.get(p.category) || [
    p.kind === "API" ? Braces : Boxes,
    "blue",
  ];
  return (
    <span className={"avatar " + color}>
      <I size={24} />
    </span>
  );
}
function Wave() {
  return (
    <svg
      className="wave"
      viewBox="0 0 800 310"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="fade">
          <stop stopColor="#adadff" stopOpacity="0" />
          <stop offset=".6" stopColor="#bbb1ff" />
          <stop offset="1" stopColor="#76f4dd" />
        </linearGradient>
      </defs>
      {Array.from({ length: 46 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${260 - i * 2} C260 ${340 - i * 8} 300 ${-180 + i * 11} 485 ${100 + i * 4} S710 ${305 - i * 7} 850 ${-55 + i * 4}`}
          stroke="url(#fade)"
          fill="none"
          strokeWidth="1.2"
          opacity=".72"
        />
      ))}
    </svg>
  );
}
function CopyBox({ value }) {
  const [done, set] = useState(false);
  return (
    <div className="copy">
      <code>{value}</code>
      <button
        type="button"
        aria-label="Copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set(true);
            setTimeout(() => set(false), 1600);
          } catch {
            window.prompt("Copy this value", value);
          }
        }}
      >
        {done ? <Check /> : <Copy />}
      </button>
    </div>
  );
}
function Modal({ children, close }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <button className="close" aria-label="Close" onClick={close}>
        <X />
      </button>
      {children}
    </dialog>
  );
}
function Table({ rows }) {
  if (!rows?.length) return <p>No records yet.</p>;
  const keys = Object.keys(rows[0]);
  function download() {
    const cell = (v) =>
      '"' +
      String(v)
        .replace(/^[\s=+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const url = URL.createObjectURL(
      new Blob(
        [
          [keys, ...rows.map((r) => Object.values(r))]
            .map((r) => r.map(cell).join(","))
            .join("\r\n"),
        ],
        { type: "text/csv" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "bjork-report.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <button onClick={download}>
        <Download />
        Export CSV
      </button>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {keys.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {keys.map((k) => (
                  <td key={k}>{String(row[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Publisher({ send, prev }) {
  const [mode, set] = useState(prev?.mode || "hosted"),
    [kind, kindSet] = useState(prev?.kind || "API");
  return (
    <>
      <h2>{prev ? "Revise listing" : "Publish a listing"}</h2>
      {prev && (
        <p>
          Re-enter the full data or upstream credentials. This replaces the
          previous configuration and preserves customer access after approval.
        </p>
      )}
      <p>
        Submit a version for independent review. Examples and descriptions are
        public.
      </p>
      <form onSubmit={(e) => send(e, prev ? "revise" : "publish")}>
        {prev && <input type="hidden" name="id" value={prev.id} />}
        <Field
          name="title"
          defaultValue={prev?.title}
          label="Listing name"
          maxLength={70}
        />
        <div className="row">
          <label>
            Protocol
            <select
              name="kind"
              defaultValue={kind}
              onChange={(e) => kindSet(e.target.value)}
            >
              <option>API</option>
              <option>MCP</option>
            </select>
          </label>
          <label>
            Delivery
            <select
              name="mode"
              defaultValue={mode}
              onChange={(e) => set(e.target.value)}
            >
              <option value="hosted">Hosted lookup</option>
              <option value="proxy">External JSON POST</option>
            </select>
          </label>
        </div>
        <Field
          name="category"
          defaultValue={prev?.category}
          label="Category"
          placeholder="Developer tools"
          maxLength={30}
        />
        <Field
          area
          name="description"
          defaultValue={prev?.description}
          label="Description and usage instructions"
          maxLength={1600}
        />
        {mode === "hosted" ? (
          <Field
            area
            name="data"
            label="JSON dictionary to host"
            defaultValue={prev ? "" : '{"KUL":"Kuala Lumpur"}'}
          />
        ) : (
          <>
            <Field name="url" type="url" label="Approved HTTPS URL" />
            <Field
              name="secret"
              type="password"
              label="Upstream bearer token (optional)"
              required={false}
            />
          </>
        )}
        <Field
          key={kind}
          area
          name="example"
          label="Public example request (JSON)"
          defaultValue={
            prev
              ? fmt(JSON.parse(prev.example))
              : fmt(
                  kind === "API"
                    ? { key: "KUL" }
                    : {
                        jsonrpc: "2.0",
                        id: 1,
                        method: "tools/call",
                        params: { name: "lookup", arguments: { key: "KUL" } },
                      },
                )
          }
        />
        <Field
          name="price"
          label="One-time USD price · 0 for free, otherwise $1 minimum"
          type="number"
          min="0"
          max="10000"
          step=".01"
          defaultValue={prev ? prev.price / 100 : 0}
        />
        <button className="primary">Submit for review</button>
      </form>
    </>
  );
}
export default function Home() {
  const [state, set] = useState({
      products: [],
      keys: [],
      policy: {},
      users: [],
    }),
    [page, go] = useState("market"),
    [modal, show] = useState(""),
    [selected, select] = useState(""),
    [error, fail] = useState(""),
    [notice, say] = useState(""),
    [busy, wait] = useState(false),
    [loaded, load] = useState(false);
  const [q, query] = useState(""),
    [kind, filter] = useState("All"),
    [category, cat] = useState(""),
    [sort, order] = useState("Featured"),
    [body, edit] = useState(""),
    [result, output] = useState(""),
    [secret, reveal] = useState(""),
    [reports, report] = useState({}),
    [tab, switchTo] = useState("usage");
  const { user, products, policy, keys } = state,
    admin = user?.role === "admin";
  const p = products.find((x) => x.id === selected);
  const live = products.filter((x) => x.state === "live");
  const list = live.filter(
    (x) =>
      (kind === "All" || x.kind === kind) &&
      (!category || category === x.category) &&
      [x.title, x.description, x.seller, x.category]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  if (sort === "Price") list.sort((a, b) => a.price - b.price);
  if (sort === "Newest") list.sort((a, b) => b.created - a.created);
  const own = products.filter((x) => x.mine),
    library = products.filter((x) => x.owned);
  function close() {
    show("");
    fail("");
    reveal("");
    output("");
  }
  function navigate(key) {
    close();
    say("");
    go(key);
    location.hash = key;
    window.scrollTo(0, 0);
  }
  async function refresh() {
    const data = await api("state");
    set(data);
    load(true);
  }
  useEffect(() => {
    function route() {
      const key = location.hash.slice(1);
      go(Object.hasOwn(nav, key) ? key : "market");
      close();
    }
    route();
    refresh().catch((e) => fail(e.message));
    addEventListener("hashchange", route);
    return () => removeEventListener("hashchange", route);
  }, []);
  useEffect(() => {
    if (user && page === "reports")
      api("reports")
        .then(report)
        .catch((e) => fail(e.message));
  }, [user, page]);
  function inspect(x) {
    select(x.id);
    edit(fmt(JSON.parse(x.example)));
    show("detail");
    fail("");
    output("");
    reveal("");
  }
  async function act(path, data = {}, msg = "") {
    if (busy) return;
    wait(true);
    fail("");
    say("");
    try {
      const r = await api(path, data);
      if (r.url) {
        location.assign(r.url);
        return;
      }
      if (path === "test") {
        output(fmt(r.result ?? null));
        return;
      }
      if (path === "key") reveal(r.key);
      else if (path !== "revoke") close();
      if (["logout", "password", "revokeSessions"].includes(path)) {
        location.assign("/");
        return;
      }
      await refresh();
      if (path === "buy") navigate("library");
      say(msg);
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  function send(e, name) {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try {
      if (name === "publish" || name === "revise") {
        b.price = Math.round(Number(b.price) * 100);
        b.example = JSON.parse(b.example);
        if (b.mode === "hosted") b.data = JSON.parse(b.data);
      }
      if (name === "policy") {
        b.sales = !!b.sales;
        b.publishing = !!b.publishing;
        b.trials = +b.trials;
      }
      act(
        name,
        b,
        ["publish", "revise"].includes(name)
          ? "Submitted for review."
          : ["profile", "policy"].includes(name)
            ? "Changes saved."
            : "",
      );
    } catch {
      fail("Check your JSON syntax.");
    }
  }
  const sign = () => {
    fail("");
    show("login");
  };
  const newListing = () => (user ? show("publish") : sign());
  const buttons = (x, review) => (
    <div className="actions">
      <button onClick={() => inspect(x)}>View</button>
      {!review && x.state !== "live" && (
        <button
          onClick={() => {
            select(x.id);
            show("revise");
          }}
        >
          Revise
        </button>
      )}
      {review && x.state !== "live" && x.state !== "suspended" && !x.mine ? (
        <button onClick={() => act("approve", { id: x.id })}>Approve</button>
      ) : null}
      {review && x.state === "pending" && (
        <button onClick={() => act("reject", { id: x.id })}>Reject</button>
      )}
      {review && x.state === "live" && (
        <button onClick={() => act("feature", { id: x.id })}>
          {x.featured ? "Unfeature" : "Feature"}
        </button>
      )}
      {x.state === "live" && (
        <button
          onClick={() => {
            if (confirm("Pause access for all customers?"))
              act("pause", { id: x.id });
          }}
        >
          Pause
        </button>
      )}
    </div>
  );
  function management(rows, review = false) {
    return rows.length ? (
      rows.map((x) => (
        <div className="item" key={x.id}>
          <Icon p={x} />
          <div className="grow">
            <strong>{x.title}</strong>
            <small>
              {x.seller} · {x.kind} · {money(x.price)} · {x.state}
            </small>
          </div>
          {buttons(x, review)}
        </div>
      ))
    ) : (
      <p>No listings here yet.</p>
    );
  }
  const cards = (rows) => (
    <div className="grid">
      {rows.map((x) => (
        <button className="card" key={x.id} onClick={() => inspect(x)}>
          <div className="row">
            <Icon p={x} />
            <span className="grow" />
            {x.featured ? <small>Featured</small> : null}
            <span className={"badge " + x.kind}>{x.kind}</span>
          </div>
          <h3>{x.title}</h3>
          <small>by {x.seller}</small>
          <p>{x.description}</p>
          <div className="foot">
            <span>{x.category}</span>
            <b>{x.owned ? "Owned" : money(x.price)}</b>
            <ArrowUpRight />
          </div>
        </button>
      ))}
    </div>
  );
  const feedback = (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
    </>
  );
  const auth = modal === "register" || modal === "login";
  const locked = page !== "market" && !user;
  return (
    <div aria-busy={busy}>
      <header>
        <div className="wrap bar">
          <button className="brand" onClick={() => navigate("market")}>
            <Layers />
            björk
          </button>
          <nav>
            {Object.entries(nav).map(([key, [title, I]]) =>
              key === "settings" ||
              (key === "governance" && !admin) ||
              (!user && key === "reports") ? null : (
                <button
                  key={key}
                  className={page === key ? "active" : ""}
                  onClick={() => navigate(key)}
                >
                  <I />
                  {title}
                </button>
              ),
            )}
          </nav>
          <div className="actions">
            {user ? (
              <button onClick={() => navigate("settings")}>
                <Settings />
                {user.name.slice(0, 13)}
              </button>
            ) : (
              <button className="plain" onClick={sign}>
                Sign in
              </button>
            )}
            <button className="primary" onClick={newListing}>
              <Plus />
              Publish
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {!modal && feedback}
        {page === "market" ? (
          <>
            <section className="hero">
              <Wave />
              <div className="eyebrow">
                <span /> API & MCP MARKETPLACE
              </div>
              <h1>Find your next integration.</h1>
              <p>Explore APIs and MCP servers. Run a request before you buy.</p>
              <div className="search">
                <Search />
                <input
                  aria-label="Search marketplace"
                  placeholder="Search by name, category or publisher"
                  value={q}
                  onChange={(e) => query(e.target.value)}
                />
                {q && (
                  <button onClick={() => query("")} aria-label="Clear search">
                    <X />
                  </button>
                )}
              </div>
            </section>
            <div className="toolbar">
              <div className="tabs">
                {["All", "API", "MCP"].map((k) => (
                  <button
                    className={kind === k ? "selected" : ""}
                    key={k}
                    onClick={() => filter(k)}
                  >
                    {k === "All"
                      ? "All listings"
                      : k === "API"
                        ? "APIs"
                        : "MCP servers"}
                    <em>
                      {live.filter((x) => k === "All" || x.kind === k).length}
                    </em>
                  </button>
                ))}
              </div>
              <div className="actions">
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => cat(e.target.value)}
                >
                  <option value="">All categories</option>
                  {[...new Set(live.map((x) => x.category))].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(e) => order(e.target.value)}
                >
                  <option>Featured</option>
                  <option>Newest</option>
                  <option value="Price">Lowest price</option>
                </select>
              </div>
            </div>
            {cards(list)}
            {!list.length && (
              <div className="empty">
                <Globe />
                <h2>
                  {!loaded
                    ? "Loading catalog…"
                    : live.length
                      ? "No matches"
                      : "Be the first to publish"}
                </h2>
                {live.length ? (
                  <button
                    onClick={() => {
                      query("");
                      filter("All");
                      cat("");
                    }}
                  >
                    Clear filters
                  </button>
                ) : (
                  <button onClick={newListing}>Publish a listing</button>
                )}
              </div>
            )}
          </>
        ) : !loaded ? (
          <p>Loading…</p>
        ) : locked ? (
          <section>
            <h1>{nav[page][0]}</h1>
            <button className="primary" onClick={sign}>
              Sign in to continue
            </button>
          </section>
        ) : (
          <>
            <h1>{nav[page][0]}</h1>
            {page === "library" && (
              <button onClick={() => refresh().catch((e) => fail(e.message))}>
                Refresh purchases
              </button>
            )}
            {page === "library" && (
              <>
                <p>Open a listing to test it or issue an access key.</p>
                {cards(library)}
                {!library.length && (
                  <button onClick={() => navigate("market")}>
                    Explore listings <ArrowRight />
                  </button>
                )}
              </>
            )}
            {page === "studio" && (
              <>
                <section>
                  <h2>Sell on Björk</h2>
                  <p>
                    Host a JSON lookup or publish an approved external endpoint.
                    Connect Stripe to charge a one-time price.
                  </p>
                  <div className="actions">
                    <button className="primary" onClick={newListing}>
                      New listing
                    </button>
                    {state.billing ? (
                      <button onClick={() => act("connect")}>
                        {user.connected
                          ? "Continue onboarding"
                          : "Connect Stripe"}
                      </button>
                    ) : (
                      <small>Paid listings disabled by operator</small>
                    )}
                  </div>
                </section>
                <section>
                  <h2>Your listings</h2>
                  {management(own)}
                </section>
              </>
            )}
            {page === "reports" && (
              <section>
                <div className="tabs">
                  {Object.entries({
                    usage: "Usage · 30 days",
                    orders: "Orders",
                    calls: "Request logs",
                    audit: "Audit trail",
                  }).map(([k, v]) => (
                    <button
                      key={k}
                      className={tab === k ? "selected" : ""}
                      onClick={() => switchTo(k)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <p>
                  Times are local. Amounts are USD cents. Latency is in
                  milliseconds.
                </p>
                <Table
                  rows={reports[tab]?.map((r) =>
                    Object.fromEntries(
                      Object.entries(r).map(([k, v]) => [
                        k,
                        ["created", "at"].includes(k) ? date(v) : v,
                      ]),
                    ),
                  )}
                />
              </section>
            )}
            {page === "governance" && admin && (
              <>
                <section>
                  <h2>Platform controls</h2>
                  <form onSubmit={(e) => send(e, "policy")}>
                    <label>
                      <input
                        type="checkbox"
                        name="publishing"
                        defaultChecked={!!policy.publishing}
                      />{" "}
                      Accept listings
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        name="sales"
                        defaultChecked={!!policy.sales}
                      />{" "}
                      Allow new purchases and free acquisitions
                    </label>
                    <Field
                      name="trials"
                      type="number"
                      min="0"
                      max="100"
                      label="Trial requests per user per listing per 24 hours"
                      defaultValue={policy.trials}
                    />
                    <button>Save policy</button>
                  </form>
                </section>
                <section>
                  <h2>Review queue and catalog</h2>
                  {management(products, true)}
                </section>
                <section>
                  <h2>Accounts</h2>
                  {state.users.map((x) => (
                    <div key={x.id} className="item">
                      <div className="grow">
                        {x.email}
                        <small>
                          {x.id} · {x.role}
                        </small>
                      </div>
                      {x.role !== "admin" && x.id !== "catalog" && (
                        <button
                          onClick={() => {
                            if (confirm("Change access for " + x.email + "?"))
                              act("block", { id: x.id });
                          }}
                        >
                          {x.blocked ? "Restore" : "Suspend"}
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              </>
            )}
            {page === "settings" && (
              <>
                <section>
                  <h2>{user.email}</h2>
                  <form onSubmit={(e) => send(e, "profile")}>
                    <Field
                      name="name"
                      label="Public display name"
                      defaultValue={user.name}
                    />
                    <button>Save profile</button>
                  </form>
                </section>
                <section>
                  <h2>Security</h2>
                  {user.local && (
                    <form onSubmit={(e) => send(e, "password")}>
                      <Field
                        label="Current password"
                        type="password"
                        name="current"
                      />
                      <Field
                        name="password"
                        label="New password (12+ characters)"
                        type="password"
                        minLength={12}
                      />
                      <button>Change password and sign out</button>
                    </form>
                  )}
                  <div className="actions">
                    <button onClick={() => act("logout")}>
                      <LogOut />
                      Sign out
                    </button>
                    <button onClick={() => act("revokeSessions")}>
                      Sign out everywhere
                    </button>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </main>
      {modal && (
        <Modal close={close}>
          {auth && (
            <>
              <h2>
                {modal === "register" ? "Create account" : "Sign in to Björk"}
              </h2>
              {state.google && (
                <a className="google" href="/api/google">
                  Continue with Google
                </a>
              )}
              <form onSubmit={(e) => send(e, modal)}>
                {modal === "register" && (
                  <Field name="name" label="Display name" />
                )}
                <Field label="Email" type="email" name="email" />
                <Field
                  label="Password (12+ characters)"
                  type="password"
                  name="password"
                  minLength={12}
                  maxLength={128}
                />
                <button className="primary">
                  {modal === "register" ? "Create account" : "Sign in"}
                </button>
              </form>
              <button
                className="plain"
                onClick={() => {
                  fail("");
                  show(modal === "register" ? "login" : "register");
                }}
              >
                {modal === "register"
                  ? "Already registered? Sign in"
                  : "Create a new account"}
              </button>
            </>
          )}
          {(modal === "publish" || modal === "revise") && (
            <Publisher send={send} prev={modal === "revise" ? p : null} />
          )}
          {modal === "detail" && p && (
            <>
              <Icon p={p} />
              <h2>{p.title}</h2>
              <small>
                {p.kind} · {p.seller} · {p.host || "Hosted by Björk"} ·{" "}
                {p.state}
              </small>
              <p>{p.description}</p>
              {p.state === "live" && !(p.owned || p.mine) && (
                <button
                  className="primary"
                  onClick={() => (user ? act("buy", { id: p.id }) : sign())}
                >
                  {p.price ? "Buy for " + money(p.price) : "Add to library"}
                </button>
              )}
              <h3>Test console</h3>
              <p>
                {!(p.mine || p.owned)
                  ? policy.trials + " trial calls per 24 hours. "
                  : ""}
                {p.host
                  ? "Sends a live request to " +
                    p.host +
                    ". Avoid sensitive data."
                  : "Send a JSON POST request."}
              </p>
              <textarea
                aria-label="Request body"
                value={body}
                onChange={(e) => edit(e.target.value)}
                rows={7}
              />
              {p.state === "live" && (
                <button
                  onClick={() => {
                    if (!user) return sign();
                    try {
                      output("");
                      act("test", { id: p.id, body: JSON.parse(body) });
                    } catch {
                      fail("Invalid JSON");
                    }
                  }}
                >
                  <Play />
                  {user ? "Run request" : "Sign in to test"}
                </button>
              )}
              {result && <pre>{result}</pre>}
              {(p.owned || p.mine) && p.state === "live" ? (
                <>
                  <h3>Integration</h3>
                  <CopyBox value={location.origin + "/api/v1/" + p.id} />
                  <p>
                    POST with Content-Type application/json and the header{" "}
                    <code>Authorization: Bearer &lt;key&gt;</code>.
                  </p>
                  <form onSubmit={(e) => send(e, "key")}>
                    <input type="hidden" name="id" value={p.id} />
                    <Field
                      name="label"
                      label="Key label"
                      placeholder="Development"
                    />
                    <button>
                      <KeyRound />
                      Create key
                    </button>
                  </form>
                  {secret && (
                    <>
                      <p>Copy now. This key is shown once.</p>
                      <CopyBox value={secret} />
                    </>
                  )}
                  {keys
                    .filter((x) => x.pid === p.id)
                    .map((x) => (
                      <div className="item" key={x.ref}>
                        {x.label}
                        <button
                          onClick={() => {
                            reveal("");
                            act("revoke", { id: x.ref });
                          }}
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                </>
              ) : null}
            </>
          )}
          {feedback}
        </Modal>
      )}
    </div>
  );
}

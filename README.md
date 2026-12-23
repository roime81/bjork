# Björk

A self-hosted API and MCP marketplace for a single Node.js server. Built with Next.js App Router, React, SQLite in WAL mode and Stripe Connect. Use a persistent local disk. This version is intended for staging and controlled pilots.

## Start locally

Use Node 24.13 or newer on the Node 24 release line.

```sh
npm ci
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Put the generated value in DATA_KEY in .env. Keep it out of source control and back it up separately. Leave APP_ORIGIN set to http://localhost:3000 and use that exact address in your browser.

```sh
npm run admin -- examples
npm run dev
```

The optional examples command adds six working, free lookups. No passwords or demo logins are installed. The application creates the database on first use. The CLI loads .env from the current directory. Give both processes the same key and database path.

1. Register a buyer. Open Airport Atlas and run the sample. Add it to the library and generate a key.
2. Create a second account to review listings. Verify its identity separately. Password registration does not verify mailbox ownership. Prefer Google for reviewers.
3. Run the commands below and sign in again. Promotion and demotion invalidate sessions.
4. As the buyer, go to Seller studio and publish a hosted listing. Use a third browser profile if you want separate buyer and seller accounts.
5. As the reviewer, inspect the pending listing under Governance. Approve or reject it. Admins cannot approve their own submissions. Feature a live listing to place it first in Explore.
6. Use Reports to export usage, orders, recent requests or audit history. Usage spans 30 days. Orders show the latest 500. Logs and audit show the latest 200. Administrators see platform-wide records.

```sh
npm run admin -- users
npm run admin -- promote USER_UUID
# To remove privileges
npm run admin -- demote USER_UUID
```

## Integrate

Copy the URL from the library. Issue separate keys per application. Save the secret when it appears. Björk stores only its digest. Revoke it from the listing panel.

```sh
curl "$LISTING_URL" -H "Authorization: Bearer $BJORK_KEY" \
  -H 'Content-Type: application/json' -d '{"key":"KUL"}'
```

Hosted APIs serve JSON dictionaries. Hosted MCP servers implement stateless JSON responses over HTTP POST, including initialize, notifications/initialized, ping, tools/list and tools/call for a lookup tool. Use a client supporting bearer headers. An example tool call follows.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"lookup","arguments":{"key":"KUL"}}}
```

External delivery forwards a JSON POST to one approved HTTPS URL with an optional encrypted bearer token. Set UPSTREAM_HOSTS to comma-separated lowercase DNS names without spaces. Configure a dedicated public host per approved service. Validate ownership, paths and behavior before allowing a host. Redirects, user info, query strings and nonstandard ports are excluded. Only publicly routable IPv4 destinations are intended. Apply a separate outbound firewall to block private and metadata networks.

The console sends real requests. Trial access allows the same request bodies as paid access up to the configured count. Approve only read-only operations suitable for trials or set trials to zero. Each user has a 60 call/minute limit across listings. JSON requests including listing submissions are capped at 128 KiB. Upstream responses are capped at 256 KiB. Streaming, session-based upstream MCP, arbitrary executable uploads and general compute hosting are outside this release.

Pause a listing before revising it. Resubmit all credentials or hosted data. Approval restores use of existing keys and purchases. Suspension disables seller listings and invalidates the suspended account's sessions and keys.

## Provider configuration

### Google

Create a web OAuth client. Register APP_ORIGIN followed by /api/callback as the exact redirect URI. Supply GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET and restart. The server verifies the Google ID token and verified email claim. Accounts with matching local email addresses are never merged automatically. Test success, denial and account conflicts in staging.

### Stripe

Enable Connect and configure STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in test mode first. SELLER_COUNTRY defaults to MY. Confirm country, currency and transfer eligibility with Stripe for your platform. Configure a platform webhook at APP_ORIGIN followed by /api/webhook for these events.

- checkout.session.completed
- checkout.session.expired
- charge.refunded
- charge.dispute.created

Complete Express onboarding in Seller studio. Paid listings use one-time USD card payments and destination transfers with no platform fee configured. Budget for fees and refunds separately. A successful redirect alone grants no access. The signed webhook must confirm the matching session, amount, currency and payment. Refresh the library after delivery. A refund including a partial refund or a dispute revokes access. Handle transfer reversals, dispute resolutions and reconciliation in Stripe. Investigate pending orders and replay missed events before enabling real purchases.

## Deployment

Set APP_ORIGIN to your public HTTPS origin without a trailing slash. Point DNS to the host, open ports 80 and 443 and restrict administrative access. Caddy terminates TLS. The Compose app is internal and trusts the X-Real-IP header overwritten by Caddy. Keep TRUST_PROXY disabled if you expose the app directly.

```sh
docker compose up -d --build
docker compose ps
docker compose exec app node admin.mjs users
docker compose exec app node admin.mjs promote USER_UUID
curl -fsS "$APP_ORIGIN/api/health"
```

Compose mounts the marketplace volume at /app/data. Run one app instance. Do not share SQLite over a network filesystem. Keep the database, WAL files, backups and .env private. Use an encrypted disk. Hosted data and upstream credentials use AES-256-GCM with listing IDs as associated data. Account records, metadata, audit and billing references remain readable to database administrators. Passwords use scrypt. Session cookies last 12 hours.

Back up using SQLite online backup or stop the app and snapshot the whole volume. Restore to an isolated host with the matching DATA_KEY and verify a known lookup. Changing DATA_KEY without re-encrypting existing records makes listings unreadable. Keep the previous image and matching backup for rollback. Reconcile payments after any rollback.

## Verification and launch gates

```sh
npm test
npm run build
npm audit --omit=dev
```

Tests exercise the route handlers with a disposable database and locally signed Stripe fixtures. The GitHub workflow also builds the Docker image. For a production-mode local smoke test use HTTPS through a proxy and set APP_ORIGIN accordingly.

Before public launch, complete provider tests with real staging accounts, configure upstream network isolation and edge throttling, verify restores and secret rotation procedures, load-test concurrency and disk usage, and arrange alerts for payment delivery failures, HTTP errors and storage growth. Audit rows have database update/delete guards. Export them to independent storage for tamper resistance. Define retention and purge procedures. Plan verified local email, account recovery, admin MFA and independent security review before opening registration to the public. Establish seller terms, privacy, tax and refund processes before accepting funds.

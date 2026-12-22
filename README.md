# LendLoop

A tool-lending board for neighbors. Next.js (App Router), Clerk, Convex, n8n, TypeScript.

Built for the Fluence take-home, with an AI coding assistant (Claude Code), as the brief allows.

## Run it locally

You need Node 22+, Docker, a free [Clerk](https://clerk.com) app and a free [Convex](https://convex.dev) account.

1. **Install:** `npm install`
2. **Clerk:** create an app and activate the Convex integration (Clerk dashboard, Integrations). Copy `.env.example` to `.env.local` and fill in the two Clerk keys.
3. **Convex:** in a second terminal, run `npx convex dev`. It stops once to ask for `CLERK_JWT_ISSUER_DOMAIN`:
   ```sh
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
   ```
4. **n8n:**
   ```sh
   npm run n8n:env     # creates n8n/.env with fresh secrets
   npm run n8n:up      # n8n on :5678, local mailbox on :8025
   npm run n8n:setup   # loads credentials and workflows, then activates them
   ```
   Then give Convex the two secrets from `n8n/.env` and the webhook URL:
   ```sh
   npx convex env set CONVEX_TO_N8N_SECRET
   npx convex env set N8N_TO_CONVEX_SECRET
   npx convex env set N8N_WEBHOOK_URL https://<public-n8n-host>/webhook/lendloop-events
   ```
   Both sides must reach each other. With a cloud Convex deployment, expose n8n through a tunnel (`cloudflared tunnel --url http://localhost:5678`) and set `CONVEX_SITE_URL` in `n8n/.env` to `https://<deployment>.convex.site` before `n8n:setup`. With a local Convex backend, `http://127.0.0.1:5678` and the default value work as they are.
5. **App:** `npm run dev`, then open http://localhost:3000

**Demo data:** `npx convex run seed:demo` adds two fictional neighbors, four tools, a pending request and an overdue loan.

**Become admin:** sign in once, then `npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`

**Trigger reminders now:** open "LendLoop: overdue reminders" in n8n and run it from "Run now". Emails land in http://localhost:8025

**Checks:** `npm test`, `npm run typecheck`, `npm run lint`

## Architecture

```
Browser -- Clerk session --> Next.js
   |
   +-- Clerk JWT --> Convex queries and mutations   (all access rules live here)
                        |
                        | loan change + outbox row, one transaction
                        v
                     deliver action -- signed webhook --> n8n: request notification --> email
                        ^
                        | signed HTTP
                     /n8n/overdue, /n8n/reminders  <-- n8n: overdue reminders (daily) --> email
                     /n8n/failures                 <-- n8n: error handler
```

| Path | Role |
| --- | --- |
| `convex/lib/auth.ts` | `requireUser`, `requireAdmin`: the only ways to get the caller |
| `convex/loans.ts` | Loan state machine: who may make which change, from which state |
| `convex/outbox.ts` | Notification queue: signing, retries, final failure |
| `convex/reminders.ts` | Overdue list, claims, idempotent write-back |
| `convex/http.ts` | Signed endpoints for n8n |
| `scripts/build-workflows.mjs` | Source of `n8n/workflows/*.json`, so the signing nodes are written once |

## Security decisions

- **Access control is in Convex.** The interface hides buttons for comfort only. Each function loads the caller from the verified token and checks ownership. "Not found" and "not yours" give the same answer, so ids cannot be probed.
- **Roles cannot be changed from the browser.** `users:setRole` is internal and runs from the Convex CLI. Admins moderate (remove a listing, trust a lender), but cannot edit someone's listing or answer in their place. Admin actions are written to `auditLog`.
- **Two secrets, one per direction.** A leak on one side does not allow forging calls to the other.
- **Signatures** are HMAC-SHA256 over a timestamp and the raw body. Calls to Convex also cover the method and path. Anything older than five minutes is refused. A replay inside that window has no effect on reminders, because the write-back is idempotent.
- **Secrets** live in Convex environment variables and in n8n's encrypted credentials. n8n nodes cannot read environment variables (`N8N_BLOCK_ENV_ACCESS_IN_NODE`). A test checks that exported workflows contain no secret.

## Data minimization

- The public page receives tool names and categories. No owner, no id.
- Users are stored as a first name, an email, a role and a badge.
- Neighbors see first names, never emails. The admin screen does not show emails either.
- A webhook carries the recipient's name and email, the tool and the dates. The other person is not named.
- n8n does not store successful runs. Failed runs are kept seven days for debugging, and they do contain that payload.

## Reliability

- **Outbox.** A loan change and its notification are saved in the same transaction, so neither can exist without the other. Delivery is tried five times over about 70 minutes, then marked as failed, with a retry button for admins.
- **Claim before sending.** My first version read the overdue list, sent, then wrote back. Overlapping runs emailed the same borrower five times in a local test. Each run now claims the reminder first, and Convex lets a single run win. A claim abandoned for 15 minutes can be taken again.
- **Failures are visible.** A failed email marks the reminder as failed and fails the run, which starts the error workflow. It reports to Convex, and admins see it in the app.
- **Known limit.** Delivery is at least once. If n8n sends an email and dies before answering, that email can go out twice. Closing this gap needs an email provider that accepts an idempotency key.
- **Known limit.** If Convex itself is down, the error workflow cannot report to it. The failed run is still visible in n8n.

## What I would change for production

1. **Alerting outside the app:** Sentry on Next.js and Convex, and an error workflow that also pages someone through a channel independent of Convex.
2. **Email:** a real provider with an idempotency key, SPF, DKIM and DMARC, and an unsubscribe option for reminders.
3. **n8n:** Postgres, queue mode, a private network, SSO, and only the webhook path exposed.
4. **Secrets:** a secret manager, and overlapping keys so they can be rotated without downtime.
5. **Abuse:** rate limits per user on listings and requests.
6. **Data lifecycle:** account deletion through Clerk webhooks, retention periods for loans and logs, and an audit log that is exported to append-only storage.
7. **Scale:** cursor pagination. Lists are capped today (100 tools, 50 loans), as is the overdue list (500 per run).
8. **Delivery:** CI running the checks above, a staging deployment, end-to-end tests with Clerk test users, and a strict Content Security Policy.

<!--
Suggested GitHub Description: NestJS backend, Soroban event indexer, SEP-10 auth, and dynamic SEP-1/24/38 anchor client for SendHome.
Suggested GitHub Topics: stellar, soroban, nestjs, prisma, postgresql, sep-24, sep-10, remittances
-->

# SendHome API

**NestJS backend, Soroban event indexer, SEP-10 wallet auth, and pluggable Stellar anchor integration for SendHome.**

Cross-border remittances suffer from opaque FX spreads and 5–10% fees. **SendHome API** connects `sendhome-web` to Stellar's anchor ecosystem (`testanchor.stellar.org` discovered dynamically via SEP-1 `stellar.toml`), persists SEP-24 deposit/withdrawal lifecycles, indexes `SendHomeVault` contract events from Soroban RPC into PostgreSQL, serves transparent corridor fee comparisons, and logs allowance/earmark notifications.

---

## Table of Contents

- [Why Stellar & Soroban](#why-stellar--soroban)
- [Architecture](#architecture)
- [Quickstart](#quickstart)
- [REST API Endpoints](#rest-api-endpoints)
- [Anchor Integration (`AnchorClient`)](#anchor-integration-anchorclient)
- [Soroban Event Indexer](#soroban-event-indexer)
- [Database Schema (Prisma)](#database-schema-prisma)
- [Environment Variables](#environment-variables)
- [Testing](#testing)
- [Screenshots](#screenshots)
- [Related Repositories](#related-repositories)
- [Roadmap](#roadmap)

---

## Why Stellar & Soroban

- **SEP-1 / SEP-10 / SEP-24 / SEP-38 standards:** `SdfTestAnchorClient` discovers anchor endpoints dynamically from `stellar.toml` and sits behind an `AnchorClient` interface so local NGN, GHS, or KES anchors can be plugged in without rewriting controller or persistence logic.
- **Deterministic Soroban events:** `IndexerService` polls Soroban RPC `getEvents` with a persistent `IndexerCursor` and idempotent `eventId` upserts, surviving restarts without duplicate rows.

---

## Architecture

```mermaid
flowchart LR
  Web["sendhome-web"] -->|"JWT + REST /docs"| API["sendhome-api (NestJS)"]
  API -->|"SEP-1/10/24/38 (dynamic stellar.toml)"| Anchor["testanchor.stellar.org"]
  API -->|"getEvents + IndexerCursor"| RPC["Soroban Testnet RPC"]
  API -->|"Prisma 7 + pg"| DB["PostgreSQL"]
```

---

## Quickstart

```bash
git clone https://github.com/sendhome-stellar/sendhome-api.git && cd sendhome-api
cp .env.example .env && pnpm install
docker compose up -d postgres
pnpm prisma:generate && pnpm exec prisma db push && pnpm prisma:seed
pnpm start:dev
```

- **Swagger UI:** `http://localhost:3001/docs`
- **Health Check:** `http://localhost:3001/health`

---

## REST API Endpoints

### System
- `GET /health` — Service status, PostgreSQL connectivity, configured network, `VAULT_CONTRACT_ID`, and `ANCHOR_DOMAIN`.

### Wallet Auth (SEP-10-style)
- `POST /auth/challenge` — Generates a time-bounded SEP-10-style Stellar challenge transaction XDR for a `G...` public key.
- `POST /auth/verify` — Verifies server + client Ed25519 signatures, upserts `User`, and issues a JWT.
- `GET /auth/me` — Returns the authenticated Stellar wallet profile (`Bearer` JWT required).

### Anchor (`AnchorClient` / SDF Test Anchor)
- `GET /anchor/info` — Dynamically resolves `stellar.toml`, SEP-24 `/info`, and SEP-38 `/info`.
- `POST /anchor/auth/challenge` — Requests a SEP-10 challenge from the configured anchor.
- `POST /anchor/auth/token` — Submits the signed SEP-10 challenge and caches the anchor JWT for background polling.
- `GET /anchor/quote` — Fetches a SEP-38 indicative price and fee breakdown (`sellAsset`, `buyAsset`, `sellAmount`).
- `POST /anchor/deposit/interactive` — Starts SEP-24 interactive cash-in and persists `AnchorTransaction`.
- `POST /anchor/withdraw/interactive` — Starts SEP-24 interactive cash-out and persists `AnchorTransaction`.
- `GET /anchor/transactions` — Lists persisted anchor transactions (optional `?account=` filter).
- `GET /anchor/transactions/:id` — Refreshes live status from the anchor and updates PostgreSQL.

### Vaults & Events
- `GET /vaults` — Lists indexed vaults filtered by `?sender=` or `?beneficiary=`.
- `GET /vaults/:onChainId` — Returns a vault with its beneficiaries and earmarks.
- `POST /vaults/:onChainId/sync` — Triggers an immediate Soroban RPC `getEvents` sync.
- `GET /vaults/:onChainId/events` — Lists indexed events for a specific vault.
- `GET /events` — Lists recent global `SendHomeVault` events.

### Fees & Notifications
- `GET /fees/corridors` — Lists supported remittance corridors (`US_NG`, `UK_NG`, `US_GH`, `US_KE`, `UK_KE`).
- `GET /fees/compare?corridor=US_NG&amount=200` — Compares SendHome fees and settlement speed against static typical bank and MTO benchmarks.
- `GET /notifications` — Lists `ALLOWANCE_CLAIMABLE` and `EARMARK_RELEASED` alerts.
- `PATCH /notifications/:id/read` — Marks a notification as read.

---

## Anchor Integration (`AnchorClient`)

All anchor HTTP calls sit behind [`AnchorClient`](src/anchor/anchor-client.interface.ts). The default implementation [`SdfTestAnchorClient`](src/anchor/sdf-test-anchor.client.ts) resolves `https://<ANCHOR_DOMAIN>/.well-known/stellar.toml` via `StellarToml.Resolver.resolve` (cached for 5 minutes) and never hardcodes `/auth`, `/sep24`, or `/sep38` URLs. [`AnchorService`](src/anchor/anchor.service.ts) persists interactive sessions and polls non-terminal transactions on `ANCHOR_POLL_INTERVAL_MS`.

---

## Soroban Event Indexer

[`IndexerService`](src/indexer/indexer.service.ts) polls Soroban RPC `getEvents` for `VAULT_CONTRACT_ID`, decodes XDR topics and values via `scValToNative`, upserts `VaultEvent` idempotently by `eventId`, persists `IndexerCursor` (`lastLedger`, `cursor`), and triggers `NotificationsService` when `earmark_released` events are observed.

---

## Database Schema (Prisma)

Defined in [`prisma/schema.prisma`](prisma/schema.prisma):
- `User`, `AuthChallenge`
- `Vault`, `Beneficiary`, `Earmark`
- `AnchorTransaction`
- `VaultEvent`, `IndexerCursor`
- `Notification`

---

## Environment Variables

See [`.env.example`](.env.example) for all documented variables:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | HTTP server port |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed frontend origin |
| `DATABASE_URL` | `postgresql://sendhome:sendhome_dev@localhost:5432/sendhome` | PostgreSQL connection string |
| `JWT_SECRET` | — | Signing secret for API JWTs |
| `STELLAR_NETWORK` | `testnet` | Target Stellar network |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint |
| `VAULT_CONTRACT_ID` | `CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV` | Deployed `SendHomeVault` ID |
| `ANCHOR_DOMAIN` | `testanchor.stellar.org` | Anchor domain for SEP-1 discovery |
| `INDEXER_ENABLED` | `true` | Enable background Soroban event polling |

---

## Testing

```bash
pnpm lint       # ESLint
pnpm typecheck  # tsc --noEmit
pnpm test       # Vitest unit tests + PostgreSQL integration test (skips if DB unavailable)
pnpm build      # Production build to dist/
```

---

## Screenshots

- _Placeholder:_ `docs/screenshots/swagger-docs.png` — OpenAPI `/docs` endpoint explorer.

---

## Related Repositories

- **Smart Contracts:** [`sendhome-stellar/sendhome-contracts`](https://github.com/sendhome-stellar/sendhome-contracts)
- **Next.js Frontend:** [`sendhome-stellar/sendhome-web`](https://github.com/sendhome-stellar/sendhome-web)

---

## Roadmap

- Multi-anchor corridor registry for local NGN, GHS, and KES anchors
- Production email (Resend/SMTP) and SMS (Termii/Africa's Talking) notification transports
- Signed SEP-24 `on_change_callback` webhook receiver
- Full DB state projections for all `SendHomeVault` event types

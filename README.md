<!--
Suggested GitHub Description: NestJS backend, Soroban event indexer, SEP-10 auth, and dynamic SEP-1/24/38 anchor client for SendHome.
Suggested GitHub Topics: stellar, soroban, nestjs, prisma, postgresql, sep-24, sep-10, remittances
-->

# SendHome API

**NestJS backend, Soroban event indexer, SEP-10 wallet auth, and pluggable Stellar anchor integration for SendHome.**

SendHome API bridges the on-chain `SendHomeVault` Soroban contract with Stellar's anchor ecosystem (`testanchor.stellar.org` via dynamic `stellar.toml` discovery), persisting SEP-24 deposit/withdrawal statuses, indexing contract events into PostgreSQL, providing transparent remittance fee comparisons, and logging allowance/earmark notifications.

## Why Stellar & Soroban

- **SEP-1 / SEP-10 / SEP-24 / SEP-38 standards:** `SdfTestAnchorClient` discovers anchor endpoints dynamically from `stellar.toml` and sits behind an `AnchorClient` interface so local NGN, GHS, or KES anchors can be plugged in without rewriting business logic.
- **Deterministic Soroban events:** The `IndexerService` polls Soroban RPC `getEvents` with a persistent `IndexerCursor` and idempotent `eventId` upserts.

## Architecture

```mermaid
flowchart LR
  Web["sendhome-web"] -->|"JWT + REST /docs"| API["sendhome-api (NestJS)"]
  API -->|"SEP-1/10/24/38"| Anchor["testanchor.stellar.org"]
  API -->|"getEvents + cursor"| RPC["Soroban Testnet RPC"]
  API -->|"Prisma"| DB["PostgreSQL"]
```

## Quickstart

```bash
git clone https://github.com/sendhome-stellar/sendhome-api.git && cd sendhome-api
cp .env.example .env && pnpm install
docker compose up -d postgres
pnpm prisma:generate && pnpm prisma:migrate && pnpm prisma:seed
pnpm start:dev
```

Swagger UI is available at `http://localhost:3001/docs` and health check at `http://localhost:3001/health`.

## Testnet Configuration

- Default `VAULT_CONTRACT_ID`: `CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV`
- Default `ANCHOR_DOMAIN`: `testanchor.stellar.org` (discovered dynamically via SEP-1)

## Screenshots

- _Placeholder:_ `docs/screenshots/swagger-docs.png` — OpenAPI `/docs` endpoint explorer.

## Roadmap

- Multi-anchor routing registry per destination currency (NGN, GHS, KES)
- Email (Resend/Postmark) & SMS (Termii/Africa's Talking) notification adapters
- Webhook receiver for SEP-24 `on_change_callback` updates
- Prometheus metrics and structured OpenTelemetry tracing

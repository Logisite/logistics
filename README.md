<h1 align="center">Logistics</h1>

<p align="center">
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-24%2B-5FA04E?logo=node.js&logoColor=white" alt="Node.js 24 or newer"></a>
  <a href="https://pnpm.io/"><img src="https://img.shields.io/badge/pnpm-11.24-F69220?logo=pnpm&logoColor=white" alt="pnpm 11.24"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript"></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

<p align="center">
  An offline-first logistics platform for booking, dispatch, tracking and cash on delivery.
</p>

> **Free edition.** This repository is the self-hosted, MIT-licensed build. The managed platform that operators subscribe to is a separate, closed product maintained outside this repository.

Logistics is a modular monolith for courier operations. Senders book packages, dispatchers group them into runs, drivers deliver them on run-sheets that keep working in dead zones, and every device converges back to the server when it reconnects. Shipment state, field locks, pricing and cash reconciliation are enforced by the API, not by whichever client happens to be online.

The same codebase serves one deployment per operator: a shared API, database and client, isolated by configuration.

## Contents

- [Quick start](#quick-start)
- [Features](#features)
- [What logistics is not](#what-logistics-is-not)
- [Booking and dispatch](#booking-and-dispatch)
- [Cash on delivery](#cash-on-delivery)
- [Offline sync](#offline-sync)
- [Documentation](#documentation)
- [Configuration](#configuration)
- [Security model](#security-model)
- [How it works](#how-it-works)
- [Development](#development)
- [Project resources](#project-resources)
- [License](#license)

## Quick start

Requirements: Node.js 24 or newer, pnpm 11.24, and PostgreSQL for a running server. Tests use PGlite and need no database server.

```bash
pnpm install
cp .env.example .env
pnpm build
bash scripts/check.sh
```

Run the API and the client:

```bash
pnpm -F @logistics/api dev     # API on PORT, 3000 by default
pnpm -F @logistics/web dev     # Vite on 5173
```

`APP_URL` in `.env` is the frontend origin. It drives the CORS allowlist and the links in transactional email, so it must match the client you are running.

## Features

| Capability | What it does |
| --- | --- |
| Offline-first | Devices keep a local mirror and a sync ledger. Writes queue with idempotency keys and replay when the connection returns. |
| Shipment lifecycle | A server-authoritative state machine covers draft, booking, pickup, transit, delivery, failure, return and cancellation. Transitions are validated, not inferred. |
| Field locking | Mutable shipment fields freeze while a shipment sits on an active run-sheet, so a dispatcher and a driver cannot overwrite each other. |
| Roles and permissions | Customer, merchant, driver, dispatcher, branch operator and admin capabilities are checked at the route, with audit records for privileged actions. |
| Zone pricing | Quotes come from zone, size class and delivery option, without geocoding or a paid address service. The price at booking is snapshotted. |
| Cash on delivery | Collections, deposits, reconciliation, settlements, disputes and FX conversion are modelled explicitly instead of being squeezed into an order total. |
| Live tracking | Positions arrive over HTTP and fan out to dispatchers and customers. The map stack is MapLibre with free tiles. |
| Generated OpenAPI | Routes declare their Zod schema once through `defineRoute`, and the OpenAPI 3.1 document is generated from those declarations. |
| Operator deployments | One stack per operator, pinned to an approved version, promoted in a window rather than mid-operation. |
| Structured logs | Pino JSON logs with per-deployment retention, so incidents are readable after the fact. |

## What logistics is not

- **Not a hosted multi-tenant service.** One deployment per operator, isolated by database and configuration. There is no shared control plane.
- **Not a payment processor.** Cash on delivery is recorded, reconciled and settled. The platform does not charge cards or hold funds.
- **Not a geocoding product.** Pricing uses named zones. Address lookup is a convenience, not a dependency.
- **Not finished.** Modules land incrementally, and not every capability is complete. Check the module tests before assuming something is supported.

## Booking and dispatch

A booking fixes the price, the route and the delivery option. From there, dispatchers group queued shipments into runs and assign them to drivers. Once a run is active, the shipment fields that would change the price or the destination are locked.

The API exposes the lifecycle as explicit transitions with a reason, so the event history reads like an audit trail rather than a set of status updates.

## Cash on delivery

Money moves in four steps: a driver records a collection, hands it in as a deposit, reconciliation matches deposits against collections, and settlement records what is owed. Disputes take a separate audited path. Amounts are stored as integer minor units with an explicit currency, and converted to the functional currency at reconciliation.

## Offline sync

Each device keeps a monotonic sequence of local operations. The server accepts a batch, rejects duplicates by idempotency key, and returns the offset the device should resume from. Static reference data, such as zones and pricing rules, is distributed separately from operational writes.

## Documentation

- `apps/api/openapi.json` is generated output. Do not edit it by hand.
- `operators/README.md` covers the operator deployment model.

## Configuration

Configuration is environment based. See [`.env.example`](.env.example) for the full list.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `PORT` | API port, 3000 by default |
| `APP_URL` | Frontend origin, used for CORS and email links |
| `CORS_ALLOWED_ORIGINS` | Extra allowed origins, comma separated |
| `API_PUBLIC_URL` | Public base URL advertised in the OpenAPI document |
| `RESEND_API_KEY` | Transactional email |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Token signing secrets |
| `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL` | Token lifetimes |
| `S3_*` | Object storage for proof-of-delivery images |

## Security model

- Authentication is email and password only. There is no SMS path, by decision.
- Access tokens are short-lived JWTs sent as bearer tokens. Refresh tokens are stored hashed and can be revoked.
- Permissions are checked per route. Privileged actions write an audit record with the actor and the entity.
- CORS is an explicit allowlist. Wildcards are not supported.
- Secrets belong in the environment, never in the repository. `.env` is ignored.

## How it works

```mermaid
flowchart TD
    A[Client or device] -->|queued sync ops| B[Sync endpoint]
    A -->|HTTP + bearer token| C[API modules]
    B --> D[(PostgreSQL)]
    C --> D
    C --> E[OpenAPI document]
    D --> F[Operational reports]
```

The API is a single Express process composed from vertical-slice modules. Each module owns its routes, validation, service and tests, and exposes a public barrel. Cross-module calls go through that barrel, which the lint boundary rules enforce.

The database layer is Drizzle. Schema is TypeScript, and migrations are generated, append-only and never hand written. Tests run against PGlite, which is PostgreSQL compiled to WASM, so the same schema and queries execute without a server.

## Development

```bash
pnpm install
pnpm typecheck
pnpm lint
bash scripts/check.sh
bash scripts/test.sh
```

The test suite is memory heavy. Run one script at a time, and read `scripts/outputs/<name>.log` for the full output.

Schema changes:

```bash
pnpm -F @logistics/db db:generate
```

## Project resources

- [Operator state](operators/README.md)
- [Environment template](.env.example)

## License

MIT. See [LICENSE](LICENSE).

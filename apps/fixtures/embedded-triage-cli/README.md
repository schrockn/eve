# Embedded support triage CLI

This private fixture is an architectural spike that embeds eve behind a support-ticket triage CLI. It has no `agent/` directory. The application defines one embedded agent in `embedded-agent.mjs`, runs it through a local durable Workflow executor, and produces schema-constrained JSON.

From the repository root, run the sample ticket:

```sh
pnpm --filter embedded-triage-cli embedded-triage run ./sample-ticket.json
```

Build and serve the production application:

```sh
pnpm --filter embedded-triage-cli embedded-triage build
pnpm --filter embedded-triage-cli embedded-triage serve
```

In another terminal, send the sample ticket through the served HTTP application:

```sh
pnpm --filter embedded-triage-cli embedded-triage request \
  ./sample-ticket.json \
  http://127.0.0.1:3000
```

The build uses eve's production application pipeline and includes the Workflow flow handler. `serve` starts the built Nitro output without requiring filesystem agent discovery. It enables eve's local development authenticator for this fixture; do not use that authentication setup for a public deployment.

This spike proves local serving and HTTP execution, but not a remote deployment, external idempotency, concurrent embedded executors, multiple agents, human input, or sandbox and production-authentication ownership. The `eve/embedded` API is experimental and has no compatibility guarantee.

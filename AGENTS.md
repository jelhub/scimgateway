# AGENTS.md

Guidance for AI coding agents working with SCIM Gateway. The usual task is: **build a plugin
that connects SCIM Gateway to the user's own endpoint** (a REST API, database, directory, SOAP
service, ...). Read this file first, then load only the `docs/agents/*` files your task needs.

## What this project is

SCIM Gateway receives **SCIM 1.1 / 2.0** requests from custom APIs or identity providers (Entra ID, Okta,
One Identity, Symantec, ...) and translates them into calls to an endpoint. The gateway core
(`lib/scimgateway.ts`) does HTTP, authentication, SCIM parsing, filtering, paging, schemas,
PATCH/PUT conversion, group membership orchestration and response formatting. A **plugin** only
implements the endpoint-specific part, by assigning async handler functions on a `ScimGateway`
instance. The gateway does not enforce the SCIM core schema: only `id` and `userName` (users) and
`id` and `displayName` (groups) are required, all other attributes can be named as the endpoint needs.
The published schema can be customized ([schema.md](docs/agents/schema.md)).

```ts
scimgateway.getUsers = async (baseEntity, getObj, attributes, ctx) => { ... }
```

Runtime: **Bun** (primary) or Node.js >= 22.6 (`node --import=tsx ./index.ts`).
TypeScript, ES modules, no build step.

## Start here: building a plugin

1. Read [docs/agents/building-a-plugin.md](docs/agents/building-a-plugin.md). It starts with the
   questions to ask the user about their endpoint, then gives the build order.
2. Read [docs/agents/plugin-api-reference.md](docs/agents/plugin-api-reference.md) before writing
   any handler. Do not rely on memory or old blog posts for signatures and return shapes.
3. Start from [docs/agents/plugin-template.ts](docs/agents/plugin-template.ts) (a runnable REST
   plugin, verified end to end) or from the closest example plugin.
4. Verify with [docs/agents/scim-smoke-test.ts](docs/agents/scim-smoke-test.ts) against the
   running plugin before you call it done (see [testing.md](docs/agents/testing.md)).

## Skills

Agent Skills (SKILL.md) wrap the docs into step-by-step procedures:

| Skill | Use for |
| ----- | ------- |
| `scimgateway-new-plugin` | Building a plugin for a new endpoint |
| `scimgateway-debug-plugin` | Diagnosing a misbehaving plugin or IdP provisioning errors |
| `scimgateway-schema` | Custom attributes, `endpoint.map`, publishing a custom SCIM schema |

In this repository they are in `.github/skills/`. On install, `postinstall` copies them to the project's
`.github/skills/` (Copilot), `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex). Agents that do
not load skills can read the `SKILL.md` files directly.

## Which task, which doc

| Task | Read |
| ---- | ---- |
| Build or change a plugin (workflow, questions, build order, done criteria) | [building-a-plugin.md](docs/agents/building-a-plugin.md) |
| Handler signatures, `getObj`, `attrObj`, return shapes, errors | [plugin-api-reference.md](docs/agents/plugin-api-reference.md) |
| Which handlers the gateway calls for each SCIM request, and why | [architecture.md](docs/agents/architecture.md) |
| REST endpoints: `HelperRest.doRequest`, endpoint auth, retries, paging | [helper-rest.md](docs/agents/helper-rest.md) |
| Which attributes are required, custom attributes, publishing a custom schema | [schema.md](docs/agents/schema.md) |
| Config-driven attribute mapping (`endpointMapper`, `valueMap`, schema, AI/MCP hints) | [endpoint-mapper.md](docs/agents/endpoint-mapper.md) |
| Config file, gateway auth, secrets, logging | [configuration.md](docs/agents/configuration.md) |
| Starting skeleton (code + config) | [plugin-template.md](docs/agents/plugin-template.md) |
| Testing a plugin (smoke test, curl, bun test) | [testing.md](docs/agents/testing.md) |
| Hand-over report and human review before production | [reviewing-a-plugin.md](docs/agents/reviewing-a-plugin.md) |
| An error, a wrong status code, unexpected behavior | [troubleshooting.md](docs/agents/troubleshooting.md) |
| TLS, Docker, deployment, IdP setup | `README.md` |
| What changed between versions | `CHANGELOG.md` |

## Repository map

| Path | Purpose |
| ---- | ------- |
| `index.ts` | Entry point. Starts plugins with `import './lib/plugin-xxx.ts'` (only `plugin-loki` is active by default) |
| `lib/scimgateway.ts` | Gateway core. The JSDoc on the handler declarations at the top of the class is the authoritative contract |
| `lib/plugin-*.ts` | Example plugins. Each has a matching `config/plugin-*.json` |
| `lib/helper-rest.ts` | `HelperRest`: REST client for plugins (endpoint auth, retry, failover, proxy, OData paging) |
| `lib/utils-scim.ts` | `endpointMapper`, `patchObj`, PATCH conversion, error formatting |
| `lib/scimdef-v1.json`, `lib/scimdef-v2.json` | Default SCIM schemas and the built-in test users/groups. A copy next to a plugin overrides them |
| `lib/saml/` | Vendored node-saml. Do not modify |
| `config/plugin-*.json` | Per-plugin config: `scimgateway` (core) and `endpoint` (plugin-specific) |
| `docs/agents/` | Agent docs, plugin template and smoke test |
| `.github/skills/scimgateway-*` | Agent Skills (procedures) for building, debugging and schema work |
| `test/` | Bun tests; each starts a plugin in-process and calls it over HTTP |
| `lib/postinstall.ts` | Copies examples and agent docs into a consumer project on install |

## Installed-package projects

When scimgateway is installed as a dependency (`bun install scimgateway`), the `postinstall`
script sets up the project:

- `index.ts`, `config/` and the example plugins `lib/plugin-*.ts` are copied to the project root.
- `docs/agents/` is copied to the project root, and `AGENTS.md` too if the project has none.
- The skills are copied to `.github/skills/`, `.claude/skills/` and `.agents/skills/` (overwritten on every install).
- The core (`lib/scimgateway.ts`, `helper-rest.ts`, `utils-scim.ts`), `README.md`, `CHANGELOG.md`
  and `test/` stay in `node_modules/scimgateway/`. Read them there. **Never edit them.**
- Example `lib/plugin-*.ts` and `docs/agents/*` are **overwritten on every install**. Always create
  your own plugin under a new prefix (e.g. `plugin-acme`), never edit an example in place.
- `config/*.json` and `index.ts` are only copied if missing, so upgrades keep the user's settings.
- `CLAUDE.md` with `@AGENTS.md` is created if missing (Claude Code reads `CLAUDE.md`). If the project has its own, add the line `@AGENTS.md` to it.

## Commands

```
bun .                                   # start the plugins imported in index.ts
bun lib/plugin-acme.ts                  # start a single plugin directly
bun test ./test/index.ts                # repository tests
bun run lint                            # eslint
bun docs/agents/scim-smoke-test.ts --url http://localhost:8889 --write --groups
curl -u gwadmin:password http://localhost:8880/ping
curl -u gwadmin:password http://localhost:8880/Users
```

Shipped example configs use `gwadmin` / `password`. `plugin-loki` (port 8880) is an in-memory SCIM
endpoint with test users `id-of-barbara.jane.jensen` (`userName` `barbara.jane.jensen`) and
`id-of-john.smith`, and groups `id-of-admins` (`Admins`) and `id-of-employees` (`Employees`). Use it
to see correct gateway behavior for any request.

Optional modules: `plugin-soap` needs `bun install soap`, `plugin-mssql` needs `tedious`,
`plugin-saphana` needs `hdb`.

## Rules for agents

1. **Ask before you build.** Collect the endpoint facts listed in `building-a-plugin.md` section 1.
   Do not guess API paths, identifiers or auth; ask the user or read their API docs.
2. **Start from the template or the closest example**, not from scratch.
3. **Never edit `lib/scimgateway.ts`** (or other core files) to make a plugin work. If the core
   seems wrong, stop and report it with a reproduction.
4. **Same prefix for code and config**: `lib/plugin-acme.ts` loads `config/plugin-acme.json`
   (the name comes from the file that calls `new ScimGateway()`). Each plugin needs a unique `port`.
5. **Keep the mandatory initialization block** at the top of the plugin. Only the two flags
   `authPassThroughAllowed` and `pluginAndOrFilterEnabled` are meant to be changed.
6. **Implement the mandatory `getUsers`/`getGroups` branches** (no filter, unique `eq` lookups,
   `members.value eq`). The gateway calls them internally for every PUT, PATCH, DELETE and create.
7. **Honor `baseEntity`** (the tenant segment in the URL, the string `"undefined"` when absent).
   Throw for unknown values.
8. **Pass `ctx` on** to `helper.doRequest(..., ctx)` and to nested `scimgateway.getUsers(..., ctx)`
   calls, so Auth PassThrough keeps working.
9. **Report failures by throwing a plain `Error`** whose message starts with the handler name.
   Use `err.name` suffixes such as `#409` / `#404` for status codes.
10. **Never commit real secrets.** Cleartext secrets in config files are encrypted on first start;
    values that look scrambled are encrypted, not broken. Prefer `process.env.NAME` references.
11. **Verify against a running instance** with the smoke test (and curl) before declaring done, and finish
    with the hand-over report in `reviewing-a-plugin.md`. A passing test is not a security review; say so.
12. Check `CHANGELOG.md` before relying on older examples: contracts changed in v4, v6.0, v6.1
    and v6.3.

## Style

- TypeScript, ES modules, no semicolons, 2-space indent. `eslint.config.js` is in the repo root.
- Log with `scimgateway.logDebug(baseEntity, msg)` / `logInfo` / `logWarn` / `logError`, never
  `console.log`. The logger masks `password` and token values.
- Error pattern: `throw new Error(`${action} error: ${err.message}`)`.

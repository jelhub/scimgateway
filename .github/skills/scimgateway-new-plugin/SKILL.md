---
name: scimgateway-new-plugin
description: Build a new SCIM Gateway plugin that connects SCIM Gateway to a custom endpoint (REST API, SQL database, LDAP, SOAP, NoSQL). Use when the user wants to provision users/groups from an identity provider (Entra ID, Okta, IGA) to their own system through scimgateway, create a plugin-<name>.ts, or adapt an example plugin to a new target.
argument-hint: "[endpoint name or API docs link]"
---

# Build a new SCIM Gateway plugin

You build `lib/plugin-<name>.ts` + `config/plugin-<name>.json` that let SCIM Gateway provision users
(and optionally groups) to the user's endpoint. The gateway handles SCIM; the plugin only talks to the endpoint.

Reference docs (read before writing code, do not rely on memory):
- [building-a-plugin.md](../../../docs/agents/building-a-plugin.md): workflow, questions, build order, done checklist
- [plugin-api-reference.md](../../../docs/agents/plugin-api-reference.md): handler signatures, `getObj`, `attrObj`, return shapes, errors
- [schema.md](../../../docs/agents/schema.md): only `id`/`userName`/`displayName` are required; custom attributes and schema
- [helper-rest.md](../../../docs/agents/helper-rest.md): REST client and endpoint auth (REST endpoints)
- [architecture.md](../../../docs/agents/architecture.md): which handlers each SCIM request calls

## Procedure

1. **Interview.** Ask the questions in section 1 of [building-a-plugin.md](../../../docs/agents/building-a-plugin.md)
   in one batch (endpoint type and API docs, auth to the endpoint, stable user id, login attribute,
   attributes to support, paging, create/update/delete calls, disable vs delete, groups and membership,
   duplicate signaling, tenants, plugin name and port). Do not guess API paths or auth. Write unresolved
   assumptions into the plugin header comment.
2. **Choose a start** from the table in section 2. For a REST/JSON API copy the template:
   ```sh
   cp docs/agents/plugin-template.ts   lib/plugin-<name>.ts
   cp docs/agents/plugin-template.json config/plugin-<name>.json
   ```
   Otherwise copy the closest example plugin (`lib/plugin-*.ts`) and its config under the new prefix.
   Never edit an example in place, never edit `lib/scimgateway.ts`.
3. **Configure**: unique `scimgateway.port`; endpoint connection under `endpoint.entity.undefined`;
   secrets as `"process.env.NAME"` (do not write real secrets into files). Copy the config before the
   first start, since starting encrypts secrets tied to the file name.
4. **Implement in order**, testing each step against the running plugin (`bun lib/plugin-<name>.ts`):
   `getGroups` stub + `groups: []` on users → `getUsers` (no filter, `id`/`userName`/`externalId` eq) →
   `createUser` → `deleteUser` → `modifyUser` → real `getGroups` (incl. `members.value eq`) →
   `createGroup`/`deleteGroup`/`modifyGroup`. Keep the mandatory initialization block, honor
   `baseEntity`, pass `ctx` to every endpoint call, throw plain `Error`s, and always check
   `if (getObj.operator)` before `else if (getObj.rawFilter)` (simple filters set `rawFilter` too).
5. **Attributes and schema**: keep `id` + `userName` (+ `displayName` for groups); use SCIM core names
   where IdPs expect them and endpoint names for the rest. If custom attributes are exposed, publish them
   (use the `scimgateway-schema` skill or [schema.md](../../../docs/agents/schema.md)).
6. **Verify** with the smoke test, against the real endpoint (sandbox) or a `Bun.serve` mock that mimics
   its API including 404/409 behavior:
   ```sh
   bun docs/agents/scim-smoke-test.ts --url http://localhost:<port> --write --groups
   ```
   Fix every `FAIL`; review every `WARN`. Then run type-check/lint for your plugin file per
   [testing.md](../../../docs/agents/testing.md#5-type-check-and-lint) (`bunx eslint --config eslint.config.js lib/plugin-<name>.ts`
   in the scimgateway repository, or filter `tsc --noEmit` to `lib/plugin-<name>.ts` in installed-package projects).
7. **Hand over**: walk the definition-of-done checklist in section 8 of
   [building-a-plugin.md](../../../docs/agents/building-a-plugin.md), stop the processes you started, and give the user the
   hand-over report from [reviewing-a-plugin.md](../../../docs/agents/reviewing-a-plugin.md): endpoint calls per handler,
   permissions needed, supported attributes, assumptions, test evidence, and how to start it
   (`import './lib/plugin-<name>.ts'` in `index.ts`). Point the user to the review checklist there: the plugin must be
   reviewed by a person before it provisions real identities.

## Installed-package projects

In a project that installed scimgateway from npm, the core is in `node_modules/scimgateway/` (read-only),
and `docs/agents/`, `index.ts`, `config/` and example plugins are in the project root.

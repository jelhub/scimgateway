---
name: scimgateway-debug-plugin
description: Diagnose and fix a SCIM Gateway plugin that misbehaves - wrong HTTP status, provisioning errors reported by Entra ID/Okta/IGA, missing users or groups, failing PATCH/PUT, group membership problems, endpoint auth or PassThrough failures, config/secret errors. Use when a scimgateway plugin returns errors or unexpected data, or to review an existing plugin for contract violations.
argument-hint: "[plugin name] [symptom or failing request]"
---

# Debug a SCIM Gateway plugin

Find the cause from evidence (the debug log and a reproduced request), not from reading code alone.

Reference docs:
- [troubleshooting.md](../../../docs/agents/troubleshooting.md): symptom → cause table, patterns not to copy
- [architecture.md](../../../docs/agents/architecture.md): which handlers each SCIM request calls, in which order
- [plugin-api-reference.md](../../../docs/agents/plugin-api-reference.md): what each handler receives and must return
- [helper-rest.md](../../../docs/agents/helper-rest.md): endpoint auth, HelperRest errors and retries
- [configuration.md](../../../docs/agents/configuration.md): config values, secrets, logging
- [testing.md](../../../docs/agents/testing.md): how to reproduce requests and run smoke tests

## Procedure

1. **Get the failing request**: method, URL, body, and the status/response the client got. For IdP
   errors (e.g. Entra ID provisioning logs), translate them into the SCIM request that was sent.
2. **Turn on debug logging**: `scimgateway.log.loglevel.file = "debug"` in `config/plugin-<name>.json`,
   restart the plugin.
3. **Reproduce** with curl (see [testing.md](../../../docs/agents/testing.md)) or run the smoke test to get a baseline:
   ```sh
   bun docs/agents/scim-smoke-test.ts --url http://localhost:<port>            # read-only first
   ```
   Use `--write` only against an endpoint where test users may be created.
4. **Read the log** `logs/plugin-<name>.log`: find the request, then each `handling <handler>` line with
   its `getObj`/`attrObj`, each `doRequest` line with the endpoint response, and the final status/detail.
5. **Locate the failing step** with the call table in [architecture.md](../../../docs/agents/architecture.md): many failures
   come from an internal call, not the handler named by the request (e.g. a PATCH failing in `getUsers` `id eq`,
   a user delete failing in `modifyGroup`).
6. **Match the symptom** in [troubleshooting.md](../../../docs/agents/troubleshooting.md). Most common causes: missing mandatory
   `getUsers`/`getGroups` branches, checking `getObj.rawFilter` before `getObj.operator` (rejecting valid simple filters),
   unique lookups returning 0 or several objects, type-keyed `emails` handled as an array, `modifyUser` failing on `{}`,
   `modifyGroup` ignoring `operation: 'delete'`, unmapped `getObj.attribute` in `endpointMapper` plugins,
   swallowed endpoint errors, `ctx` not passed on, `baseEntity` ignored.
7. **Compare with plugin-loki** (port 8880) for the same request to see the correct gateway behavior.
8. **Fix in the plugin**, never in `lib/scimgateway.ts` or other core files. If the core is wrong, stop and
   report it with the reproduction. Re-run the reproduction and the smoke test; restore any example config
   files the run modified; stop processes you started.

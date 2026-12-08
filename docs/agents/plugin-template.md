# Plugin template

A runnable starting point for a plugin towards a custom REST API:

- [plugin-template.ts](plugin-template.ts): all eight user/group handlers with the mandatory
  `getUsers`/`getGroups` branches, 404 handling on lookups, 409 pass-through, idempotent membership
  changes, `baseEntity` checks and `ctx` forwarding.
- [plugin-template.json](plugin-template.json): matching config (port 8889, basic auth for the
  gateway, a `connection` block for the endpoint).

> Verified against scimgateway **v6.3.1**: type-checks in strict mode, lints clean, and passes
> `scim-smoke-test.ts --write --groups` against a mock of the API described in its header. This runs
> automatically in the repository tests (`test/lib/plugin-template_test.ts`), which also shows how to
> test a plugin against a mock endpoint.

## Use

```sh
cp docs/agents/plugin-template.ts   lib/plugin-acme.ts
cp docs/agents/plugin-template.json config/plugin-acme.json
```

Copy both before the first start (starting encrypts secrets in the JSON, and the encryption is tied to
the file name). `plugin-template.json` ships with cleartext `gwadmin` / `password` defaults so the
smoke test works out of the box; switch to `"process.env.*"` references before committing or
deploying ([configuration.md](configuration.md)). Then:

1. Set `scimgateway.port` and `endpoint.entity.undefined.connection` (base URL, auth) in the JSON.
2. Replace the endpoint API described in the header comment with the real one: request paths in each
   handler, response shapes (`res.items`, `res.total`), and the mapping functions `toScimUser`,
   `toScimGroup`, `toEndpointUser`.
3. If the endpoint has no groups: make `getGroups` return `{ Resources: [], totalResults: 0 }`, delete
   `createGroup`/`deleteGroup`/`modifyGroup`, and add `groups: []` in `toScimUser`.
4. If the endpoint is not REST: remove `HelperRest`, and replace `callEndpoint`/`getOne` with the
   driver for your endpoint (keep "not found" → `null`, and errors thrown).
5. Update the header comment with the supported attributes and any assumptions.
6. Start it and run the smoke test ([testing.md](testing.md)).

## Where to change what

| Need | Change |
| ---- | ------ |
| Other user attributes | `toScimUser` (endpoint → SCIM, arrays for multivalues) and `toEndpointUser` (SCIM → endpoint, type-keyed multivalues, `''` = clear) |
| Endpoint needs full objects on update (PUT only) | In `modifyUser`: read the current endpoint object, apply `toEndpointUser(attrObj)` on top, PUT it |
| Disable instead of delete | `deleteUser`: PATCH `enabled=false` instead of DELETE |
| Other filters (e.g. `emails.value eq`) | Add branches before the `invalidFilter` throw in `getUsers` |
| Page/cursor based endpoint paging | The "no filter" branch: translate `startIndex`/`count`, or return `nextCursor` ([plugin-api-reference.md](plugin-api-reference.md#pagination)) |
| Several tenants | Add `endpoint.entity.<tenant>` blocks; URLs become `/<tenant>/Users` |
| Config-driven mapping | Replace the mapping functions with `scimgateway.endpointMapper` ([endpoint-mapper.md](endpoint-mapper.md)) |

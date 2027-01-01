# Troubleshooting

> Verified against scimgateway **v6.3.1**.

## Debugging workflow

1. Set `scimgateway.log.loglevel.file` to `debug` and restart the plugin.
2. Reproduce with curl or the smoke test ([testing.md](testing.md)).
3. Read `logs/<plugin name>.log`: each request shows the incoming filter/body, every handler call
   (`handling getUsers getObj=...`, `handling modifyUser id=... attrObj=...`), every HelperRest call
   (`doRequest GET <url> ... Response = ...`) and the final status. Live view: `http://localhost:<port>/logger`.
4. Compare with `plugin-loki` (port 8880) for the same request to see correct gateway behavior.
5. Check [architecture.md](architecture.md#handler-calls-per-scim-request) for which internal calls a request makes.

## Symptom → cause

| Symptom | Likely cause | Fix |
| ------- | ------------ | --- |
| Plugin does not start, "configuration failed" | Config JSON invalid, missing `process.env` variable, or unreadable `process.file`/`process.text` | Read the startup error in the console/log |
| Wrong config loaded / "no such file" | `.ts` and `.json` prefixes differ, or plugin file is not in a folder next to `config/` | `lib/plugin-acme.ts` ↔ `config/plugin-acme.json` |
| Port in use | Two plugins share `scimgateway.port` | Unique port per plugin |
| 404 on `/Users` | Wrong URL shape (extra segment), or plugin not started | [architecture.md](architecture.md#url-shape) |
| 401 | Wrong credentials, client IP not in `ipAllowList`, credential restricted by `baseEntities` | Check `scimgateway.auth.*`; the log says which |
| 405 on writes | Credential is `readOnly` | |
| `GET /Users/<id>` gives 404 for an existing user | `getUsers` `id eq` branch missing/wrong, returns several objects, or throws (any error there becomes 404) | Return exactly one object for `id eq` |
| PUT / PATCH fails or returns stale data | Same `id eq` problem; or `id` returned by getUsers differs from the id the endpoint expects | Use the endpoint's stable id as SCIM `id` |
| `POST /Groups` with members fails "does not reference the id of an existing user" | `getUsers` `id eq` cannot find the member | Fix the unique lookup |
| Valid filters (`userName eq`, `displayName eq`, `members.value eq`) fail with `invalidFilter` | Checked `if (getObj.rawFilter)` before `if (getObj.operator)` (simple filters set both) | Check `if (getObj.operator)` first, then `else if (getObj.rawFilter)` |
| Users have no `groups`, or listing users is slow | `getGroups` `members.value eq` missing, or one `getGroups` call per user | Implement the branch; or return `groups` (or `[]`) on users |
| A user has groups it is not member of | `members.value eq` branch ignores the filter and returns all groups | Filter by member |
| `modifyUser` receives `emails` as an object | Default `skipTypeConvert = false` (type-keyed) | Read `attrObj.emails.work.value`, or set `scim.skipTypeConvert: true` |
| `modifyUser` fails with empty `attrObj` | PATCH only changed groups | Treat `{}` as no-op |
| PATCH "remove members" returns 204 but members stay | `modifyGroup` ignores `operation: 'delete'`, or `getGroups` `id eq` does not return `members` (the gateway expands "remove all" from it) | Handle deletes; return `members` on `id eq` lookups |
| Duplicate create gives 400/500 instead of 409 | Endpoint duplicate error not recognized | `newErr.name += '#409'`, or keep the HelperRest error text in the message (its JSON carries `statusCode` 409) |
| Every error is scimType `invalidSyntax` | Plain `Error` with default name | Set `err.name` (`invalidFilter`, `invalidValue`, `#404`, ...) |
| Status code from `#xxx` ignored | Thrown object is a subclass of `Error`, not a plain `Error` | `throw new Error(...)` |
| Endpoint 404 on a lookup becomes a SCIM error instead of "not found" | Lookup errors are not caught | Catch status 404 in unique lookups and return empty `Resources` |
| Endpoint data silently missing in requests | `endpointMapper` dropped unmapped attributes | Check the mapper `err`; add mappings |
| Numbers come back as strings | `endpointMapper` inbound converts values to strings | Convert in the plugin if needed |
| IDs with `/` or spaces break | Ids not URL-encoded in endpoint paths | `encodeURIComponent(id)` in paths you build |
| Entra ID never deletes users | By design: it sends `PATCH active=false` | Disable in `modifyUser`; delete only if the user asked for that |
| PUT removed attributes or groups | PUT replaces; omitted attributes are cleared | Expected; or `scim.usePutSoftSync: true` |
| Endpoint auth fails with type `bearer` | HelperRest base64-encodes `auth.options.token` | Use an `Authorization` header in `connection.options.headers` ([helper-rest.md](helper-rest.md#authtype)) |
| PassThrough: endpoint gets no/old credentials | `ctx` not passed on, `authPassThroughAllowed` false, or code reads `ctx.request.header.authorization` (old shape) | Pass `ctx`; read `ctx.headers.get('authorization')` |
| Config passwords look scrambled | Encrypted on first start | Expected; see [configuration.md](configuration.md) |
| Secrets cannot be decrypted after renaming/moving the config | Encryption key includes the file name and machine id | Re-enter cleartext, or use `SEED` |
| Changes to an example plugin vanished | `postinstall` overwrites `lib/plugin-*.ts` examples | Use your own prefix |
| `and`/`or` filters behave oddly | `pluginAndOrFilterEnabled = true` without handling `getObj.and`/`or` | Set it back to `false` |
| "Strict sequencing is required" | OData paging requested a page out of order | Page sequentially ([helper-rest.md](helper-rest.md#odata-paging)) |

## Patterns not to copy from older examples

- `plugin-mssql` and `plugin-saphana` build SQL with string interpolation of client input (SQL injection).
  `plugin-mssql` also turns query errors into warnings (`.catch(err => logWarn(...))`), so failed writes
  report success. Use parameterized queries and let errors throw.
- `plugin-mssql` reads `ctx.request.header.authorization` for PassThrough; the current shape is
  `ctx.headers.get('authorization')`.
- `plugin-generic` checks `response.statusCode > 399` after `doRequest`; HelperRest already throws for those (harmless).
- Pre-v6.1 plugins used a dynamic-import initialization block; use the static block.

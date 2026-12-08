# Architecture and request lifecycle

What the gateway does around plugin handlers, and exactly which handlers each SCIM request
triggers. Read this when a plugin misbehaves in a way the API reference does not explain.

> Verified against scimgateway **v6.3.1** (`lib/scimgateway.ts`, `lib/utils-scim.ts`) and by
> tracing handler calls on a running gateway.

## Big picture

```
Identity provider (Entra ID, Okta, IGA, curl)
   |  HTTP(S), SCIM 1.1 / 2.0
   v
lib/scimgateway.ts   routing, IP allow list, auth, body parsing, filter parsing, PATCH/PUT
   |                 conversion, membership orchestration, paging, schemas, response formatting
   |  calls handler functions on the ScimGateway instance
   v
lib/plugin-acme.ts   endpoint-specific logic only (getUsers, createUser, ...)
   |  HelperRest / SQL driver / ldapjs / soap / ...
   v
Endpoint
```

One process can run several plugins (one `import` per plugin in `index.ts`). Each plugin is its own
`ScimGateway` instance with its own port, config file, log file and auth settings.

## URL shape

```
http(s)://host:port[/v1|/v2][/<baseEntity>]/<handle>[/<id>][?query]
```

- `<handle>` (case-insensitive): `Users`, `Groups`, `Bulk`, `Entitlements`, `Roles`, `api`, `Schemas`,
  `ResourceTypes`, `ServiceProviderConfig(s)`, plus `oauth`, `.well-known`, `logger`.
- If the first segment is a handle, `baseEntity` is the string `"undefined"`:
  `/Users` gives `"undefined"`, `/tenant1/Users` gives `"tenant1"`.
- `/v1` or `/v2` before the rest switches the SCIM version for that request.
- Unknown handle gives 404. More segments than `<baseEntity>/<handle>/<id>` gives 404.
- `GET /Users/<id>.json` is accepted (the `.json` suffix is stripped).
- JSON bodies are parsed; `x-www-form-urlencoded` and `multipart/form-data` are converted to JSON.

## Request pipeline

1. **No auth needed**: `GET /ping` (`hello`), `/.well-known/openid-configuration`,
   `/.well-known/jwks.json`, and `/pub/api` (plugin's `publicApi`).
2. `POST .../oauth/token` (gateway-issued tokens for `bearerOAuth`) and `.../auth` (validate credentials only).
3. Unknown handle: 404.
4. **IP allow list** (`scimgateway.ipAllowList`): not allowed gives 401. Client IP is the first
   `X-Forwarded-For` entry or other proxy headers, else the socket address.
5. **Authentication**: basic, bearer token, bearer JWT, gateway OAuth, PassThrough. `readOnly`
   credentials get 405 on writes; `baseEntities` restricts a credential to listed tenants. Failure
   gives 401; repeated failures from one IP are delayed.
6. If `scimgateway.chainingBaseUrl` is set, the request is proxied to that gateway instead.
7. **Dispatch** to the handler flow below.
8. **Response**: SCIM `schemas`, `meta.location` (unless `scim.skipMetaLocation`), `ETag`,
   attribute selection (`attributes`/`excludedAttributes`), `sortBy`/`sortOrder`, list paging fields.
   Errors are formatted by `jsonErr` (see [plugin-api-reference.md](plugin-api-reference.md#errors)).

`ctx` passed to handlers is `{ headers }` only for PassThrough with `authPassThroughAllowed = true`,
otherwise `undefined`.

## Handler calls per SCIM request

`getUsers(id eq X)` below means `getUsers(baseEntity, { attribute: 'id', operator: 'eq', value: X }, attrs, ctx)`.
"Groups of U" means `getGroups` with `members.value eq U` (paged by 200).

| Client request | Handler calls, in order |
| -------------- | ----------------------- |
| `GET /Users` (no filter) | `getUsers({ startIndex, count })` → groups of each user, unless users carry `groups` |
| `GET /Users?filter=userName eq "x"` | `getUsers({ attribute, operator, value, rawFilter, startIndex, count })` → groups of each user |
| `GET /Users?filter=a eq "1" and b eq "2"` | `getUsers` once per condition (5 parallel), results intersected by `id` (`or`: merged). With `pluginAndOrFilterEnabled`: one call with `getObj.and`/`or` |
| `GET /Users?filter=<complex>` | `getUsers({ rawFilter })` only |
| `GET /Users/<id>` | `getUsers(id eq)` → groups of the user (if the user has no `groups`). 0 or >1 results gives 404 |
| `POST /Users` | `getGroups(id eq G)` per `groups[]` entry → `getUsers(id eq M)` if a manager is referenced → **`createUser`** → `getUsers(id eq newId)` (or `userName eq`) → `modifyGroup(G, add newId)` per group |
| `PATCH /Users/<id>` | (`getUsers(id eq)` if `If-Match`) → **`modifyUser(attrObj)`** (always, may be `{}`) → `modifyGroup(G, add/delete id)` per changed group → `getUsers(id eq)` + groups of the user for the response |
| `PUT /Users/<id>` | `getUsers(id eq)` (current) → diff → **`modifyUser(diff)`** if anything changed → if body has `groups`: groups of the user, then `modifyGroup` add/delete for the difference → `getUsers(id eq)` + groups for the response |
| `DELETE /Users/<id>` | `getUsers(id eq)` (for logging) → groups of the user → `modifyGroup(G, delete id)` per group → **`deleteUser`** |
| `GET /Groups...` | `getGroups(...)` |
| `POST /Groups` | `getUsers(id eq M)` per member → **`createGroup`** → `getGroups(id eq newId)` (or `displayName eq`) |
| `PATCH /Groups/<id>` | Remove all (`remove members`, SCIM 1.1 `meta.attributes ["members"]`): `getGroups(id eq)` to expand into one delete per current member → **`modifyGroup(attrObj)`**. Replace `members` with `[]` goes through the PUT flow; if it throws: `getGroups(id eq)` + `getUsers(id eq M)` to produce a better error, and 204 if the membership already matches |
| `PUT /Groups/<id>` | `getGroups(id eq)` → diff → **`modifyGroup(diff)`** → `getGroups(id eq)` |
| `DELETE /Groups/<id>` | `getGroups(id eq)` → **`deleteGroup`** |
| `POST /Bulk` | The flows above per operation, ordered by `bulkId` dependencies; max operations from `ServiceProviderConfig` |
| `GET /Schemas`, `/ResourceTypes`, `/ServiceProviderConfig` | No handler. From `scimdef-v*.json`, or generated from `endpoint.map` |
| `GET /Entitlements`, `GET /Roles` | `getEntitlements` / `getRoles` |
| `/api`, `/pub/api` | `getApi`, `postApi`, `putApi`, `patchApi`, `deleteApi`, `publicApi` |

With `scim.groupMemberOfUser = true` the "groups of" lookups and the `modifyGroup` calls for user
requests are skipped; `groups` is passed to `createUser`/`modifyUser` and must come back from `getUsers`.

### Consequences for plugin code

- `getUsers(id eq)` is the most called handler. Make it fast and exact.
- A missing `members.value` branch in `getGroups` breaks `groups` on users, PUT, and user delete cleanup.
- A broken `id eq` lookup breaks `GET /Users/<id>`, PATCH/PUT responses, manager checks and `POST /Groups` with members.
- `modifyGroup` is called by user operations too; it must be idempotent.
- Errors thrown from the follow-up reads after a successful create are logged as warnings, the
  create still succeeds; errors from `modifyGroup` after create make the request fail
  ("user created, but there are group membership errors").

## Conversions done by the gateway

- **Filter parsing**: `attr op "value"`, `attr pr`, `attr not pr`, `emails[type eq "work"]` → `emails.type eq work`.
  Attribute names are normalized to schema casing. A filter on a typed multivalue or `roles`
  (`emails eq "x"`) becomes `emails.value`.
- **POST/PUT/PATCH bodies → `userObj`/`attrObj`**: SCIM 2.0 PATCH `Operations` are converted into one
  object; removals become `''`; typed multivalues become type-keyed objects; `operation: 'remove'` is
  normalized to `'delete'`; `schemas` and `meta` are dropped. Details in
  [plugin-api-reference.md](plugin-api-reference.md#modifyuser).
- **PUT**: becomes a diff against the current object. Attributes omitted from the body are cleared
  (`''`, `false`, or `operation: 'delete'`) unless `scim.usePutSoftSync = true`. `active` is only
  changed if present in the body. Omitted `groups` leaves memberships unchanged; `groups: []` removes all.
  The same applies to `members` on groups.
- **PATCH remove all members** (`remove path=members`, SCIM 1.1 `meta.attributes ["members"]`): expanded
  into one delete per current member before `modifyGroup` is called.
- **ETag**: from `meta.version` if the plugin returns it, otherwise a hash of the object (without groups).

## Startup and configuration

- `new ScimGateway()` derives the plugin name from the file that calls it (`lib/plugin-acme.ts` →
  `plugin-acme`) and loads `<plugin dir>/../config/plugin-acme.json`. A config error stops the process.
- It resolves `process.env.*` / `process.file.*` / `process.text.*` values, encrypts cleartext secrets
  in the file, creates `config/certs`, `config/wsdls`, `config/schemas` if missing, and starts the
  listener on `scimgateway.port` (no listener if `port` is not set).
- A `scimdef-v2.json` (or `scimdef-v1.json`) placed in the plugin's directory replaces the built-in schema.
- `getConfig()` returns the `endpoint` section only.

## Source map

| Concern | Where in `lib/scimgateway.ts` (search for) |
| ------- | ------------------------------------------- |
| Handler contracts (JSDoc) | `getUsers!:`, `createUser!:`, ... at the top of the class |
| Routing, auth | `onBeforeHandle`, `isAuthorized`, `route` |
| List / filter parsing | `getHandler` |
| Single object | `getHandlerId` |
| Create | `postHandler` |
| PATCH | `patchHandler` |
| PUT | `replaceUsrGrp`, `putHandler` |
| Delete | `deleteHandler` |
| Groups of a user | `getMemberOf` |
| Schema generation from `endpoint.map` | `getHandlerSchemas` |
| PATCH conversion, `patchObj`, `endpointMapper`, `jsonErr`, `addResources` | `lib/utils-scim.ts` |
| REST client | `lib/helper-rest.ts` |

# Plugin API reference

Contracts for the handler functions a plugin assigns on its `ScimGateway` instance.

> Verified against scimgateway **v6.3.1** by reading `lib/scimgateway.ts` / `lib/utils-scim.ts` and
> by observing handler inputs on a running gateway. The JSDoc on the handler declarations in
> `lib/scimgateway.ts` is the authoritative contract (VS Code IntelliSense shows it).

## Conventions

- Handlers are `async` and are assigned, not subclassed: `scimgateway.getUsers = async (...) => {}`.
- **`baseEntity`** (first argument) is the tenant/instance segment of the URL:
  `/Users` gives `"undefined"` (a string), `/tenant1/Users` gives `"tenant1"`. Read per-tenant settings
  from `config.entity[baseEntity]` and throw for unknown values.
- **`ctx`** (last argument) is `undefined`, except with Auth PassThrough (plugin set
  `authPassThroughAllowed = true` and config has `scimgateway.auth.passThrough.enabled = true`).
  Then it is `{ headers: Headers }`, a Fetch `Headers` object with the client's request headers:
  read the token with `ctx.headers.get('authorization')`. Pass `ctx` unchanged to
  `helper.doRequest(..., ctx)` and to nested `scimgateway.getUsers(..., ctx)` calls.
- The `id` your `getUsers`/`getGroups` return is what the gateway later passes to
  `modifyUser`/`deleteUser`/`modifyGroup`/`deleteGroup`, and what clients use in URLs.
  The gateway URL-decodes ids taken from the URL before calling you.
- **Success = return normally. Failure = throw.** See [Errors](#errors).
- Arguments are copies; you may mutate `getObj`/`userObj`/`attrObj` freely.

## Signatures

| Handler | Signature | Return |
| ------- | --------- | ------ |
| `getUsers` | `(baseEntity, getObj, attributes, ctx?)` | `{ Resources: user[], totalResults }` |
| `createUser` | `(baseEntity, userObj, ctx?)` | `{ id }` or `null` |
| `deleteUser` | `(baseEntity, id, ctx?)` | `null` |
| `modifyUser` | `(baseEntity, id, attrObj, ctx?)` | `null` (recommended) |
| `getGroups` | `(baseEntity, getObj, attributes, ctx?)` | `{ Resources: group[], totalResults }` |
| `createGroup` | `(baseEntity, groupObj, ctx?)` | `{ id }` or `null` |
| `deleteGroup` | `(baseEntity, id, ctx?)` | `null` |
| `modifyGroup` | `(baseEntity, id, attrObj, ctx?)` | `null` |
| `getEntitlements` | `(baseEntity, getObj, attributes, ctx?)` | as `getUsers`; served on `GET /Entitlements` (read-only) |
| `getRoles` | `(baseEntity, getObj, attributes, ctx?)` | as `getUsers`; served on `GET /Roles` (read-only) |

Every handler is optional. A missing handler gives an error for the routes that need it.
Group handlers are also used for user requests: see [architecture.md](architecture.md).

API-gateway handlers (non-SCIM, `lib/plugin-api.ts`). The return value is sent to the client as-is:

| Handler | Route | Signature |
| ------- | ----- | --------- |
| `getApi` | `GET /api`, `GET /api/<id>` | `(baseEntity, id \| undefined, query, ctx?)` |
| `postApi` | `POST /api` | `(baseEntity, body, ctx?)` |
| `putApi` | `PUT /api/<id>` | `(baseEntity, id, body, ctx?)` |
| `patchApi` | `PATCH /api/<id>` | `(baseEntity, id, body, ctx?)` |
| `deleteApi` | `DELETE /api/<id>` | `(baseEntity, id, ctx?)` |
| `publicApi` | any method on `/pub/api[/<id>]` | `(baseEntity='pub', method, id, query, body, ctx?)`. **No authentication**: the plugin must enforce its own |

`getApi` may return a `ReadableStream` for long-running work; the gateway streams it with heartbeats.

## getUsers / getGroups

### getObj

| Field | Meaning |
| ----- | ------- |
| `attribute` | SCIM attribute path, normalized to schema casing (`username` arrives as `userName`). Examples: `userName`, `name.familyName`, `members.value`, `emails.value` (a filter on `emails` arrives as `emails.value`), `emails.type` (from `emails[type eq "work"]`), `urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:manager.value` |
| `operator` | Lower-case: `eq`, `ne`, `co`, `sw`, `ew`, `gt`, `ge`, `lt`, `le`, `pr` (present, no `value`), `not pr` (custom: absent) |
| `value` | Filter value as a string, quotes removed |
| `rawFilter` | The original filter string (URL-decoded). Set on **every** client-filtered request (including simple filters), as well as unparsed complex filters. `undefined` on internal gateway lookups |
| `startIndex` | 1-based page start. Set on client list requests (default 1); **undefined on internal lookups** |
| `count` | Page size. Set on client list requests (default 200); **undefined on internal lookups**; `0` means "only totalResults" |
| `cursor` | `undefined` = index paging. `null` = first page of a cursor-paging request. A string = the `nextCursor` your plugin returned for the previous page (see [Pagination](#pagination)) |
| `and` / `or` | Only with `pluginAndOrFilterEnabled = true`: a second `{ attribute, operator, value }` to combine with this one |

Always default paging values yourself: `const startIndex = getObj.startIndex || 1`,
`const count = getObj.count ?? 200`.

Filters on `password` are rejected by the gateway. For a simple quoted filter such as
`GET /Users?filter=userName eq "someone@example.com"`, **both** the parsed fields and `rawFilter`
are populated:

```json
{
  "attribute": "userName",
  "operator": "eq",
  "value": "someone@example.com",
  "rawFilter": "userName eq \"someone@example.com\"",
  "startIndex": 1,
  "count": 200
}
```

Only quoted filter values (`attr op "val"`), `attr pr`, and `attr not pr` are parsed into
`attribute`/`operator`/`value`. Unquoted literals (e.g. `active eq true` without quotes) and
complex filters the gateway cannot split (mixed `and`/`or`, `not (...)`, nested brackets) arrive
with `operator`/`attribute`/`value` as `undefined` and only `rawFilter` set. **Always check
`if (getObj.operator)` before `else if (getObj.rawFilter)`** (or check
`getObj.rawFilter && !getObj.operator`). Checking `if (getObj.rawFilter)` first will wrongly reject
valid `userName`, `displayName`, and `members.value` filters.

### attributes

Array of requested attribute names; empty means all. `id` is always included when not empty.
Returning more than requested is fine: the gateway strips the response, applies
`excludedAttributes` and `sortBy`/`sortOrder` itself. Use `attributes` only to reduce endpoint work.

### Mandatory branches

The gateway issues these internally, so every `getUsers`/`getGroups` must handle them:

| Case | getObj | Must return |
| ---- | ------ | ----------- |
| No filter | no `operator`, no `rawFilter` | All objects, paged by `startIndex`/`count` |
| Unique user lookup | `operator: 'eq'`, `attribute` in `id`, `userName`, `externalId` | 0 or 1 user. Match `userName`/`externalId` case-insensitively |
| Unique group lookup | `operator: 'eq'`, `attribute` in `id`, `displayName`, `externalId` | 0 or 1 group |
| Groups of a user | `getGroups` with `attribute: 'members.value'`, `operator: 'eq'`, `value: <user id>` | Every group the user is a member of (`id`, `displayName`); paged with `startIndex`/`count` = 200 |

"Not found" is an empty `Resources` array, not an error. Anything else is optional; throw
`invalidFilter` for what the endpoint cannot do:

```ts
const err = new Error(`${action} error: filter "${getObj.attribute} ${getObj.operator}" is not supported`)
err.name = 'invalidFilter'
throw err
```

With the default `pluginAndOrFilterEnabled = false` the gateway resolves `a and b` / `a or b`
(not mixed, quoted values only) by calling your handler once per simple condition (5 at a time,
with `startIndex`, `count`, and `rawFilter` `undefined`) and intersecting or merging the results by
`id`. That needs simple-filter support for each attribute involved.

### Return value

```ts
{ Resources: [ /* user or group objects */ ], totalResults: number | null }
```

- Users need `id` and `userName`; groups need `id` and `displayName`. `id` should be a string.
  **All other attributes are free**: the gateway does not validate or strip them, so you may return
  endpoint attribute names (`jobTitle`, `costCenter`) as well as SCIM core names. Use SCIM core shapes
  where they fit (`name: { givenName, familyName }`, `emails: [{ value, type, primary }]`, `active` as
  boolean), since IdPs map those by default, and publish custom attributes in the schema
  ([schema.md](schema.md)).
- Keep the shapes the gateway relies on: `groups` / `members` as `[{ value: <id>, display? }]`,
  type-converted multivalues as arrays of `{ value, type }`, extension attributes under their `urn:` key.
- `totalResults`: the total number of matching endpoint objects, not the page length. Must be at
  least `startIndex - 1 + Resources.length` when returning items (the gateway clears `Resources` to
  `[]` if `startIndex > totalResults`). If unknown, return a number larger than what has been read so
  far (e.g. `startIndex - 1 + page.length + 1`) so the client asks for the next page. The gateway
  falls back to `Resources.length` when falsy.
- If the endpoint cannot page, fetch all and slice: `all.slice(startIndex - 1, startIndex - 1 + count)`.
- Optional extras: `startIndex` (if the endpoint changed it), `nextCursor` (native cursor paging),
  `meta: { created, lastModified, version }` (`meta.version` is used as the ETag if present).
- **Groups on users**: if `attributes` is empty or contains `groups`, the gateway calls `getGroups`
  with `members.value eq <id>` (5 in parallel) for each returned user without a `groups` property,
  stopping at the first user that has one. So include `groups` on all users or on none.
  Return `groups: []` on every user if the endpoint has no groups
  or you want to avoid these calls; return the real list (`[{ value: <group id>, display? }]`) if the
  user object already knows its groups.
- The gateway also accepts a bare array or a single object, but use `{ Resources, totalResults }`.

### Pagination

Cursor-based pagination (RFC 9865) is supported alongside the default index-based pagination (`startIndex`/`count`).

- **Gateway-managed cursor paging (automatic)**: If your plugin implements index paging (`startIndex`/`count` and `totalResults`) and does **not** set `nextCursor`, the gateway supports `?cursor` / `?cursor=<token>` automatically. It decodes `startIndex` and `count` from the client's cursor into `getObj.startIndex` / `getObj.count` (defaulting `count` when omitted) and encodes the next page offset into `nextCursor` in the response.
- **Native endpoint cursors (`nextCursor`)**: If the endpoint only supports its own continuation token (cannot jump to an arbitrary offset), pass `nextCursor` back when `getObj.cursor !== undefined`:
  - First page (`GET /Users?cursor`): `getObj.cursor` is `null` and `getObj.startIndex` is `1`.
  - Next pages (`GET /Users?cursor=<token>`): `getObj.cursor` is the `<token>` you previously returned in `nextCursor`, together with the gateway-computed `getObj.startIndex`.
  - Last page: set `nextCursor: null` (or omit it when `startIndex + Resources.length >= totalResults`).
- **OData `@odata.nextLink` APIs**: `HelperRest` handles both index paging and cursor pagination automatically via `ctx.paging` (see [helper-rest.md](helper-rest.md#odata-paging)).

## createUser

`userObj` is the client's body after conversion:

- Always has `userName` or `externalId` (the gateway rejects the request otherwise).
- `schemas` is removed. **`id` may be present** if the client sent one: ignore it, the endpoint owns ids.
- Any attributes the client sends, standard or custom. Typed multivalue attributes are **type-keyed objects** (see [Multivalue attributes](#multivalue-attributes)).
- `groups` is removed and handled by the gateway (it calls `modifyGroup` per group after the user
  is created) unless `scim.groupMemberOfUser = true`.
- Extension attributes arrive under the URN key:
  `{ "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": { "department": "IT", "manager": { "value": "<manager id>" } } }`.
  A referenced manager has already been verified with `getUsers` `id eq`.
- `password` may be present in clear text.

Return `{ id: '<endpoint id>' }` (preferred) or `null`. Afterwards the gateway reads the user back
with `getUsers` (`id eq`, or `userName eq` if no id was returned) to build the 201 response.

Duplicates: an endpoint error that HelperRest raised with HTTP 409 is passed through as SCIM 409
automatically. Otherwise mark it yourself:

```ts
} catch (err: any) {
  const newErr = new Error(`${action} error: ${err.message}`)
  if (/already exists|duplicate/i.test(err.message)) newErr.name += '#409'
  throw newErr
}
```

## createGroup

`groupObj` has `displayName` (or `externalId`) and optionally `members: [{ value: <user id> }]`. The
gateway has already checked that every member id exists. Return `{ id }` or `null` as for users.

## deleteUser / deleteGroup

Receive the endpoint `id`. Return `null`. Before `deleteUser`, the gateway removes the user from all
its groups via `modifyGroup` (errors ignored). The gateway's pre-delete lookup is only for logging and
ignores errors, so returning `404` for an unknown id requires `deleteUser`/`deleteGroup` to throw a
404 (via HelperRest or `err.name += '#404'`). Entra ID normally never deletes; it sends
`PATCH active=false`, which arrives in `modifyUser`.

## modifyUser

Called for `PATCH` and `PUT` (the gateway turns PUT into a diff against the current object).
`attrObj` contains **only the attributes that change**:

| attrObj content | Meaning |
| --------------- | ------- |
| `{ "title": "Boss" }` | Set |
| `{ "title": "" }` | Clear / remove the attribute |
| `{ "name": { "givenName": "B", "middleName": "" } }` | Set / clear sub-attributes; other sub-attributes unchanged |
| `{ "active": false }` | Disable (boolean; string `"false"` is converted) |
| `{ "urn:...:enterprise:2.0:User": { "department": "", "manager": { "value": "" } } }` | Clear extension attributes |
| `{ "roles": [{ "value": "admin" }, { "value": "x", "operation": "delete" }] }` | Untyped multivalue: array with optional `operation: 'delete'` |
| `{}` | Nothing to change (e.g. the PATCH only changed `groups`, which the gateway sends to `modifyGroup`). Must succeed |

`groups` never reaches `modifyUser` (unless `scim.groupMemberOfUser = true`): the gateway converts
group changes on a user into `modifyGroup` calls.

Return `null`. The gateway then reads the user back (`getUsers` `id eq` plus the user's groups),
merges `attrObj` into it and returns that. Returning an object makes the gateway use it as the
response instead.

**Document stores**: merge instead of translating by hand:

```ts
const stored = /* load object by id */
const updated = scimgateway.patchObj(stored, attrObj) // handles '', type-keyed and array multivalues, primary
/* save updated */
```

## modifyGroup

| attrObj | Meaning |
| ------- | ------- |
| `{ members: [{ value: 'u1' }] }` | Add member (may also carry `display`) |
| `{ members: [{ value: 'u1', operation: 'delete' }] }` | Remove member |
| `{ displayName: 'New' }` / `{ externalId: 'x' }` | Attribute change |

- Adding an existing member or removing a non-member must not fail.
- **Remove all members** (standard): SCIM 2.0 `{"op":"remove","path":"members"}` or SCIM 1.1
  `{"meta":{"attributes":["members"]}}`. Both give `members: ''` internally; the gateway then reads the group
  (`getGroups` `id eq`, which must return `members`) and sends one `{ value, operation: 'delete' }` per
  current member (or `{ members: [] }` if the group was already empty—treat `[]` as a no-op). Other
  group attributes are not touched. The plugin never receives `members: ''`.
- **PUT** with `members: []` (and PATCH replace `members` with `[]`) empties the group through the PUT
  logic, which also sends one delete per current member.
- The gateway also calls `modifyGroup` for user-centric changes: user create with `groups`, PATCH/PUT
  user `groups`, and user delete.
- The response is 204 unless the client asked for `attributes`.

## Multivalue attributes

With the default `scim.skipTypeConvert = false`, multivalued attributes that have a `type`
sub-attribute in the active schema (by default `emails`, `phoneNumbers`, `ims`, `photos`, `addresses`,
`entitlements`, `x509Certificates`; a custom `scimdef` can change the list, see [schema.md](schema.md)) reach
`createUser`/`modifyUser` as **objects keyed by `type`**:

```json
"emails": {
  "work": { "value": "a@example.com", "type": "work", "primary": true },
  "home": { "value": "", "type": "home", "operation": "delete" },
  "undefined": { "value": "b@example.com", "type": "undefined" }
}
```

- An element without `type` uses the key (and type) `"undefined"`.
- A delete has `operation: 'delete'` and `value: ''`.
- Two elements with the same type in one request is an error (the gateway rejects it).
- `scimgateway.isMultiValueTypes('emails')` tells whether an attribute is converted.

Other multivalues (`groups`, `members`, `roles`, custom arrays) and everything with
`scim.skipTypeConvert = true` arrive as **arrays**, where removals carry `operation: 'delete'`.

What you **return** from `getUsers` uses the array form for these attributes.

## Errors

Throw a **plain `Error`** (`err.constructor === Error`; subclasses lose the status mapping). The
gateway converts it into a SCIM error:

| Thrown | Client gets |
| ------ | ----------- |
| `new Error(msg)` | scimType `invalidSyntax`, the default status of the operation (below) |
| `err.name = 'invalidFilter'` (or another SCIM scimType, e.g. `invalidValue`, `mutability`) | That scimType |
| `err.name += '#404'` (any 3-digit code except 2xx) | That HTTP status. With `#409` the scimType becomes `uniqueness` |
| message contains a JSON object with `statusCode` 401, 403, 404 or 409 (what HelperRest throws) | That HTTP status, as long as `err.name` has no `#code` |

Default status on errors: list/filter `GET` 400 (SCIM 1.1: 500), `GET /<id>` 404, `POST` 400
(1.1: 500), `PATCH`/`PUT`/`DELETE` 500. The detail text is `scimgateway[<plugin>] <message>`.

## Useful ScimGateway members

| Member | Purpose |
| ------ | ------- |
| `getConfig()` | The `endpoint` section of the plugin config (secrets decrypted) |
| `getSecret('endpoint.x.y')` | Decrypt (and encrypt in the file on first use) a custom secret key not named password/secret/clientSecret/token/apiKey |
| `pluginName`, `configDir`, `configFile`, `pluginDir`, `gwDir` | Names and paths (read-only) |
| `logDebug/logInfo/logWarn/logError(baseEntity, msg)` | Logging (masks password/token values) |
| `patchObj(obj, attrObj)` | Merge a `modifyUser` attrObj into a stored SCIM object |
| `endpointMapper(direction, obj, map, mapOverride?)` | Config-driven mapping, returns `[result, err]`, see [endpoint-mapper.md](endpoint-mapper.md) |
| `isMultiValueTypes(attr)` | True if the attribute arrives type-keyed |
| `getUserGroups(baseEntity, userId, ctx)` | The user's groups via your `getGroups` `members.value` branch |
| `getNextStartIndex(totalResults, startIndex, itemsPerPage)` | Paging helper |
| `getArrayObject(obj, 'emails', 'work')` | Find a typed element in a SCIM array |
| `Lock` | `const lock = new scimgateway.Lock(); await lock.acquire(); ...; lock.release()` |
| `copyObj(obj)`, `extendObj(obj, src)` | Deep copy / deep merge |
| `getTestModeUsers()`, `getTestModeGroups()` | Built-in test data (used by plugin-loki) |
| `sendMail(msgObj, isHtml?)` | Send mail with the configured `scimgateway.email` settings |
| Calling handlers | `await scimgateway.getUsers(baseEntity, { attribute: 'id', operator: 'eq', value }, ['id'], ctx)` from inside another handler |

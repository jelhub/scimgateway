# HelperRest (REST endpoints)

`HelperRest` is the REST client plugins use to call their endpoint. It reads connection settings
from `endpoint.entity.<baseEntity>.connection`, gets and refreshes tokens, retries, fails over
between base URLs, follows OData paging and supports Auth PassThrough.

> Verified against scimgateway **v6.3.1** (`lib/helper-rest.ts`). The JSDoc on `doRequest` and the
> README "HelperRest" section have more config examples.

## Usage

```ts
import { ScimGateway, HelperRest } from 'scimgateway'
const scimgateway = new ScimGateway()
const helper = new HelperRest(scimgateway)

const res = await helper.doRequest(baseEntity, 'GET', `/users/${encodeURIComponent(id)}`, null, ctx)
// res = { statusCode: 200, statusMessage: 'OK', body: <parsed JSON, or text> }
```

`doRequest(baseEntity, method, path, body?, ctx?, opt?)`

| Argument | Notes |
| -------- | ----- |
| `baseEntity` | Selects `endpoint.entity[baseEntity].connection`. Unknown entity throws `unsupported baseEntity` |
| `method` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` |
| `path` | Appended to the current base URL (`baseUrls[0]`, or the failover URL in use). A full URL (`https://...`) bypasses the connection config entirely (no auth, no cache), except `proxy`; pass auth via `opt` |
| `body` | Object (sent as JSON) or string. With `opt.headers['Content-Type'] = 'application/x-www-form-urlencoded'` an object is form-encoded |
| `ctx` | Pass the handler's `ctx` unchanged. With PassThrough it carries the client's `Authorization` header, which then replaces the configured auth. Also carries `ctx.paging` for OData paging |
| `opt` | Per-call Fetch options merged into the request, e.g. `{ headers: { 'X-Custom': '1' } }`, `{ abortTimeout: 300 }` (seconds, default `idleTimeout - 1`) |

### Errors

`doRequest` **throws for HTTP status >= 400**, with `err.message = JSON.stringify({ statusCode, statusMessage, body })`.
So you do not need to check `res.statusCode > 399` (some examples still do; harmless).

- Wrap it as `throw new Error(`${action} error: ${err.message}`)`: if the status was 401, 403, 404
  or 409, the gateway passes it through to the SCIM client (endpoint 409 → SCIM `uniqueness` 409).
- Read the status when you need to branch (e.g. 404 = not found on a unique lookup):

  ```ts
  const getStatusCode = (err: any) => { try { return JSON.parse(err.message).statusCode } catch { return undefined } }
  ```
- 404 responses are logged at debug level, other errors at error level. Set `ctx.skipLogAsError = true`
  on a ctx object you own to log expected failures at debug level.

## Connection config

```json
"endpoint": {
  "entity": {
    "undefined": {
      "connection": {
        "baseUrls": ["https://api.example.com/v1", "https://api-backup.example.com/v1"],
        "auth": { "type": "oauth", "options": { "tokenUrl": "...", "clientId": "...", "clientSecret": "process.env.ACME_SECRET" } },
        "options": {
          "headers": { "X-Tenant": "acme" },
          "tls": { "rejectUnauthorized": true, "ca": "ca.pem", "key": "key.pem", "cert": "cert.pem" }
        },
        "proxy": { "host": "http://proxy:3128", "username": null, "password": null }
      }
    }
  }
}
```

- `baseUrls`: one or more; extra URLs are used for failover.
- `options`: Fetch options merged into every request (`headers`, `tls`). TLS file names are relative to
  `config/certs/` unless absolute. Bun supports `tls` options; with Node.js use `NODE_EXTRA_CA_CERTS` /
  `NODE_TLS_REJECT_UNAUTHORIZED` instead.
- `proxy`: HTTPS proxy, optionally with basic auth.
- Secrets named `password`, `secret`, `clientSecret`, `token`, `apiKey` (any casing) are encrypted in
  the file on first start. Other key names are not: use `process.env.NAME` for them (e.g. header values).
  A `process.env.NAME` reference must be the whole value, not part of a string.

### auth.type

| type | options | Sends |
| ---- | ------- | ----- |
| (none / omitted) | | No `Authorization` header (use `options.headers` for API keys) |
| `basic` | `username`, `password` | `Authorization: Basic base64(user:pass)` |
| `bearer` | `token` | `Authorization: Bearer base64(token)`. **The token is base64-encoded.** If the API expects the raw token, omit `auth` and set `options.headers.Authorization` to `"process.env.ACME_AUTH"` with the variable holding `Bearer <token>` |
| `oauth` | `tokenUrl`, `clientId`, `clientSecret`, optional `scope` / `resource`; or `azureTenantId` instead of `tokenUrl` for Entra ID | Client-credentials token, cached and refreshed 30 s before expiry |
| `token` | `tokenUrl`, `username`, `password` | POSTs username/password (form-encoded) to `tokenUrl`, uses `access_token`/`token`/`accessToken` from the response |
| `oauthJwtBearer` | Entra ID: `azureTenantId`, `clientId`, `tls.key`/`tls.cert`, or `fedCred`; Google: `serviceAccountKeyFile`, `jwtPayload.scope/subject`; generic: `tokenUrl`, `tls.key`, `jwtPayload` | JWT-bearer / client-assertion token |
| `oauthSamlBearer` | `tokenUrl`, `samlPayload` (`clientId`, `companyId`, `nameId`, ...), `tls.key`/`tls.cert` | SAML-bearer token (SAP SuccessFactors style) |

With `azureTenantId` and no `baseUrls`, the base URL defaults to `https://graph.microsoft.com/beta`;
with `serviceAccountKeyFile`, to `https://www.googleapis.com`.

API key in a header:

```json
"connection": {
  "baseUrls": ["https://api.example.com"],
  "options": { "headers": { "X-API-Key": "process.env.ACME_API_KEY" } }
}
```

## Retries and failover

Retried automatically (up to the number of `baseUrls`, switching base URL each time):
connection refused / DNS failure / timeout / abort, HTTP 504, HTTP 401 with an `oauth*` auth type
(token is re-requested), and throttling: HTTP 429 (waits `Retry-After` + 1 s, default 10 s, a few extra
attempts) or an error message containing `ratelimit` (waits 60 s). Other errors are thrown immediately.

## Auth PassThrough

With `scimgateway.authPassThroughAllowed = true` in the plugin and
`scimgateway.auth.passThrough.enabled = true` in config, the IdP's `Authorization` header is accepted by
the gateway without validation and forwarded by `doRequest(..., ctx)` to the endpoint, which then
decides. Always pass `ctx`; for nested calls where you need your own ctx object, copy the headers:
`{ headers: ctx?.headers }`.

## OData paging

For APIs that return `@odata.nextLink` (such as Microsoft Graph), `HelperRest` handles **both**
index-based paging (`startIndex`/`count`) and cursor-based pagination (RFC 9865, `cursor`) when you
attach `{ startIndex, cursor }` to `ctx.paging`:

```ts
const paging = { startIndex: getObj.startIndex, cursor: getObj.cursor }
if (!ctx) ctx = { paging }
else ctx.paging = paging

const res = await helper.doRequest(baseEntity, 'GET', '/users?$top=100&$count=true', null, ctx,
  { headers: { ConsistencyLevel: 'eventual' } })

// After the call, HelperRest populates ctx.paging:
// - ctx.paging.nextLink: relative/full @odata.nextLink (if more pages exist)
// - ctx.paging.nextCursor: opaque token (in cursor mode) or null on the last page
// - ctx.paging.totalResults: from @odata.count / cache (undefined on a single-page response)
const items = res.body.value ?? []
const ret: any = {
  Resources: items.map(toScim),
  totalResults: ctx.paging.totalResults ?? (getObj.startIndex ? getObj.startIndex - 1 + items.length : items.length),
}
if (getObj.cursor !== undefined) ret.nextCursor = ctx.paging.nextCursor ?? null
if (getObj.startIndex !== ctx.paging.startIndex) ret.startIndex = ctx.paging.startIndex
```

- **Index mode** (`getObj.cursor === undefined`): `HelperRest` caches each `@odata.nextLink` keyed by the next `startIndex` (for 5 minutes). Pages must be requested sequentially; an out-of-order `startIndex` throws `"Strict sequencing is required"`.
- **Cursor mode** (`getObj.cursor !== undefined`): On the first page (`getObj.cursor === null`), `HelperRest` requests the initial URL and, if `@odata.nextLink` is returned, generates a random `ctx.paging.nextCursor` cached to that `@odata.nextLink` (5-minute TTL, matching `ServiceProviderConfig.pagination.cursorTimeout`). On subsequent calls (`getObj.cursor` is that token), `HelperRest` fetches the cached `@odata.nextLink` directly, or sets `ctx.paging.nextCursor = null` when no `@odata.nextLink` remains.
- **Invalid/expired cursors**: If a cursor is unknown or expired, `HelperRest` throws an `Error` with `err.name = 'invalidCursor'`. Copy `newErr.name = err.name` when wrapping errors so the SCIM client receives `scimType: "invalidCursor"`.
- **Single-page responses**: When page 1 has no `@odata.nextLink`, `HelperRest` leaves `ctx.paging.totalResults` `undefined`, so fall back to `startIndex - 1 + items.length` as shown above (see `getUsers` and `getGroups` in `lib/plugin-entra-id.ts`, which implement both index and cursor OData paging).

## Other members

- `helper.getAccessToken(baseEntity, connectionObj)` returns the cached token object, e.g. for other protocols.
- `helper.getGraphUrl()` returns the Microsoft Graph base URL.
- Create one `HelperRest` per plugin; it caches clients and tokens per `baseEntity`.

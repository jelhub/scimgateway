# Configuration (agent summary)

Each plugin has one JSON file, `config/plugin-<name>.json`, with two top-level objects:
`scimgateway` (gateway core, handled by the gateway) and `endpoint` (free-form, for the plugin;
returned by `scimgateway.getConfig()`). Full user documentation: README "Configuration".

> Verified against scimgateway **v6.3.1** (`processConfig` and constructor in `lib/scimgateway.ts`,
> `config/plugin-*.json`).

## Values from environment, files and secrets

| Value | Effect |
| ----- | ------ |
| `"process.env.ACME_SECRET"` | Replaced by the environment variable at startup. Missing variable = startup error. Must be the whole value |
| `"process.text./path/file.txt"` | Replaced by the raw content of the file |
| `"process.file./path/secrets.json"` | Looked up in a shared JSON file under the key `<plugin name>.<dot path>`, e.g. `"plugin-acme.endpoint.entity.undefined.connection.auth.options.password": "..."` |
| Cleartext under a key named `password`, `secret`, `clientSecret`, `token` or `apiKey` (any casing, any depth) | **Encrypted in the file on first start** and decrypted in memory. Scrambled-looking values are encrypted, not broken. The key is derived from the config file name plus the machine id, or plus env `SEED` if set. So an encrypted file cannot be renamed (e.g. to a new plugin prefix) or moved to another machine without `SEED`: re-enter the cleartext values instead |
| Custom secret key names | Not encrypted automatically. Use `process.env.*`, or call `scimgateway.getSecret('endpoint.path.to.key')` in the plugin, which decrypts and encrypts the file value on first use |
| `null` | Feature or credential disabled |

Never write real secrets into files you commit. Prefer `process.env.*` in shared configs.

## `scimgateway` core options

| Option | Default | Notes |
| ------ | ------- | ----- |
| `port` | none | Listener port, unique per plugin. No port = no listener |
| `localhostonly` | `false` | Listen on localhost only |
| `idleTimeout` | `120` | Seconds; also HelperRest's default request timeout |
| `chainingBaseUrl` | `null` | Proxy all requests to another gateway |
| `scim.version` | `"2.0"` | `"1.1"` or `"2.0"`; URL prefix `/v1` / `/v2` overrides per request |
| `scim.skipTypeConvert` | `false` | `true`: typed multivalues reach plugins as arrays instead of type-keyed objects |
| `scim.skipMetaLocation` | `false` | Omit `meta.location` (behind reverse proxies) |
| `scim.groupMemberOfUser` | `false` | `true`: membership lives on the user (`groups` passed to create/modifyUser and returned by getUsers); the gateway stops orchestrating `modifyGroup` |
| `scim.usePutSoftSync` | `false` | `true`: PUT only sets attributes present in the body and never removes groups |
| `ipAllowList` | `[]` | Allowed client IPs / CIDRs. Empty = all |
| `certificate` | `null`s | TLS: `key`, `cert`, `ca` (file names in `config/certs/` or absolute paths), or `pfx.bundle` + `pfx.password` (Node.js only) |
| `log` | see below | |
| `auth` | see below | |
| `email`, `azureRelay`, `stream` | disabled | Error mails, Azure Relay listener, SCIM Stream. Leave disabled unless the task is about them (README) |

### Logging (`scimgateway.log`)

| Option | Notes |
| ------ | ----- |
| `loglevel.file` | `off`, `debug`, `info`, `warn`, `error`. Log file: `logs/<plugin name>.log` (or `logDirectory`) |
| `loglevel.console` | Same levels, to stdout/stderr |
| `loglevel.push` | Level for the live log at `GET /logger` (browser or `curl -N`), default `info` |
| `customMasking` | Extra attribute names to mask, e.g. `["ssn"]`. `password`, tokens and client secrets are always masked |
| `colorize`, `maxSize` (MB, 20), `maxFiles` (5), `logDirectory` | |

Use `loglevel.file: "debug"` while developing: every request, each handler call with its `getObj` /
`attrObj`, every HelperRest request/response and the final result are logged.

## Gateway authentication (`scimgateway.auth`)

How clients (the IdP) authenticate to the gateway. Several methods can be active at once. Every entry
supports `readOnly` (GET only, writes get 405) and `baseEntities` (restrict to these tenants; empty = all).

| Block | Fields |
| ----- | ------ |
| `basic[]` | `username`, `password` |
| `bearerToken[]` | `token` (shared secret) |
| `bearerJwt[]` | `secret` (HS*), or `publicKey` (file in `config/certs`), or `wellKnownUri`, or `azureTenantId` (Entra ID provisioning tokens); `options` passed to JWT verify (e.g. `issuer`, `audience`) |
| `bearerOAuth[]` | `clientId`, `clientSecret`; clients get tokens from `POST /oauth/token` |
| `passThrough` | `enabled`, `readOnly`, `baseEntities`. Any `Authorization` header is accepted and forwarded to the endpoint via `ctx`; requires `authPassThroughAllowed = true` in the plugin |

An entry is active only when its secret field is set (e.g. `password`, `token`). Shipped examples
use `gwadmin` / `password`; change before any non-local use.

## `endpoint` section (plugin-specific)

Free-form, but follow the convention the helpers rely on:

```json
"endpoint": {
  "entity": {
    "undefined": { "connection": { "baseUrls": ["https://api.example.com"], "auth": { } } },
    "tenant2":   { "connection": { "baseUrls": ["https://tenant2.example.com"], "auth": { } } }
  },
  "map": { "user": { }, "group": { } }
}
```

- `entity.<baseEntity>`: per-tenant settings. `undefined` is used when the URL has no tenant segment.
  Read with `config.entity[baseEntity]`; throw when missing.
- `entity.<baseEntity>.connection`: consumed by HelperRest ([helper-rest.md](helper-rest.md)).
- `entity.<baseEntity>.mapOverride`: per-tenant override of `map` ([endpoint-mapper.md](endpoint-mapper.md)).
- `map`: only for plugins using `endpointMapper`. Its presence also changes the published schema.
- Add any plugin-specific settings you need (page size, default values, feature flags) here rather
  than hardcoding them.

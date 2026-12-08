# endpointMapper, valueMap and generated schemas

`scimgateway.endpointMapper()` translates attribute names and values between SCIM and the endpoint,
driven by `endpoint.map` in the plugin config. The same map also defines the published User/Group schema,
replacing the default one. `mapTo` names do not have to be SCIM core attributes: only `id`, `userName` and
(groups) `displayName` are required, anything else can be a custom name ([schema.md](schema.md)). `plugin-generic`, `plugin-ldap` and `plugin-entra-id`
use it. It suits endpoints whose attributes differ from SCIM mostly by name, nesting or value. For
a handful of attributes, plain mapping functions (as in [plugin-template.ts](plugin-template.ts)) are
often clearer.

> Verified against scimgateway **v6.3.1** (`lib/utils-scim.ts`, `getHandlerSchemas` in
> `lib/scimgateway.ts`) by running the mapper on sample data.

## Map structure

```json
"endpoint": {
  "map": {
    "user": {
      "uid":        { "mapTo": "id,userName",            "type": "string" },
      "firstName":  { "mapTo": "name.givenName",         "type": "string" },
      "enabled":    { "mapTo": "active",                 "type": "boolean" },
      "mail":       { "mapTo": "emails.work.value",      "type": "string" },
      "mobile":     { "mapTo": "phoneNumbers.mobile.value", "type": "string" },
      "memberOf":   { "mapTo": "groups.value",           "type": "array" },
      "tags":       { "mapTo": "tags",                   "type": "array" },
      "status":     { "mapTo": "userType",               "type": "string", "valueMap": { "E": "Employee", "C": "Contractor" } },
      "jobTitle":   { "mapTo": "title",                  "type": "string", "schema": { "description": "Job title shown in the directory." } }
    },
    "group": {
      "id":          { "mapTo": "id",          "type": "string" },
      "displayName": { "mapTo": "displayName", "type": "string" },
      "members":     { "mapTo": "members",     "type": "complexArray" }
    }
  }
}
```

- **Key** = endpoint attribute name (may contain dots for nested endpoint objects, e.g. `employeeOrgData.costCenter`).
- **`mapTo`** = SCIM attribute path. Comma-separated for several SCIM attributes from one endpoint value (`"id,userName"`).
- Typed multivalues are addressed by type: `emails.work.value`, `addresses.work.postalCode`. This matches the
  type-keyed `userObj`/`attrObj` the gateway delivers (default `skipTypeConvert = false`).
- **`type`**: `string`, `boolean`, `integer`, `array`, `complexObject`, `complexArray`.
  - `complexObject` / `complexArray`: the whole SCIM attribute is copied as-is (one-to-one), e.g. `name`, `emails`, `members`.
  - `array`: outbound, a comma-separated string becomes an array; inbound, values are wrapped in an array.
    `mapTo` ending in `.value` (e.g. `groups.value`) yields `[{ value }]` objects.
  - `typeInbound: "string"` with `type: "array"`: inbound, the array is joined into one comma-separated string.
- **`valueMap`**: `{ "<endpoint value>": "<SCIM value>" }`, see below.
- **`schema`**: overrides for the generated SCIM schema attribute, see below. Ignored by the mapping itself.

## Calling it

```ts
const [endpointAttrs] = scimgateway.endpointMapper('outbound', attributes, config.map.user)   // ['userName','emails'] -> ['uid','mail']
const [endpointAttr] = scimgateway.endpointMapper('outbound', getObj.attribute, config.map.user) // 'userName' -> 'uid' (string in, string out)
const [body, err] = scimgateway.endpointMapper('outbound', userObj, config.map.user)           // SCIM object -> endpoint object
const [scimUser, err2] = scimgateway.endpointMapper('inbound', endpointObj, config.map.user)    // endpoint object -> SCIM object
```

Signature: `endpointMapper(direction, parseObj, mapObj, mapOverride?)` → `[result, Error | null]`.
`direction` must be `'outbound'` (SCIM → endpoint) or `'inbound'` (endpoint → SCIM).

## Behaviors to know (verified)

| Behavior | Consequence |
| -------- | ----------- |
| Outbound: SCIM attributes without a mapping are **dropped**, and `err` lists them (`endpointMapper - no valid map for: title,roles.value`). Unmapped types of typed multivalues (e.g. `emails.home` when only `emails.work.value` is mapped) are dropped silently | Decide per call whether `err` should fail the request (strict) or be ignored (lenient). Ignoring it silently loses data the IdP sends |
| Outbound: cleared values stay `''`; a deleted typed element (`operation: 'delete'`) maps to `''` | Translate `''` to whatever "clear" means for the endpoint (often `null`) |
| Outbound: `boolean` strings `"true"/"false"` become booleans | |
| Inbound: endpoint attributes without a mapping are dropped | Map everything the client should see |
| Inbound: values become **strings** (numbers too), except booleans and arrays; `null` values are removed | An `integer` endpoint value arrives as `"42"` |
| Inbound: `id` is **URL-encoded** (`a/b` → `a%2Fb`), also `members[].value` / `groups[].value` | The gateway decodes ids from URLs, so modify/delete receive the original id |
| Inbound: `emails.work.value` style mappings are reassembled into SCIM arrays `[{ type: 'work', value }]` | |
| `valueMap` miss: outbound or inbound value not in the map → value kept as-is, `err.name = 'invalidValue'`, message contains `valueMap` | Used for allowlisting (below) |
| Inbound with `err`: the result is still returned | Check `err` only where it matters |

## valueMap: renaming and allowlisting

```json
"group": {
  "displayName": {
    "mapTo": "displayName",
    "type": "string",
    "valueMap": { "app-admins-prod": "Admins", "app-users-prod": "Employees" }
  }
}
```

Clients only see and manage `Admins` and `Employees`, stored at the endpoint as `app-admins-prod` /
`app-users-prod`. `plugin-generic` treats any non-empty `valueMap` as an allowlist: objects whose value
is not in the map are skipped in `getUsers`/`getGroups` (`err.message.includes('valueMap')`), and creating
one is rejected.

## mapOverride per baseEntity

`endpoint.entity.<baseEntity>.mapOverride` is deep-merged over `endpoint.map` for that tenant, for both
mapping (pass it as the 4th argument) and the published schema:

```ts
const [scimUser] = scimgateway.endpointMapper('inbound', obj, config.map.user, config.entity[baseEntity]?.mapOverride?.user)
```

## Generated schema (and AI/MCP hints)

When `endpoint.map` exists, the default User/Group attribute lists are skipped and `GET /Schemas` is
built from the map:

- One attribute per `mapTo` (each name of a comma-separated `mapTo`, except `id`). Attributes that exist in
  the standard SCIM schema reuse its definition (and its AI-friendly description); others are created as
  `string` (or `boolean`), with `complex` for `complexObject`/`complexArray`. `userName` is marked required.
- `emails.work.value` style mappings create a complex multivalue attribute with a `type` sub-attribute whose
  `canonicalValues` list the mapped types.
- With `endpoint.map.user` present, the enterprise extension schema is no longer published.

Override per attribute with `schema`:

```json
"employeeHireDate": {
  "mapTo": "employeeHireDate",
  "type": "string",
  "schema": {
    "description": "The user's hire date in format YYYY-MM-DD.",
    "required": false,
    "mutability": "readWrite",
    "canonicalValues": [],
    "x-agent-schema": { "type": "string", "format": "date", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" }
  }
}
```

- `description` tells clients (including AI agents using the gateway as an MCP tool) what the attribute is
  and endpoint rules for it (formats, how to derive it on create).
- `x-agent-schema` is copied into the schema as machine-readable constraints for AI/MCP clients.
- `mutability`, `required`, `caseExact`, `canonicalValues`, `returned`, `uniqueness`, and `subAttributes`
  (array of `{ name, type, description, mutability, ... }`) are supported. For complex attributes,
  keys like `"roles.type.canonicalValues"` set a sub-attribute property; on a sub-attribute mapping,
  `"parent-schema": { ... }` sets properties of the parent.
- `plugin-entra-id.json` is the full worked example (including `comment*` keys explaining placeholders).

Without `endpoint.map`, publish a custom schema by copying `scimdef-v2.json` (or `-v1`) from the
gateway's `lib/` into your plugin's directory and editing it ([schema.md](schema.md#option-b-a-custom-scimdef-v2json--scimdef-v1json)).

## Gotchas

- `plugin-generic`'s request paths and `modifyGroup` are written for a SCIM target; adapt them.
- `roles` must be mapped as `roles.value` (array) or `complexArray`; a delete operation on roles is
  rejected by the mapper.
- Remove mappings whose endpoint preconditions are not met (e.g. Entra ID `signInActivity` needs P1/P2).
- The map is also the attribute allowlist for what clients can see. Keep `id` mapped.

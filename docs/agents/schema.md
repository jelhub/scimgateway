# Attributes and schema

What the gateway requires of user and group objects, which attribute names have special meaning, and how
to publish a schema that describes the attributes your plugin actually uses.

> Verified against scimgateway **v6.3.1** (`lib/scimgateway.ts`, `lib/utils-scim.ts`).

## Only three attributes are required

| Object | Required | Everything else |
| ------ | -------- | --------------- |
| User | `id`, `userName` | Free: any attribute names, nesting and values the endpoint and the client agree on |
| Group | `id`, `displayName` | Free |

The gateway does **not** validate request bodies or plugin results against a schema, and does not strip
unknown attributes. Requests reach the plugin as sent (after PATCH/PUT conversion), and whatever the
plugin returns reaches the client, except that `password`, `null` values and empty objects/arrays are
removed from responses. Keys starting with `urn:` are treated as schema extensions and added to `schemas`.

So a plugin may expose endpoint attributes directly (`jobTitle`, `costCenter`, `badgeNumber`, ...) instead
of forcing them into SCIM core names. Use standard SCIM names where they fit, because IdPs map those out
of the box. For anything else, use the endpoint's own names and publish them in the schema (below) so
clients and AI agents can discover them.

## Attribute names with special gateway behavior

| Attribute | Behavior |
| --------- | -------- |
| `id` | Endpoint key; used in URLs and passed to modify/delete. Ignore a client-supplied `id` on create |
| `userName` / `externalId` (users), `displayName` / `externalId` (groups) | Unique lookups (`eq`) the gateway issues internally |
| `groups` (users), `members` (groups) | Membership. Managed by the gateway through `modifyGroup` and `getGroups` `members.value eq` (unless `scim.groupMemberOfUser = true`). Arrays of `{ value: <id>, display? }` |
| Multivalued attributes that have a `type` sub-attribute **in the active schema** (default: `emails`, `phoneNumbers`, `ims`, `photos`, `addresses`, `entitlements`, `x509Certificates`) | Delivered to create/modify as type-keyed objects (`emails.work.value`) unless `scim.skipTypeConvert = true`. Other arrays (custom ones too) are delivered as arrays |
| `roles` | Array; a filter on `roles` becomes `roles.value` |
| `active` | String `"true"/"false"` converted to boolean; Entra ID uses `active=false` instead of DELETE |
| `password` | Never returned; filtering on it is rejected |
| `manager.value` in an extension (e.g. enterprise), or `managerId` | On create, the referenced id must exist (`getUsers` `id eq`) |
| `meta.version` | Used as ETag when returned |
| `urn:...` keys | Extension attributes; their sub-attributes arrive as `{ "urn:...:User": { "department": "x" } }` |

Filter attribute names are matched case-insensitively against the active schema and normalized to its
casing; names not in the schema are passed to the plugin unchanged.

## Publishing the schema

`GET /Schemas` (and `/ResourceTypes`) tells clients which attributes exist. Clients such as Entra ID
and IGA tools, and AI agents using the gateway as an MCP tool, use it to build mappings and requests.
Pick one of two ways:

### Option A: `endpoint.map` (config-driven, recommended with endpointMapper)

If the plugin config has `endpoint.map.user` / `endpoint.map.group`, the gateway ignores the default User
and Group attribute lists and builds them from the map: one attribute per `mapTo`, plus anything set in
the entry's `schema` object (`description`, `required`, `mutability`, `canonicalValues`, `subAttributes`,
`x-agent-schema`, ...). Attributes with standard SCIM names start from the standard definition. The
enterprise extension is no longer published. Details and examples: [endpoint-mapper.md](endpoint-mapper.md#generated-schema-and-aimcp-hints).

A plugin can use `endpoint.map` only to generate the schema, even if it maps attributes in code.

### Option B: a custom `scimdef-v2.json` / `scimdef-v1.json`

Copy the gateway's built-in definition and edit it:

```sh
cp node_modules/scimgateway/lib/scimdef-v2.json lib/scimdef-v2.json   # installed package
```

- The gateway loads `scimdef-v2.json` (SCIM 2.0) or `scimdef-v1.json` (1.1) from the **directory of the
  plugin file** (normally `lib/`) instead of the built-in one. It applies to every plugin in that directory.
- Copy the whole file: it also holds `ServiceProviderConfigs`, `ResourceType` and the test users/groups.
  Edit the `Schemas` resources (attribute definitions and descriptions), keep valid JSON.
- This file also decides which attributes are type-converted: a multivalued attribute with a `type`
  sub-attribute is delivered type-keyed (see above).
- Edit `ServiceProviderConfigs` to advertise what the plugin supports (e.g. `bulk`, `filter.maxResults`).
- In the scimgateway repository itself, `lib/scimdef-v2.json` *is* the built-in file; do not edit it for a single plugin.
- Restart the plugin after editing; the file is read at startup.

### Which to choose

| Situation | Choose |
| --------- | ------ |
| Plugin uses `endpointMapper` | A (the map already lists every attribute) |
| Attributes mapped in code, a few custom attributes | A with a map used only for the schema, or B |
| Need custom resource types, extension schemas, ServiceProviderConfig changes, or different type-conversion | B |
| Only standard SCIM attributes | Neither; the built-in schema is fine |

Write `description` texts for the client: what the attribute is, its format, and endpoint rules
(e.g. "Must be unique. Lowercase letters and digits only."). AI/MCP clients rely on them.

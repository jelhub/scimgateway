---
name: scimgateway-schema
description: Define which user/group attributes a SCIM Gateway plugin supports and publish a matching SCIM schema - custom (non-standard) attributes, attribute mapping with endpoint.map/endpointMapper, valueMap renaming/allowlisting, descriptions and x-agent-schema hints for AI/MCP clients, or a custom scimdef-v2.json. Use when an IdP needs non-standard attributes, when /Schemas must describe the endpoint, or when configuring endpoint.map.
argument-hint: "[plugin name] [attributes to add or map]"
---

# Attributes and schema for a SCIM Gateway plugin

SCIM Gateway only requires `id` + `userName` for users and `id` + `displayName` for groups. All other
attributes can be SCIM core attributes or custom names; the gateway passes them through. The published
schema (`GET /Schemas`) is what tells clients and AI agents which attributes exist.

Reference docs:
- [schema.md](../../../docs/agents/schema.md): required and special attributes, the two ways to publish a schema
- [endpoint-mapper.md](../../../docs/agents/endpoint-mapper.md): `endpoint.map`, mapper behaviors, `valueMap`, `schema` / `x-agent-schema`
- [plugin-api-reference.md](../../../docs/agents/plugin-api-reference.md#multivalue-attributes): how multivalue attributes reach the plugin

## Procedure

1. **List the attributes** with the user: for each, the endpoint name, the name clients should use
   (SCIM core name where an IdP maps it by default, otherwise the endpoint's name), type, single/multi
   value, read-only or writable, required, format rules. Check names with special gateway behavior in
   [schema.md](../../../docs/agents/schema.md) (`groups`, `members`, `roles`, `active`, `password`, typed multivalues, `urn:` keys).
2. **Choose how to publish** (table in [schema.md](../../../docs/agents/schema.md#which-to-choose)):
   - **A. `endpoint.map`** in `config/plugin-<name>.json`: one entry per endpoint attribute with `mapTo`,
     `type` and optional `schema` (`description`, `mutability`, `required`, `canonicalValues`,
     `subAttributes`, `x-agent-schema`). Replaces the default User/Group schema. If the plugin maps in code,
     the map can still be used just to generate the schema.
   - **B. custom `scimdef-v2.json`**: copy the gateway's built-in file (`node_modules/scimgateway/lib/scimdef-v2.json`
     in an installed project) into the plugin's directory (`lib/`) and edit the `Schemas` resources. Needed for
     custom resource types, extensions, ServiceProviderConfig changes, or to make a custom multivalued attribute
     with a `type` sub-attribute type-converted.
3. **Write descriptions for the consumer**: what the attribute is, format, uniqueness, how to derive it on
   create, endpoint restrictions. Add `x-agent-schema` (JSON-schema style `type`/`format`/`pattern`/`enum`)
   where an AI/MCP client must produce valid values.
4. **Align the plugin code**: `getUsers` returns the published names and shapes; `createUser`/`modifyUser`
   read them (type-keyed for typed multivalues). With `endpointMapper`, remember keys are **endpoint**
   attribute paths (even when the backend is another SCIM server, e.g. `"name.givenName": { "mapTo": "Firstname" }`),
   map `getObj.attribute` outbound on filters too, and check its `err` for unmapped attributes instead of silently dropping data.
5. **Verify** after restarting the plugin:
   ```sh
   curl -s -u <user>:<password> http://localhost:<port>/Schemas
   bun docs/agents/scim-smoke-test.ts --url http://localhost:<port> --write
   ```
   Check that the custom attributes are listed, then create and PATCH a user that uses them and GET it back.

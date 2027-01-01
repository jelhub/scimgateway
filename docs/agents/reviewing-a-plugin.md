# Reviewing an agent-built plugin

An AI agent can build and test a plugin, but a person must review it before it provisions real
identities. The smoke test proves SCIM behavior against the endpoint you tested; it does not prove
that the plugin is safe, uses least privilege, or does what the business expects.

Agents: finish every plugin build with the **hand-over report** below. Humans: use the **review
checklist** before production.

> Verified against scimgateway **v6.3.2**.

## Hand-over report (agent)

Give the user a short report with:

1. **Files** created or changed (`lib/plugin-<name>.ts`, `config/plugin-<name>.json`, `index.ts`, tests).
2. **Endpoint calls per handler**: method and path (or query/operation) each handler sends, e.g.
   `deleteUser → DELETE /users/<id>`. Say explicitly whether `deleteUser` deletes or disables.
3. **Endpoint permissions needed**: the minimum rights the endpoint account must have (read users,
   create/update/delete users, manage group membership, ...), and anything the plugin does **not** need.
4. **Attributes** supported in each direction, and attributes the client may send that are ignored.
5. **Assumptions and open questions**: everything guessed because the user or the API docs did not say.
6. **Test evidence**: which smoke-test mode ran (`--write`, `--groups`) against what (sandbox, mock),
   the result (`FAIL`/`WARN` lines), and what was not tested.

## Review checklist (human)

**Access and secrets**
- [ ] The endpoint account has only the permissions in the report; no admin or global rights "to make it work".
- [ ] No credentials in the plugin code. Config secrets use `process.env.*` or are encrypted, and the config file is not committed with real values.
- [ ] Gateway credentials (`scimgateway.auth`) are not the example `gwadmin` / `password`; see the README "Security Checklist".
- [ ] `authPassThroughAllowed` is only `true` if forwarding the IdP's token to the endpoint is intended.
- [ ] `publicApi` (unauthenticated `/pub/api`) is not implemented unless intended.

**Destructive operations**
- [ ] `deleteUser` / `deleteGroup` do what the business expects (delete vs. disable); `PATCH active=false` disables.
- [ ] "Remove all members" and `PUT` with fewer attributes cannot clear data unintentionally on the endpoint.
- [ ] Nothing is deleted or changed outside the objects the request refers to (e.g. no wildcard queries).

**Input handling**
- [ ] Client values are never concatenated into SQL, LDAP filters, SOAP/XML or shell commands; parameterized queries or escaping are used.
- [ ] Ids and filter values are URL-encoded in REST paths and queries (`encodeURIComponent`).
- [ ] Unsupported filters are rejected with `invalidFilter`, not ignored (ignoring returns wrong result sets).

**Errors and logging**
- [ ] Endpoint errors are thrown, never swallowed or logged as warnings only (a swallowed error reports success to the IdP).
- [ ] Unknown `baseEntity` is rejected.
- [ ] Logs at `info` and above contain no personal data beyond what operations need; secrets are only logged under masked keys (add others with `log.customMasking`).

**Behavior**
- [ ] The smoke test passed against a sandbox or faithful mock, never against production data.
- [ ] A few real provisioning cases were run end to end from the actual IdP (create, update, disable, group membership) in a test environment.
- [ ] `GET /Schemas` publishes only the attributes the plugin supports.
- [ ] The assumptions in the report were confirmed with the endpoint owner.

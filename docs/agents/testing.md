# Testing a plugin

Three levels, cheapest first. Always test against a running plugin; reading the code is not enough.

> Verified against scimgateway **v6.3.1**.

## 1. Smoke test (use this first)

[scim-smoke-test.ts](scim-smoke-test.ts) is a black-box check of the behavior the gateway and IdPs
depend on. It only needs the plugin's URL.

```sh
bun lib/plugin-acme.ts &        # or: bun .   (with the plugin imported in index.ts)
bun docs/agents/scim-smoke-test.ts --url http://localhost:8889                    # read-only
bun docs/agents/scim-smoke-test.ts --url http://localhost:8889 --write            # + create/modify/delete user
bun docs/agents/scim-smoke-test.ts --url http://localhost:8889 --write --groups   # + group membership
```

Options: `--base-entity <tenant>`, `--user`/`--password` (default `gwadmin`/`password`), `--token <bearer>`,
`--user-attrs '<json>'` (extra attributes the endpoint requires on create, e.g. emails).

- Read-only checks: ping, 401 without credentials, list response shape, `count`/`startIndex` paging,
  `id` and `userName` on every user, `GET /Users/<id>`, `userName eq` (and case-insensitivity),
  `attributes=`, 404 for unknown ids, empty result for unknown filters, the same for groups, and
  `members.value eq` for a member of the first group.
- `--write` creates `scimtest-<random>` and deletes it again: 201 with id, 409 on duplicate, lookup by
  id and userName, PATCH (`name.givenName`, `active=false`, empty PATCH), PUT, DELETE then 404.
- `--groups` creates `scimtest-grp-<random>`: add member (twice), `members.value eq`, user's `groups`,
  remove member, remove all members, delete group.
- `FAIL` = broken contract (exit code 1). `WARN` = tolerated deviation worth reviewing, e.g. no 409 on
  duplicates, case-sensitive userName, or a group that still has members after "remove all".
- Write mode needs an endpoint where test objects may be created: a sandbox, or a mock.

`plugin-loki` passes everything.

## 2. Mock the endpoint when the real one is not reachable

A small `Bun.serve` mock that implements the endpoint's API (paths, status codes, 404 and 409 behavior)
lets you run the smoke test with `--write --groups` locally. Put it outside `lib/` (e.g. a scratch
directory) and point `connection.baseUrls` at it. Make the mock return the same errors as the real API
(404 for unknown ids, 409 for duplicates); that is where plugins usually go wrong.
`test/lib/plugin-template_test.ts` (in the scimgateway repository) is a complete example: a mock API, the
plugin started from a temporary directory, and the smoke test run against it.

## 3. curl

```sh
U=http://localhost:8889; A='-u gwadmin:password -H Content-Type:application/scim+json'
curl $A "$U/Users?startIndex=1&count=10"
curl $A "$U/Users?cursor&count=10"
curl $A "$U/Users/<id>"
curl $A -G "$U/Users" --data-urlencode 'filter=userName eq "jdoe"'
curl $A -G "$U/Groups" --data-urlencode 'filter=members.value eq "<user id>"'
curl $A -X POST "$U/Users" -d '{"userName":"jdoe","name":{"givenName":"J","familyName":"Doe"},"emails":[{"value":"j@x.com","type":"work"}]}'
curl $A -X PATCH "$U/Users/<id>" -d '{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"replace","value":{"active":false}}]}'
curl $A -X PATCH "$U/Groups/<gid>" -d '{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"add","path":"members","value":[{"value":"<id>"}]}]}'
curl $A -X DELETE "$U/Users/<id>"
```

Entra ID style requests worth replaying: `GET /Users?filter=userName eq "x"` before every create,
`PATCH` with `{"op":"Replace","path":"active","value":"False"}` (string boolean, capitalized op),
`PATCH` with `{"op":"Add","path":"emails[type eq \"work\"].value","value":"x@y"}`.

Watch the handler inputs while doing this: `tail -f logs/plugin-acme.log` (with `loglevel.file: debug`)
shows `handling modifyUser id=... attrObj=...` for every call.

## 4. Repeatable bun tests (optional)

For a regression suite, copy `test/lib/plugin-loki_test.ts` to `test/lib/plugin-acme_test.ts`:
it imports the plugin (which starts it in-process), then calls it with `fetch`. Change the import,
`baseUrl`/port and the expected data, add it to `test/index.ts`, and run `bun test ./test/index.ts`.
In an installed-package project, keep the test in your own `test/` folder and run it with `bun test <file>`.

## 5. Type-check and lint

- **In the scimgateway repository**:
  - Lint only your new plugin: `bunx eslint --config eslint.config.js lib/plugin-acme.ts` (or `bun run lint` for the whole repo).
  - Type-check: `bunx tsc --noEmit`. Note that `lib/plugin-saphana.ts` and `lib/plugin-soap.ts` report missing module errors unless optional `hdb` / `soap` packages are installed; filter output to your plugin (`bunx tsc --noEmit | grep plugin-acme`) to verify zero errors in your code.
- **In an installed-package project** (`bun install scimgateway`):
  - `bun run lint` and `eslint.config.js` are only present in the scimgateway repository, not copied into consumer projects.
  - Because `node_modules/scimgateway/package.json` points to `.ts` sources (`lib/scimgateway.ts`), `tsc --noEmit` also checks files inside `node_modules/scimgateway/` (`--skipLibCheck` only skips `.d.ts` files). If you run `tsc --noEmit` in a consumer project, filter its output to `lib/plugin-acme.ts`, or rely on running `bun lib/plugin-acme.ts` plus the smoke test above.

## Housekeeping

- Running a plugin encrypts cleartext secrets in its config file. Do not commit that change for
  example configs; restore them with `git checkout -- config/<file>.json` if needed.
- Stop the plugin processes you started.

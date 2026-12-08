#!/usr/bin/env bun
// =================================================================================
// File:    scim-smoke-test.ts
//
// Purpose: Black-box check of a running SCIM Gateway plugin over HTTP. Verifies the
//          behavior the gateway depends on (unique lookups, paging, 404s, group
//          membership lookups) and, with --write, a full create/modify/delete cycle.
//
// Usage:   bun docs/agents/scim-smoke-test.ts --url http://localhost:8889 [options]
//
//   --url <url>            gateway base URL incl. any path prefix, required
//   --base-entity <name>   multi-tenant URL segment, e.g. tenant1 (default: none)
//   --user <u> --password <p>   basic auth (default gwadmin / password)
//   --token <t>            bearer token instead of basic auth
//   --write                also create, modify and delete a test user (scimtest-*)
//   --groups               with --write: also create a test group and test membership
//   --user-attrs <json>    extra attributes merged into the test user on create,
//                          e.g. '{"emails":[{"value":"x@example.com","type":"work"}]}'
//
// Exit code 0 when no check failed. WARN lines are SCIM deviations the gateway tolerates.
// Read-only mode never modifies the endpoint. Write mode only touches objects it created.
// =================================================================================

const args = process.argv.slice(2)
const arg = (name: string, def?: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def
}
const flag = (name: string) => args.includes(`--${name}`)

const url = arg('url')
if (!url) {
  console.error('missing --url, e.g. --url http://localhost:8889')
  process.exit(2)
}
const baseEntity = arg('base-entity')
const base = `${url.replace(/\/$/, '')}${baseEntity ? '/' + baseEntity : ''}`
const token = arg('token')
const authHeader = token
  ? `Bearer ${token}`
  : 'Basic ' + Buffer.from(`${arg('user', 'gwadmin')}:${arg('password', 'password')}`).toString('base64')
const doWrite = flag('write')
const doGroups = flag('groups')
let extraUserAttrs: Record<string, any> = {}
try {
  extraUserAttrs = JSON.parse(arg('user-attrs', '{}') as string)
} catch (err: any) {
  console.error(`--user-attrs is not valid JSON: ${err.message}`)
  process.exit(2)
}

let failed = 0
let warned = 0
const pass = (msg: string) => console.log(`PASS  ${msg}`)
const fail = (msg: string) => { failed++; console.log(`FAIL  ${msg}`) }
const warn = (msg: string) => { warned++; console.log(`WARN  ${msg}`) }
const check = (ok: boolean, msg: string, detail?: any) => {
  if (ok) pass(msg)
  else fail(detail !== undefined ? `${msg} -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : msg)
  return ok
}

type Res = { status: number, body: any }
const call = async (method: string, path: string, body?: any, noAuth = false): Promise<Res> => {
  const headers: Record<string, string> = {}
  if (!noAuth) headers.Authorization = authHeader
  if (body !== undefined) headers['Content-Type'] = 'application/scim+json'
  const r = await fetch(`${noAuth ? url.replace(/\/$/, '') : base}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
  const text = await r.text()
  let parsed: any = text
  try { parsed = text ? JSON.parse(text) : null } catch (e) { void 0 }
  return { status: r.status, body: parsed }
}
const q = (s: string) => encodeURIComponent(s)
const filter = (attr: string, value: string) => `filter=${q(`${attr} eq "${value}"`)}`
const errDetail = (r: Res) => `HTTP ${r.status} ${typeof r.body === 'string' ? r.body : (r.body?.detail ?? r.body?.Errors?.[0]?.description ?? JSON.stringify(r.body))}`
const patchOp = (Operations: any[]) => ({ schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations })

const checkList = (r: Res, what: string) => {
  if (!check(r.status === 200 && Array.isArray(r.body?.Resources), `${what} returns a list response`, errDetail(r))) return false
  const b = r.body
  check(typeof b.totalResults === 'number' && b.totalResults >= b.Resources.length, `${what} totalResults (${b.totalResults}) >= Resources.length (${b.Resources.length})`)
  return true
}

const readOnlyChecks = async () => {
  console.log(`\n== read-only checks against ${base}`)
  const ping = await call('GET', '/ping', undefined, true)
  check(ping.status === 200, 'GET /ping (no auth) returns 200', errDetail(ping))

  const unauth = await call('GET', '/Users?count=1', undefined, true)
  check(unauth.status === 401, 'GET /Users without credentials returns 401', errDetail(unauth))

  const spc = await call('GET', '/ServiceProviderConfig')
  check(spc.status === 200, 'GET /ServiceProviderConfig returns 200', errDetail(spc))

  const users = await call('GET', '/Users?startIndex=1&count=2')
  if (!checkList(users, 'GET /Users?startIndex=1&count=2')) return { user: undefined, group: undefined }
  check(users.body.Resources.length <= 2, 'GET /Users honors count=2', `${users.body.Resources.length} returned`)
  const badUsers = users.body.Resources.filter((u: any) => !u.id || !u.userName)
  check(badUsers.length === 0, 'every user has id and userName', badUsers[0])
  const user = users.body.Resources[0]

  if (users.body.totalResults > 1) {
    const page2 = await call('GET', '/Users?startIndex=2&count=1')
    if (checkList(page2, 'GET /Users?startIndex=2&count=1')) {
      check(page2.body.Resources.length === 1 && page2.body.Resources[0].id !== user?.id, 'paging: startIndex=2 returns the next user, not the first one', page2.body.Resources.map((u: any) => u.id))
    }
  }

  if (user) {
    const byId = await call('GET', `/Users/${q(user.id)}`)
    check(byId.status === 200 && byId.body?.id === user.id, `GET /Users/<id> returns the user (id=${user.id})`, errDetail(byId))
    if (byId.status === 200) check(Array.isArray(byId.body.groups), 'user has a groups array (plugin value, gateway lookup, or [])', byId.body.groups)

    const byName = await call('GET', `/Users?${filter('userName', user.userName)}`)
    if (checkList(byName, 'GET /Users?filter=userName eq')) {
      check(byName.body.Resources.length === 1 && byName.body.Resources[0].id === user.id, 'userName eq returns exactly that user', byName.body.Resources.map((u: any) => u.id))
    }
    const upper = String(user.userName).toUpperCase()
    if (upper !== user.userName) {
      const ci = await call('GET', `/Users?${filter('userName', upper)}`)
      if (!(ci.status === 200 && ci.body?.Resources?.length === 1)) warn('userName eq is case-sensitive (SCIM userName is case-insensitive; IdPs may create duplicates)')
      else pass('userName eq is case-insensitive')
    }
    const attrs = await call('GET', `/Users/${q(user.id)}?attributes=userName`)
    check(attrs.status === 200 && attrs.body?.userName === user.userName && attrs.body?.name === undefined, 'attributes=userName limits the response', attrs.body)
  } else {
    warn('endpoint has no users, skipping user lookup checks (use --write)')
  }

  const missing = await call('GET', `/Users/${q('scimtest-does-not-exist-' + Date.now())}`)
  check(missing.status === 404, 'GET /Users/<unknown id> returns 404', errDetail(missing))
  const missingFilter = await call('GET', `/Users?${filter('userName', 'scimtest-does-not-exist-' + Date.now())}`)
  check(missingFilter.status === 200 && missingFilter.body?.totalResults === 0, 'userName eq <unknown> returns 200 with totalResults 0', errDetail(missingFilter))

  const groups = await call('GET', '/Groups?startIndex=1&count=2')
  let group: any
  if (checkList(groups, 'GET /Groups?startIndex=1&count=2')) {
    const badGroups = groups.body.Resources.filter((g: any) => !g.id || !g.displayName)
    check(badGroups.length === 0, 'every group has id and displayName', badGroups[0])
    group = groups.body.Resources[0]
    if (group) {
      const gById = await call('GET', `/Groups/${q(group.id)}`)
      check(gById.status === 200 && gById.body?.id === group.id, `GET /Groups/<id> returns the group (id=${group.id})`, errDetail(gById))
      const gByName = await call('GET', `/Groups?${filter('displayName', group.displayName)}`)
      if (checkList(gByName, 'GET /Groups?filter=displayName eq')) {
        check(gByName.body.Resources.length === 1 && gByName.body.Resources[0].id === group.id, 'displayName eq returns exactly that group', gByName.body.Resources.map((g: any) => g.id))
      }
      const memberId = gById.body?.members?.[0]?.value
      if (memberId) {
        const memberOf = await call('GET', `/Groups?${filter('members.value', memberId)}&attributes=id,displayName`)
        if (checkList(memberOf, 'GET /Groups?filter=members.value eq <user id>')) {
          check(memberOf.body.Resources.some((g: any) => g.id === group.id), 'members.value eq <member> includes the group', memberOf.body.Resources.map((g: any) => g.id))
        }
      }
    }
    const gMissing = await call('GET', `/Groups/${q('scimtest-does-not-exist-' + Date.now())}`)
    check(gMissing.status === 404, 'GET /Groups/<unknown id> returns 404', errDetail(gMissing))
  }
  return { user, group }
}

const writeChecks = async () => {
  console.log('\n== write checks (creates and deletes scimtest-* objects)')
  const suffix = Date.now().toString(36)
  const userName = `scimtest-${suffix}`
  const newUser = {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
    userName,
    active: true,
    name: { givenName: 'Scim', familyName: 'Test' },
    ...extraUserAttrs,
  }
  let userId: string | undefined
  let groupId: string | undefined
  try {
    const created = await call('POST', '/Users', newUser)
    if (!check(created.status === 201 && created.body?.id, 'POST /Users returns 201 with id', errDetail(created))) return
    userId = created.body.id as string
    check(created.body.userName === userName, 'created user has the requested userName', created.body.userName)

    const dup = await call('POST', '/Users', newUser)
    if (dup.status === 409) pass('POST /Users with an existing userName returns 409')
    else warn(`duplicate POST /Users returned ${errDetail(dup)} (expected 409 uniqueness; set err.name += '#409' in createUser)`)

    const got = await call('GET', `/Users/${q(userId)}`)
    check(got.status === 200 && got.body?.userName === userName, 'GET /Users/<new id> returns the new user', errDetail(got))
    const found = await call('GET', `/Users?${filter('userName', userName)}`)
    check(found.status === 200 && found.body?.Resources?.length === 1 && found.body.Resources[0].id === userId, 'userName eq finds the new user', errDetail(found))

    const p1 = await call('PATCH', `/Users/${q(userId)}`, patchOp([{ op: 'replace', path: 'name.givenName', value: 'Changed' }]))
    check(p1.status === 200 || p1.status === 204, 'PATCH replace name.givenName succeeds', errDetail(p1))
    const afterP1 = await call('GET', `/Users/${q(userId)}`)
    if (afterP1.body?.name?.givenName !== 'Changed') warn(`name.givenName not changed on the endpoint (got ${JSON.stringify(afterP1.body?.name)}), skip if the endpoint does not store it`)
    else pass('PATCH change is visible on GET')

    const p2 = await call('PATCH', `/Users/${q(userId)}`, patchOp([{ op: 'replace', value: { active: false } }]))
    check(p2.status === 200 || p2.status === 204, 'PATCH active=false succeeds (Entra ID disable/soft delete)', errDetail(p2))
    const afterP2 = await call('GET', `/Users/${q(userId)}`)
    check(afterP2.body?.active === false, 'user is inactive after PATCH active=false', afterP2.body?.active)

    const p3 = await call('PATCH', `/Users/${q(userId)}`, patchOp([]))
    check(p3.status === 200 || p3.status === 204, 'PATCH with no operations (modifyUser gets {}) succeeds', errDetail(p3))

    const put = await call('PUT', `/Users/${q(userId)}`, { ...newUser, active: true })
    check(put.status === 200 || put.status === 204, 'PUT /Users/<id> succeeds', errDetail(put))

    if (doGroups) {
      const grpName = `scimtest-grp-${suffix}`
      const g = await call('POST', '/Groups', { schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'], displayName: grpName })
      if (check(g.status === 201 && g.body?.id, 'POST /Groups returns 201 with id', errDetail(g))) {
        groupId = g.body.id as string
        const add = await call('PATCH', `/Groups/${q(groupId)}`, patchOp([{ op: 'add', path: 'members', value: [{ value: userId }] }]))
        check(add.status === 200 || add.status === 204, 'PATCH /Groups add member succeeds', errDetail(add))
        const addAgain = await call('PATCH', `/Groups/${q(groupId)}`, patchOp([{ op: 'add', path: 'members', value: [{ value: userId }] }]))
        check(addAgain.status === 200 || addAgain.status === 204, 'adding an existing member is not an error', errDetail(addAgain))
        const memberOf = await call('GET', `/Groups?${filter('members.value', userId)}`)
        check(memberOf.status === 200 && memberOf.body?.Resources?.some((x: any) => x.id === groupId), 'members.value eq <new user> returns the new group', errDetail(memberOf))
        const u = await call('GET', `/Users/${q(userId)}`)
        check(Array.isArray(u.body?.groups) && u.body.groups.some((x: any) => x.value === groupId), 'GET /Users/<id> includes the new group in groups', u.body?.groups)
        const rem = await call('PATCH', `/Groups/${q(groupId)}`, patchOp([{ op: 'remove', path: `members[value eq "${userId}"]` }]))
        check(rem.status === 200 || rem.status === 204, 'PATCH /Groups remove member succeeds', errDetail(rem))
        const after = await call('GET', `/Groups/${q(groupId)}`)
        check(!(after.body?.members ?? []).some((m: any) => m.value === userId), 'member is gone after remove', after.body?.members)
        const add2 = await call('PATCH', `/Groups/${q(groupId)}`, patchOp([{ op: 'add', path: 'members', value: [{ value: userId }] }]))
        const remAll = await call('PATCH', `/Groups/${q(groupId)}`, patchOp([{ op: 'remove', path: 'members' }]))
        const afterAll = await call('GET', `/Groups/${q(groupId)}`)
        if (add2.status < 300 && remAll.status < 300 && !(afterAll.body?.members ?? []).length) pass('PATCH remove path=members (no value) removes all members')
        else warn(`PATCH remove path=members did not remove all members (check that getGroups id eq returns members and modifyGroup handles operation 'delete'): ${JSON.stringify(afterAll.body?.members)}`)
      }
    }

    const del = await call('DELETE', `/Users/${q(userId)}`)
    if (check(del.status === 204, 'DELETE /Users/<id> returns 204', errDetail(del))) userId = undefined
    if (!userId) {
      const gone = await call('GET', `/Users/${q(created.body.id)}`)
      check(gone.status === 404, 'deleted user returns 404', errDetail(gone))
    }
  } finally {
    if (groupId) {
      const d = await call('DELETE', `/Groups/${q(groupId)}`)
      check(d.status === 204, 'DELETE /Groups/<id> returns 204 (cleanup)', errDetail(d))
    }
    if (userId) {
      const d = await call('DELETE', `/Users/${q(userId)}`)
      if (d.status !== 204) console.log(`NOTE  cleanup failed, delete test user ${userName} (id=${userId}) manually: ${errDetail(d)}`)
    }
  }
}

try {
  await readOnlyChecks()
  if (doWrite) await writeChecks()
  else console.log('\n(read-only run; add --write to test create/modify/delete, and --groups for group membership)')
} catch (err: any) {
  fail(`unexpected error: ${err.message}`)
}
console.log(`\n${failed} failed, ${warned} warnings`)
process.exit(failed > 0 ? 1 : 0)

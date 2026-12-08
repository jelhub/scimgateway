// =================================================================================
// File:    plugin-template.ts  (copy to lib/plugin-<name>.ts)
//
// Purpose: Starting point for a new SCIM Gateway plugin towards a custom REST API.
//          Copy together with docs/agents/plugin-template.json -> config/plugin-<name>.json
//          and replace every TODO. Contracts: docs/agents/plugin-api-reference.md
//
// Assumed endpoint API (replace with the real one):
//   GET    /users?offset=0&limit=200       -> { items: [user], total: n }
//   GET    /users?login=<login>            -> { items: [user], total: n }
//   GET    /users/<id>                     -> user | 404
//   POST   /users                          -> user (incl. generated id) | 409
//   PATCH  /users/<id>                     -> user
//   DELETE /users/<id>                     -> 204
//   GET    /groups?offset=0&limit=200      -> { items: [group], total: n }
//   GET    /groups?name=<name>             -> { items: [group], total: n }
//   GET    /groups?member=<userId>         -> { items: [group], total: n }
//   GET    /groups/<id>                    -> group | 404
//   POST   /groups                         -> group | 409
//   PATCH  /groups/<id>                    -> group
//   DELETE /groups/<id>                    -> 204
//   PUT    /groups/<id>/members/<userId>   -> 204
//   DELETE /groups/<id>/members/<userId>   -> 204
//   user  = { id, login, firstName, lastName, email, enabled }
//   group = { id, name, members: [userId] }
// =================================================================================

// start - mandatory plugin initialization
import { ScimGateway, HelperRest } from 'scimgateway'
const scimgateway = new ScimGateway()
const helper = new HelperRest(scimgateway) // remove if the endpoint is not REST
const config = scimgateway.getConfig() // the "endpoint" section of config/plugin-<name>.json
scimgateway.authPassThroughAllowed = false
scimgateway.pluginAndOrFilterEnabled = false
// end - mandatory plugin initialization

const PAGE_SIZE = 200

// =================================================
// endpoint helpers
// =================================================

// throws for an unknown baseEntity (the URL segment before /Users, "undefined" when absent)
const checkBaseEntity = (baseEntity: string) => {
  if (!config.entity?.[baseEntity]) throw new Error(`unsupported baseEntity: ${baseEntity}`)
}

// HelperRest throws on HTTP status > 399 with err.message = JSON.stringify({ statusCode, statusMessage, body })
const getStatusCode = (err: any): number | undefined => {
  try {
    return JSON.parse(err.message).statusCode
  } catch (e) {
    return undefined
  }
}

// always pass ctx on, it carries the client's Authorization header when Auth PassThrough is used
const callEndpoint = async (baseEntity: string, method: string, path: string, body: any, ctx: any) => {
  const response = await helper.doRequest(baseEntity, method, path, body, ctx)
  return response.body
}

// GET a single object; returns null instead of throwing on 404
const getOne = async (baseEntity: string, path: string, ctx: any) => {
  try {
    return await callEndpoint(baseEntity, 'GET', path, null, ctx)
  } catch (err: any) {
    if (getStatusCode(err) === 404) return null
    throw err
  }
}

const enc = encodeURIComponent

// =================================================
// mapping endpoint <-> SCIM  (TODO: adapt to the real data model)
// =================================================

// "id" and "userName" are mandatory. Return SCIM-shaped data: multivalue attributes as arrays.
// "groups" is left out on purpose: the gateway then fills it by calling getGroups with
// members.value eq <id>. Return "groups: []" instead if the endpoint has no groups.
const toScimUser = (u: Record<string, any>) => ({
  id: String(u.id),
  userName: u.login,
  active: u.enabled !== false,
  name: { givenName: u.firstName ?? '', familyName: u.lastName ?? '' },
  emails: u.email ? [{ value: u.email, type: 'work', primary: true }] : [],
})

// "id" and "displayName" are mandatory. members is [{ value: <user id> }]
const toScimGroup = (g: Record<string, any>) => ({
  id: String(g.id),
  displayName: g.name,
  members: (g.members ?? []).map((userId: string) => ({ value: String(userId) })),
})

// SCIM create/modify object -> endpoint body. Only keys present in obj are mapped, so the
// same function serves createUser (full object) and modifyUser (changed attributes only).
// An attribute set to '' means "clear it" (PATCH remove / PUT omitted attribute).
// Multivalue attributes arrive type-keyed by default (scim.skipTypeConvert=false):
//   emails: { work: { value, type: 'work' }, home: { value: '', type: 'home', operation: 'delete' } }
const toEndpointUser = (obj: Record<string, any>) => {
  const body: Record<string, any> = {}
  if (obj.userName !== undefined) body.login = obj.userName
  if (obj.active !== undefined) body.enabled = obj.active === true // Entra ID sends active=false instead of DELETE
  if (obj.name?.givenName !== undefined) body.firstName = obj.name.givenName || null
  if (obj.name?.familyName !== undefined) body.lastName = obj.name.familyName || null
  const workEmail = obj.emails?.work
  if (workEmail) body.email = workEmail.operation === 'delete' ? null : workEmail.value || null
  // TODO: password (obj.password), extension attributes (obj['urn:ietf:params:scim:schemas:extension:enterprise:2.0:User'])
  return body
}

// =================================================
// getUsers
// =================================================
scimgateway.getUsers = async (baseEntity, getObj, attributes, ctx) => {
  const action = 'getUsers'
  scimgateway.logDebug(baseEntity, `handling ${action} getObj=${JSON.stringify(getObj)} attributes=${attributes} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)

  const startIndex: number = getObj.startIndex || 1
  const count: number = getObj.count ?? PAGE_SIZE
  const ret: { Resources: any[], totalResults: number | null } = { Resources: [], totalResults: null }

  try {
    let path: string
    if (getObj.operator) {
      if (getObj.operator === 'eq' && getObj.attribute === 'id') {
        // mandatory: unique lookup by id - used internally for GET /Users/<id>, PUT, PATCH, group member checks
        const u = await getOne(baseEntity, `/users/${enc(getObj.value)}`, ctx)
        if (u) ret.Resources.push(toScimUser(u))
        ret.totalResults = ret.Resources.length
        return ret
      } else if (getObj.operator === 'eq' && ['userName', 'externalId'].includes(getObj.attribute)) {
        // mandatory: unique lookup by userName/externalId - should match case-insensitively
        path = `/users?login=${enc(getObj.value)}`
      } else {
        // optional: simple filtering on other attributes - reject what the endpoint cannot do
        const err = new Error(`${action} error: filter "${getObj.attribute} ${getObj.operator}" is not supported by this endpoint`)
        err.name = 'invalidFilter'
        throw err
      }
    } else if (getObj.rawFilter) {
      // optional: complex filter the gateway could not split (e.g. "a eq 1 and (b eq 2 or c pr)")
      const err = new Error(`${action} error: filter "${getObj.rawFilter}" is not supported by this endpoint`)
      err.name = 'invalidFilter'
      throw err
    } else {
      // mandatory: no filter - all users, paged
      path = `/users?offset=${startIndex - 1}&limit=${count}`
    }

    const res = await callEndpoint(baseEntity, 'GET', path, null, ctx)
    const items: any[] = res?.items ?? []
    ret.Resources = items.map(toScimUser)
    ret.totalResults = res?.total ?? (getObj.operator ? items.length : startIndex - 1 + items.length)
    return ret
  } catch (err: any) {
    if (err.name === 'invalidFilter') throw err
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// createUser
// =================================================
scimgateway.createUser = async (baseEntity, userObj, ctx) => {
  const action = 'createUser'
  scimgateway.logDebug(baseEntity, `handling ${action} userObj=${JSON.stringify(userObj)} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)

  if (!userObj.userName) throw new Error(`${action} error: missing mandatory userName`)
  delete userObj.id // a client-supplied id is passed through; the endpoint owns the id
  try {
    const created = await callEndpoint(baseEntity, 'POST', '/users', toEndpointUser(userObj), ctx)
    return { id: String(created.id) } // or return null and the gateway finds it with getUsers userName eq
  } catch (err: any) {
    // an endpoint 409 is passed on as SCIM 409 automatically (the JSON in err.message carries statusCode)
    // TODO: if the endpoint signals duplicates differently, set newErr.name += '#409'
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// deleteUser
// =================================================
scimgateway.deleteUser = async (baseEntity, id, ctx) => {
  const action = 'deleteUser'
  scimgateway.logDebug(baseEntity, `handling ${action} id=${id} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)
  try {
    await callEndpoint(baseEntity, 'DELETE', `/users/${enc(id)}`, null, ctx)
    return null
  } catch (err: any) {
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// modifyUser
// attrObj holds only changed attributes and may be {} (e.g. a PATCH that only changed groups,
// which the gateway handles through modifyGroup)
// =================================================
scimgateway.modifyUser = async (baseEntity, id, attrObj, ctx) => {
  const action = 'modifyUser'
  scimgateway.logDebug(baseEntity, `handling ${action} id=${id} attrObj=${JSON.stringify(attrObj)} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)
  try {
    const body = toEndpointUser(attrObj)
    if (Object.keys(body).length > 0) await callEndpoint(baseEntity, 'PATCH', `/users/${enc(id)}`, body, ctx)
    return null // the gateway reads the user back for the response
  } catch (err: any) {
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// getGroups
// If the endpoint has no groups: return { Resources: [], totalResults: 0 } for every call,
// remove createGroup/deleteGroup/modifyGroup and add "groups: []" in toScimUser.
// =================================================
scimgateway.getGroups = async (baseEntity, getObj, attributes, ctx) => {
  const action = 'getGroups'
  scimgateway.logDebug(baseEntity, `handling ${action} getObj=${JSON.stringify(getObj)} attributes=${attributes} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)

  const startIndex: number = getObj.startIndex || 1
  const count: number = getObj.count ?? PAGE_SIZE
  const ret: { Resources: any[], totalResults: number | null } = { Resources: [], totalResults: null }

  try {
    let path: string
    if (getObj.operator) {
      if (getObj.operator === 'eq' && getObj.attribute === 'id') {
        // mandatory: unique lookup by id
        const g = await getOne(baseEntity, `/groups/${enc(getObj.value)}`, ctx)
        if (g) ret.Resources.push(toScimGroup(g))
        ret.totalResults = ret.Resources.length
        return ret
      } else if (getObj.operator === 'eq' && ['displayName', 'externalId'].includes(getObj.attribute)) {
        // mandatory: unique lookup by displayName/externalId
        path = `/groups?name=${enc(getObj.value)}`
      } else if (getObj.operator === 'eq' && getObj.attribute === 'members.value') {
        // mandatory: all groups the user (getObj.value = user id) is a member of
        // called for every user returned without "groups", and on PUT/DELETE user
        path = `/groups?member=${enc(getObj.value)}&offset=${startIndex - 1}&limit=${count}`
      } else {
        const err = new Error(`${action} error: filter "${getObj.attribute} ${getObj.operator}" is not supported by this endpoint`)
        err.name = 'invalidFilter'
        throw err
      }
    } else if (getObj.rawFilter) {
      const err = new Error(`${action} error: filter "${getObj.rawFilter}" is not supported by this endpoint`)
      err.name = 'invalidFilter'
      throw err
    } else {
      // mandatory: no filter - all groups, paged
      path = `/groups?offset=${startIndex - 1}&limit=${count}`
    }

    const res = await callEndpoint(baseEntity, 'GET', path, null, ctx)
    const items: any[] = res?.items ?? []
    ret.Resources = items.map(toScimGroup)
    ret.totalResults = res?.total ?? (getObj.operator ? items.length : startIndex - 1 + items.length)
    return ret
  } catch (err: any) {
    if (err.name === 'invalidFilter') throw err
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// createGroup
// The gateway has already verified that every members[].value is an existing user id
// =================================================
scimgateway.createGroup = async (baseEntity, groupObj, ctx) => {
  const action = 'createGroup'
  scimgateway.logDebug(baseEntity, `handling ${action} groupObj=${JSON.stringify(groupObj)} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)

  if (!groupObj.displayName) throw new Error(`${action} error: missing mandatory displayName`)
  try {
    const body = {
      name: groupObj.displayName,
      members: (groupObj.members ?? []).map((m: Record<string, any>) => m.value).filter(Boolean),
    }
    const created = await callEndpoint(baseEntity, 'POST', '/groups', body, ctx)
    return { id: String(created.id) }
  } catch (err: any) {
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// deleteGroup
// =================================================
scimgateway.deleteGroup = async (baseEntity, id, ctx) => {
  const action = 'deleteGroup'
  scimgateway.logDebug(baseEntity, `handling ${action} id=${id} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)
  try {
    await callEndpoint(baseEntity, 'DELETE', `/groups/${enc(id)}`, null, ctx)
    return null
  } catch (err: any) {
    throw new Error(`${action} error: ${err.message}`)
  }
}

// =================================================
// modifyGroup
// attrObj.members:
//   [{ value: <userId> }]                          add member
//   [{ value: <userId>, operation: 'delete' }]     remove member
// "Remove all members" arrives as one delete per current member (the gateway expands it).
// Other keys (displayName, externalId, ...) are attribute changes.
// Adding an existing member or removing a non-member must not fail.
// =================================================
scimgateway.modifyGroup = async (baseEntity, id, attrObj, ctx) => {
  const action = 'modifyGroup'
  scimgateway.logDebug(baseEntity, `handling ${action} id=${id} attrObj=${JSON.stringify(attrObj)} passThrough=${ctx ? 'true' : 'false'}`)
  checkBaseEntity(baseEntity)

  try {
    const groupPath = `/groups/${enc(id)}`
    const members: Record<string, any>[] = Array.isArray(attrObj.members) ? attrObj.members : []
    for (const m of members) {
      if (!m.value) continue
      const memberPath = `${groupPath}/members/${enc(m.value)}`
      try {
        if (m.operation === 'delete') await callEndpoint(baseEntity, 'DELETE', memberPath, null, ctx)
        else await callEndpoint(baseEntity, 'PUT', memberPath, null, ctx)
      } catch (err: any) {
        const status = getStatusCode(err)
        if (m.operation === 'delete' && status === 404) continue // not a member - not an error
        if (m.operation !== 'delete' && status === 409) continue // already a member - not an error
        throw err
      }
    }

    const body: Record<string, any> = {}
    if (attrObj.displayName) body.name = attrObj.displayName
    if (Object.keys(body).length > 0) await callEndpoint(baseEntity, 'PATCH', groupPath, body, ctx)
    return null
  } catch (err: any) {
    throw new Error(`${action} error: ${err.message}`)
  }
}

//
// Cleanup on exit
//
process.on('SIGTERM', () => { // kill
})
process.on('SIGINT', () => { // Ctrl+C
})

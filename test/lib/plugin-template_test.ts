// Verifies docs/agents/plugin-template.ts end to end:
// copies the template into a temporary plugin directory, starts a mock of the REST API the
// template is written for, and runs docs/agents/scim-smoke-test.ts against it.

import { expect, test, describe, afterAll } from 'bun:test'
import fs from 'node:fs'
import path from 'node:path'

const repoDir = path.join(import.meta.dir, '..', '..')
const tmpDir = path.join(repoDir, 'test', 'tmp')
const pluginFile = path.join(tmpDir, 'lib', 'plugin-template.ts')
const configFile = path.join(tmpDir, 'config', 'plugin-template.json')
const pluginPort = 8889
const mockPort = 9889

// mock endpoint matching the API described in the template header
const startMockApi = () => {
  const users = new Map<string, any>()
  const groups = new Map<string, any>()
  let seq = 100
  users.set('u1', { id: 'u1', login: 'alice', firstName: 'Alice', lastName: 'A', email: 'alice@example.com', enabled: true })
  users.set('u2', { id: 'u2', login: 'bob', firstName: 'Bob', lastName: 'B', email: null, enabled: true })
  groups.set('g1', { id: 'g1', name: 'Staff', members: ['u1'] })
  const json = (body: any, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const page = (arr: any[], sp: URLSearchParams) => {
    const offset = Number(sp.get('offset') ?? 0)
    const limit = Number(sp.get('limit') ?? 200)
    return json({ items: arr.slice(offset, offset + limit), total: arr.length })
  }
  return Bun.serve({
    port: mockPort,
    async fetch(req) {
      if (req.headers.get('authorization') !== 'Basic ' + btoa('apiuser:apipassword')) return json({ error: 'unauthorized' }, 401)
      const url = new URL(req.url)
      const [resource, id, sub, subId] = url.pathname.replace(/^\/api/, '').split('/').filter(Boolean).map(decodeURIComponent)
      const sp = url.searchParams
      const body = ['POST', 'PATCH'].includes(req.method) ? await req.json() : null
      if (resource === 'users') {
        if (!id) {
          if (req.method === 'POST') {
            if ([...users.values()].some(u => u.login.toLowerCase() === body.login.toLowerCase())) return json({ error: 'duplicate' }, 409)
            const u = { id: `u${++seq}`, ...body }
            users.set(u.id, u)
            return json(u, 201)
          }
          let arr = [...users.values()]
          if (sp.get('login')) arr = arr.filter(u => u.login.toLowerCase() === sp.get('login')!.toLowerCase())
          return page(arr, sp)
        }
        const u = users.get(id)
        if (!u) return json({ error: 'not found' }, 404)
        if (req.method === 'GET') return json(u)
        if (req.method === 'PATCH') return json(Object.assign(u, body))
        if (req.method === 'DELETE') {
          users.delete(id)
          for (const g of groups.values()) g.members = g.members.filter((m: string) => m !== id)
          return json(null, 204)
        }
      }
      if (resource === 'groups') {
        if (!id) {
          if (req.method === 'POST') {
            if ([...groups.values()].some(g => g.name === body.name)) return json({ error: 'duplicate' }, 409)
            const g = { id: `g${++seq}`, name: body.name, members: body.members ?? [] }
            groups.set(g.id, g)
            return json(g, 201)
          }
          let arr = [...groups.values()]
          if (sp.get('name')) arr = arr.filter(g => g.name.toLowerCase() === sp.get('name')!.toLowerCase())
          if (sp.get('member')) arr = arr.filter(g => g.members.includes(sp.get('member')))
          return page(arr, sp)
        }
        const g = groups.get(id)
        if (!g) return json({ error: 'not found' }, 404)
        if (sub === 'members' && subId) {
          if (req.method === 'PUT') {
            if (g.members.includes(subId)) return json({ error: 'already member' }, 409)
            g.members.push(subId)
            return json(null, 204)
          }
          if (req.method === 'DELETE') {
            if (!g.members.includes(subId)) return json({ error: 'not member' }, 404)
            g.members = g.members.filter((m: string) => m !== subId)
            return json(null, 204)
          }
        }
        if (req.method === 'GET') return json(g)
        if (req.method === 'PATCH') return json(Object.assign(g, body))
        if (req.method === 'DELETE') {
          groups.delete(id)
          return json(null, 204)
        }
      }
      return json({ error: 'no route' }, 404)
    },
  })
}

// plugin name and config location are derived from the plugin file: <dir>/lib/plugin-template.ts => <dir>/config/plugin-template.json
fs.rmSync(tmpDir, { recursive: true, force: true })
fs.mkdirSync(path.dirname(pluginFile), { recursive: true })
fs.mkdirSync(path.dirname(configFile), { recursive: true })
fs.copyFileSync(path.join(repoDir, 'docs', 'agents', 'plugin-template.ts'), pluginFile)
const config = JSON.parse(fs.readFileSync(path.join(repoDir, 'docs', 'agents', 'plugin-template.json'), 'utf-8'))
config.scimgateway.port = pluginPort
config.scimgateway.log.loglevel.file = 'off'
config.scimgateway.log.loglevel.console = 'off' // the smoke test provokes expected errors (duplicate create, re-adding a member)
config.endpoint.entity.undefined.connection.baseUrls = [`http://localhost:${mockPort}/api`]
fs.writeFileSync(configFile, JSON.stringify(config, null, 2))

const mock = startMockApi()
await import(pluginFile)

afterAll(() => {
  mock.stop(true)
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('plugin-template', () => {
  test('smoke test (read, write, groups)', async () => {
    const proc = Bun.spawn(['bun', path.join(repoDir, 'docs', 'agents', 'scim-smoke-test.ts'), '--url', `http://localhost:${pluginPort}`, '--write', '--groups'], { stdout: 'pipe', stderr: 'pipe' })
    const [output, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
    const problems = output.split('\n').filter(line => line.startsWith('FAIL') || line.startsWith('WARN'))
    expect(problems).toEqual([])
    expect(exitCode).toBe(0)
  }, 30000)
})

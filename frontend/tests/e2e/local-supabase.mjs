// A local stand-in for the Supabase HTTP API, for end-to-end tests only.
//
// It runs the real migration files in an in-process PostgreSQL (PGlite) and
// exposes the small part of the Supabase API the storefront uses:
//   /auth/v1/*      sign-up, password sign-in, refresh, user, recover, logout
//   /rest/v1/*      table reads/writes and /rpc/* calls, executed exactly like
//                   PostgREST does: inside a transaction, as the `anon` or
//                   `authenticated` role with the caller's JWT claims, so Row
//                   Level Security and grants are really enforced.
//   /__test/*       helpers for the test script (run SQL as the owner, etc.)
//
// It is NOT a Supabase replacement: passwords are stored with a plain SHA-256,
// emails are never sent, and only the query shapes used by this app are
// understood. Never deploy it.
import { createServer } from 'node:http'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createDatabase } from '../../../backend/tests/db/checkout.test.mjs'

const JWT_SECRET = 'local-e2e-secret'
export const ANON_KEY = 'local-e2e-anon-key'

const b64 = (value) => Buffer.from(value).toString('base64url')
const sign = (data) => createHmac('sha256', JWT_SECRET).update(data).digest('base64url')
function makeJwt(payload) {
  const body = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify(payload))}`
  return `${body}.${sign(body)}`
}
function readJwt(token) {
  const [header, payload, signature] = String(token).split('.')
  if (!signature) return null
  const expected = Buffer.from(sign(`${header}.${payload}`)), given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
  return claims.exp > Date.now() / 1000 ? claims : null
}
const hashPassword = (password) => createHash('sha256').update(`local-e2e:${password}`).digest('hex')
const ident = (name) => { if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw httpError(400, 'bad_identifier', `Bad identifier: ${name}`); return `"${name}"` }
const httpError = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, body: { code, message, ...extra } })

// Relationships the app embeds in `select=`.
const RELATIONS = {
  products: {
    categories: { table: 'categories', many: false, on: (p, c) => `${c}.id = ${p}.category_id` },
    promotion_products: { table: 'promotion_products', many: true, on: (p, c) => `${c}.product_id = ${p}.id` },
    product_images: { table: 'product_images', many: true, on: (p, c) => `${c}.product_id = ${p}.id` },
  },
  promotion_products: { promotions: { table: 'promotions', many: false, on: (p, c) => `${c}.id = ${p}.promotion_id` } },
  promotions: { promotion_products: { table: 'promotion_products', many: true, on: (p, c) => `${c}.promotion_id = ${p}.id` } },
  orders: {
    order_items: { table: 'order_items', many: true, on: (p, c) => `${c}.order_id = ${p}.id` },
    payments: { table: 'payments', many: true, on: (p, c) => `${c}.order_id = ${p}.id` },
  },
}

/** "id,name,categories(id,name)" -> [{col:'id'},{col:'name'},{rel:'categories',children:[...]}] */
function parseSelect(text) {
  const nodes = []
  let depth = 0, start = 0
  const push = (part) => {
    part = part.trim()
    if (!part) return
    const open = part.indexOf('(')
    if (open === -1) nodes.push({ col: part })
    else nodes.push({ rel: part.slice(0, open), children: parseSelect(part.slice(open + 1, -1)) })
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (text[i] === ',' && depth === 0) { push(text.slice(start, i)); start = i + 1 }
  }
  push(text.slice(start))
  return nodes
}

let aliasCounter = 0
function columnsSql(table, nodes, alias) {
  return nodes.map((node) => {
    if (node.col) return node.col === '*' ? `${alias}.*` : `${alias}.${ident(node.col)}`
    const relation = RELATIONS[table]?.[node.rel]
    if (!relation) throw httpError(400, 'PGRST200', `Unknown relationship ${table}.${node.rel}`)
    const child = `t${++aliasCounter}`
    const inner = `select ${columnsSql(relation.table, node.children, child)} from public.${ident(relation.table)} ${child} where ${relation.on(alias, child)}`
    return relation.many
      ? `coalesce((select json_agg(row_to_json(x)) from (${inner}) x), '[]'::json) as ${ident(node.rel)}`
      : `(select row_to_json(x) from (${inner} limit 1) x) as ${ident(node.rel)}`
  }).join(', ')
}

function conditionSql(key, raw, alias, params) {
  const column = `${alias}.${ident(key)}`
  if (raw.startsWith('eq.')) { params.push(raw.slice(3)); return `${column}::text = $${params.length}` }
  if (raw.startsWith('ilike.')) { params.push(raw.slice(6).replaceAll('*', '%')); return `${column}::text ilike $${params.length}` }
  if (raw.startsWith('in.(')) {
    params.push(raw.slice(4, -1).split(',').map((v) => v.replace(/^"|"$/g, '')))
    return `${column}::text = any($${params.length}::text[])`
  }
  if (raw === 'is.null') return `${column} is null`
  throw httpError(400, 'unsupported_filter', `Unsupported filter ${key}=${raw}`)
}

function filtersSql(searchParams, alias, params) {
  const clauses = []
  for (const [key, raw] of searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(key)) continue
    if (key === 'or') {   // or=(a.ilike.*x*,b.eq.y)
      const parts = raw.slice(1, -1).split(',').map((part) => {
        const dot = part.indexOf('.')
        return conditionSql(part.slice(0, dot), part.slice(dot + 1), alias, params)
      })
      clauses.push(`(${parts.join(' or ')})`)
    } else clauses.push(conditionSql(key, raw, alias, params))
  }
  return clauses.length ? ` where ${clauses.join(' and ')}` : ''
}

function orderSql(searchParams, alias) {
  const order = searchParams.get('order')
  const limit = Number(searchParams.get('limit')), offset = Number(searchParams.get('offset'))
  const paging = `${Number.isInteger(limit) && limit > 0 ? ` limit ${limit}` : ''}${Number.isInteger(offset) && offset > 0 ? ` offset ${offset}` : ''}`
  if (!order) return paging
  return ' order by ' + order.split(',').map((part) => {
    const [column, direction] = part.split('.')
    return `${alias}.${ident(column)} ${direction === 'desc' ? 'desc' : 'asc'}`
  }).join(', ') + paging
}

export async function startLocalSupabase({ port = 54329, siteUrl = 'http://localhost:5181' } = {}) {
  const db = await createDatabase()
  const settings = { confirmEmail: false }
  const refreshTokens = new Map()

  /** Run `fn` the way PostgREST would for this request's caller. */
  const asCaller = (claims, fn) => db.transaction(async (tx) => {
    await tx.exec(`set local role ${claims?.sub ? 'authenticated' : 'anon'}`)
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ?? { role: 'anon' })])
    return fn(tx)
  })

  const userJson = (row) => ({
    id: row.id, aud: 'authenticated', role: 'authenticated', email: row.email,
    email_confirmed_at: row.confirmed ? row.created_at : null, user_metadata: row.raw_user_meta_data, app_metadata: { provider: 'email' },
    identities: [{ id: row.id, user_id: row.id, provider: 'email', identity_data: { email: row.email } }], created_at: row.created_at,
  })
  function sessionJson(row) {
    const now = Math.floor(Date.now() / 1000)
    const refresh_token = randomBytes(18).toString('base64url')
    refreshTokens.set(refresh_token, row.id)
    return {
      access_token: makeJwt({ sub: row.id, email: row.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }),
      token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token, user: userJson(row),
    }
  }
  const findUser = async (where, value) => (await db.query(`select * from auth.users where ${where} = $1`, [value])).rows[0]

  async function handleAuth(path, method, url, body, claims) {
    if (path === '/signup' && method === 'POST') {
      const email = String(body.email || '').toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'validation_failed', 'Unable to validate email address: invalid format', { error_code: 'validation_failed' })
      if (String(body.password || '').length < 6) throw httpError(422, 'weak_password', 'Password should be at least 6 characters', { error_code: 'weak_password' })
      if (await findUser('email', email)) throw httpError(422, 'user_already_exists', 'User already registered', { error_code: 'user_already_exists' })
      const { rows } = await db.query(
        `insert into auth.users (email, encrypted_password, raw_user_meta_data, confirmed) values ($1, $2, $3::jsonb, $4) returning *`,
        [email, hashPassword(body.password), JSON.stringify(body.data ?? {}), !settings.confirmEmail])
      return settings.confirmEmail ? { ...userJson(rows[0]), confirmation_sent_at: new Date().toISOString() } : sessionJson(rows[0])
    }
    if (path === '/token' && method === 'POST') {
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        const user = await findUser('id', refreshTokens.get(body.refresh_token) ?? '00000000-0000-0000-0000-000000000000')
        if (!user) throw httpError(400, 'refresh_token_not_found', 'Invalid Refresh Token', { error_code: 'refresh_token_not_found' })
        refreshTokens.delete(body.refresh_token)
        return sessionJson(user)
      }
      const user = await findUser('email', String(body.email || '').toLowerCase())
      if (!user || user.encrypted_password !== hashPassword(body.password)) {
        throw httpError(400, 'invalid_credentials', 'Invalid login credentials', { error_code: 'invalid_credentials' })
      }
      if (!user.confirmed) throw httpError(400, 'email_not_confirmed', 'Email not confirmed', { error_code: 'email_not_confirmed' })
      return sessionJson(user)
    }
    if (path === '/user') {
      const user = claims?.sub && await findUser('id', claims.sub)
      if (!user) throw httpError(401, 'bad_jwt', 'Invalid token', { error_code: 'bad_jwt' })
      if (method === 'PUT' && body.password) {
        if (String(body.password).length < 6) throw httpError(422, 'weak_password', 'Password should be at least 6 characters', { error_code: 'weak_password' })
        await db.query('update auth.users set encrypted_password = $1 where id = $2', [hashPassword(body.password), user.id])
      }
      return userJson(user)
    }
    if (path === '/recover' && method === 'POST') return {}   // never reveals whether the email exists
    if (path === '/logout' && method === 'POST') return null
    throw httpError(404, 'not_found', `No auth route ${method} ${path}`)
  }

  async function handleRest(path, method, url, body, claims, headers) {
    aliasCounter = 0
    const wantsObject = String(headers.accept || '').includes('vnd.pgrst.object')
    const finish = (rows) => {
      if (!wantsObject) return rows
      if (rows.length !== 1) throw httpError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned')
      return rows[0]
    }

    if (path.startsWith('/rpc/')) {
      const names = Object.keys(body ?? {})
      const args = names.map((name, i) => `${ident(name)} => $${i + 1}`).join(', ')
      const values = names.map((name) => (body[name] !== null && typeof body[name] === 'object' ? JSON.stringify(body[name]) : body[name]))
      // Functions that return a set of rows come back as a JSON array, as PostgREST does.
      const fn = path.slice(5)
      const returnsSet = (await db.query(`select proretset from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [fn])).rows[0]?.proretset
      const sqlText = returnsSet
        ? `select coalesce(json_agg(r), '[]'::json) as result from public.${ident(fn)}(${args}) r`
        : `select to_json(public.${ident(fn)}(${args})) as result`
      return asCaller(claims, async (tx) => (await tx.query(sqlText, values)).rows[0].result)
    }

    const table = ident(path.slice(1))
    const tableName = path.slice(1)
    const select = parseSelect(url.searchParams.get('select') || '*')
    const params = []
    if (method === 'GET') {
      const inner = `select ${columnsSql(tableName, select, 't0')} from public.${table} t0${filtersSql(url.searchParams, 't0', params)}${orderSql(url.searchParams, 't0')}`
      return asCaller(claims, async (tx) => finish((await tx.query(`select coalesce(json_agg(row_to_json(q)), '[]'::json) as rows from (${inner}) q`, params)).rows[0].rows))
    }
    const returning = `select coalesce(json_agg(row_to_json(q)), '[]'::json) as rows from (select ${columnsSql(tableName, select, 'w')} from w) q`
    if (method === 'POST') {
      const rows = Array.isArray(body) ? body : [body]   // supabase-js sends an array for bulk inserts
      if (!rows.length) return finish([])
      const columns = Object.keys(rows[0]).map(ident).join(', ')
      const sqlText = `with w as (insert into public.${table} (${columns}) select ${columns} from json_populate_recordset(null::public.${table}, $1::json) returning *) ${returning}`
      return asCaller(claims, async (tx) => finish((await tx.query(sqlText, [JSON.stringify(rows)])).rows[0].rows))
    }
    if (method === 'PATCH') {
      const columns = Object.keys(body).map(ident).join(', ')
      params.push(JSON.stringify(body))
      const where = filtersSql(url.searchParams, 't0', params)
      const sqlText = `with w as (update public.${table} t0 set (${columns}) = (select ${columns} from json_populate_record(null::public.${table}, $1::json))${where} returning *) ${returning}`
      return asCaller(claims, async (tx) => finish((await tx.query(sqlText, params)).rows[0].rows))
    }
    if (method === 'DELETE') {
      const where = filtersSql(url.searchParams, 't0', params)
      return asCaller(claims, async (tx) => finish((await tx.query(`with w as (delete from public.${table} t0${where} returning *) ${returning}`, params)).rows[0].rows))
    }
    throw httpError(405, 'method_not_allowed', method)
  }

  // Storage: rows go into storage.objects as the caller, so the bucket policies decide who may upload or read.
  // File bytes are kept in memory. Bucket size and type limits are NOT enforced here.
  const files = new Map()
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  async function handleStorage(path, method, body, claims, raw) {
    const signed = path.startsWith('/object/sign/')
    const [bucket, ...rest] = path.replace(signed ? '/object/sign/' : '/object/', '').split('/')
    const name = decodeURIComponent(rest.join('/'))
    if (method === 'GET' && signed) return { binary: files.has(`${bucket}/${name}`) ? PIXEL : PIXEL }
    if (method === 'POST' && signed) {
      const found = await asCaller(claims, async (tx) => (await tx.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).rows.length)
      if (!found) throw httpError(400, 'not_found', 'Object not found', { error: 'Object not found' })
      return { signedURL: `/object/sign/${bucket}/${rest.join('/')}?token=local` }
    }
    if (method === 'POST') {
      await asCaller(claims, (tx) => tx.query('insert into storage.objects (bucket_id, name) values ($1, $2)', [bucket, name]))
      files.set(`${bucket}/${name}`, raw)
      return { Key: `${bucket}/${name}`, Id: name }
    }
    throw httpError(405, 'method_not_allowed', method)
  }

  async function handleTest(path, body) {
    if (path === '/sql') return (await db.query(body.sql, body.params ?? [])).rows
    if (path === '/settings') { Object.assign(settings, body); return settings }
    if (path === '/confirm-email') { await db.query('update auth.users set confirmed = true where email = $1', [body.email]); return {} }
    if (path === '/recovery-link') {
      // What the customer would receive by email after "Forgot password".
      const user = await findUser('email', String(body.email).toLowerCase())
      if (!user) throw httpError(404, 'not_found', 'No such user')
      const session = sessionJson(user)
      const hash = new URLSearchParams({ access_token: session.access_token, refresh_token: session.refresh_token, expires_in: '3600', expires_at: String(session.expires_at), token_type: 'bearer', type: 'recovery' })
      return { url: `${siteUrl}/reset-password#${hash}` }
    }
    throw httpError(404, 'not_found', path)
  }

  await db.exec(`alter table auth.users add column if not exists confirmed boolean not null default true`)

  const server = createServer(async (req, res) => {
    const cors = {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*', 'Access-Control-Max-Age': '600',
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end() }
    const url = new URL(req.url, `http://${req.headers.host}`)
    let status = 200, payload
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks)
      const isStorage = url.pathname.startsWith('/storage/v1/')
      const text = isStorage && !String(req.headers['content-type'] || '').includes('json') ? '' : raw.toString()
      const body = text ? JSON.parse(text) : {}
      const token = String(req.headers.authorization || '').replace(/^Bearer /i, '')
      const claims = token && token !== ANON_KEY ? readJwt(token) : null
      if (token && token !== ANON_KEY && !claims) throw httpError(401, 'PGRST301', 'JWT expired or invalid')

      if (url.pathname.startsWith('/auth/v1/')) payload = await handleAuth(url.pathname.slice(8), req.method, url, body, claims)
      else if (url.pathname.startsWith('/rest/v1/')) payload = await handleRest(url.pathname.slice(8), req.method, url, body, claims, req.headers)
      else if (isStorage) payload = await handleStorage(url.pathname.slice(11), req.method, body, claims, raw)
      else if (url.pathname.startsWith('/__test/')) payload = await handleTest(url.pathname.slice(7), body)
      else throw httpError(404, 'not_found', `Nothing is deployed at ${url.pathname}`)   // e.g. /functions/v1/payment-initiate
    } catch (error) {
      if (error.status) { status = error.status; payload = error.body }
      else if (error.code) {   // PostgreSQL error, reported the way PostgREST reports it
        status = error.code === '42501' ? (req.headers.authorization?.includes('.') ? 403 : 401) : error.code.startsWith('23') ? 409 : 400
        payload = { code: error.code, message: error.message, details: error.detail ?? null, hint: error.hint ?? null }
      } else { status = 500; payload = { code: 'internal', message: String(error?.message ?? error) } }
    }
    if (payload?.binary) { res.writeHead(status, { ...cors, 'Content-Type': 'image/png' }); return res.end(payload.binary) }
    res.writeHead(status, { ...cors, 'Content-Type': 'application/json' })
    res.end(payload === undefined ? '' : JSON.stringify(payload))
  })
  server.keepAliveTimeout = 120000   // browsers reuse connections; Node's 5 s default drops them mid-test
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${port}`,
    sql: async (text, params) => (await db.query(text, params)).rows,
    setSettings: (changes) => Object.assign(settings, changes),
    close: async () => { await new Promise((resolve) => server.close(resolve)); await db.close() },
  }
}

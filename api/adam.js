// One origin, no shared cache, no bearer or refresh tokens in client JavaScript.
const limits = new Map()
function allow(address) {
  const minute = Math.floor(Date.now() / 60000)
  if (limits.size > 4096) limits.clear()
  const item = limits.get(address)
  const hits = item?.minute === minute ? item.hits + 1 : 1
  limits.set(address, { minute, hits })
  return hits <= 10
}
const names = ['__Host-adam-a', '__Host-adam-r']
const cookie = (name, value, age) =>
  name +
  '=' +
  encodeURIComponent(value) +
  '; Path=/; Max-Age=' +
  age +
  '; HttpOnly; Secure; SameSite=Strict'
const clear = (res) =>
  res.setHeader(
    'Set-Cookie',
    names.map((n) => cookie(n, '', 0)),
  )
const allowed = new Set([
  'sync',
  'ping',
  'exchange',
  'forget_exchange',
  'context',
  'note',
  'forget_note',
  'propose',
  'approve',
  'reject',
  'finish',
])
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('Vary', 'Cookie, Origin')
  const fail = (status) =>
    res
      .status(status)
      .json({
        error:
          status === 401
            ? 'Sign in again.'
            : status === 403
              ? 'Access denied.'
              : status === 409
                ? 'This item has changed. Refresh and review it again.'
                : status === 429
                  ? 'Too many requests. Wait a minute.'
                  : 'Request failed. Nothing was verified.',
      })
  if (
    req.method !== 'POST' ||
    req.headers.origin !== 'https://' + req.headers.host ||
    req.headers['x-adam'] !== '1' ||
    !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')
  )
    return fail(403)
  try {
    if (Buffer.byteLength(JSON.stringify(req.body) || '') > 24000) return fail(413)
    const { op, args = {} } = req.body || {}
    const { default: project } = await import('../server/project.mjs')
    const { sources, readSource } = await import('../server/sources.mjs')
    const auth = async (path, body, access) => {
      const headers = { apikey: project.key, 'Content-Type': 'application/json' }
      if (access) headers.Authorization = 'Bearer ' + access
      return fetch(project.url + path, {
        method: 'POST',
        headers,
        redirect: 'error',
        cache: 'no-store',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(14000),
      })
    }
    const rpc = (token, op, args = {}) => auth('/rest/v1/rpc/adam_executive', { op, args }, token)
    const cookies = Object.fromEntries((req.headers.cookie || '').split(/;\s*/).map((s) => s.split('=')))
    let [access, refresh] = names.map((k) => decodeURIComponent(cookies[k] || ''))
    const login = op === 'login',
      logout = op === 'logout',
      source = op === 'source',
      report = op === 'report'
    if (!login && !logout && !source && !report && !allowed.has(op)) return fail(400)
    if (logout) clear(res)
    if (login) {
      if (!allow(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'local'))
        return fail(429)
      if (
        typeof args.email !== 'string' ||
        typeof args.password !== 'string' ||
        args.password.length > 512
      )
        return fail(400)
    }
    let tokens
    const exchange = async () => {
      if (!login && !refresh) return false
      const r = await auth(
        '/auth/v1/token?grant_type=' + (login ? 'password' : 'refresh_token'),
        login ? { email: args.email, password: args.password } : { refresh_token: refresh },
      )
      if (!r.ok) {
        if (r.status === 429 || r.status >= 500) throw Error('auth')
        return false
      }
      tokens = await r.json()
      access = tokens.access_token
      return !!access && !!tokens.refresh_token
    }
    if ((login || !access) && !(await exchange())) {
      clear(res)
      return logout ? res.status(200).json({ revoked: false }) : fail(401)
    }
    const call = () =>
      logout
        ? auth('/auth/v1/logout?scope=local', {}, access)
        : login || source
          ? rpc(access, 'ping')
          : report
            ? auth(
                '/rest/v1/rpc/adam_snapshot_report',
                { request_id: args.id, topic: args.topic },
                access,
              )
            : rpc(access, op, args)
    let r = await call()
    if (r.status === 401 && !tokens && (await exchange())) r = await call()
    if (logout) return res.status(200).json({ revoked: r.ok })
    if (!r.ok) {
      if ([401, 403].includes(r.status)) {
        clear(res)
        if (tokens) await auth('/auth/v1/logout?scope=local', {}, access).catch(() => {})
      }
      return fail([401, 403, 409, 429].includes(r.status) ? r.status : 400)
    }
    if (tokens)
      res.setHeader('Set-Cookie', [
        cookie(names[0], access, Math.max(1, Math.floor(tokens.expires_in || 3600) - 60)),
        cookie(names[1], tokens.refresh_token, 7 * 86400),
      ])
    if (source) return res.status(200).json(await readSource(args.name))
    const data = await r.json()
    if (op === 'sync') data.sources = sources()
    return res.status(200).json(data)
  } catch {
    return fail(502)
  }
}

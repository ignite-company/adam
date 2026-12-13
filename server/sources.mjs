// Operator-configured, bounded reads only. The browser cannot supply URLs,
// access tokens, resource IDs, message bodies, or arbitrary provider queries.
const e = process.env
const enc = encodeURIComponent
const google = 'https://www.googleapis.com'
const id = (k) => enc(e[k] || '')
const safe = (v) =>
  String(v ?? '')
    .replace(/[\x00-\x1f]/g, ' ')
    .slice(0, 220)
const take = (xs, fn) => (xs || []).slice(0, 8).map((x) => safe(fn(x)))
const tools = {
  Calendar: [
    'ADAM_CALENDAR_TOKEN',
    [],
    () =>
      google +
      '/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=6&timeMin=' +
      enc(new Date().toISOString()),
    (j) => take(j.items, (x) => (x.start.dateTime || x.start.date) + ' ' + x.summary),
  ],
  Gmail: [
    'ADAM_GMAIL_TOKEN',
    [],
    () => 'https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX',
    (j) => ['Unread inbox messages: ' + Number(j.messagesUnread)],
  ],
  Drive: [
    'ADAM_DRIVE_TOKEN',
    [],
    () =>
      google +
      '/drive/v3/files?orderBy=modifiedTime%20desc&pageSize=8&fields=files(name,modifiedTime)&q=trashed%3Dfalse',
    (j) => take(j.files, (x) => x.modifiedTime + ' ' + x.name),
  ],
  Sheets: [
    'ADAM_SHEETS_TOKEN',
    ['ADAM_SHEET_ID', 'ADAM_SHEET_RANGE'],
    () =>
      'https://sheets.googleapis.com/v4/spreadsheets/' +
      id('ADAM_SHEET_ID') +
      '/values/' +
      id('ADAM_SHEET_RANGE'),
    (j) => take(j.values, (x) => x.slice(0, 5).join(' · ')),
  ],
  Notion: [
    'ADAM_NOTION_TOKEN',
    [],
    () => 'https://api.notion.com/v1/search',
    (j) =>
      take(
        j.results,
        (x) =>
          x.last_edited_time +
          ' ' +
          (x.title?.[0]?.plain_text ||
            Object.values(x.properties || {}).find((p) => p.type === 'title')?.title?.[0]?.plain_text ||
            'Untitled'),
      ),
    () => ({ page_size: 8 }),
    { 'Notion-Version': '2025-09-03' },
  ],
  GitHub: [
    'ADAM_GITHUB_TOKEN',
    [],
    () => 'https://api.github.com/repos/ignite-company/adam/commits?sha=main&per_page=5',
    (j) =>
      take(
        j,
        (x) =>
          x.sha.slice(0, 7) + ' · ' + x.commit.author.date + ' · ' + x.commit.message.split('\n')[0],
      ),
    null,
    { 'User-Agent': 'ADAM-owner' },
  ],
  Vercel: [
    'ADAM_VERCEL_TOKEN',
    ['ADAM_VERCEL_PROJECT', 'ADAM_VERCEL_TEAM'],
    () =>
      'https://api.vercel.com/v6/deployments?limit=6&projectId=' +
      id('ADAM_VERCEL_PROJECT') +
      '&teamId=' +
      id('ADAM_VERCEL_TEAM'),
    (j) => take(j.deployments, (x) => x.state + ' ' + x.url),
  ],
  HighLevel: [
    'ADAM_GHL_TOKEN',
    ['ADAM_GHL_LOCATION'],
    () => 'https://services.leadconnectorhq.com/contacts/search',
    (j) => take(j.contacts, (x) => x.companyName || x.fullName || x.firstName),
    () => ({ locationId: e.ADAM_GHL_LOCATION, page: 1, pageLimit: 8 }),
    { Version: '2021-07-28' },
  ],
  Fathom: [
    'ADAM_FATHOM_TOKEN',
    [],
    () => 'https://api.fathom.ai/external/v1/meetings',
    (j) => take(j.items, (x) => (x.created_at || '') + ' ' + x.title),
  ],
  Whop: [
    'ADAM_WHOP_TOKEN',
    ['ADAM_WHOP_COMPANY'],
    () => 'https://api.whop.com/api/v1/payments?company_id=' + id('ADAM_WHOP_COMPANY') + '&first=8',
    (j) => take(j.data, (x) => [x.created_at, x.status, x.total, x.currency].join(' ')),
  ],
  'Meta Ads': [
    'ADAM_META_TOKEN',
    ['ADAM_META_ACCOUNT', 'ADAM_META_VERSION'],
    () =>
      'https://graph.facebook.com/' +
      id('ADAM_META_VERSION') +
      '/act_' +
      id('ADAM_META_ACCOUNT') +
      '/insights?fields=spend,impressions,clicks&date_preset=last_7d',
    (j) =>
      take(
        j.data,
        (x) => x.date_start + ' to ' + x.date_stop + ' · spend ' + x.spend + ' · clicks ' + x.clicks,
      ),
  ],
}
export function sources() {
  return Object.entries(tools).map(([name, [key, more]]) => ({
    name,
    configured: name === 'GitHub' || [key, ...more].every((k) => !!e[k]),
  }))
}
export async function readSource(name) {
  if (!sources().some((t) => t.name === name && t.configured)) throw Error('unavailable')
  const [key, , url, format, body, extra] = tools[name]
  const headers = {
    ...extra,
    ...(name === 'Fathom' ? { 'X-Api-Key': e[key] } : { Authorization: 'Bearer ' + e[key] }),
  }
  if (name === 'GitHub' && !e[key]) delete headers.Authorization
  if (body) headers['Content-Type'] = 'application/json'
  const r = await fetch(url(), {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body()) : undefined,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!r.ok) throw Error('provider unavailable')
  const rows = format(await r.json())
  return { name, at: new Date().toISOString(), rows }
}

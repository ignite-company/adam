// Pure evidence tools. Only these calculations supply financial answers.
export const lanes = {
  cfo: 'Finance',
  cro: 'Sales',
  cmo: 'Acquisition',
  coo: 'Delivery',
  cto: 'Technology',
  research: 'Research',
}
const usd = (n) =>
  n == null || !Number.isFinite(Number(n))
    ? 'unknown'
    : Number(n).toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      })
const date = (s) =>
  s
    ? new Date(s.length === 10 ? s + 'T12:00Z' : s).toLocaleDateString('en-US', {
        timeZone: 'America/New_York',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'undated'
const clean = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
export const terms = (s) =>
  [
    ...new Set(
      clean(s)
        .split(' ')
        .filter(
          (w) =>
            w.length >= 3 &&
            !/^(what|who|how|when|why|our|are|you|your|about|the|for|and|that|this|would|should|could|have|with|adam|please|from|tell|did|there|they|any|can|been|going|know|doing|does|will|was|which|today|last|month|them|their|remember)$/.test(
              w,
            ),
        ),
    ),
  ].slice(0, 9)
export function searchText(input, prior) {
  const words = terms(input)
  if (
    !words.length ||
    /\b(it|them|they|that|those|behind|again|he|she|why|instead)\b/.test(clean(input))
  )
    words.push(...terms(prior))
  return [...new Set(words)].slice(0, 9).join(' OR ')
}

export function route(input, previous = '') {
  const q = clean(input)
  if (/^(bye|goodbye|end conversation|stop|stop listening|that s all)$/.test(q)) return 'end'
  if (
    /^(hey|hi|hello|good morning|good evening|good afternoon|adam|how are you|can you hear me|are you there|thanks|thank you)( adam)?( how are you( doing)?| how s it going| can you hear me)?$/.test(
      q,
    )
  )
    return 'greet'
  if (/^(please )?(remember |save (this|that)|make a note|note that)/.test(q)) return 'remember'
  if (
    /^(ok |okay |yes |please )?(let s do (that|it)|do that|go ahead|make it happen|do it|let s go ahead)$/.test(
      q,
    )
  )
    return 'plan'
  if (/\b(draft|compose|write)\b.*\b(follow up|email|message|reply)\b/.test(q)) return 'draft'
  if (
    /^(please |can you |could you |adam )*(send|post|publish|delete|buy|pay|spend|raise|increase|approve|activate|change|cancel|email|call |text |schedule|book |move |update |turn on|double (our|my|the))/.test(
      q,
    )
  )
    return 'guard'
  if (/remind me|create (a )?task|add (a )?task|make (a )?task/.test(q)) return 'task'
  if (/my tasks|pending approval|my reminders|outstanding tasks/.test(q)) return 'tasks'
  if (
    /(twice|double|doubling|2x).*(spend|advert|ads|budget)|(ads|budget|spend).*(twice|double|2x)/.test(q)
  )
    return 'scenario'
  if (/last (sales )?call|sales call|transcript|objection/.test(q)) return 'call'
  if (
    /\b(earlier|history|lessons?|offers?|previous|learned|decision|recall|preferences?|remember|memories|commitments?)\b/.test(
      q,
    )
  )
    return 'memory'
  if (/profit|margin|net income|balance|last month|last year|yesterday|this week|year to date/.test(q))
    return 'other'
  if (/\b(why|bottleneck|preventing|constraint|holding us back|behind|slowing)\b/.test(q)) return 'why'
  if (
    /what would you do|what should we do|next step|next move|prioriti|focus|today|tomorrow|briefing|catch me up|highest impact|where do i start/.test(
      q,
    )
  )
    return 'priorities'
  if (/prospect|follow up|pipeline|who should i|hot lead/.test(q)) return 'pipeline'
  if (/clients? at risk|which clients?|deliver|fulfill|overdue|backlog/.test(q)) return 'risks'
  if (/\b(ads|ad|meta|advertising|advertisements|cpl|lead cost)\b|cost per lead/.test(q)) return 'ads'
  if (/cold call|outbound|dials|sprints/.test(q)) return 'outbound'
  if (
    /forecast|project|on track|pace|hit.*goal|end of.*month|how (are we|we re|we) doing|this month so far/.test(
      q,
    ) &&
    !/collect|cash|made|revenue/.test(q)
  )
    return 'pace'
  if (/\b(cash|collect|collected|collections|revenue|payments|target|made|goal|brought in)\b/.test(q))
    return 'cash'
  if (previous && /^(and |what about |how about |explain|tell me more|break (it|that) down)/.test(q))
    return 'follow'
  return 'open'
}
export const laneFor = (topic) =>
  ({
    scenario: 'cmo',
    ads: 'cmo',
    outbound: 'cro',
    draft: 'cro',
    call: 'cro',
    risks: 'coo',
    tasks: 'coo',
    priorities: 'coo',
    cash: 'cfo',
    pace: 'cfo',
    pipeline: 'cro',
    why: 'cro',
  })[topic] || 'research'
export function finances(c) {
  const cash = c.collection?.recorded_gross_payments_usd,
    goal = c.goal ?? c.forecast?.cash_target_usd
  if (cash == null)
    return 'I can’t verify collections this month. Missing payments don’t mean zero cash.'
  const gap = goal == null ? null : Math.round((goal - cash) * 100) / 100
  return (
    'Recorded gross payments total ' +
    usd(cash) +
    ' this month.' +
    (gap == null
      ? ''
      : gap > 0
        ? ' That leaves ' + usd(gap) + ' to reach ' + usd(goal) + '.'
        : ' The ' + usd(goal) + ' target has been reached.') +
    ' Latest entry ' +
    date(c.collection.latest_payment_at) +
    '. This is before bank reconciliation.'
  )
}
export function pace(c) {
  if (!c.today || !c.goal || c.collection?.recorded_gross_payments_usd == null) return finances(c)
  const [year, month, day] = c.today.split('-').map(Number)
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const paid = Number(c.collection.recorded_gross_payments_usd)
  const delta = Math.round((paid - (c.goal * day) / days) * 100) / 100
  const gap = Math.max(0, c.goal - paid)
  const daily =
    gap > 0 && day < days
      ? ' We need ' +
        usd(Math.ceil((100 * gap) / (days - day)) / 100) +
        ' per remaining day after today.'
      : ''
  return (
    'We’re ' +
    usd(Math.abs(delta)) +
    (delta < 0 ? ' behind' : ' ahead of') +
    ' straight-line pace. ' +
    usd(paid) +
    ' recorded against ' +
    usd(c.goal) +
    '.' +
    daily +
    (c.forecast
      ? ' The forecast estimates ' +
        usd(c.forecast.projected_new_sales_usd) +
        ' in new sales, separate from cash collected.'
      : '')
  )
}
function pipeline(c) {
  const list = c.prospects?.slice(0, 3)
  if (!list?.length) return 'No open opportunities were returned from the tracker.'
  return (
    list
      .map(
        (p) =>
          p.company +
          ' (' +
          p.stage +
          ', updated ' +
          date(p.updated_at) +
          '). ' +
          (p.next_action || 'Confirm the next step') +
          '.',
      )
      .join(' ') + ' Verify the last contact before reaching out.'
  )
}
function risks(c) {
  return c.risks?.length
    ? c.risks
        .slice(0, 3)
        .map(
          (r) =>
            r.client + ' has ' + r.deliverable + ' due ' + date(r.due_date) + ' (' + r.status + ').',
        )
        .join(' ') + ' These are tracker flags. Confirm delivery before treating them as missed.'
    : 'No open items were flagged as blocked or due within three days.'
}
function ads(c) {
  const a = c.ads,
    t = c.trend
  if (!a?.latest_date) return 'No ad data was imported in the last 30 days.'
  return (
    'The 30-day import shows ' +
    usd(a.spend) +
    ' spent on ' +
    a.leads +
    ' leads. ' +
    (a.cpl != null ? usd(a.cpl) + ' per lead. ' : '') +
    'Latest data ' +
    date(a.latest_date) +
    '.' +
    (t?.days === 14 && t.prior != null && t.week != null
      ? ' Weekly cost per lead moved from ' + usd(t.prior) + ' to ' + usd(t.week) + '.'
      : ' The data is too sparse for a weekly trend.')
  )
}
function outbound(c) {
  const o = c.outbound
  return o?.latest_date
    ? 'The last 30 days show ' +
        o.calls +
        ' calls, ' +
        o.conversations +
        ' conversations and ' +
        o.bookings +
        ' bookings through ' +
        date(o.latest_date) +
        '. Missing sprints can understate activity.'
    : 'The daily tracker has no outbound entries for the last 30 days.'
}
export function priorities(c, previous) {
  const p = c.prospects?.[0],
    r = c.risks?.[0]
  const deal = p
    ? 'Check ' + p.company + ' first. ' + (p.next_action || 'Confirm their decision date') + '.'
    : 'Reconcile open invoices against recorded payments.'
  const risk = r
    ? 'Verify ' + r.client + '’s ' + r.deliverable + ', due ' + date(r.due_date) + '.'
    : 'Check the next delivery deadline.'
  const sales = 'Protect a calling block and track held meetings through payment.'
  if (previous === 'risks') return [risk, deal, sales]
  if (['scenario', 'ads'].includes(previous))
    return ['Verify the last ad cohort’s cost per paying customer before changing spend.', deal, risk]
  return [deal, risk, sales]
}
function bottleneck(c, previous) {
  if (['ads', 'scenario'].includes(previous))
    return (
      ads(c) + ' I’d check paid conversions first. Cheap leads can still produce expensive customers.'
    )
  if (previous === 'risks') return risks(c)
  const p = c.prospects?.filter((x) => x.stage === 'hot') || []
  const reason = p.length
    ? 'There are ' +
      p.length +
      ' hot opportunities in the tracker, including ' +
      p[0].company +
      '. I’d verify the next payment step before buying more leads.'
    : 'Compare held sales calls with actual payments before raising spend.'
  return (
    (c.forecast && c.collection
      ? 'The forecast counts potential sales. Only successful payments count toward the cash goal. '
      : '') +
    reason +
    ' That’s a hypothesis. The tracker alone can’t establish the cause.'
  )
}
function match(q, entries) {
  const keys = terms(q)
  return (entries || [])
    .map((m) => [
      m,
      keys.filter((w) =>
        clean(m.body || m.title + ' ' + m.content)
          .split(' ')
          .includes(w),
      ).length,
    ])
    .sort((a, b) => b[1] - a[1])
    .find((x) => x[1])?.[0]
}
function recall(input, c) {
  const note =
    match(input, c.notes) || (/preferences?|remember|latest note/i.test(input) && c.notes?.[0])
  if (note) return 'Your ' + note.kind + ' from ' + date(note.updated_at) + ': ' + note.body
  const last = /offer/i.test(input) ? 'offer' : /lesson/i.test(input) ? 'lesson' : null
  const m = c.recent?.find((x) => x.category === last) || c.memory?.[0]
  if (m)
    return (
      'Saved ' +
      m.evidence_status.replaceAll('_', ' ') +
      ' record from ' +
      date(m.occurred_at) +
      '. ' +
      m.content
    )
  const k = c.knowledge?.[0]
  if (k) return 'From the ' + k.evidence_status + ' strategy library, ' + k.title + '. ' + k.summary
  return ''
}
export function alerts(c) {
  const items = []
  if (c.due) items.push(c.due + ' tasks due')
  if (c.delivery?.overdue) items.push(c.delivery.overdue + ' overdue items')
  if (c.trend?.days === 14 && c.trend.prior > 0 && c.trend.week > c.trend.prior * 1.25)
    items.push('Lead cost up over 25%')
  if (c.decisions?.some((x) => !x.outcome && x.review_at && x.review_at.slice(0, 10) <= c.today))
    items.push('Decision review due')
  return items
}
export function evidence(topic, c, input, previous) {
  switch (topic) {
    case 'cash':
      return finances(c)
    case 'pace':
      return pace(c)
    case 'scenario':
      return c.scenario
        ? 'With conversion rates held constant, doubling remaining ad spend to ' +
            usd(c.scenario.double_spend) +
            ' models ' +
            usd(c.scenario.double_ad_sales) +
            ' in ad sales and ' +
            usd(c.scenario.double_total) +
            ' total new sales. That assumes no saturation. I would check paid conversions first.'
        : 'There is no active forecast to stress-test.'
    case 'ads':
      return ads(c)
    case 'outbound':
      return outbound(c)
    case 'pipeline':
      return pipeline(c)
    case 'risks':
      return risks(c)
    case 'priorities':
      return priorities(c, previous).join(' ')
    case 'why':
      return bottleneck(c, previous)
    case 'call': {
      const m = c.recent?.find((x) => x.category === 'sales')
      return (
        'I can’t confirm the latest call from a full transcript.' +
        (m
          ? ' The latest saved sales note is ' +
            m.evidence_status.replaceAll('_', ' ') +
            ' from ' +
            date(m.occurred_at) +
            '. ' +
            m.content
          : '')
      )
    }
    case 'other':
      return 'The current summary covers gross monthly payments and rolling 30-day activity. I don’t have a verified figure for that measure or period.'
    case 'memory':
      return (
        recall(input, c) ||
        'I couldn’t match a saved record. Which client or decision should I look for?'
      )
    case 'open':
    case 'follow':
      return recall(input, c)
    default:
      return ''
  }
}

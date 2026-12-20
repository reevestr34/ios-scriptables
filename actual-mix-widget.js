// Actual Budget – mix-and-match categories widget for Scriptable
// Shows any categories you pick, from any group, with their available balance.
//
// Pick categories per widget: long-press the widget → Edit Widget → Parameter,
// and enter a comma-separated list, e.g.  Groceries, Gas, Dining Out, Fun Money
// Leave the parameter empty to use defaultCategories below.

// ---- CONFIG ----
// const apiBaseUrl = "https://docker.your-tailnet.ts.net"
// const syncId = "YOUR_SYNC_ID"
// const apiKey = "YOUR_API_KEY"
const apiBaseUrl = Keychain.get("actual-apiBaseUrl") // your HTTPS actual-http-api URL, no trailing slash
const syncId = Keychain.get("actual-syncId") // Actual → Settings → Advanced → Sync ID
const apiKey = Keychain.get("actual-apiKey") // the API_KEY you set on actual-http-api
const currency = "USD"
const AMOUNT_DIVISOR = 100                             // Actual stores amounts in cents; set to 1 if numbers look 100x too small
const defaultCategories = ["Groceries", "Dining Out", "Gas", "Fun Money"]
const refreshMinutes = 60
// ----------------

const param = (args.widgetParameter || "").trim()
const wanted = (param ? param.split(",") : defaultCategories)
  .map(s => s.trim())
  .filter(Boolean)

const cacheKey = "actual-mix-cache-" + wanted.join("|").toLowerCase()
const fmt = new Intl.NumberFormat(undefined, { style: "currency", currency })

function isoMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

async function fetchAllCategories() {
  const url = `${apiBaseUrl}/v1/budgets/${encodeURIComponent(syncId)}/months/${isoMonth()}/categorygroups`
  const req = new Request(url)
  req.headers = { "x-api-key": apiKey, "accept": "application/json" }
  req.timeoutInterval = 20
  const json = await req.loadJSON()
  const all = []
  for (const g of (json.data || [])) {
    for (const c of (g.categories || [])) all.push(c)
  }
  if (!all.length) throw new Error("No categories returned")
  return all
}

async function getRows() {
  try {
    const all = await fetchAllCategories()
    const byName = {}
    for (const c of all) byName[String(c.name).toLowerCase()] = c
    const rows = wanted.map(name => {
      const c = byName[name.toLowerCase()]
      return c
        ? { name: c.name, balance: (c.balance || 0) / AMOUNT_DIVISOR, found: true }
        : { name, balance: 0, found: false }
    })
    Keychain.set(cacheKey, JSON.stringify({ rows, at: Date.now() }))
    return { rows, stale: false }
  } catch (e) {
    if (Keychain.contains(cacheKey)) {
      const cached = JSON.parse(Keychain.get(cacheKey))
      return { rows: cached.rows, stale: true }
    }
    throw e
  }
}

function maxRowsFor(family) {
  if (family === "small") return 4
  if (family === "large") return 12
  return 6 // medium
}

async function buildWidget() {
  const w = new ListWidget()
  w.backgroundColor = Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e"))
  w.setPadding(12, 14, 12, 14)
  w.refreshAfterDate = new Date(Date.now() + refreshMinutes * 60 * 1000)
  w.url = apiBaseUrl.replace(/\/$/, "")

  const textColor = Color.dynamic(new Color("#111111"), new Color("#f2f2f7"))
  const subColor = Color.dynamic(new Color("#6e6e73"), new Color("#98989d"))
  const red = new Color("#ff453a")
  const green = new Color("#30d158")

  let data
  try {
    data = await getRows()
  } catch (e) {
    const t = w.addText("Couldn't reach Actual")
    t.font = Font.semiboldSystemFont(13); t.textColor = textColor
    const d = w.addText(String(e.message || e))
    d.font = Font.systemFont(10); d.textColor = subColor
    return w
  }

  const header = w.addStack()
  const title = header.addText("Budget")
  title.font = Font.boldSystemFont(14); title.textColor = textColor
  header.addSpacer()
  const month = header.addText(new Date().toLocaleString(undefined, { month: "short" }) + (data.stale ? " • offline" : ""))
  month.font = Font.systemFont(11); month.textColor = subColor
  w.addSpacer(6)

  const family = config.widgetFamily || "medium"
  for (const r of data.rows.slice(0, maxRowsFor(family))) {
    const row = w.addStack()
    row.centerAlignContent()
    const n = row.addText(r.name)
    n.font = Font.systemFont(12); n.textColor = r.found ? textColor : subColor
    n.lineLimit = 1
    row.addSpacer()
    const v = row.addText(r.found ? fmt.format(r.balance) : "not found")
    v.font = r.found ? Font.semiboldMonospacedSystemFont(12) : Font.italicSystemFont(11)
    v.textColor = !r.found ? subColor : (r.balance < 0 ? red : green)
    w.addSpacer(3)
  }
  w.addSpacer()
  return w
}

const widget = await buildWidget()
if (config.runsInWidget) {
  Script.setWidget(widget)
} else {
  await widget.presentMedium()
}
Script.complete()

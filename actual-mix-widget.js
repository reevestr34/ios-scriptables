// Actual Budget – mix-and-match categories widget for Scriptable
//
// FIRST TIME: run once in Scriptable to save your connection details
// (stored in Scriptable's Keychain, not in this file).
//
// Run it in the app to:
//   • Pick categories – search and tap categories, save them as a named set
//   • Preview the widget
//   • Delete a set / change connection details
//   • Update from GitHub (overwrites this script with the latest version from UPDATE_URL)
//
// Widget Parameter (long-press widget → Edit Widget → Parameter) can be:
//   • a saved set name:            Food
//   • partial names:               groc, gas, dining      (first category containing the text)
//   • a whole group:               group:Bills
//   • a mix:                       groc, group:Bills
//   • empty → uses defaultCategories below

// ---- OPTIONS ----
const currency = "USD"
const AMOUNT_DIVISOR = 100 // Actual stores amounts in cents; set to 1 if numbers look 100x too small
const defaultCategories = ["Groceries", "Dining Out", "Gas"]
const refreshMinutes = 60
// -----------------

const UPDATE_URL = "https://raw.githubusercontent.com/reevestr34/ios-scriptables/main/actual-mix-widget.js"

const K = {
  url: "actual-apiBaseUrl",
  sync: "actual-syncId",
  key: "actual-apiKey",
  presets: "actual-presets",
}
const kget = k => (Keychain.contains(k) ? Keychain.get(k) : "")
const fmt = new Intl.NumberFormat(undefined, { style: "currency", currency })

function isoMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

function loadPresets() {
  try { return JSON.parse(kget(K.presets) || "{}") } catch (e) { return {} }
}
function savePresets(p) { Keychain.set(K.presets, JSON.stringify(p)) }

// ---------- Data ----------
async function fetchCategories() {
  const base = kget(K.url).replace(/\/+$/, "")
  const url = `${base}/v1/budgets/${encodeURIComponent(kget(K.sync))}/months/${isoMonth()}/categorygroups`
  const req = new Request(url)
  req.headers = { "x-api-key": kget(K.key), "accept": "application/json" }
  req.timeoutInterval = 20
  const json = await req.loadJSON()
  if (json && json.error) throw new Error(json.error)
  const cats = []
  for (const g of (json.data || [])) {
    for (const c of (g.categories || [])) {
      cats.push({
        id: c.id,
        name: String(c.name),
        group: String(g.name),
        balance: (c.balance || 0) / AMOUNT_DIVISOR,
      })
    }
  }
  if (!cats.length) throw new Error("No categories returned")
  return cats
}

function resolveSelection(param, cats) {
  const presets = loadPresets()
  const p = (param || "").trim()

  // Saved set
  const preset = presets[p.toLowerCase()]
  if (preset) {
    const byId = Object.fromEntries(cats.map(c => [c.id, c]))
    return preset.ids.map(id => byId[id]).filter(Boolean)
  }

  // Terms: exact name → partial name → group:
  const terms = (p ? p.split(",") : defaultCategories).map(s => s.trim()).filter(Boolean)
  const out = []
  const seen = new Set()
  const add = c => { if (!seen.has(c.id)) { seen.add(c.id); out.push(c) } }
  for (const term of terms) {
    const t = term.toLowerCase()
    if (t.startsWith("group:")) {
      const g = t.slice(6).trim()
      const matches = cats.filter(c => c.group.toLowerCase() === g)
      const list = matches.length ? matches : cats.filter(c => c.group.toLowerCase().includes(g))
      if (list.length) list.forEach(add)
      else out.push({ id: "missing-" + term, name: term, missing: true })
      continue
    }
    const found =
      cats.find(c => c.name.toLowerCase() === t) ||
      cats.find(c => c.name.toLowerCase().startsWith(t)) ||
      cats.find(c => c.name.toLowerCase().includes(t))
    if (found) add(found)
    else out.push({ id: "missing-" + term, name: term, missing: true })
  }
  return out
}

async function getRows(param) {
  const cacheKey = "actual-mix-cache-" + (param || "default").toLowerCase()
  try {
    const cats = await fetchCategories()
    const rows = resolveSelection(param, cats)
    Keychain.set(cacheKey, JSON.stringify(rows))
    return { rows, stale: false }
  } catch (e) {
    if (Keychain.contains(cacheKey)) return { rows: JSON.parse(Keychain.get(cacheKey)), stale: true }
    throw e
  }
}

// ---------- Widget ----------
function maxRowsFor(family) {
  if (family === "small") return 4
  if (family === "large") return 12
  return 6
}

async function buildWidget(param, family) {
  const w = new ListWidget()
  w.backgroundColor = Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e"))
  w.setPadding(12, 14, 12, 14)
  w.refreshAfterDate = new Date(Date.now() + refreshMinutes * 60 * 1000)

  const textColor = Color.dynamic(new Color("#111111"), new Color("#f2f2f7"))
  const subColor = Color.dynamic(new Color("#6e6e73"), new Color("#98989d"))
  const red = new Color("#ff453a")
  const green = new Color("#30d158")

  if (!kget(K.url) || !kget(K.sync) || !kget(K.key)) {
    const t = w.addText("Open this script in Scriptable to set it up")
    t.font = Font.semiboldSystemFont(12); t.textColor = textColor
    return w
  }

  let data
  try {
    data = await getRows(param)
  } catch (e) {
    const t = w.addText("Couldn't reach Actual")
    t.font = Font.semiboldSystemFont(13); t.textColor = textColor
    const d = w.addText(String(e.message || e))
    d.font = Font.systemFont(10); d.textColor = subColor
    return w
  }

  const presets = loadPresets()
  const preset = presets[(param || "").trim().toLowerCase()]
  const header = w.addStack()
  const title = header.addText(preset ? preset.label : "Budget")
  title.font = Font.boldSystemFont(14); title.textColor = textColor
  header.addSpacer()
  const month = header.addText(new Date().toLocaleString(undefined, { month: "short" }) + (data.stale ? " • offline" : ""))
  month.font = Font.systemFont(11); month.textColor = subColor
  w.addSpacer(6)

  for (const r of data.rows.slice(0, maxRowsFor(family))) {
    const row = w.addStack()
    row.centerAlignContent()
    const n = row.addText(r.name)
    n.font = Font.systemFont(12); n.textColor = r.missing ? subColor : textColor
    n.lineLimit = 1
    row.addSpacer()
    const v = row.addText(r.missing ? "not found" : fmt.format(r.balance))
    v.font = r.missing ? Font.italicSystemFont(11) : Font.semiboldMonospacedSystemFont(12)
    v.textColor = r.missing ? subColor : (r.balance < 0 ? red : green)
    w.addSpacer(3)
  }
  w.addSpacer()
  return w
}

// ---------- In-app menus ----------
async function ask(title, message, fields, actions) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  for (const f of fields || []) a.addTextField(f.placeholder || "", f.value || "")
  for (const act of actions) a.addAction(act)
  a.addCancelAction("Cancel")
  const i = await a.presentAlert()
  return { index: i, values: (fields || []).map((_, n) => a.textFieldValue(n)) }
}

async function setupConnection() {
  const r = await ask(
    "Connection",
    "Saved in Scriptable's Keychain on this device.",
    [
      { placeholder: "Bridge URL, e.g. http://100.x.x.x:5007", value: kget(K.url) },
      { placeholder: "Sync ID", value: kget(K.sync) },
      { placeholder: "Bridge API key", value: kget(K.key) },
      { placeholder: "GitHub token (only for a private repo)", value: kget(K.gh) },
    ],
    ["Save"]
  )
  if (r.index === -1) return false
  const [url, sync, key, gh] = r.values.map(s => s.trim())
  if (!url || !sync || !key) return false
  Keychain.set(K.url, url); Keychain.set(K.sync, sync); Keychain.set(K.key, key)
  if (gh) Keychain.set(K.gh, gh); else if (Keychain.contains(K.gh)) Keychain.remove(K.gh)
  return true
}

async function pickCategories(cats) {
  const selected = []
  while (true) {
    const s = await ask("Find categories", "Type part of a name or group, or leave empty to see all.", [{ placeholder: "Search" }], ["Search"])
    if (s.index === -1) break
    const q = s.values[0].trim().toLowerCase()
    const shown = q ? cats.filter(c => c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)) : cats

    const table = new UITable()
    table.showSeparators = true
    const render = () => {
      table.removeAllRows()
      const head = new UITableRow(); head.isHeader = true
      head.addText(shown.length ? "Tap to select, then Done" : "No matches")
      table.addRow(head)
      let lastGroup = null
      for (const c of shown) {
        if (c.group !== lastGroup) {
          const g = new UITableRow(); g.isHeader = true; g.addText(c.group); table.addRow(g)
          lastGroup = c.group
        }
        const r = new UITableRow()
        r.dismissOnSelect = false
        const on = selected.some(x => x.id === c.id)
        r.addText((on ? "✅  " : "⬜️  ") + c.name)
        const amt = r.addText(fmt.format(c.balance)); amt.rightAligned()
        r.onSelect = () => {
          const i = selected.findIndex(x => x.id === c.id)
          if (i >= 0) selected.splice(i, 1); else selected.push(c)
          render()
        }
        table.addRow(r)
      }
      table.reload()
    }
    render()
    await table.present()

    const more = await ask(
      `${selected.length} selected`,
      selected.map(c => c.name).join(", ") || "Nothing selected yet",
      [],
      ["Search again", "Save as set"]
    )
    if (more.index === -1) return
    if (more.index === 1) break
  }
  if (!selected.length) return

  const n = await ask("Name this set", "You'll type this name as the widget's Parameter.", [{ placeholder: "e.g. Food" }], ["Save"])
  if (n.index === -1) return
  const label = n.values[0].trim()
  if (!label) return
  const presets = loadPresets()
  presets[label.toLowerCase()] = { label, ids: selected.map(c => c.id) }
  savePresets(presets)
  await ask("Saved", `Set the widget's Parameter to:\n\n${label}`, [], ["OK"])
}

async function deleteSet() {
  const presets = loadPresets()
  const keys = Object.keys(presets)
  if (!keys.length) { await ask("No saved sets", "", [], ["OK"]); return }
  const r = await ask("Delete which set?", "", [], keys.map(k => presets[k].label))
  if (r.index === -1) return
  delete presets[keys[r.index]]
  savePresets(presets)
}

async function previewMenu() {
  const presets = loadPresets()
  const keys = Object.keys(presets)
  const r = await ask("Preview which?", "", [], ["Default categories", ...keys.map(k => presets[k].label)])
  if (r.index === -1) return
  const param = r.index === 0 ? "" : presets[keys[r.index - 1]].label
  const w = await buildWidget(param, "medium")
  await w.presentMedium()
}

async function selfUpdate() {
  const req = new Request(UPDATE_URL)
  if (kget(K.gh)) req.headers = { Authorization: "token " + kget(K.gh) }
  let code
  try { code = await req.loadString() } catch (e) {
    await ask("Update failed", String(e.message || e), [], ["OK"]); return
  }
  const status = req.response && req.response.statusCode
  if (status !== 200 || !code.includes("Script.setWidget") || !code.includes("UPDATE_URL")) {
    const hint = status === 404 ? "\n\nIf the repo is private, add a GitHub token under Connection settings." : ""
    await ask("Update failed", `GitHub returned ${status || "nothing usable"}.${hint}`, [], ["OK"]); return
  }
  let fm = FileManager.iCloud()
  try { fm.writeString(module.filename, code) } catch (e) {
    fm = FileManager.local(); fm.writeString(module.filename, code)
  }
  await ask("Updated", "The new version runs next time. Close and reopen the script.", [], ["OK"])
}

async function appMain() {
  if (!kget(K.url) || !kget(K.sync) || !kget(K.key)) {
    if (!(await setupConnection())) return
  }
  const r = await ask("Actual widget", "", [], ["Pick categories", "Preview widget", "Delete a set", "Connection settings", "Update from GitHub"])
  if (r.index === 4) { await selfUpdate(); return }
  if (r.index === 0) {
    let cats
    try { cats = await fetchCategories() } catch (e) { await ask("Couldn't reach Actual", String(e.message || e), [], ["OK"]); return }
    await pickCategories(cats)
  } else if (r.index === 1) await previewMenu()
  else if (r.index === 2) await deleteSet()
  else if (r.index === 3) await setupConnection()
}

// ---------- Entry ----------
if (config.runsInWidget) {
  Script.setWidget(await buildWidget(args.widgetParameter, config.widgetFamily || "medium"))
} else {
  await appMain()
}
Script.complete()

import { databaseCars, databaseId } from './comparison-db.mjs'
import { mountTowingControls } from './towing-controls.mjs'
import { loadOffers, resolveOffers } from './offers.mjs'
import { activeSettings, calculateCost, maximumAskingPrice, dateState, defaultSettings, matches, normalizeSettings, provinces, resolveCars, scenarios, scenarioSettings, settingsFields, towing } from './core.mjs'
import { readDataset } from './dataset.mjs'
import { keys, loadAdjustments, loadDataset, updateOwnedVehicles } from './saved-data.mjs'
import { budgetLink, card, comparison, escape, icon, money, name, number, shortDate, sourcesList, vehicleLink } from './view.mjs'
import { setupPhotoTooltips } from './photo-tooltip.mjs'
import { compareHistory, historyCosts, loadHistory, ownFocusId, resolveOwnFocus } from './history.mjs'

import { renderBreakEven } from './breakeven.mjs'

const $ = selector => document.querySelector(selector)
const dismissPhotoTooltip = setupPhotoTooltips()
const quickKeys = ['annualKm', 'years', 'downPayment', 'maxPurchase', 'maxMonthly', 'maxEconomicMonthly', 'rdwTrialPrice']
const searchKeys = ['minPrice', 'maxPrice', 'maxMileage', 'maxMonthly']
const comparisonKey = 'autokeuze.comparison.v1'
const selected = new Set()
let adjustments = new Map()
let history = []
let bundled
let raw
let dataset
let cars
let offers
let offerCars = []
let databaseInventory = []
let databaseError = false
let page = 0
const pageSize = 24
let settings
let datasetStore
let pending
let scenario = 'realistic'
let toastTimer

function toast(message) {
  const status = $('#storage-status')
  status.hidden = false
  status.textContent = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { status.hidden = true }, 6500)
}

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)) }
  catch { toast('Eerder opgeslagen gegevens konden niet worden gelezen.'); return null }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true }
  catch { toast('Browseropslag is niet beschikbaar of zit vol. Exporteer je gegevens voor je de pagina sluit.'); return false }
}

const numberFrom = input => input?.value === '' ? null : (Number.isFinite(input?.valueAsNumber) ? input.valueAsNumber : null)
const formNumber = (form, key) => numberFrom(form.elements.namedItem(key))

function saveComparison() {
  try { sessionStorage.setItem(comparisonKey, JSON.stringify({ scenario, selected: [...selected], all: $('#all-scenarios').checked })) }
  catch { /* The current comparison stays available on this page. */ }
}

function restoreComparison() {
  let saved
  try { saved = JSON.parse(sessionStorage.getItem(comparisonKey)) }
  catch { return }
  if (Object.hasOwn(scenarios, saved?.scenario)) scenario = saved.scenario
  for (const input of $('#scenario-form').querySelectorAll('[name="scenario"]')) input.checked = input.value === scenario
  $('#all-scenarios').checked = saved?.all === true
  if (Array.isArray(saved?.selected)) saved.selected.filter(id => typeof id === 'string').forEach(id => selected.add(id))
}

function control(key, values, showDefaults = false) {
  const [label, unit, fallback, min, max, step] = settingsFields[key]
  const placeholder = key === 'workPrice' ? 'Onbekend' : Object.hasOwn(scenarioSettings, key) ? 'Volgens scenario' : fallback == null ? 'Geen ingesteld' : ''
  const defaults = showDefaults ? dataset.scenarioDefaults?.[scenario]?.[key] : null
  return `<label>${label}<span class="unit-input"><input type="number" name="${key}" min="${min}" max="${max}" step="${step}" ${fallback != null ? 'required' : ''} value="${values[key] ?? ''}" placeholder="${placeholder}"><span>${unit}</span></span>${defaults != null ? `<small>Dataset, ${scenarios[scenario].toLowerCase()} ${number(defaults)} ${unit}</small>` : ''}</label>`
}

function renderQuick() {
  $('#quick-fields').innerHTML = quickKeys.map(key => control(key, settings)).join('')
}

function renderSettings(values) {
  const active = activeSettings({}, dataset, scenario)
  const insurance = dataset.insurance
  const providerNotes = insurance ? `De dataset gebruikt ${insurance.age_years ?? 'onbekend'} jaar, ${insurance.residence ?? 'onbekende woonplaats'}, ${insurance.claim_free_years ?? 'onbekend'} schadevrije jaren, ${insurance.used_coverage ?? 'onbekende dekking'} voor gebruikt en ${insurance.new_coverage ?? 'onbekende dekking'} voor nieuw.` : ''
  const block = (title, fields, extra = '') => `<fieldset class="settings-block"><legend>${title}</legend><div class="fields dialog-grid">${fields.map(key => control(key, values, true)).join('')}</div>${extra}</fieldset>`
  $('#advanced-fields').innerHTML =
    block('Gebruik en budget', [...quickKeys, 'maxBorrow'], '<p>Gemiddelde autokosten tellen afschrijving en rente mee. Maanduitgaven gaan over wat je betaalt tijdens de lening. Beide grenzen tellen mee voor je maximale vraagprijs. Vul € 0 in bij het leenbedrag als je zonder lening zoekt.</p>') +
    block('Brandstof en laden', ['petrolPrice', 'dieselPrice', 'lpgPrice', 'homePrice', 'publicPrice', 'workPrice', 'fastPrice', 'homeShare', 'workShare', 'fastShare', 'chargingLoss'], '<p id="public-share" class="small"></p><p>Lege prijsvelden en leeg laadverlies gebruiken de waarden per scenario. Vul bij laden op het werk een tarief in zodra je dit weet. € 0 betekent gratis. Een zelf ingevulde waarde geldt voor elk scenario.</p>') +
    block('Financiering', ['apr', 'loanMonths', 'loanFee', 'monthlyFee'], `<p>Lege rente gebruikt de dataset per scenario. In het ${scenarios[scenario].toLowerCase()} scenario is dat ${number(active.apr)}% per jaar.</p>`) +
    `<fieldset class="settings-block"><legend>Belasting en verzekering</legend><div class="fields dialog-grid"><label>Provincie<select name="province"><option value="">Geen provincie gekozen</option>${provinces.map(province => `<option ${province === values.province ? 'selected' : ''}>${province}</option>`).join('')}</select></label>${control('taxOverride', values)}${control('insuranceOverride', values)}</div><p>${escape(dataset.taxNote ?? 'We gebruiken de belastingbedragen uit de dataset waar beschikbaar.')} In de berekening houden we de ingevoerde MRB constant.</p><p>${escape(providerNotes)}</p></fieldset>`
  showPublicShare()
}

function showPublicShare() {
  const form = $('#settings-form')
  const share = ['homeShare', 'workShare', 'fastShare'].reduce((sum, key) => sum + (formNumber(form, key) ?? 0), 0)
  form.elements.fastShare.setCustomValidity(share > 100.000001 ? 'Thuis, werk en snelladen mogen samen maximaal 100% zijn.' : '')
  $('#public-share').textContent = share > 100.000001 ? 'Verlaag het aandeel thuis, werk of snelladen.' : `Aandeel publiek laden (AC) ${number(Math.max(0, 100 - share))}%.`
}

function readSettings(form, base = settings) {
  const next = { ...base }
  for (const key of Object.keys(settingsFields)) {
    if (form.elements.namedItem(key)) next[key] = formNumber(form, key)
  }
  if (form.elements.province) next.province = form.elements.province.value
  return normalizeSettings(next, defaultSettings(dataset))
}

function filterValues() {
  const form = $('#filter-form')
  const { query, condition, fuel } = form.elements
  const tow = $('#towing-form').elements
  return { query: query.value.trim().toLocaleLowerCase('nl'), condition: condition.value, fuel: fuel.value,
    ...Object.fromEntries(searchKeys.map(key => [key, formNumber(form, key)])),
    onlyAffordable: form.elements.onlyAffordable.checked, brakeType: tow.brakeType.value,
    onlyTow: tow.onlyTow.checked, minTow: numberFrom(tow.minTow) ?? 0, includeUnknown: tow.includeUnknown.checked,
  }
}

function adjustment(id, scenarioKey) { return adjustments.get(id)?.[scenarioKey] }

function rowFor(car, scenarioKey, minimum, brakeType, active = activeSettings(settings, dataset, scenarioKey), withCeiling = true) {
  const tow = { ...towing(car, minimum, brakeType), minimum }
  const override = adjustment(car.id, scenarioKey)
  return { car, scenario: scenarioKey, settings: active, cost: calculateCost(car, scenarioKey, active, override), ceiling: withCeiling ? maximumAskingPrice(car, scenarioKey, active, override) : null, tow,
    actual: car.history ? historyCosts(car.history) : null }
}

function inventoryCars() {
  const own = resolveOwnFocus(history, cars)
  return [...(own ? [...cars.filter(car => car.id !== own.id), own] : cars), ...offerCars, ...databaseInventory]
}

function syncComparison() {
  const ids = new Set(inventoryCars().map(car => car.id))
  for (const id of selected) if (!ids.has(id) && !(databaseError && databaseId(id))) selected.delete(id)
  saveComparison()
}

function render() {
  dismissPhotoTooltip()
  const focused = document.activeElement?.dataset
  const filter = filterValues()
  $('#rdw-model-search').href = 'rdw-modellen.html' + (filter.query ? '?' + new URLSearchParams({ q: filter.query }) : '')
  $('#include-unknown').hidden = !filter.onlyTow
  const sort = $('#sort').value
  const inventory = inventoryCars()
  const reference = inventory.find(car => car.id === ownFocusId && car.kind === 'owned')
  const aanbod = $('#aanbod-filter').value
  const candidates = inventory.filter(car => car !== reference &&
    (aanbod === 'alles' || (aanbod === 'advertenties') === (car.kind === 'listing')))
  const baseline = reference && rowFor(reference, scenario, filter.minTow, filter.brakeType)
  const active = activeSettings(settings, dataset, scenario)
  let inView = candidates.map(car => rowFor(car, scenario, filter.minTow, filter.brakeType, active, false))
    .filter(row => matches(row, filter, settings) && (!$('#complete-cost').checked || row.cost.monthly != null))
  for (const row of inView) {
    row.focusDifference = baseline?.cost.monthly != null && row.cost.monthly != null ? row.cost.monthly - baseline.cost.monthly : null
  }
  $('#reference-cost').hidden = !baseline
  if (baseline) $('#reference-cost').innerHTML = `Historische referentie: <a href="${escape(vehicleLink(reference.id, scenario))}">mijn Ford Focus</a> · ${money(baseline.cost.monthly)} per maand bij dezelfde gebruiksduur en afstand. Inclusief geraamde posten. <button class="text-button" type="button" data-action="select" data-id="${ownFocusId}" aria-pressed="${selected.has(ownFocusId)}">${selected.has(ownFocusId) ? 'Verwijder Focus uit vergelijking' : 'Vergelijk met de Focus'}</button>`
  inView.sort((a, b) => {
    const difference = sort === 'name' ? 0 : (a[sort] ?? a.cost[sort] ?? (sort === 'mileage' ? a.car.mileageKm : null) ?? Infinity) - (b[sort] ?? b.cost[sort] ?? (sort === 'mileage' ? b.car.mileageKm : null) ?? Infinity)
    const runningDifference = sort === 'monthly' && a.cost.monthly == null && b.cost.monthly == null
      ? (a.cost.running ?? Infinity) - (b.cost.running ?? Infinity) : 0
    return difference || runningDifference || name(a.car).localeCompare(name(b.car), 'nl') || (b.car.registrations ?? 0) - (a.car.registrations ?? 0)
  })
  if (!$('#all-motor-years').checked) {
    const seen = new Set()
    inView = inView.filter(({car}) => {
      if (!car.motorKey || car.kind === 'listing') return true
      if (seen.has(car.motorKey)) return false
      seen.add(car.motorKey)
      return true
    })
  }
  const benchmark = inView.reduce((best,row) => row.cost.monthly != null && !row.cost.trialPrice && (!best || row.cost.monthly < best.cost.monthly) ? row : best, null)
  const priced = inView.filter(row => row.cost.monthly != null).length
  $('#result-count').textContent = number(inView.length) + ' koopopties · ' + number(priced) + ' met berekende gebruikskosten'
  $('#database-coverage').textContent = databaseError ? 'De RDW-vergelijkingsdatabase kon niet worden geladen. De overige koopopties staan hieronder.'
    : $('#all-motor-years').checked ? 'Elk beschikbaar toelatingsjaar telt afzonderlijk mee.'
    : 'Per RDW-motor zie je het eerste passende jaar in jouw sortering. Zonder koopprijs kun je vergelijken op rijden en bezit of een eigen proefprijs invullen.'
  const pages = Math.ceil(inView.length / pageSize)
  page = Math.max(0, Math.min(page, pages - 1))
  const visible = inView.slice(page * pageSize, (page + 1) * pageSize)
  $('#cars').innerHTML = visible.length ? visible.map(row => {
    row.ceiling = maximumAskingPrice(row.car, scenario, active, adjustment(row.car.id, scenario))
    if (row.car.fromDatabase && row.cost.price == null && row.cost.running != null && benchmark) {
      const match = maximumAskingPrice(row.car, scenario, {...active, maxEconomicMonthly: Math.min(active.maxEconomicMonthly ?? Infinity, benchmark.cost.monthly)}, adjustment(row.car.id, scenario))
      if (match.status === 'limited') row.targetPrice = { amount: match.price, name: name(benchmark.car) }
    }
    row.showRunning = sort === 'running'
    return card(row, selected.has(row.car.id), dataset)
  }).join('') : '<p class="empty">Geen auto’s gevonden met deze filters of budgetgrenzen.</p>'
  $('#inventory-pages').hidden = pages <= 1
  $('#inventory-page').textContent = (page + 1) + ' / ' + pages
  $('#inventory-prev').disabled = page === 0
  $('#inventory-next').disabled = page + 1 >= pages
  const all = $('#all-scenarios').checked
  const byId = new Map(inventory.map(car => [car.id, car]))
  const selectedCars = [...selected].map(id => byId.get(id)).filter(Boolean)
  const selectedOwn = selectedCars.some(car => car.history)
  const groups = selectedCars.map(car => ({ rows: (all ? Object.keys(scenarios) : [scenario]).map(key => rowFor(car, key, filter.minTow, filter.brakeType)) }))
  const comparisonPanel = $('#comparison')
  const historyPanel = $('#werkelijke-autokosten')
  if (selectedOwn && comparisonPanel.previousElementSibling !== historyPanel) comparisonPanel.before(historyPanel)
  if (!selectedOwn && comparisonPanel.nextElementSibling !== historyPanel) comparisonPanel.after(historyPanel)
  const crossover = renderBreakEven(selectedCars, scenario, activeSettings(settings, dataset, scenario), selectedCars.map(car => adjustment(car.id, scenario)))
  comparisonPanel.innerHTML = comparison(groups, all) + crossover
  $('#history-comparison').innerHTML = compareHistory(history, groups)
  $('#nav-count').textContent = selected.size
  $('#open-budget').href = budgetLink(scenario)
  $('#bar-count').textContent = `${selected.size} ${selected.size === 1 ? 'auto' : 'auto’s'} geselecteerd`
  $('#compare-bar').hidden = !selected.size
  document.body.classList.toggle('has-selection', selected.size > 0)
  if (focused?.action && focused.id) {
    const button = [...document.querySelectorAll('[data-action]')].find(el => el.dataset.id === focused.id && el.dataset.action === focused.action)
    button?.focus({ preventScroll: true })
  }
}

const setTowingControls = mountTowingControls($('#knaus-controls'))

function renderTowing(preferences = readStorage(keys.towing)) {
  const fields = $('#towing-form').elements
  const minimum = Number.isInteger(preferences?.minTow) && preferences.minTow >= 0 && preferences.minTow <= 100000 ? preferences.minTow : dataset.minTow
  setTowingControls(minimum, preferences?.brakeType)
  fields.onlyTow.checked = preferences?.onlyTow === true
  fields.includeUnknown.checked = preferences?.includeUnknown === true
}

function applyDataset(source, normalized) {
  raw = source
  dataset = normalized
  cars = resolveCars(dataset)
  offerCars = resolveOffers(offers, cars)
  try { history = loadHistory(readStorage(keys.history), cars) }
  catch { history = loadHistory(null, cars) }
  if (history.length) $('#history-status').textContent = 'De geregistreerde kosten zijn beschikbaar. Je kunt desgewenst een nieuwer kostenbestand importeren.'
  syncComparison()
  settings = normalizeSettings(settings ?? readStorage(keys.settings), defaultSettings(dataset))
  renderTowing()
  $('#dataset-banner').hidden = false
  const listings = cars.filter(car => car.kind === 'listing').length
  const update = dateState(dataset.checkedAt, dataset.staleAfterDays)
  $('#dataset-message').innerHTML = `<strong>${escape(dataset.name ?? 'Rekenvoorbeelden')}</strong> <span>·</span> ${listings ? `${listings} ${listings === 1 ? 'advertentie' : 'advertenties'}` : 'Rekenvoorbeelden · bekijk marktaanbod bij de autodetails'} <span>·</span> Peildatum ${shortDate(dataset.checkedAt)}${dataset.checkedAt && update ? ` (${update.toLowerCase()})` : ''}`
  renderQuick()
  render()
}

function refreshDataDialog() {
  $('#data-state').textContent = `${dataset.name ?? 'Actieve dataset'}. ${cars.length} auto’s · peildatum ${shortDate(dataset.checkedAt)}.`
  const preview = $('#import-preview')
  preview.hidden = !(pending || datasetStore?.current)
  const stored = datasetStore?.current ? `<p><button class="text-button" type="button" id="restore-data">${datasetStore.backup ? 'Vorige dataset terugzetten' : 'Meegeleverde dataset terugzetten'}</button> <small>De huidige dataset wordt de herstelkopie.</small></p>` : ''
  if (!pending) { preview.innerHTML = stored; return }
  const documents = source => new Map([...source.vehicle_examples, ...source.listings, ...(source.owned_vehicles ?? [])].map(entry => [entry.id, JSON.stringify(entry)]))
  const before = documents(raw)
  const after = documents(pending.raw)
  const added = [...after.keys()].filter(id => !before.has(id)).length
  const removed = [...before.keys()].filter(id => !after.has(id)).length
  const changed = [...after].filter(([id, value]) => before.has(id) && before.get(id) !== value).length
  preview.innerHTML = `<h3>Importvoorbeeld</h3><p><strong>${escape(pending.dataset.name ?? pending.name)}</strong> · ${after.size} auto’s · peildatum ${shortDate(pending.dataset.checkedAt)}.</p>
    <p>${added} toegevoegd · ${changed} gewijzigd · ${removed} verwijderd. De import vervangt ook de standaardaannames uit het bestand. Er wordt eerst een herstelkopie bijgehouden. Algemene instellingen en auto-aannames blijven gekoppeld aan deze browser en dezelfde ID’s.</p>
    <div class="dialog-actions"><button class="button outline" id="cancel-import" type="button">Annuleren</button><button class="button accent" id="confirm-import" type="button">Dataset vervangen</button></div>${stored}`
}

function showImportStatus(message, invalid = false) {
  const status = $('#import-status')
  status.textContent = message
  status.classList.toggle('invalid', invalid)
  status.hidden = !message
}

function replaceDataset(next, normalized) {
  const store = { current: next, backup: raw }
  if (!writeStorage(keys.dataset, store)) {
    showImportStatus('De huidige dataset kon niet als herstelkopie worden opgeslagen. Er is niets vervangen.', true)
    return
  }
  datasetStore = store
  pending = null
  applyDataset(next, normalized)
  $('#import-file').value = ''
  showImportStatus('Dataset actief. De vorige versie staat als herstelkopie in deze browser.')
  refreshDataDialog()
}

function exportData() {
  const file = new Blob([`${JSON.stringify(raw, null, 2)}\n`], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = 'autovergelijker_nederland.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function previewImport() {
  const file = $('#import-file').files[0]
  pending = null
  if (!file) { refreshDataDialog(); return }
  try {
    if (file.size > 2000000) throw new Error('Gebruik een JSON-bestand van maximaal 2 MB.')
    const input = updateOwnedVehicles(JSON.parse((await file.text()).replace(/^\uFEFF/, '')), bundled)
    if ($('#import-file').files[0] !== file) return
    const result = readDataset(input)
    if (result.errors.length) {
      showImportStatus(result.errors.slice(0, 10).join('\n') + (result.errors.length > 10 ? `\nNog ${result.errors.length - 10} fouten.` : ''), true)
    } else {
      pending = { raw: input, dataset: result.dataset, name: file.name }
      showImportStatus('Bestand gevalideerd. Bekijk de wijzigingen voordat je de dataset vervangt.')
    }
  } catch (error) {
    if ($('#import-file').files[0] !== file) return
    showImportStatus(error instanceof SyntaxError ? `Ongeldige JSON. ${error.message}` : error.message, true)
  }
  refreshDataDialog()
}

function bind() {
  for (const [id, delta] of [['inventory-prev', -1], ['inventory-next', 1]]) {
    $('#' + id).addEventListener('click', () => { page += delta; render(); $('#result-count').scrollIntoView() })
  }
  document.addEventListener('input', () => { page = 0 }, true)
  document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon) })
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()))
  $('#quick-settings').addEventListener('submit', event => event.preventDefault())
  $('#quick-settings').addEventListener('input', event => {
    if (!event.currentTarget.checkValidity()) return
    settings = readSettings(event.currentTarget)
    writeStorage(keys.settings, settings)
    render()
  })
  $('#open-settings').addEventListener('click', () => {
    delete $('#settings-form').dataset.reset
    renderSettings(settings)
    $('#settings-dialog').showModal()
  })
  $('#settings-form').addEventListener('input', showPublicShare)
  $('#reset-settings').addEventListener('click', () => {
    renderSettings(defaultSettings(dataset))
    $('#settings-form').dataset.reset = 'true'
    $('#settings-form').elements.annualKm.focus()
  })
  $('#settings-form').addEventListener('submit', event => {
    event.preventDefault()
    settings = readSettings(event.currentTarget)
    const saved = writeStorage(keys.settings, settings)
    if (event.currentTarget.dataset.reset === 'true') {
      renderTowing(null)
      writeStorage(keys.towing, null)
    }
    renderQuick()
    render()
    $('#settings-dialog').close()
    if (saved) toast('Instellingen opgeslagen in deze browser.')
  })
  if (new URLSearchParams(location.search).get('aanbod') === 'advertenties') $('#aanbod-filter').value = 'advertenties'
  $('#filter-form').addEventListener('submit', event => event.preventDefault())
  $('#filter-form').addEventListener('input', render)
  $('#towing-form').addEventListener('submit', event => event.preventDefault())
  $('#towing-form').addEventListener('input', event => {
    if (!event.currentTarget.checkValidity()) return
    const { minTow, onlyTow, includeUnknown, brakeType } = filterValues()
    writeStorage(keys.towing, { minTow, onlyTow, includeUnknown, brakeType })
    render()
  })
  $('#sort').addEventListener('input', render)
  $('#all-scenarios').addEventListener('input', () => { saveComparison(); render() })
  $('#scenario-form').addEventListener('input', event => { scenario = event.target.value; saveComparison(); render() })
  $('#toggle-filters').addEventListener('click', event => {
    const panel = $('#more-filters')
    panel.hidden = !panel.hidden
    event.currentTarget.setAttribute('aria-expanded', String(!panel.hidden))
  })
  $('#clear-filters').addEventListener('click', () => { $('#filter-form').reset(); render() })
  $('#clear-selection').addEventListener('click', () => { selected.clear(); saveComparison(); render(); $('#overzicht h2').setAttribute('tabindex', '-1'); $('#overzicht h2').focus() })
  $('#overzicht').addEventListener('click', event => {
    const button = event.target.closest('[data-action="select"]')
    if (!button) return
    const { id } = button.dataset
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
    saveComparison()
    render()
  })
  window.addEventListener('pageshow', event => {
    if (!event.persisted || !dataset) return
    adjustments = loadAdjustments(readStorage)
    settings = normalizeSettings(readStorage(keys.settings), defaultSettings(dataset))
    renderQuick()
    renderTowing()
    render()
  })
  const openData = () => {
    if (!dataset) return
    refreshDataDialog()
    $('#data-dialog').showModal()
  }
  $('#open-data').addEventListener('click', openData)
  $('#banner-data').addEventListener('click', openData)
  $('#export-data').addEventListener('click', exportData)
  $('#history-file').addEventListener('change', async event => {
    const input = event.currentTarget
    const file = input.files[0]
    if (!file) return
    input.disabled = true
    try {
      const source = JSON.parse(await file.text())
      const nextHistory = loadHistory(source, cars)
      if (!writeStorage(keys.history, source)) throw new Error('De kosten konden niet worden opgeslagen.')
      history = nextHistory
      $('#history-status').textContent = 'Kostengeschiedenis opgeslagen in deze browser.'
      if (dataset) {
        syncComparison()
        render()
      }
    } catch (error) {
      $('#history-status').textContent = `Import mislukt. ${error.message}`
    } finally {
      input.value = ''
      input.disabled = false
    }
  })
  $('#import-file').addEventListener('change', previewImport)
  $('#import-preview').addEventListener('click', event => {
    if (event.target.id === 'confirm-import' && pending) replaceDataset(pending.raw, pending.dataset)
    if (event.target.id === 'restore-data') {
      const source = updateOwnedVehicles(datasetStore?.backup ?? bundled, bundled)
      const result = readDataset(source)
      if (result.errors.length) showImportStatus('De herstelkopie kon niet worden gevalideerd.', true)
      else replaceDataset(source, result.dataset)
    }
    if (event.target.id === 'cancel-import') {
      $('#import-file').value = ''
      pending = null
      showImportStatus('Import geannuleerd.')
      refreshDataDialog()
      $('#import-file').focus()
    }
  })
  $('#method-link').addEventListener('click', () => { $('#rekenmethode').open = true })
}

bind()
restoreComparison()
try {
  const [saved, feed, db] = await Promise.all([loadDataset(readStorage), loadOffers(), databaseCars().catch(() => { databaseError = true; return [] })])
  databaseInventory = db
  offers = feed
  bundled = saved.bundled
  datasetStore = saved.datasetStore
  if (saved.invalidStored) toast('De lokaal opgeslagen dataset is ongeldig. De meegeleverde dataset is geladen.')
  adjustments = loadAdjustments(readStorage)
  const url = new URL(location.href)
  const requested = url.searchParams.get('vergelijk')
  if (requested) {
    selected.add(requested)
    url.searchParams.delete('vergelijk')
    window.history.replaceState(null, '', url.href)
  }
  applyDataset(saved.source, saved.dataset)
  $('#data-dialog .data-actions').insertAdjacentHTML('beforeend', '<details id="dataset-sources"><summary>Algemene bronnen en aannames</summary><div id="dataset-source-content"></div></details>')
  $('#dataset-sources').addEventListener('toggle', () => {
    $('#dataset-source-content').innerHTML = `<p>${escape(dataset.quality?.price_note)}</p>${(dataset.assumptions ?? []).map(item => `<p>${escape(item)}</p>`).join('')}${sourcesList(dataset.sources, dataset)}`
  })
  $('#startup').hidden = true
  $('#ready').hidden = false
} catch (error) {
  $('#startup').textContent = `De applicatie kon de dataset niet laden. ${error.message}`
  $('#startup').classList.add('invalid')
  $('#open-data').disabled = true
}

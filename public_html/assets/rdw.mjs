import { activeSettings, calculateCost, defaultSettings, fuels, maximumAskingPrice, normalizeSettings, settingsFields } from './core.mjs'
import { readDataset } from './dataset.mjs'
import { rdwPowertrain, rdwTrim, rdwConsumption, addRdwEntry } from './rdw-entry.mjs'
import { groupRdwCars, profileForGroup, rdwBody, rdwModelName, rdwValueRanges } from './rdw-groups.mjs'
import { motorKey, motorLabel } from './rdw-motor.mjs'
import { searchLinks } from './market.mjs'
import { keys, loadDataset } from './saved-data.mjs'
import { escape, money, number, rdwPhoto, shortDate, vehicleLink } from './view.mjs'

const $ = selector => document.querySelector(selector)
const filters = $('#rdw-filters')
const { make, year, model, body } = filters.elements
const budgetForm = $('#rdw-budget-form')
const budgetFields = ['annualKm', 'years', 'downPayment', 'maxBorrow', 'maxPurchase', 'maxEconomicMonthly', 'maxMonthly',
  'apr', 'loanMonths', 'petrolPrice', 'dieselPrice', 'lpgPrice', 'homePrice', 'publicPrice', 'workPrice', 'fastPrice']
let dataset
let settings
let minimum
let brakeType
const results = $('#rdw-results')
const status = $('#rdw-results-status')
const dialog = $('#rdw-add-dialog')
const addForm = $('#rdw-add-form')
const addStatus = $('#rdw-add-status')
const pageSize = 24
let manifest
let cars = []
let displayed = []
let visible = []
let matchedCount = 0
let currentPage = 0
let selected
let chosenMotor
let request

async function load(path, options) {
  const response = await fetch('data/rdw/' + path, options)
  if (!response.ok) throw new Error(`RDW-bestand niet beschikbaar (HTTP ${response.status}).`)
  return response.json()
}

function updateYears() {
  const previous = year.value
  const years = Object.keys(manifest.makes[make.value] ?? {}).reverse()
  year.replaceChildren(...years.map(value => new Option(value, value)))
  if (years.includes(previous)) year.value = previous
  year.disabled = !years.length
}

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}

function renderBudgetSettings() {
  $('#rdw-budget-fields').innerHTML = budgetFields.map(key => {
    const [label, unit, fallback, min, max, step] = settingsFields[key]
    return `<label>${label}<span class="unit-input"><input name="${key}" type="number" value="${settings[key] ?? ''}" min="${min}" max="${max}" step="${step}" ${fallback != null ? 'required' : ''}><span>${unit}</span></span></label>`
  }).join('')
}

function budgetFor(group, active, scenario, price) {
  if (!group.powertrain) return group
  const rdwProfile = profileForGroup(group, Number(year.value))
  const car = {
    kind: 'example', year: rdwProfile.year, condition: 'used', marketBody: group.body,
    model: { make: make.value, name: group.model, fuel: group.powertrain, rdwProfile },
  }
  return { ...group, rdwProfile, car, cost: calculateCost(car, scenario, active, { price }),
    limit: maximumAskingPrice(car, scenario, active) }
}

function formatTow(min, max) {
  if (min == null) return 'Onbekend'
  return `${number(min)}${min === max ? '' : '–' + number(max)} kg`
}

function formatConsumption(car) {
  const use = rdwConsumption(car)
  if (!use) return 'Onbekend'
  const unit = use.unit === 'L/100_km' ? 'l' : 'kWh'
  return `${number(use.value)} ${unit}/100 km <small>(${escape(use.label)})</small>`
}

function card(car, nested = false) {
  const fuel = rdwPowertrain(car)
  const trim = rdwTrim(car)
  const heading = nested ? 'h3' : 'h2'
  const modelName = rdwModelName(make.value, car.model)
  return `<article class="panel rdw-card">
    <${heading}>${escape(modelName)}</${heading}>
    ${nested ? '' : rdwPhoto(make.value,modelName,year.value,rdwBody(car))}
    <p class="small muted">${escape(engineLabel(car, fuel))}${trim ? ' · ' + escape(trim) : ''}</p>
    <dl>
      <div><dt>Catalogusprijs</dt><dd>${money(car.catalogue_price)}</dd></div>
      <div><dt>Testverbruik</dt><dd>${formatConsumption(car)}</dd></div>
      <div><dt>Geremd trekgewicht</dt><dd>${formatTow(car.braked, car.braked_max)}${car.braked_count == null ? '' : ` · ${number(car.braked_count)} van ${number(car.registrations)} bekend`}</dd></div>
      <div><dt>Registraties in deze groep</dt><dd>${number(car.registrations)}</dd></div>
    </dl>
    <details class="small"><summary>Meer technische gegevens</summary><dl>
      ${modelName !== car.model ? `<div><dt>RDW-handelsbenaming</dt><dd>${escape(car.model)}</dd></div>` : ''}
      <div><dt>Typegoedkeuring</dt><dd>${escape(car.approval || 'Onbekend')}</dd></div>
      <div><dt>Ongeremd trekgewicht</dt><dd>${formatTow(car.unbraked, car.unbraked_max)}${car.unbraked_count == null ? '' : ` · ${number(car.unbraked_count)} van ${number(car.registrations)} bekend`}</dd></div>
      <div><dt>Rijklaar gewicht (gem.)</dt><dd>${car.mass == null ? 'Onbekend' : number(car.mass) + ' kg'}</dd></div>
      <div><dt>Zitplaatsen (min.)</dt><dd>${number(car.seats)}</dd></div>
      <div><dt>Motorvermogen verbrandingsmotor</dt><dd>${car.combustion_kw == null ? 'Onbekend' : number(car.combustion_kw) + ' kW'}</dd></div>
      <div><dt>Motorvermogen elektrisch</dt><dd>${car.electric_kw == null ? 'Onbekend' : number(car.electric_kw) + ' kW'}</dd></div>
      <div><dt>Cilinderinhoud</dt><dd>${car.cc == null ? 'Onbekend' : number(car.cc) + ' cm³'}</dd></div>
      <div><dt>Registraties met catalogusprijs</dt><dd>${number(car.price_count)}</dd></div>
      ${car.petrol_older != null ? `<div><dt>Gecombineerd verbruik (ouder meetveld)</dt><dd>${number(car.petrol_older)} l/100 km</dd></div>` : ''}
      ${car.plugin_electric != null ? `<div><dt>Elektrisch verbruik (extern oplaadbaar, WLTP)</dt><dd>${number(car.plugin_electric)} kWh/100 km</dd></div>` : ''}
    </dl></details>
    ${fuel ? `<button class="button outline" type="button" data-car="${escape(car.id)}">Deze RDW-uitvoering toevoegen</button>` : '<p class="small muted">Voor deze aandrijving is geen kostenberekening beschikbaar.</p>'}
  </article>`
}

function engineLabel(car, fuel) {
  const powers = [
    car.combustion_kw != null ? number(car.combustion_kw) + ' kW' : null,
    car.electric_kw != null ? number(car.electric_kw) + ' kW elektrisch' : null,
  ].filter(Boolean)
  const displacement = car.cc > 0 ? (car.cc / 1000).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' l' : null
  return [fuels[fuel] ?? car.fuel ?? 'Aandrijving onbekend', displacement, ...powers].filter(Boolean).join(' · ')
}

function groupCard(group, index) {

  const { prices, consumption } = rdwValueRanges(group.cars)
  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)
  const price = prices.length ? (minPrice === maxPrice ? money(minPrice) : `${money(minPrice)}–${money(maxPrice)}`) : 'Onbekend'
  const uses = consumption.map(use => {
    const range = use.min === use.max ? number(use.min) : `${number(use.min)}–${number(use.max)}`
    return `${range} ${use.unit === 'L/100_km' ? 'l' : 'kWh'}/100 km <small>(${escape(use.label)})</small>`
  }).join('<br>')
  const low = group.cars.map(car => car.braked).filter(value => value != null)
  const high = group.cars.map(car => car.braked_max).filter(value => value != null)
  const priceLimit = group.limit?.status === 'limited' ? group.limit.price : null
  const limitLabel = { none: 'Geen ruimte', unknown: 'Onvoldoende gegevens', unlimited: 'Geen grens ingesteld' }
  const linkLabel = priceLimit == null ? '' : searchLinks(group.car, undefined, null, priceLimit).map(([label, url]) =>
    `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(label)}</a>`).join(' · ')
  return `<article class="panel rdw-card">
    <h2>${escape(group.model)}${group.body ? ' · ' + escape(group.body) : ''}</h2>
    ${rdwPhoto(make.value,rdwModelName(make.value,group.cars[0].model),year.value,group.body)}
    <p class="small muted">${escape(fuels[group.powertrain] ?? group.cars[0].fuel ?? 'Aandrijving onbekend')} · ${group.massBand == null ? 'Massaklasse onbekend' : number(group.massBand) + ' kg MRB-klasse'}</p>
    <dl>
      <div><dt>Maximale vraagprijs</dt><dd>${priceLimit == null ? (limitLabel[group.limit?.status] ?? 'Onbekend') : money(priceLimit)}</dd></div>
      <div><dt>Gemiddelde autokosten per maand</dt><dd>${money(group.cost?.monthly)}</dd></div>
      <div><dt>Meerjarentotaal bij rekenprijs</dt><dd>${money(group.cost?.total)}</dd></div>
      <div><dt>Brandstof of laden per maand</dt><dd>${money(group.cost?.energy)}</dd></div>
      <div><dt>Oorspronkelijke catalogusprijzen</dt><dd>${price}</dd></div>
      <div><dt>Testverbruik</dt><dd>${uses || 'Onbekend'}</dd></div>
      <div><dt>Geremd trekgewicht</dt><dd>${formatTow(low.length ? Math.min(...low) : null, high.length ? Math.max(...high) : null)}</dd></div>
      <div><dt>Bij benodigd trekgewicht</dt><dd>${escape(group.tow)}</dd></div>
      <div><dt>Registraties in deze groep</dt><dd>${number(group.registrations)}</dd></div>
    </dl>
    ${group.cost && (group.limit?.status === 'none' || (priceLimit != null && group.cost.price > priceLimit))
      ? '<p class="small muted">De gelijke rekenprijs ligt buiten je budget voor deze groep.</p>' : ''}
    ${linkLabel ? `<p class="small">Zoek binnen budget op ${linkLabel}</p>` : ''}
    ${group.powertrain ? `<button class="button outline" type="button" data-profile="${index}">Groepsbegroting toevoegen</button>` : ''}
    <details data-group="${index}"><summary>Bekijk RDW-uitvoeringen (${number(group.cars.length)})</summary><div class="rdw-variants"></div></details>
  </article>`
}

function render() {
  const pages = Math.ceil(displayed.length / pageSize)
  visible = displayed.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  results.innerHTML = visible.map(groupCard).join('')
  status.textContent = displayed.length
    ? `${number(displayed.length)} ${displayed.length === 1 ? 'groep' : 'groepen'} uit ${number(matchedCount)} ${matchedCount === 1 ? 'RDW-uitvoering' : 'RDW-uitvoeringen'} voor ${make.value}, ${year.value} · gesorteerd op autokosten bij ${money(Number(budgetForm.elements.referencePrice.value))}.`
    : 'Geen overeenkomende groepen. Controleer het jaar en de filters, ook het vereiste trekgewicht.'
  status.classList.remove('invalid')
  $('#rdw-pagination').hidden = pages <= 1
  $('#rdw-page-number').textContent = `${currentPage + 1} / ${pages}`
  $('#rdw-previous').disabled = currentPage === 0
  $('#rdw-next').disabled = currentPage + 1 >= pages
}

function filterCars() {
  const terms = model.value.trim().toLocaleUpperCase('nl').split(/\s+/).filter(Boolean)
  const matches = cars.filter(car => (!body.value || rdwBody(car) === body.value)
    && (!chosenMotor || (rdwModelName(make.value, car.model) === chosenMotor.model
      && JSON.stringify(motorKey(car)) === chosenMotor.key))
    && (chosenMotor || terms.every(term => car.searchText.includes(term))))
  matchedCount = matches.length
  const scenario = budgetForm.elements.scenario.value
  const active = activeSettings(settings, dataset, scenario)
  const price = Number.isFinite(budgetForm.elements.referencePrice.valueAsNumber) ? budgetForm.elements.referencePrice.valueAsNumber : 10000
  displayed = groupRdwCars(make.value, matches, minimum, brakeType)
    .filter(group => !filters.elements.onlyTow.checked || group.tow === 'Voldoet')
    .map(group => budgetFor(group, active, scenario, price))
    .sort((a, b) => (a.cost?.monthly ?? Infinity) - (b.cost?.monthly ?? Infinity))
  currentPage = 0
  render()
}

async function updateCars() {
  request?.abort()
  const controller = new AbortController()
  request = controller
  cars = []
  displayed = []
  results.replaceChildren()
  $('#rdw-pagination').hidden = true
  const files = manifest.makes[make.value]?.[year.value]?.[1]
  status.classList.remove('invalid')
  if (!files) {
    status.textContent = 'Kies een merk en jaar.'
    model.disabled = true
    return
  }
  status.textContent = 'Uitvoeringen laden…'
  model.disabled = true
  try {
    const blocks = await Promise.all(files.map(file => load('blocks/' + file, { signal: controller.signal })))
    if (request !== controller) return
    cars = blocks.flat().map(row => {
      const car = Object.fromEntries(manifest.columns.map((key, index) => [key, row[index]]))
      const engine = engineLabel(car, rdwPowertrain(car))
      car.searchText = [make.value, car.model, car.variant, car.version, car.approval, rdwBody(car), engine, engine.replaceAll(',', '.')].join(' ').toUpperCase()
      return car
    })
    const previousBody = body.value
    const bodyCars = chosenMotor ? cars.filter(car => rdwModelName(make.value, car.model) === chosenMotor.model
      && JSON.stringify(motorKey(car)) === chosenMotor.key) : cars
    const types = [...new Set(bodyCars.map(rdwBody))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'nl'))
    body.replaceChildren(new Option('Alle carrosserieën', ''), ...types.map(value => new Option(value, value)))
    if (types.includes(previousBody)) body.value = previousBody
    filterCars()
  } catch (error) {
    if (request !== controller) return
    status.textContent = `${error.message} Kies het merk of jaar opnieuw.`
    status.classList.add('invalid')
  } finally {
    if (request === controller) model.disabled = false
  }
}

function clearMotor() {
  chosenMotor = null
  $('#motor-selection').hidden = true
  const url = new URL(location.href)
  for (const key of ['merk', 'jaar', 'model', 'motor']) url.searchParams.delete(key)
  history.replaceState(null, '', url)
}

$('#clear-motor').addEventListener('click', () => { clearMotor(); updateCars() })
make.addEventListener('change', () => {
  if (chosenMotor) { clearMotor(); model.value = '' }
  updateYears()
  updateCars()
})
year.addEventListener('change', () => {
  if (chosenMotor) {
    const url = new URL(location.href)
    url.searchParams.set('jaar', year.value)
    history.replaceState(null, '', url)
  }
  updateCars()
})
body.addEventListener('change', filterCars)
filters.elements.onlyTow.addEventListener('change', filterCars)
budgetForm.addEventListener('submit', event => event.preventDefault())
budgetForm.addEventListener('input', () => {
  if (!budgetForm.checkValidity()) return
  const inputs = Object.fromEntries(budgetFields.map(key => [key, budgetForm.elements[key].value === '' ? null : budgetForm.elements[key].valueAsNumber]))
  settings = normalizeSettings({ ...settings, ...inputs }, defaultSettings(dataset))
  try { localStorage.setItem(keys.settings, JSON.stringify(settings)) } catch { /* Inputs stay active on this page. */ }
  if (cars.length) filterCars()
})
model.addEventListener('input', () => {
  if (chosenMotor) { clearMotor(); updateCars() }
  else if (cars.length) filterCars()
})
filters.addEventListener('submit', event => event.preventDefault())
$('#rdw-previous').addEventListener('click', () => { currentPage--; render() })
$('#rdw-next').addEventListener('click', () => { currentPage++; render() })
results.addEventListener('toggle', event => {
  const details = event.target
  if (!details.open || !Object.hasOwn(details.dataset, 'group')) return
  const list = details.querySelector('.rdw-variants')
  if (!list.hasChildNodes()) list.innerHTML = visible[Number(details.dataset.group)].cars.map(car => card(car, true)).join('')
}, true)
results.addEventListener('click', event => {
  const button = event.target.closest('button[data-car], button[data-profile]')
  if (!button) return
  const group = visible[Number(button.dataset.profile)]
  const common = key => group.cars.every(item => item[key] === group.cars[0][key]) ? group.cars[0][key] : null
  const car = group ? {
    isGroup: true, cc: common('cc'), combustion_kw: common('combustion_kw'), electric_kw: common('electric_kw'),
    model: group.model, body: group.body, fuel: group.cars[0].fuel, plugin: group.powertrain === 'phev',
    variant: [group.body, group.massBand == null ? '' : group.massBand + ' kg MRB-klasse', (group.rdwProfile.liters ?? group.rdwProfile.kwh) == null ? '' : number(group.rdwProfile.liters ?? group.rdwProfile.kwh) + (group.rdwProfile.liters == null ? ' kWh' : ' l') + '/100 km RDW'].filter(Boolean).join(' · '),
    rdwProfile: group.rdwProfile,
    id: 'group-' + [make.value, year.value, group.key, ...(chosenMotor ? [chosenMotor.model, chosenMotor.key] : [])].map(encodeURIComponent).join('-'),
    unbraked: group.cars.every(item => item.unbraked != null && (item.unbraked_count == null || item.unbraked_count === item.registrations)) ? Math.min(...group.cars.map(item => item.unbraked)) : null,
    unbraked_max: group.cars.every(item => item.unbraked_max != null) ? Math.max(...group.cars.map(item => item.unbraked_max)) : null,
    braked: group.cars.every(item => item.braked != null && (item.braked_count == null || item.braked_count === item.registrations)) ? Math.min(...group.cars.map(item => item.braked)) : null,
    braked_max: group.cars.every(item => item.braked_max != null) ? Math.max(...group.cars.map(item => item.braked_max)) : null,
  } : cars.find(item => item.id === button.dataset.car)
  if (!car) return
  const selection = { ...car, model: rdwModelName(make.value, car.model) }
  if (!group) {
    const [single] = groupRdwCars(make.value, [car], minimum, brakeType)
    selection.rdwProfile = profileForGroup(single, Number(year.value))
  }
  selected = { make: make.value, year: Number(year.value), car: selection }
  addForm.reset()
  addStatus.hidden = true
  $('#rdw-add-name').textContent = `${make.value} ${car.model} · ${year.value}`
  dialog.showModal()
})

addForm.addEventListener('submit', async event => {
  event.preventDefault()
  const adding = selected
  const submit = event.submitter
  const price = addForm.elements.price.valueAsNumber
  submit.disabled = true
  try {
    const saved = await loadDataset(key => JSON.parse(localStorage.getItem(key)))
    if (saved.invalidStored) throw new Error('De opgeslagen dataset is ongeldig. Controleer die eerst in Dataset beheren.')
    const result = addRdwEntry(saved.source, adding.make, adding.year, { ...adding.car, commercialTrim: addForm.elements.trim.value.trim() }, manifest.date, Number.isNaN(price) ? null : price)
    if (result.source !== saved.source) {
      const { errors } = readDataset(result.source)
      if (errors.length) throw new Error(errors[0])
      localStorage.setItem(keys.dataset, JSON.stringify({ current: result.source, backup: saved.source }))
    }
    location.href = vehicleLink(result.id, budgetForm.elements.scenario.value)
  } catch (error) {
    addStatus.textContent = `Toevoegen is niet gelukt. ${error.message}`
    addStatus.hidden = false
  } finally {
    submit.disabled = false
  }
})

try {
  const [index, saved] = await Promise.all([load('index.json'), loadDataset(readStorage)])
  manifest = index
  dataset = saved.dataset
  settings = normalizeSettings(readStorage(keys.settings), defaultSettings(dataset))
  const towing = readStorage(keys.towing)
  minimum = towing?.minTow ?? dataset.minTow
  brakeType = ['braked', 'unbraked'].includes(towing?.brakeType) ? towing.brakeType : 'unknown'
  filters.elements.onlyTow.checked = towing?.onlyTow === true
  const label = brakeType === 'unknown' ? 'rem onbekend' : brakeType === 'braked' ? 'geremd' : 'ongeremd'
  $('#rdw-tow-label').textContent = `Alleen groepen die voldoen aan ${number(minimum)} kg (${label})`
  renderBudgetSettings()
  make.replaceChildren(new Option('Kies een merk', ''), ...Object.keys(manifest.makes)
    .sort((a, b) => a.localeCompare(b, 'nl')).map(value => new Option(value, value)))
  const params = new URLSearchParams(location.search)
  if (Object.hasOwn(manifest.makes, params.get('merk')) && params.has('motor')) {
    const key = JSON.parse(params.get('motor'))
    if (!Array.isArray(key) || key.length !== 5) throw new Error('Ongeldige motorselectie.')
    make.value = params.get('merk')
    updateYears()
    year.value = params.get('jaar')
    model.value = params.get('model') ?? ''
    chosenMotor = { model: model.value, key: JSON.stringify(key) }
    $('#chosen-motor').textContent = [make.value, model.value, motorLabel(key)].join(' · ')
    $('#rdw-back').href = 'rdw-modellen.html?' + new URLSearchParams({ q: make.value + ' ' + model.value })
    $('#motor-selection').hidden = false
    await updateCars()
  } else {
    updateYears()
    model.disabled = true
  }
  $('#rdw-source').textContent = `${number(manifest.variants)} uitvoeringsgroepen · ${manifest.firstYear}–${manifest.lastYear} · peildatum ${shortDate(manifest.date)}`
  $('#rdw-status').hidden = true
  $('#rdw-ready').hidden = false
} catch (error) {
  $('#rdw-status').textContent = error.message
  $('#rdw-status').classList.add('invalid')
}

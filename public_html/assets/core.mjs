import { rdwBudgetCosts, rdwTax } from './rdw-finance.mjs'

export const scenarios = { optimistic: 'Optimistisch', realistic: 'Realistisch', pessimistic: 'Pessimistisch' }
export const fuels = { petrol: 'Benzine', hybrid: 'Hybride', phev: 'Plug-inhybride', electric: 'Elektrisch', diesel: 'Diesel', lpg: 'LPG' }
export const provinces = ['Drenthe', 'Flevoland', 'Fryslân', 'Gelderland', 'Groningen', 'Limburg', 'Noord-Brabant', 'Noord-Holland', 'Overijssel', 'Utrecht', 'Zeeland', 'Zuid-Holland']

// Label, unit, default, minimum, maximum and input step. A null default is optional.
export const settingsFields = {
  annualKm: ['Jaarkilometrage', 'km / jaar', 25000, 0, 1000000, 1],
  years: ['Gebruiksperiode', 'jaar', 5, 1 / 12, 30, 'any'],
  downPayment: ['Maximale eigen inleg', '€', 15000, 0, 10000000, 1],
  rdwTrialPrice: ['Proefprijs voor RDW-profielen zonder vraagprijs', '€', null, 0, 10000000, 1],
  maxBorrow: ['Max. leenbedrag', '€', null, 0, 10000000, 1],
  maxPurchase: ['Max. totale aankoopkosten', '€', null, 0, 10000000, 1],
  maxEconomicMonthly: ['Max. gemiddelde autokosten per maand', '€', null, 0, 100000, 1],
  maxMonthly: ['Max. maanduitgaven', '€', null, 0, 100000, 1],
  petrolPrice: ['Benzineprijs', '€ / l', null, 0, 100, 'any'],
  dieselPrice: ['Dieselprijs', '€ / l', null, 0, 100, 'any'],
  lpgPrice: ['LPG-prijs', '€ / l', null, 0, 100, 'any'],
  homePrice: ['Stroom thuis', '€ / kWh', null, 0, 100, 'any'],
  publicPrice: ['Stroom publiek (AC)', '€ / kWh', null, 0, 100, 'any'],
  fastPrice: ['Snelladen (DC)', '€ / kWh', null, 0, 100, 'any'],
  workPrice: ['Stroom op werk', '€ / kWh', null, 0, 100, 'any'],
  workShare: ['Aandeel laden op werk', '%', 0, 0, 100, 'any'],
  homeShare: ['Aandeel thuisladen', '%', 0, 0, 100, 'any'],
  fastShare: ['Aandeel snelladen', '%', 0, 0, 100, 'any'],
  chargingLoss: ['Laadverlies', '%', null, 0, 99.9, 'any'],
  apr: ['Nominale rente per jaar', '%', null, 0, 100, 'any'],
  loanMonths: ['Looptijd lening', 'maanden', 60, 1, 600, 1],
  loanFee: ['Eenmalige afsluitkosten', '€', 0, 0, 100000, 'any'],
  monthlyFee: ['Maandelijkse leningkosten', '€', 0, 0, 100000, 'any'],
  taxOverride: ['Vaste MRB voor alle auto’s', '€ / maand', null, 0, 100000, 'any'],
  insuranceOverride: ['Vaste verzekeringspremie voor alle auto’s', '€ / maand', null, 0, 100000, 'any'],
}

const own = (object, key) => Object.hasOwn(object, key)
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isNumber = (value, min = 0, max = 1000000000) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const isText = value => typeof value === 'string' && value.trim().length > 0
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const isUrl = value => {
  if (typeof value !== 'string') return false
  try { return ['http:', 'https:'].includes(new URL(value).protocol) } catch { return false }
}

export const costFields = {
  price: ['Aanschafprijs', '€', 10000000],
  litersPer100Km: ['Brandstofverbruik', 'l / 100 km', 1000],
  startupPetrolPer100Km: ['Benzine naast LPG', 'l / 100 km', 1000],
  kwhPer100Km: ['Stroomverbruik van de auto', 'kWh / 100 km', 1000],
  maintenanceMonthly: ['Onderhoud en reparaties', '€ / maand', 100000],
  taxMonthly: ['Motorrijtuigenbelasting', '€ / maand', 100000],
  insuranceMonthly: ['Verzekering', '€ / maand', 100000],
  residualValue: ['Restwaarde voor jouw periode en afstand', '€', 10000000],
  residualPercent: ['Restwaarde', '%', 100],
  residualYears: ['Referentieperiode restwaarde', 'jaar', 30],
  residualAnnualKm: ['Referentiekilometrage restwaarde', 'km / jaar', 1000000],
  residualOdometer: ['Referentie-eindstand restwaarde', 'km', 1000000000],
}

export function validateDataset(dataset) {
  const errors = []
  const check = (condition, path, message) => { if (!condition) errors.push(`${path} ${message}`) }
  const optional = (value, test, path, message) => { if (value != null) check(test(value), path, message) }
  const fields = (object, tests, path) => {
    for (const [key, test, message] of tests) optional(object[key], test, `${path}.${key}`, message)
  }
  const sources = (value, path) => {
    if (value == null) return
    if (!Array.isArray(value)) { check(false, path, 'moet een lijst met bronnen zijn.'); return }
    value.forEach((source, i) => {
      const at = `${path}[${i}]`
      if (!isObject(source)) { check(false, at, 'moet een object zijn.'); return }
      check(isText(source.title), `${at}.title`, 'is verplicht.')
      fields(source, [['url', isUrl, 'moet een HTTP- of HTTPS-link zijn.'], ['checkedAt', isDate, 'moet een kalenderdatum (JJJJ-MM-DD) zijn.'], ['note', isText, 'moet tekst zijn.']], at)
    })
  }
  const spec = (value, path) => {
    if (value == null) return
    if (!isObject(value)) { check(false, path, 'moet een object zijn.'); return }
    fields(value, [
      ['brakedKg', x => Number.isInteger(x) && isNumber(x, 0, 100000), 'moet een geheel getal vanaf 0 zijn.'],
      ['unbrakedKg', x => Number.isInteger(x) && isNumber(x, 0, 100000), 'moet een geheel getal vanaf 0 zijn.'],
    ], path)
    optional(value.riskKm, x => isObject(x) && isNumber(x.from) && isNumber(x.to, x.from), `${path}.riskKm`, 'heeft een geldige bandbreedte (from en to in km) nodig.')
    optional(value.riskNote, isText, `${path}.riskNote`, 'moet tekst zijn.')
  }
  const costs = (value, path) => {
    if (value == null) return
    if (!isObject(value)) { check(false, path, 'moet een object met scenario’s zijn.'); return }
    for (const key of Object.keys(scenarios)) {
      const cost = value[key]
      if (cost == null) continue
      const at = `${path}.${key}`
      if (!isObject(cost)) { check(false, at, 'moet een object zijn.'); continue }
      for (const [field, [, , max]] of Object.entries(costFields)) {
        optional(cost[field], x => isNumber(x, field === 'residualYears' ? 1 / 12 : 0, max), `${at}.${field}`, 'heeft een getal binnen het toegestane bereik nodig.')
      }
      if (cost.taxByProvince != null) {
        check(isObject(cost.taxByProvince) && Object.values(cost.taxByProvince).every(x => isNumber(x, 0, 100000)), `${at}.taxByProvince`, 'moet een object met maandbedragen per provincie zijn.')
      }
    }
  }
  if (!isObject(dataset)) return ['Het JSON-bestand moet één datasetobject bevatten.']
  check(dataset.schemaVersion === 1, 'schemaVersion', 'moet 1 zijn. Deze versie van de app ondersteunt schema 1.')
  optional(dataset.name, isText, 'name', 'moet tekst zijn.')
  optional(dataset.checkedAt, isDate, 'checkedAt', 'moet een kalenderdatum (JJJJ-MM-DD) zijn.')
  optional(dataset.staleAfterDays, x => Number.isInteger(x) && isNumber(x, 1, 3650), 'staleAfterDays', 'moet tussen 1 en 3650 dagen liggen.')
  if (dataset.defaults != null) {
    check(isObject(dataset.defaults), 'defaults', 'moet een object zijn.')
    if (isObject(dataset.defaults)) {
      for (const [key, [, , , min, max, step]] of Object.entries(settingsFields)) {
        optional(dataset.defaults[key], x => isNumber(x, min, max) && (step !== 1 || Number.isInteger(x)), `defaults.${key}`, 'heeft een getal binnen het toegestane bereik nodig.')
      }
      optional(dataset.defaults.province, x => x === '' || provinces.includes(x), 'defaults.province', 'moet een Nederlandse provincie zijn.')
    }
  }
  sources(dataset.sources, 'sources')
  const modelIds = new Set()
  const carIds = new Set()
  const visit = (collection, ids, callback) => {
    if (!Array.isArray(dataset[collection])) { check(false, collection, 'moet een lijst zijn.'); return }
    dataset[collection].forEach((item, index) => {
      const path = `${collection}[${index}]`
      if (!isObject(item)) { check(false, path, 'moet een object zijn.'); return }
      check(isText(item.id) && !ids.has(item.id), `${path}.id`, 'moet een unieke, niet-lege tekst zijn.')
      ids.add(item.id)
      fields(item, [['checkedAt', isDate, 'moet een kalenderdatum (JJJJ-MM-DD) zijn.'], ['assumptions', x => Array.isArray(x) && x.every(isText), 'moet een lijst met teksten zijn.'], ['uncertainties', x => Array.isArray(x) && x.every(isText), 'moet een lijst met teksten zijn.']], path)
      sources(item.sources, `${path}.sources`)
      costs(item.scenarios, `${path}.scenarios`)
      callback(item, path)
    })
  }
  visit('models', modelIds, (model, path) => {
    check(isText(model.make), `${path}.make`, 'is verplicht.')
    check(isText(model.name), `${path}.name`, 'is verplicht.')
    check(typeof model.fuel === 'string' && own(fuels, model.fuel), `${path}.fuel`, 'moet petrol, hybrid, phev, electric, diesel of lpg zijn.')
    optional(model.trim, isText, `${path}.trim`, 'moet tekst zijn.')
    spec(model.specs, `${path}.specs`)
  })
  visit('cars', carIds, (car, path) => {
    check(isText(car.modelId) && modelIds.has(car.modelId), `${path}.modelId`, 'moet naar een bestaand model verwijzen.')
    check(['example', 'listing', 'owned'].includes(car.kind), `${path}.kind`, 'moet example, listing of owned zijn.')
    check(['new', 'used'].includes(car.condition), `${path}.condition`, 'moet new of used zijn.')
    fields(car, [
      ['price', x => isNumber(x, 0, 10000000), 'moet een geldig bedrag vanaf € 0 zijn.'],
      ['year', x => Number.isInteger(x) && isNumber(x, 1886, 2200), 'moet een geldig bouwjaar zijn.'],
      ['mileageKm', x => Number.isInteger(x) && isNumber(x), 'moet een gehele kilometerstand vanaf 0 zijn.'],
      ['odometerDate', isDate, 'moet een kalenderdatum (JJJJ-MM-DD) zijn.'],
      ['towbar', x => typeof x === 'boolean', 'moet true, false of null zijn.'],
      ['location', isText, 'moet tekst zijn.'],
      ['url', isUrl, 'moet een HTTP- of HTTPS-link zijn.'],
    ], path)
    if (car.kind === 'listing') check(isUrl(car.url), `${path}.url`, 'is verplicht bij een advertentie.')
    spec(car.verified, `${path}.verified`)
    if (car.purchaseCosts != null) {
      check(Array.isArray(car.purchaseCosts) && car.purchaseCosts.every(x => isObject(x) && isText(x.label) && isNumber(x.amount, 0, 10000000)), `${path}.purchaseCosts`, 'moet een lijst zijn met label en amount (bedrag vanaf € 0).')
    }
  })
  return errors
}

export function defaultSettings(dataset) {
  return normalizeSettings(dataset.defaults)
}

export function normalizeSettings(values, defaults = {}) {
  const result = {}
  for (const [key, [, , fallback, min, max, step]] of Object.entries(settingsFields)) {
    const value = values?.[key]
    const valid = isNumber(value, min, max) && (step !== 1 || Number.isInteger(value))
    result[key] = valid || (fallback === null && value === null) ? value : (defaults[key] ?? fallback)
  }
  result.province = provinces.includes(values?.province) || values?.province === '' ? values.province : (defaults.province ?? '')
  result.fastShare = Math.min(result.fastShare, 100 - result.homeShare)
  result.workShare = Math.min(result.workShare, 100 - result.homeShare - result.fastShare)
  return result
}

export function resolveCars(dataset) {
  const models = new Map(dataset.models.map(model => [model.id, model]))
  return dataset.cars.map(car => ({ ...car, model: models.get(car.modelId) }))
}

export function costInputs(car, scenario, override, settings) {
  const model = car.model.scenarios?.[scenario]
  const specific = car.scenarios?.[scenario]
  const profile = settings && car.model.rdwProfile ? rdwBudgetCosts(car.model.rdwProfile, scenario, settings) : undefined
  const input = { ...profile, ...model, ...specific, ...override }
  if (model?.taxByProvince || specific?.taxByProvince) input.taxByProvince = { ...model?.taxByProvince, ...specific?.taxByProvince }
  return input
}

export const scenarioSettings = {
  petrolPrice: 2, dieselPrice: 1.8, lpgPrice: null, homePrice: 0.3, publicPrice: 0.55, fastPrice: 0.7, chargingLoss: 0, apr: 6.5,
}

export function activeSettings(settings, dataset, scenario) {
  const active = { ...settings, petrolPriceOverride: settings.petrolPrice, taxProvince: dataset.defaults?.province, taxYear: dataset.taxYear }
  for (const [field, fallback] of Object.entries(scenarioSettings)) {
    active[field] = settings[field] ?? (dataset.scenarioDefaults ? (dataset.scenarioDefaults[scenario]?.[field] ?? null) : fallback)
  }
  return active
}

// PV of the remaining annuity gives the balance at the comparison date.
export function calculateLoan(principal, annualRate, term, period, fee = 0) {
  if (principal === 0) return { payment: 0, totalRepaid: 0, interest: 0, paidInterest: 0, balance: 0, fee: 0, paidMonths: 0 }
  const paidMonths = Math.min(term, period)
  if (annualRate === 0) {
    const payment = principal / term
    return { payment, totalRepaid: principal, interest: 0, paidInterest: 0, balance: payment * (term - paidMonths), fee, paidMonths }
  }
  const monthlyRate = annualRate / 1200
  const factor = months => -Math.expm1(-months * Math.log1p(monthlyRate)) / monthlyRate
  const payment = principal / factor(term)
  const balance = payment * factor(term - paidMonths)
  const totalRepaid = payment * term
  return { payment, totalRepaid, interest: Math.max(0, totalRepaid - principal), paidInterest: Math.max(0, payment * paidMonths - (principal - balance)), balance, fee, paidMonths }
}

export function calculateCost(car, scenario, settings, override) {
  const input = costInputs(car, scenario, override, settings)
  const observed = car.observedCosts
  const asPurchased = car.comparisonBasis === 'as_purchased'
  const alreadyOwned = car.kind === 'owned' && !asPurchased
  const months = Math.max(1, Math.round(settings.years * 12))
  const years = months / 12
  const distance = settings.annualKm * years
  const extras = car.purchaseCosts?.reduce((total, cost) => total + cost.amount, 0) ?? 0
  const trialPrice = car.fromDatabase && car.kind === 'example' && override?.price == null && settings.rdwTrialPrice != null
  const price = override?.price ?? (trialPrice ? settings.rdwTrialPrice : null) ?? (car.kind === 'listing' ? car.price : (own(input, 'price') ? input.price : car.price)) ?? null
  const purchase = price == null ? null : price + extras
  const contribution = alreadyOwned ? 0 : purchase == null ? null : Math.min(purchase, settings.downPayment)
  const principal = alreadyOwned ? 0 : purchase == null ? null : purchase - contribution
  const loan = principal == null || (principal > 0 && settings.apr == null) ? null : calculateLoan(principal, settings.apr, settings.loanMonths, months, settings.loanFee)
  const monthlyFee = principal > 0 ? settings.monthlyFee : 0
  const initialCash = loan == null ? null : contribution + loan.fee
  const workShare = settings.workShare ?? 0
  const publicShare = 100 - settings.homeShare - settings.fastShare - workShare
  const usedRates = [[settings.homeShare, settings.homePrice], [workShare, settings.workPrice], [publicShare, settings.publicPrice], [settings.fastShare, settings.fastPrice]]
    .filter(([share]) => share > 0)
  const powerPrice = usedRates.some(([, rate]) => rate == null) ? null : usedRates.reduce((total, [share, rate]) => total + share * rate, 0) / 100
  const referenceFuelUse = car.scenarios?.[scenario]?.litersPer100Km
  const historicalFuelPrice = asPurchased && observed?.energyPerKm != null && referenceFuelUse > 0
    ? observed.energyPerKm * 100 / referenceFuelUse : null
  const isLpg = car.model.fuel === 'lpg'
  const fuelPrice = isLpg ? settings.lpgPrice : car.model.fuel === 'diesel' ? settings.dieselPrice
    : settings.petrolPriceOverride ?? historicalFuelPrice ?? settings.petrolPrice
  const startupPetrolUse = isLpg && own(input, 'startupPetrolPer100Km') ? input.startupPetrolPer100Km : 0
  const fuelUse = car.model.fuel === 'electric' ? 0 : input.litersPer100Km
  const powerUse = ['electric', 'phev'].includes(car.model.fuel) ? input.kwhPer100Km : 0
  const fuelCost = fuelUse === 0 ? 0 : fuelUse == null || fuelPrice == null ? null : fuelUse * fuelPrice
  const startupCost = startupPetrolUse === 0 ? 0
    : startupPetrolUse == null || settings.petrolPrice == null ? null : startupPetrolUse * settings.petrolPrice
  const powerCost = powerUse === 0 ? 0 : powerUse == null || powerPrice == null || settings.chargingLoss == null ? null : powerUse * powerPrice / (1 - settings.chargingLoss / 100)
  const measuredEnergy = !asPurchased && observed?.energyPerKm != null && override?.litersPer100Km == null
  const energy = measuredEnergy ? observed.energyPerKm * settings.annualKm / 12
    : settings.annualKm === 0 ? 0 : fuelCost == null || startupCost == null || powerCost == null ? null : (fuelCost + startupCost + powerCost) * settings.annualKm / 1200
  const referenceMaintenance = car.model.scenarios?.realistic?.maintenanceMonthly
  const maintenanceFactor = !asPurchased && referenceMaintenance > 0 && input.maintenanceMonthly != null ? input.maintenanceMonthly / referenceMaintenance : 1
  const maintenance = override?.maintenanceMonthly ?? (observed?.maintenanceMonthly != null ? observed.maintenanceMonthly * maintenanceFactor : input.maintenanceMonthly ?? null)
  const provincialTax = input.taxByProvince?.[settings.province]
  const tax = settings.taxOverride ?? override?.taxMonthly ?? observed?.taxMonthly ?? provincialTax ?? input.taxMonthly ?? null
  const taxBasis = settings.taxOverride != null || override?.taxMonthly != null ? 'Eigen bedrag' : observed?.taxMonthly != null ? 'Historische betalingen' : provincialTax != null ? settings.province : input.taxMonthly != null ? (car.model.rdwProfile ? rdwTax.province : settings.taxProvince || 'Algemene aanname') : 'Onbekend'
  const taxMismatch = tax != null && settings.taxOverride == null && override?.taxMonthly == null && observed?.taxMonthly == null && provincialTax == null && !car.model.rdwProfile && settings.taxProvince && settings.province !== settings.taxProvince
  const insurance = settings.insuranceOverride ?? override?.insuranceMonthly ?? observed?.insuranceMonthly ?? input.insuranceMonthly ?? null
  const monthlyItems = [energy, maintenance, tax, insurance]
  const running = monthlyItems.includes(null) ? null : monthlyItems.reduce((sum, item) => sum + item, 0)
  const residual = input.residualValue ?? (price != null && input.residualPercent != null ? price * input.residualPercent / 100 : null)
  const residualMismatch = residual != null && override?.residualValue == null && (
    (input.residualYears != null && Math.abs(input.residualYears * 12 - months) > 0.00001)
    || (input.residualAnnualKm != null && input.residualAnnualKm !== settings.annualKm)
    || (input.residualOdometer != null && input.residualOdometer !== (car.mileageKm == null ? null : car.mileageKm + distance))
  )
  const depreciation = purchase == null || residual == null ? null : purchase - residual
  const financeFees = loan == null ? null : loan.fee + monthlyFee * loan.paidMonths
  const total = depreciation == null || running == null || loan == null ? null : depreciation + running * months + loan.paidInterest + financeFees
  const overBorrow = principal != null && settings.maxBorrow != null && principal > settings.maxBorrow
  return { months, distance, price, trialPrice, extras, purchase, contribution, principal, loan, monthlyFee, financeFees, initialCash, energy, fuelUse, startupPetrolUse, powerUse, powerPrice, fuelPrice, measuredEnergy, maintenance, tax, taxBasis, taxMismatch, insurance, running, residual, residualMismatch, depreciation, total, overBorrow, alreadyOwned,
    monthly: total == null ? null : total / months,
    perKm: total == null || distance === 0 ? null : total / distance,
    cash: running == null || loan == null ? null : running + loan.payment + monthlyFee,
    saleNet: residual == null || loan == null ? null : residual - loan.balance,
  }
}

export function maximumAskingPrice(car, scenario, settings, override) {
  const { maxPurchase, maxBorrow, maxMonthly, maxEconomicMonthly } = settings
  if (car.kind === 'owned' || [maxPurchase, maxBorrow, maxMonthly, maxEconomicMonthly].every(value => value == null)) {
    return { status: 'unlimited' }
  }
  const calculate = price => calculateCost(car, scenario, settings, { ...override, price })
  const atZero = calculate(0)
  const affordable = cost =>
    (maxMonthly == null || (cost.cash != null && cost.cash <= maxMonthly + 1e-8)) &&
    (maxEconomicMonthly == null || (cost.monthly != null && cost.monthly <= maxEconomicMonthly + 1e-8))

  if ((maxMonthly != null && atZero.running == null) ||
      (maxEconomicMonthly != null && (atZero.running == null || atZero.residual == null))) return { status: 'unknown' }
  const upper = Math.floor(Math.min(maxPurchase ?? Infinity,
    maxBorrow == null ? Infinity : settings.downPayment + maxBorrow,
    costFields.price[2] + atZero.extras) - atZero.extras)
  if (upper < 0 || (atZero.cash != null && atZero.monthly != null && !affordable(atZero)) ||
      (maxMonthly != null && atZero.running > maxMonthly)) return { status: 'none' }
  if (maxMonthly == null && maxEconomicMonthly == null) return { status: 'limited', price: upper }

  const needsRate = settings.apr == null && upper + atZero.extras > settings.downPayment
  const cashOnly = Math.floor(settings.downPayment - atZero.extras)
  if (needsRate && cashOnly < 0) return { status: 'unknown' }
  if (!affordable(atZero)) return { status: 'none' }
  let low = 0
  let high = needsRate ? Math.min(cashOnly, upper) : upper
  if (affordable(calculate(high))) low = high
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (affordable(calculate(mid))) low = mid
    else high = mid - 1
  }
  if (needsRate && low === cashOnly) return { status: 'unknown' }
  if (low >= costFields.price[2] && maxPurchase == null && maxBorrow == null) return { status: 'unlimited' }
  return { status: 'limited', price: low }
}

export function calculateBudget(cost, settings) {
  const sum = amounts => amounts.some(amount => amount == null) ? null : amounts.reduce((total, amount) => total + amount, 0)
  const opening = {
    contribution: cost.contribution,
    loanFee: cost.principal == null ? null : cost.principal > 0 ? settings.loanFee : 0,
  }
  opening.net = sum(Object.values(opening))

  const years = []
  for (let start = 0; start < cost.months; start += 12) {
    const end = Math.min(start + 12, cost.months)
    const months = end - start
    const before = !cost.loan || start === 0 ? null : calculateLoan(cost.principal, settings.apr, settings.loanMonths, start)
    const after = cost.loan && calculateLoan(cost.principal, settings.apr, settings.loanMonths, end)
    const monthlyTotal = amount => amount == null ? null : amount * months
    const payments = Math.min(end, settings.loanMonths) - Math.min(start, settings.loanMonths)
    const entries = {
      energy: monthlyTotal(cost.energy), maintenance: monthlyTotal(cost.maintenance),
      tax: monthlyTotal(cost.tax), insurance: monthlyTotal(cost.insurance),
      principalPaid: after == null ? null : (before?.balance ?? cost.principal) - after.balance,
      interestPaid: after == null ? null : after.paidInterest - (before?.paidInterest ?? 0),
      monthlyFees: cost.principal == null ? null : cost.monthlyFee * payments,
    }
    years.push({ months, endBalance: after?.balance ?? null, ...entries, net: sum(Object.values(entries)) })
  }

  const closing = {
    debtSettlement: cost.loan?.balance ?? null,
    sale: cost.residual == null ? null : -cost.residual,
  }
  closing.net = sum(Object.values(closing))
  const columns = [opening, ...years, closing]
  const total = {}
  for (const column of columns) {
    for (const [key, amount] of Object.entries(column)) {
      if (key !== 'months' && key !== 'endBalance') total[key] = sum([Object.hasOwn(total, key) ? total[key] : 0, amount])
    }
  }
  return { opening, years, closing, total }
}

export function annualEconomicCosts(cost, budget) {
  let cumulative = 0
  return budget.years.map((year, index) => {
    const items = {
      energy: year.energy, maintenance: year.maintenance, tax: year.tax, insurance: year.insurance,
      depreciation: cost.depreciation == null ? null : cost.depreciation * year.months / cost.months,
      interestPaid: year.interestPaid, monthlyFees: year.monthlyFees, loanFee: index === 0 ? budget.opening.loanFee : 0,
    }
    const amounts = Object.values(items)
    const annual = amounts.some(amount => amount == null) ? null : amounts.reduce((sum, amount) => sum + amount, 0)
    cumulative = cumulative == null || annual == null ? null : cumulative + annual
    return { months: year.months, annual, cumulative, items }
  })
}

export function towing(car, minimum = 0, brakeType = 'braked') {
  const capacity = key => car.verified?.[key] ?? (car.kind === 'example' ? car.model.specs?.[key] : null) ?? null
  const braked = capacity('brakedKg')
  const unbraked = capacity('unbrakedKg')
  const assess = weight => weight == null ? 'unknown' : weight > 0 && weight >= minimum ? 'suitable' : 'unsuitable'
  const unknownBrake = brakeType === 'unknown'
  const field = brakeType === 'unbraked' ? 'unbrakedKg' : 'brakedKg'
  const weight = unknownBrake ? null : capacity(field)
  const rate = (key, weight) => {
    if (car.towCoverage && car.towCoverage[key] < car.towCoverage.total) return 'unknown'
    const range = car.towRanges?.[key]
    if (!range || range[0] == null || range[1] == null) return assess(weight)
    return assess(range[0]) === assess(range[1]) ? assess(range[0]) : 'unknown'
  }
  const b = rate('brakedKg', braked), u = rate('unbrakedKg', unbraked)
  const status = unknownBrake ? (b === u ? b : 'unknown') : field === 'brakedKg' ? b : u
  return { modelWeight: unknownBrake ? null : car.model.specs?.[field] ?? null, weight, braked, unbraked, brakeType, status }
}

export function riskRemaining(car, annualKm) {
  const risk = car.verified?.riskKm ?? car.model.specs?.riskKm
  if (!risk) return null
  const remaining = car.mileageKm == null ? null : [Math.max(0, risk.from - car.mileageKm), Math.max(0, risk.to - car.mileageKm)]
  return { ...risk, model: car.verified?.riskKm == null, past: car.mileageKm != null && car.mileageKm >= risk.to,
    remaining, years: remaining && annualKm > 0 ? remaining.map(x => x / annualKm) : null }
}

const vehicleSearch = new WeakMap()

export function searchText(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/,(?=\d)/g, '.').replace(/[-/]/g, ' ')
}

function vehicleMatches(car, query) {
  if (!query) return true
  if (!vehicleSearch.has(car)) vehicleSearch.set(car, searchText([car.model.make, car.model.name, car.model.trim, car.year, car.trim].filter(Boolean).join(' ')))
  return searchText(query).trim().split(/\s+/).every(word => vehicleSearch.get(car).includes(word))
}

export function matches(row, filter, settings) {
  const { car, cost, tow } = row
  const within = (value, max) => max == null || (value != null && value <= max)
  return vehicleMatches(car, filter.query)
    && (!filter.condition || filter.condition === car.condition)
    && (!filter.fuel || filter.fuel === car.model.fuel || (filter.fuel === 'hybrid' && car.model.fuel === 'phev'))
    && (filter.minPrice == null || (cost.price != null && cost.price >= filter.minPrice))
    && within(cost.price, filter.maxPrice) && within(car.mileageKm, filter.maxMileage) && within(cost.monthly, filter.maxMonthly)
    && (filter.onlyAffordable === false || (within(cost.purchase, settings.maxPurchase) && within(cost.cash, settings.maxMonthly)
      && within(cost.principal, settings.maxBorrow) && within(cost.monthly, settings.maxEconomicMonthly)))
    && (!filter.onlyTow || tow.status === 'suitable' || (tow.status === 'unknown' && Boolean(filter.includeUnknown)))
}

export function dateState(date, staleDays = 90, now = Date.now()) {
  if (!date) return 'Onbekend'
  const ageDays = (now - Date.parse(date)) / 86400000
  if (ageDays < -1) return 'Peildatum in de toekomst'
  return ageDays > staleDays ? 'Verouderd' : ''
}

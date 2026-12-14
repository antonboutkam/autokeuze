import { scenarios } from './core.mjs'
import { escape, exactMoney, km, name, number, shortDate, vehicleLink } from './view.mjs'

export const focusModelId = 'ford_focus_wagon_2010_18'
export const ownFocusId = 'eigen-focus-2010'

export function loadHistory(stored, cars) {
  const imported = stored ? readHistory(stored) : []
  const ids = new Set(imported.map(car => car.id))
  return [...cars.flatMap(car => car.history && !ids.has(car.history.id) ? [car.history] : []), ...imported]
}

const categories = {
  energy: 'Brandstof en laden',
  tax: 'Wegenbelasting',
  insurance: 'Verzekering',
  maintenance: 'Onderhoud, reparaties en banden',
  damage: 'Schade, na vergoedingen',
  parking: 'Parkeren en tol',
  roadside: 'Pechhulp',
  fines: 'Verkeersboetes',
  other: 'Overige autokosten',
}
const recurring = ['energy', 'tax', 'insurance', 'maintenance']
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const isAmount = value => value === null || (Number.isFinite(value) && Math.abs(value) <= 1e9)

export function readHistory(source) {
  if (source?.schemaVersion !== 1 || !Array.isArray(source.cars) || source.cars.length === 0) {
    throw new Error('Kies een Autokeuze-kostenbestand met minstens één auto.')
  }
  const ids = new Set()
  return source.cars.map((car, index) => {
    if (!car || typeof car.id !== 'string' || !car.id || ids.has(car.id)
      || typeof car.name !== 'string' || !car.name.trim()
      || !isDate(car.from) || !isDate(car.through) || car.from > car.through
      || (car.distanceKm != null && (!Number.isSafeInteger(car.distanceKm) || car.distanceKm <= 0))
      || !isAmount(car.purchase ?? null) || (car.purchase ?? 0) < 0
      || !isAmount(car.sale ?? null) || (car.sale ?? 0) < 0
      || !isRecord(car.costs) || !Object.keys(categories).every(key => isAmount(car.costs[key]))
      || (car.outsidePeriod != null && (!isRecord(car.outsidePeriod)
        || !Object.entries(car.outsidePeriod).every(([key, value]) => Object.hasOwn(categories, key) && isAmount(value))))
      || !Array.isArray(car.notes) || !car.notes.every(note => typeof note === 'string')) {
      throw new Error(`Auto ${index + 1} heeft ongeldige kosten, datums of kilometergegevens.`)
    }
    if (car.mileage != null && (!isDate(car.mileage.from) || !isDate(car.mileage.through)
      || car.mileage.from < car.from || car.mileage.through > car.through || car.mileage.from >= car.mileage.through
      || !Number.isSafeInteger(car.mileage.km) || car.mileage.km <= 0
      || !isAmount(car.mileage.energy) || !isAmount(car.mileage.running))) {
      throw new Error(`Auto ${index + 1} heeft ongeldige kosten voor de gemeten afstand.`)
    }
    if (car.vehicle != null && (!isRecord(car.vehicle)
      || !['odometerKm', 'brakedKg', 'unbrakedKg'].every(key => car.vehicle[key] == null
        || (Number.isSafeInteger(car.vehicle[key]) && car.vehicle[key] >= 0))
      || (car.vehicle.odometerDate != null && !isDate(car.vehicle.odometerDate)))) {
      throw new Error(`Auto ${index + 1} heeft ongeldige voertuiggegevens.`)
    }
    ids.add(car.id)
    return car
  })
}

export function resolveOwnFocus(records, models) {
  const history = records.find(car => car.id === 'focus-2010')
  const registered = models.find(car => car.id === ownFocusId && car.kind === 'owned')
  if (registered) return withObservedCosts(registered, history ?? registered.history)
  if (!history) return null
  const model = models.find(car => car.id === focusModelId)?.model
    ?? { make: 'Ford', name: 'Focus Wagon', trim: '1.8 Limited 92 kW handgeschakeld', fuel: 'petrol' }
  const vehicle = history.vehicle
  return withObservedCosts({ id: ownFocusId, modelId: focusModelId, kind: 'owned', model, year: 2010, condition: 'used',
    mileageKm: vehicle?.odometerKm, odometerDate: vehicle?.odometerDate, checkedAt: history.through,
    verified: { brakedKg: vehicle?.brakedKg, unbrakedKg: vehicle?.unbrakedKg } }, history)
}

export function withObservedCosts(car, history) {
  if (!history) return car
  const cost = historyCosts(history)
  return { ...car, history, observedCosts: {
    energyPerKm: cost.energyPerKm, maintenanceMonthly: cost.maintenance, insuranceMonthly: cost.insurance, taxMonthly: cost.tax,
  } }
}

export function historyCosts(car) {
  const months = ((Date.parse(car.through) - Date.parse(car.from)) / 86400000 + 1) / (365.2425 / 12)
  const byCategory = Object.fromEntries(Object.keys(categories).map(key => [key, car.costs[key] == null ? null : (car.costs[key] - (car.outsidePeriod?.[key] ?? 0)) / months]))
  const known = Object.keys(categories).map(key => car.costs[key]).filter(value => value != null)
  const spending = known.length ? known.reduce((sum, value) => sum + value, 0) : null
  const running = recurring.every(key => byCategory[key] != null) ? recurring.reduce((sum, key) => sum + byCategory[key], 0) : null
  const runningBeforeTax = [byCategory.energy, byCategory.insurance, byCategory.maintenance]
  const useBeforeTax = runningBeforeTax.every(value => value != null) ? runningBeforeTax.reduce((sum, value) => sum + value, 0) : null
  const distance = car.mileage?.km ?? car.distanceKm
  const energyForDistance = car.mileage ? car.mileage.energy : car.costs.energy
  const useForDistance = car.mileage ? car.mileage.running : running == null ? null : running * months
  const monthly = known.length ? Object.values(byCategory).reduce((sum, value) => sum + (value ?? 0), 0) : null
  return { ...byCategory, spending, running, monthly, price: car.purchase ?? null, purchase: car.purchase ?? null,
    useBeforeTax,
    energyPerKm: energyForDistance == null || !distance ? null : energyForDistance / distance,
    runningPerKm: useForDistance == null || !distance ? null : useForDistance / distance }
}

export function compareHistory(cars, groups, { detail = false } = {}) {
  if (!cars.length) return ''
  const past = cars.map(historyCosts)
  const candidates = groups.flatMap(group => group.rows)
  const row = (label, actual, forecast, formatter = exactMoney) => `<tr><th scope="row">${label}</th>${past.map((cost, index) => `<td>${formatter(actual(cost, cars[index]))}</td>`).join('')}${candidates.map(entry => `<td>${forecast ? formatter(forecast(entry)) : '—'}</td>`).join('')}</tr>`
  const text = value => value
  return `<p>Historische maandbedragen gebruiken de betalingen binnen de getoonde periode. De ramingen gebruiken de ingestelde kilometers en het gekozen scenario.</p>
    ${candidates.length || detail ? '' : '<p>Kies bij een model <strong>Vergelijk</strong> om de raming ernaast te zetten.</p>'}
    <div class="table-scroll" tabindex="0" role="region" aria-label="Werkelijke autokosten en ramingen"><table>
      <thead><tr><th scope="col">Kostenpost</th>${cars.map(car => `<th scope="col">${!detail && car.id === 'focus-2010' ? `<a href="${vehicleLink(ownFocusId)}">${escape(car.name)}</a>` : escape(car.name)}<br><small>Historisch</small></th>`).join('')}${candidates.map(entry => `<th scope="col">${escape(name(entry.car))}<br><small>Raming · ${scenarios[entry.scenario]}</small></th>`).join('')}</tr></thead>
      <tbody>
      ${row('Periode', (_, car) => `${shortDate(car.from)} t/m ${shortDate(car.through)}`, entry => `${number(entry.cost.months)} maanden`, text)}
      ${row('Afstand voor kilometerkosten', (_, car) => car.mileage ? `${km(car.mileage.km)}<br><small>${shortDate(car.mileage.from)} t/m ${shortDate(car.mileage.through)}</small>` : km(car.distanceKm), entry => km(entry.cost.distance), text)}
      ${Object.entries(categories).map(([key, label]) => row(`${label} per maand`, cost => cost[key], recurring.includes(key) ? entry => entry.cost[key] : null)).join('')}
      ${row('Brandstof, onderhoud en verzekering per maand', cost => cost.useBeforeTax, ({ cost }) => [cost.energy, cost.insurance, cost.maintenance].every(value => value != null) ? cost.energy + cost.insurance + cost.maintenance : null)}
      ${row('Gebruik per maand (eerste vier posten)', cost => cost.running, entry => entry.cost.running)}
      ${row('Brandstof en laden per km', cost => cost.energyPerKm, entry => entry.cost.energy == null || !entry.cost.distance ? null : entry.cost.energy * entry.cost.months / entry.cost.distance)}
      ${row('Gebruik per km (eerste vier posten)', cost => cost.runningPerKm, entry => entry.cost.running == null || !entry.cost.distance ? null : entry.cost.running * entry.cost.months / entry.cost.distance)}
      ${row('Totaal gevonden gebruiksuitgaven, incl. latere betalingen', cost => cost.spending)}
      ${row('Betaalde aanschaf of waarde bij aanvang van de raming', (_, car) => car.purchase, entry => entry.cost.price)}
      ${row('Verkoopopbrengst', (_, car) => car.sale)}
      </tbody>
    </table></div>
    ${cars.map(car => `<details class="history-notes"><summary>Bedragen per kostenpost en bronnen · ${escape(car.name)}</summary>
      <dl>${Object.entries(categories).map(([key, label]) => `<div><dt>${label}</dt><dd>${exactMoney(car.costs[key])}</dd></div>`).join('')}</dl>
      ${car.notes.length ? `<ul>${car.notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : ''}</details>`).join('')}`
}

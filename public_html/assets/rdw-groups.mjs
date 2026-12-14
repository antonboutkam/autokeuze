import { rdwConsumption, rdwPowertrain } from './rdw-entry.mjs'
import { rdwMassBand } from './rdw-finance.mjs'

const bodies = { 'stationwagen': 'stationwagen', 'station wagon': 'stationwagen', 'combi': 'stationwagen', 'sedan': 'sedan', 'hatchback': 'hatchback', 'mpv': 'MPV', 'suv': 'SUV' }

export function rdwBody(car) {
  const body = car.body?.trim().toLowerCase()
  return bodies[body] ?? body ?? ''
}

export function rdwModelName(make, model) {
  const name = model.trim().replace(/\s+/g, ' ')
  const prefix = make + ' '
  return name.startsWith(prefix) ? name.slice(prefix.length) : name
}

function towingClass(car, minimum, brakeType) {
  function rating(low, high, known) {
    if (known != null && known < car.registrations) return 'Onbekend'
    if (low == null || high == null) return 'Onbekend'
    if (low > 0 && low >= minimum) return 'Voldoet'
    return high === 0 || high < minimum ? 'Onder je grens' : 'Verschilt per uitvoering'
  }
  const braked = rating(car.braked, car.braked_max, car.braked_count)
  const unbraked = rating(car.unbraked, car.unbraked_max, car.unbraked_count)
  if (brakeType === 'unknown') return braked === unbraked ? braked : 'Onbekend'
  return brakeType === 'unbraked' ? unbraked : braked
}

function consumptionBand(use) {
  if (use == null) return null
  const step = use.unit === 'L/100_km' ? 1 : 3
  return Math.floor(use.value / step) * step
}

export function groupRdwCars(make, cars, minimum = 750, brakeType = 'braked') {
  const groups = new Map()
  for (const car of cars) {
    const registered = rdwModelName(make, car.model)
    const model = registered.replace(/\s+\d[.,]\d(?:\s|$).*$/, '')
      .replace(/^(ID\.[3-7]|MODEL [3SXY])\s+.*$/, '$1')
    const powertrain = rdwPowertrain(car)
    const body = rdwBody(car)
    const massBand = rdwMassBand(car.mass)
    const use = rdwConsumption(car)
    const tow = towingClass(car, minimum, brakeType)
    const key = JSON.stringify([model, body, powertrain ?? car.fuel, massBand, use?.label, consumptionBand(use), tow])
    if (!groups.has(key)) groups.set(key, { key, model, body, powertrain, massBand, tow, cars: [], registrations: 0 })
    const group = groups.get(key)
    group.cars.push(car)
    group.registrations += car.registrations
  }
  return [...groups.values()].sort((a, b) => a.model.localeCompare(b.model, 'nl') || b.registrations - a.registrations)
}

export function rdwValueRanges(cars) {
  const prices = cars.map(car => car.catalogue_price).filter(price => price != null)
  const consumption = new Map()
  for (const car of cars) {
    const use = rdwConsumption(car)
    if (!use) continue
    const info = consumption.get(use.label) ?? { ...use, min: use.value, max: use.value }
    info.min = Math.min(info.min, use.value)
    info.max = Math.max(info.max, use.value)
    consumption.set(use.label, info)
  }
  return { prices, consumption: [...consumption.values()] }
}

export function profileForGroup(group, year) {
  const [car] = group.cars
  const use = rdwValueRanges(group.cars).consumption[0]
  return {
    fuel: group.powertrain, year, massBand: group.massBand,
    liters: use?.unit === 'L/100_km' ? use.max : null,
    kwh: use?.unit === 'kWh/100_km_vehicle' ? use.max : group.powertrain === 'phev' && group.cars.every(item => item.plugin_electric != null)
      ? Math.max(...group.cars.map(item => item.plugin_electric)) : null,
  }
}

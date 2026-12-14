import { fuels } from './core.mjs'
import { rdwPowertrain } from './rdw-entry.mjs'

const roundedPower = kw => kw > 0 ? Math.round(kw) : null

export function motorKey(car) {
  const fuel = rdwPowertrain(car)
  return [fuel, fuel === 'electric' ? null : car.cc, roundedPower(car.combustion_kw),
    roundedPower(car.electric_kw), car.body || '']
}

export function motorLabel([fuel, cc, combustion, electric, body]) {
  const ccLabel = cc > 0 ? cc + ' cm³ (' + (cc / 1000).toFixed(1).replace('.', ',') + ' l)' : null
  return [body, fuels[fuel], ccLabel, combustion ? combustion + ' kW verbranding' : null,
    electric ? electric + ' kW elektrisch' : null].filter(Boolean).join(' · ')
}

export function motorLink(make, model, motor, year) {
  return 'rdw.html?' + new URLSearchParams({ merk: make, model, jaar: year, motor: JSON.stringify(motor) })
}

export { searchText } from './core.mjs'

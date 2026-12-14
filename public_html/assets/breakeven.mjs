import { calculateCost, scenarios } from './core.mjs'
import { escape, exactMoney, km, name } from './view.mjs'

// A scan also works for RDW models whose maintenance is rounded and whose residual changes with mileage.
export function compareRates(left, right, scenario, active, adjustments, field, step, steps) {
  function difference(value) {
    const settings = { ...active, [field]: value }
    const a = calculateCost(left, scenario, settings, adjustments[0]).monthly
    const b = calculateCost(right, scenario, settings, adjustments[1]).monthly
    return a == null || b == null ? null : a - b
  }
  const spans = []
  for (let i = 0; i <= steps; i++) {
    const value = i * step
    const delta = difference(value)
    if (delta == null) return null
    const winner = Math.abs(delta) < 1e-8 ? 0 : Math.sign(delta)
    const previous = spans.at(-1)
    if (previous?.winner === winner) previous.end = value
    else spans.push({ start: value, end: value, winner })
  }
  return spans
}

export function renderBreakEven(cars, scenario, active, adjustments) {
  if (cars.length !== 2) return ''
  function row(title, field, step, steps, format) {
    const spans = compareRates(cars[0], cars[1], scenario, active, adjustments, field, step, steps)
    if (!spans) return `<li><strong>${title}</strong> · Onvoldoende kostengegevens.</li>`
    const rows = spans.map(({ start, end, winner }) => {
      const range = start === end ? format(start) : format(start) + ' – ' + format(end)
      const result = winner === 0 ? 'gelijke maandkosten' : escape(name(winner < 0 ? cars[0] : cars[1])) + ' voordeliger'
      return `${range}: ${result}`
    })
    return `<li><strong>${title}</strong> · ${rows.join(' / ')}</li>`
  }
  return `<section class="panel break-even"><h3>Wanneer verandert de voordeligste keuze?</h3>
    <p>Gemiddelde autokosten per maand · ${scenarios[scenario]} · dezelfde gebruiksduur.</p>
    <ul>${row('Jaarkilometers', 'annualKm', 500, 160, km)}
    ${row('Publiek laadtarief per kWh', 'publicPrice', 0.01, 200, exactMoney)}</ul>
    <p class="small muted">De berekening varieert één invoer tegelijk, in stappen van 500 km of € 0,01/kWh. Een omslag ligt tussen de getoonde grenzen. Bij een ander kilometrage kunnen restwaarde en onderhoud afwijken van de modelraming. Het publieke tarief geldt alleen voor het aandeel publiek AC-laden.</p></section>`
}

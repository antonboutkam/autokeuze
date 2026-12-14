import { scenarios } from './core.mjs'
import { escape, exactMoney, modelPhotoCredit, name, photoTableLabel } from './view.mjs'

const costs = [
  ['contribution', 'Eigen inleg'], ['loanFee', 'Afsluitkosten'],
  ['energy', 'Brandstof en stroom'], ['maintenance', 'Onderhoud, reparaties en banden'],
  ['tax', 'Motorrijtuigenbelasting'], ['insurance', 'Verzekering'],
  ['principalPaid', 'Aflossing lening'], ['interestPaid', 'Betaalde rente'], ['monthlyFees', 'Overige maandelijkse leningkosten'],
  ['debtSettlement', 'Restschuld aflossen'], ['sale', 'Verkoopopbrengst'],
]
export const amount = value => exactMoney(value != null && Math.abs(value) < .005 ? 0 : value)
const cell = (column, field) => Object.hasOwn(column, field) ? amount(column[field]) : '—'
export const budgetCarDescription = car => [car.trim ?? car.model.trim, car.year,
  ({ listing: 'advertentie', owned: car.comparisonBasis === 'as_purchased' ? 'eigen auto · zoals gekocht' : 'eigen auto · begroting voor doorrijden', example: car.fromDatabase ? 'RDW-profiel' : 'voorbeeld' })[car.kind],
].filter(Boolean).join(' · ')
export const monthLabel = months => `${months} ${months === 1 ? 'maand' : 'maanden'}`

const economicLabels = {
  energy: 'Brandstof en stroom', maintenance: 'Onderhoud, reparaties en banden', tax: 'Motorrijtuigenbelasting',
  insurance: 'Verzekering', depreciation: 'Afschrijving', interestPaid: 'Rente', monthlyFees: 'Maandelijkse leningkosten', loanFee: 'Afsluitkosten',
}

export function economicBreakdown(row, period, index) {
  const {cost, years} = row
  let periods = years
  let total = cost.total
  let title = 'Hele gebruiksperiode'
  if (period === 'monthly') {
    total = cost.monthly
    title = 'Gemiddeld per maand'
  } else if (period === 'annual' || period === 'cumulative') {
    periods = period === 'annual' ? [years[index]] : years.slice(0, index + 1)
    total = years[index][period]
    title = (period === 'annual' ? 'Jaar ' : 'Tot en met jaar ') + (index + 1)
  }
  const months = periods.reduce((sum, year) => sum + year.months, 0)
  const divisor = period === 'monthly' ? months : 1
  const items = Object.entries(economicLabels).map(([key, label]) => {
    const values = periods.map(year => year.items[key])
    const value = values.some(v => v == null) ? null : values.reduce((sum, v) => sum + v, 0) / divisor
    return { label, value }
  })
  return {title, months, total, items}
}

export function renderAmountBreakdown(row, period, index) {
  const {title, months, total, items} = economicBreakdown(row, period, index)
  const lines = items.map(({label, value}) => `<div><dt>${label}</dt><dd>${amount(value)}</dd></div>`).join('')
  return `<strong>${escape(name(row.car))}</strong><p>${title} · ${monthLabel(months)}</p>
    <dl>${lines}<div class="cost-tip-total"><dt>Totaal</dt><dd>${amount(total)}</dd></div></dl>`
}

export function renderCashBudget(car, cost, budget, scenario) {
  const { opening, years, closing, total } = budget
  const warnings = [
    cost.residualMismatch && 'De restwaarde geldt voor de referentie in de dataset. De verkoopafrekening en het totaal voor deze periode zijn voorlopig.',
    cost.taxMismatch && `De MRB-raming komt uit ${cost.taxBasis}.`,
    cost.overBorrow && 'Het geleende bedrag ligt boven je ingestelde leenlimiet.',
  ].filter(Boolean)
  const headings = [{ title: cost.alreadyOwned ? 'Bij aanvang' : 'Bij aankoop' }, ...years.map((year, i) => ({ title: `Jaar ${i + 1}`, months: year.months })), { title: 'Bij verkoop' }, { title: 'Totaal' }]
  const columns = [opening, ...years, closing, total]
  const renderRow = (field, title) => `<tr><th scope="row">${title}</th>${columns.map(column => `<td>${cell(column, field)}</td>`).join('')}</tr>`
  return `<section class="panel budget-sheet" aria-labelledby="cash-budget-title">
    <header class="budget-sheet-header"><div><h3 id="cash-budget-title">${photoTableLabel(car)}</h3><p>${escape(budgetCarDescription(car))} · ${scenarios[scenario]}</p>${modelPhotoCredit(car)}</div>
    <dl><div><dt>${cost.alreadyOwned ? 'Startwaarde voor afschrijving' : 'Aankoopkosten'}</dt><dd>${amount(cost.purchase)}</dd></div><div><dt>Leenbedrag</dt><dd>${amount(cost.principal)}</dd></div><div><dt>Netto over de periode</dt><dd>${amount(total.net)}</dd></div></dl></header>
    ${warnings.length ? `<p class="budget-warnings">${escape(warnings.join(' '))}</p>` : ''}
    <div class="table-scroll budget-table" tabindex="0" role="region" aria-labelledby="cash-budget-title">
      <table><caption class="sr-only">Kasbegroting voor ${escape(name(car))}</caption>
        <thead><tr><th scope="col">Post</th>${headings.map(heading => `<th scope="col">${heading.title}${heading.months ? `<small>${monthLabel(heading.months)}</small>` : ''}</th>`).join('')}</tr></thead>
        <tbody>${costs.map(([field, title]) => renderRow(field, title)).join('')}</tbody>
        <tfoot>${renderRow('net', 'Netto kasuitgaven')}
          <tr class="budget-balance"><th scope="row">Openstaande lening</th><td>${amount(cost.principal)}</td>${years.map(year => `<td>${amount(year.endBalance)}</td>`).join('')}<td>${amount(cost.loan ? 0 : null)}</td><td>—</td></tr>
        </tfoot>
      </table>
    </div>
  </section>`
}

export function renderAnnualBudget(years) {
  return `<div class="table-scroll budget-table annual-vehicle-table" tabindex="0" role="region" aria-label="Gebruikskosten per jaar en cumulatief">
    <table><caption class="sr-only">Gebruikskosten per jaar en cumulatief</caption>
      <thead><tr><th scope="col">Gebruiksjaar</th><th scope="col">In dit jaar</th><th scope="col">T/m dit jaar</th></tr></thead>
      <tbody>${years.map((year, index) => `<tr><th scope="row">Jaar ${index + 1}${year.months !== 12 ? ` <small>(${monthLabel(year.months)})</small>` : ''}</th><td>${amount(year.annual)}</td><td>${amount(year.cumulative)}</td></tr>`).join('')}</tbody>
    </table>
  </div>`
}

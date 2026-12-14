import { databaseCars } from './comparison-db.mjs'
import { activeSettings, annualEconomicCosts, calculateBudget, calculateCost, defaultSettings, normalizeSettings, resolveCars, scenarios } from './core.mjs'
import { keys, loadAdjustments, loadDataset } from './saved-data.mjs'
import { budgetLink, escape, icon, km, money, name, number, photoTableLabel, vehicleLink } from './view.mjs'
import { amount, budgetCarDescription, monthLabel, renderCashBudget } from './budget-view.mjs'
import { setupPhotoTooltips } from './photo-tooltip.mjs'
import { loadHistory, ownFocusId, resolveOwnFocus } from './history.mjs'

import { loadOffers, resolveOffers } from './offers.mjs'

const $ = selector => document.querySelector(selector)
const dismissPhotoTooltip = setupPhotoTooltips()

function showNotice(message) {
  const notice = $('#budget-notice')
  notice.textContent = message
  notice.hidden = false
}

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)) }
  catch { showNotice('Opgeslagen gegevens konden niet worden gelezen. Voor die gegevens gebruiken we de standaardwaarden.'); return null }
}

function renderOverview(rows, mode, linkedId, scenario, totalCount) {
  const years = rows[0].years
  const cumulative = mode === 'cumulative'
  const headings = years.map((year, index) => {
    const final = cumulative && index === years.length - 1
    return `<th scope="col"${final ? ' class="period-total"' : ''}>Jaar ${index + 1}${year.months !== 12 || final ? `<small>${[year.months !== 12 && monthLabel(year.months), final && 'Periodetotaal'].filter(Boolean).join(' · ')}</small>` : ''}</th>`
  }).join('')
  return `<section class="panel budget-overview" aria-labelledby="overview-budget-title">
    <header class="budget-overview-header"><h2 id="overview-budget-title">Gebruikskosten ${cumulative ? 'tot en met het jaar' : 'per jaar'}</h2><p>${number(totalCount)} auto’s · Koopopties op volgorde van totale gebruikskosten</p></header>
    <div class="table-scroll budget-table overview-table" tabindex="0" role="region" aria-labelledby="overview-budget-title">
      <table><caption class="sr-only">Begrote gebruikskosten per auto over de gekozen periode</caption>
        <thead><tr><th scope="col">Auto</th><th scope="col">Per maand<small>Gemiddeld over de periode</small></th>${headings}${cumulative ? '' : '<th scope="col" class="period-total">Totaal</th>'}</tr></thead>
        <tbody>${rows.map(({ car, cost, years: periods }) => `<tr${car.id === linkedId ? ' class="linked-car"' : ''}>
          <th scope="row">${photoTableLabel(car, {
            label: `<button class="text-button budget-car" type="button" data-car-id="${escape(car.id)}" aria-haspopup="dialog">${escape(name(car))}</button>`,
            detailsHref: vehicleLink(car.id, scenario, cost.months / 12),
          })}<span class="budget-car-description">${escape(car.id === ownFocusId ? 'Historische kostenreferentie · total loss' : budgetCarDescription(car))}</span>${cost.trialPrice ? '<span class="budget-car-warning">Eigen proefprijs</span>' : ''}${cost.residualMismatch ? '<span class="budget-car-warning">Restwaarde voorlopig</span>' : ''}</th>
          <td>${money(cost.monthly)}</td>
          ${periods.map((year, index) => `<td${cumulative && index === periods.length - 1 ? ' class="period-total"' : ''}>${money(year[mode])}</td>`).join('')}${cumulative ? '' : `<td class="period-total">${money(cost.total)}</td>`}
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="budget-overview-note">Klik op een auto voor de uitsplitsing van de kasuitgaven.</p>
  </section>`
}

$('#brand-icon').innerHTML = icon('car')
$('#close-budget-detail').innerHTML = icon('close')
$('#close-budget-detail').addEventListener('click', () => $('#budget-detail').close())
try {
  const { dataset, invalidStored } = await loadDataset(readStorage)
  if (invalidStored) showNotice('De opgeslagen dataset is ongeldig. De meegeleverde dataset is geladen.')
  const settings = normalizeSettings(readStorage(keys.settings), defaultSettings(dataset))
  let adjustments = loadAdjustments(readStorage)
  let cars = resolveCars(dataset)
  try {
    const owner = resolveOwnFocus(loadHistory(readStorage(keys.history), cars), cars)
    if (owner) cars = cars.map(car => car.id === owner.id ? owner : car)
  } catch { showNotice('Het geïmporteerde kostenbestand kon niet worden gelezen. De kosten uit de dataset zijn geladen.') }
  const query = new URLSearchParams(location.search)
  const form = $('#budget-form')
  const { scenario, years, mode } = form.elements
  const linkedId = query.get('auto')
  const [offers, additional] = await Promise.all([loadOffers(), databaseCars().catch(() => {
    showNotice('De RDW-vergelijkingsdatabase is niet beschikbaar. De overige begrotingen staan hieronder.')
    return []
  })])
  cars = [...cars, ...resolveOffers(offers, cars), ...additional]
  if (linkedId && !cars.some(car => car.id === linkedId)) showNotice('De gekozen auto ontbreekt. De overige begrotingen staan hieronder.')
  const view = $('#budget-result')
  scenario.innerHTML = Object.entries(scenarios).map(([key, title]) => `<option value="${key}">${title}</option>`).join('')
  scenario.value = Object.hasOwn(scenarios, query.get('scenario')) ? query.get('scenario') : 'realistic'
  years.value = normalizeSettings({ years: Number(query.get('years')) }, settings).years
  $('#startup').hidden = true
  $('#ready').hidden = false

  if (!cars.length) {
    form.hidden = true
    view.innerHTML = '<p class="empty">De actieve dataset bevat geen auto’s.</p>'
  } else {
    let rowsById
    let page = 0
    let locate = Boolean(linkedId)
    const reference = cars.find(car => car.id === ownFocusId)
    const candidates = cars.filter(car => car.id !== ownFocusId)
    const pageSize = reference ? 31 : 32

    function render() {
      if (!years.validity.valid) {
        showNotice('Vul een gebruiksduur in tussen één maand en 30 jaar.')
        return
      }
      if ($('#budget-notice').textContent.startsWith('Vul een gebruiksduur')) $('#budget-notice').hidden = true
      dismissPhotoTooltip()
      const active = activeSettings({ ...settings, years: years.valueAsNumber }, dataset, scenario.value)
      function costRow(car) {
        const cost = calculateCost(car, scenario.value, active, adjustments.get(car.id)?.[scenario.value])
        return { car, cost }
      }
      const rows = candidates.map(costRow)
      rows.sort((a, b) => (a.cost.total ?? Infinity) - (b.cost.total ?? Infinity) || name(a.car).localeCompare(name(b.car), 'nl') || budgetCarDescription(a.car).localeCompare(budgetCarDescription(b.car), 'nl'))
      if (locate) {
        page = Math.max(0, Math.floor(rows.findIndex(row => row.car.id === linkedId) / pageSize))
        locate = false
      }
      const pages = Math.max(1, Math.ceil(rows.length / pageSize))
      const pageRows = rows.slice(page * pageSize, (page + 1) * pageSize)
      if (reference) pageRows.unshift(costRow(reference))
      const visible = pageRows.map(row => {
        const budget = calculateBudget(row.cost, active)
        return {...row, budget, years: annualEconomicCosts(row.cost, budget)}
      })
      rowsById = new Map(visible.map(row => [row.car.id, row]))
      $('#budget-pages').hidden = pages <= 1
      $('#budget-prev').disabled = page === 0
      $('#budget-next').disabled = page + 1 >= pages
      $('#budget-page').textContent = (page + 1) + ' / ' + pages
      $('#budget-assumptions').textContent = `${km(active.annualKm)} per jaar · max. ${amount(active.downPayment)} eigen inleg · ${active.apr == null ? 'rente onbekend' : `${number(active.apr)}% rente`} · ${active.loanMonths} maanden looptijd lening`
      view.innerHTML = renderOverview(visible, mode.value, linkedId, scenario.value, cars.length)
      $('#budget-feedback').textContent = `Begroting bijgewerkt voor ${number(cars.length)} auto’s.`
      history.replaceState(null, '', budgetLink(scenario.value, linkedId, years.valueAsNumber === settings.years ? null : years.valueAsNumber))
    }

    form.addEventListener('submit', event => event.preventDefault())
    form.addEventListener('input', () => { page = 0; locate = Boolean(linkedId); render() })
    for (const [id, delta] of [['budget-prev', -1], ['budget-next', 1]]) {
      $('#' + id).addEventListener('click', () => { page += delta; render(); view.scrollIntoView() })
    }
    window.addEventListener('pageshow', event => {
      if (!event.persisted || !years.validity.valid) return
      adjustments = loadAdjustments(readStorage)
      render()
    })
    view.addEventListener('click', event => {
      const button = event.target.closest('button[data-car-id]')
      if (!button) return
      const { car, cost, budget } = rowsById.get(button.dataset.carId)
      dismissPhotoTooltip()
      $('#budget-detail-content').innerHTML = `<p><a class="button outline" href="${escape(vehicleLink(car.id, scenario.value, cost.months / 12))}">Volledige autodetails ${icon('arrow-right')}</a></p>${renderCashBudget(car, cost, budget, scenario.value)}`
      $('#budget-detail').showModal()
    })
    render()
  }
} catch (error) {
  $('#ready').hidden = true
  $('#startup').hidden = false
  $('#startup').textContent = `De begroting kon niet worden geladen. ${error.message}`
  $('#startup').classList.add('invalid')
}

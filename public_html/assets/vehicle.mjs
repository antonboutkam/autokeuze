import { showSearchReport } from './uitvoering-zoekwerk.mjs'
import { databaseCars } from './comparison-db.mjs'
import { loadOffers, resolveOffers } from './offers.mjs'
import { activeSettings, annualEconomicCosts, calculateBudget, calculateCost, maximumAskingPrice, costFields, defaultSettings, normalizeSettings, resolveCars, scenarios, towing } from './core.mjs'
import { amount, renderAnnualBudget, renderCashBudget } from './budget-view.mjs'
import { setupPhotoTooltips } from './photo-tooltip.mjs'
import { loadMarketExamples, renderMarket } from './market.mjs'
import { keys, loadAdjustments, loadDataset } from './saved-data.mjs'
import { budgetLink, icon, km, name, number, vehicleDetails, vehicleLink, vehicleSummary } from './view.mjs'
import { compareHistory, focusModelId, loadHistory, ownFocusId, resolveOwnFocus } from './history.mjs'

const $ = selector => document.querySelector(selector)
const dismissPhotoTooltip = setupPhotoTooltips()
$('#brand-icon').innerHTML = icon('car')

function showNotice(message) {
  const notice = $('#vehicle-notice')
  notice.textContent = message
  notice.hidden = !message
}

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)) }
  catch { showNotice('Opgeslagen gegevens konden niet worden gelezen. Voor die gegevens gebruiken we de standaardwaarden.'); return null }
}

try {
  const query = new URLSearchParams(location.search)
  const isOwn = query.get('id') === ownFocusId
  const [{ dataset, invalidStored }, market, offers] = await Promise.all([loadDataset(readStorage), isOwn ? null : loadMarketExamples(), isOwn ? null : loadOffers()])
  if (invalidStored) showNotice('De opgeslagen dataset is ongeldig. De meegeleverde dataset is geladen.')
  const cars = resolveCars(dataset)
  let car = [...cars, ...resolveOffers(offers, cars), ...await databaseCars([query.get('id')])].find(item => item.id === query.get('id'))
  if (isOwn) {
    try { car = resolveOwnFocus(loadHistory(readStorage(keys.history), cars), cars) }
    catch {
      showNotice('Het geïmporteerde kostenbestand kon niet worden gelezen. De kosten uit de dataset zijn geladen.')
      car = resolveOwnFocus(loadHistory(null, cars), cars)
    }
  }
  if (!car) {
    $('#startup').textContent = 'Deze auto staat niet in de actieve dataset. Open een auto via het overzicht.'
    $('#startup').classList.add('invalid')
  } else {
    const settings = normalizeSettings(readStorage(keys.settings), defaultSettings(dataset))
    const preferences = readStorage(keys.towing)
    const savedMinimum = preferences?.minTow
    const minimum = Number.isInteger(savedMinimum) && savedMinimum >= 0 && savedMinimum <= 100000 ? savedMinimum : dataset.minTow
    const tow = { ...towing(car, minimum, preferences?.brakeType ?? 'unknown'), minimum }
    let adjustments = loadAdjustments(readStorage)
    const form = $('#vehicle-budget-form')
    const { scenario, years } = form.elements
    const specs = $('#vehicle-specs')
    scenario.innerHTML = Object.entries(scenarios).map(([key, title]) => `<option value="${key}">${title}</option>`).join('')
    scenario.value = Object.hasOwn(scenarios, query.get('scenario')) ? query.get('scenario') : 'realistic'
    years.value = normalizeSettings({ years: Number(query.get('years')) }, settings).years
    document.title = `${name(car)} · Autokeuze`
    $('#vehicle-title').textContent = name(car)
    showSearchReport(car, $('#uitvoering-zoekwerk')).catch(() => {})

    if (car.fromMarket) {
      const link = document.createElement('a')
      link.className = 'button accent'
      link.href = 'index.html?' + new URLSearchParams({ vergelijk: car.id }) + '#vergelijking'
      link.textContent = 'Vergelijk deze advertentie'
      $('.vehicle-header-links').append(link)
    }

    if (isOwn) {
      $('#vraagprijzen').hidden = true
      $('#eigen-kosten').hidden = false
      $('.vehicle-header-links').innerHTML = `<a class="button outline" href="#eigen-kosten">Werkelijke kosten</a>
        <a class="button outline" href="#begroting">Meerjarenbegroting</a>
        <a class="button outline" href="${vehicleLink(focusModelId)}">Modelvoorbeeld</a>
        <a class="button accent" href="index.html?vergelijk=${ownFocusId}#vergelijking">Vergelijk</a>`
      const status = $('#own-history-status')
      status.textContent = 'De geregistreerde kosten zijn beschikbaar. Je kunt desgewenst een nieuwer kostenbestand importeren.'
      $('#own-history-file').addEventListener('change', async event => {
        const input = event.currentTarget
        const file = input.files[0]
        if (!file) return
        input.disabled = true
        try {
          const source = JSON.parse(await file.text())
          const imported = loadHistory(source, [])
          if (!imported.some(record => record.id === 'focus-2010')) throw new Error('Dit kostenbestand bevat je Ford Focus niet.')
          car = resolveOwnFocus(imported, cars)
          try {
            localStorage.setItem(keys.history, JSON.stringify(source))
            status.textContent = 'Kostengeschiedenis opgeslagen in deze browser.'
          } catch {
            status.textContent = 'De kosten zijn zichtbaar zolang deze pagina open blijft.'
          }
          render()
        } catch (error) {
          status.textContent = `Import mislukt. ${error.message}`
        } finally {
          input.value = ''
          input.disabled = false
        }
      })
    }

    function render() {
      dismissPhotoTooltip()
      const active = activeSettings({ ...settings, years: years.valueAsNumber }, dataset, scenario.value)
      const override = adjustments.get(car.id)?.[scenario.value]
      const cost = calculateCost(car, scenario.value, active, override)
      const budget = calculateBudget(cost, active)
      const row = { car, cost, tow, scenario: scenario.value, settings: active, ceiling: maximumAskingPrice(car, scenario.value, active, override) }
      $('#vehicle-summary').innerHTML = vehicleSummary(row, dataset)
      if (isOwn) {
        $('#own-cost-content').innerHTML = car.history ? compareHistory([car.history], [], { detail: true }) : ''
      } else {
        $('#vraagprijzen').innerHTML = renderMarket(row, market, offers)
      }
      const decisionLink = document.querySelector('#decision-link')
      if (isOwn) decisionLink.hidden = true
      else decisionLink.href = 'scenario.html?' + new URLSearchParams({ car: car.id, scenario: scenario.value })
      specs.innerHTML = vehicleDetails(row, dataset, override)
      $('#vehicle-budget-table').innerHTML = renderAnnualBudget(annualEconomicCosts(cost, budget))
      $('#vehicle-cash-table').innerHTML = renderCashBudget(car, cost, budget, scenario.value)
      $('#budget-assumptions').textContent = cost.alreadyOwned
        ? `${km(active.annualKm)} per jaar · doorgerekend met je geregistreerde gebruikskosten en een geschatte start- en restwaarde · € 0 nieuwe financiering`
        : `${km(active.annualKm)} per jaar · max. ${amount(active.downPayment)} eigen inleg · ${active.apr == null ? 'rente onbekend' : `${number(active.apr)}% rente`} · ${active.loanMonths} maanden looptijd lening`
      const duration = years.valueAsNumber === settings.years ? null : years.valueAsNumber
      const comparison = budgetLink(scenario.value, car.id, duration)
      $('#budget-navigation').href = comparison
      $('#compare-budget').href = comparison
      history.replaceState(null, '', vehicleLink(car.id, scenario.value, duration) + location.hash)
    }

    form.addEventListener('submit', event => event.preventDefault())
    form.addEventListener('input', () => {
      if (years.validity.valid) {
        years.removeAttribute('aria-invalid')
        render()
      } else {
        years.setAttribute('aria-invalid', 'true')
        years.reportValidity()
      }
    })
    specs.addEventListener('submit', event => {
      if (event.target.id !== 'adjust-form') return
      event.preventDefault()
      if (!years.validity.valid) { years.reportValidity(); return }
      const values = {}
      for (const control of event.target.elements) {
        if (Object.hasOwn(costFields, control.name) && Number.isFinite(control.valueAsNumber)) values[control.name] = control.valueAsNumber
      }
      let message = 'Aannames opgeslagen.'
      try {
        const latest = loadAdjustments(readStorage)
        latest.set(car.id, { ...latest.get(car.id), [scenario.value]: values })
        localStorage.setItem(keys.adjustments, JSON.stringify([...latest]))
        adjustments = latest
      } catch {
        adjustments.set(car.id, { ...adjustments.get(car.id), [scenario.value]: values })
        message = 'Browseropslag is niet beschikbaar. De aanpassingen gelden op deze pagina.'
      }
      render()
      const panel = specs.querySelector('.adjustment')
      panel.open = true
      panel.querySelector('summary').focus()
      const status = document.createElement('p')
      status.setAttribute('role', 'status')
      status.textContent = message
      panel.querySelector('form').append(status)
    })
    window.addEventListener('pageshow', event => {
      if (!event.persisted || !years.validity.valid) return
      adjustments = loadAdjustments(readStorage)
      render()
    })
    render()
    $('#startup').hidden = true
    $('#ready').hidden = false
  }
} catch (error) {
  $('#startup').textContent = `De autodetails konden niet worden geladen. ${error.message}`
  $('#startup').classList.add('invalid')
}

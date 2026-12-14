import { setupFieldHelp } from './budget-field-help.mjs'
import { activeSettings, normalizeSettings, provinces, scenarios, scenarioSettings, settingsFields } from './core.mjs'
import { escape, exactMoney, km, money, number } from './view.mjs'
import { settingInput } from './setting-input.mjs'

const energyFields = ['petrolPrice', 'dieselPrice', 'lpgPrice', 'homePrice', 'workPrice', 'publicPrice', 'fastPrice', 'homeShare', 'workShare', 'fastShare', 'chargingLoss']
const brakeNames = { unknown: 'remtype onbekend', braked: 'geremd', unbraked: 'ongeremd' }
const weightNames = { 641: 'leeg', 750: 'schatting', 900: 'maximaal beladen' }

export function towingPreference(saved, defaultWeight) {
  return {
    onlyTow: saved?.onlyTow === true, includeUnknown: saved?.includeUnknown === true,
    minTow: Number.isInteger(saved?.minTow) && saved.minTow >= 0 && saved.minTow <= 100000 ? saved.minTow : defaultWeight,
    brakeType: Object.hasOwn(brakeNames, saved?.brakeType) ? saved.brakeType : 'unknown',
  }
}

export function budgetSummary(active, tow, scenario, mode, settings) {
  const limits = [
    active.maxPurchase == null ? 'Geen aankooplimiet' : 'Aankoop tot ' + money(active.maxPurchase),
    money(active.downPayment) + ' eigen inleg beschikbaar',
    active.maxMonthly != null && 'max. ' + money(active.maxMonthly) + ' maanduitgaven',
    active.maxEconomicMonthly != null && 'max. ' + money(active.maxEconomicMonthly) + ' gemiddelde autokosten per maand',
    active.rdwTrialPrice != null && 'RDW-proefprijs ' + money(active.rdwTrialPrice),
  ].filter(Boolean).join(', ')
  let loan = 'Financiering uit'
  if (active.maxBorrow !== 0) {
    const rate = active.apr == null ? 'rente onbekend' : number(active.apr) + '% rente'
    loan = 'Financiering toegestaan' + (active.maxBorrow == null ? '' : ' tot ' + money(active.maxBorrow)) + ' (' + rate + ', ' + active.loanMonths + ' maanden)'
  }
  const weight = tow.minTow + ' kg' + (weightNames[tow.minTow] ? ' ' + weightNames[tow.minTow] : '')
  const caravan = tow.onlyTow ? 'Knaus trekken bij ' + weight + ', ' + brakeNames[tow.brakeType] + (tow.includeUnknown ? ', ook bij onbekende geschiktheid' : ', alleen bevestigde geschiktheid') : 'Caravan trekken is optioneel'
  const overrides = [...energyFields.filter(key => !key.endsWith('Share')), 'taxOverride', 'insuranceOverride']
    .filter(key => settings[key] != null)
    .map(key => settingsFields[key][0] + ' ' + number(settings[key]) + ' ' + settingsFields[key][1])
  if (settings.province) overrides.push('MRB-provincie ' + settings.province)
  if (settings.homeShare || settings.workShare || settings.fastShare) {
    const publicShare = 100 - settings.homeShare - settings.workShare - settings.fastShare
    overrides.push('laden ' + number(settings.homeShare) + '% thuis, ' + number(settings.workShare) + '% werk, ' + number(publicShare) + '% publiek en ' + number(settings.fastShare) + '% snel')
  }
  if (active.maxBorrow !== 0 && (active.loanFee || active.monthlyFee)) {
    loan += ', afsluitkosten ' + exactMoney(active.loanFee) + ' en ' + exactMoney(active.monthlyFee) + ' per maand'
  }
  return [limits, loan, caravan, km(active.annualKm) + ' per jaar gedurende ' + number(active.years) + ' jaar',
    scenarios[scenario] + ' scenario, ' + (mode === 'annual' ? 'kosten per jaar' : 'cumulatieve kosten'), ...overrides].join('. ') + '.'
}

export function setupBudgetEditor(form, dataset, getState, apply) {
  const attachFieldHelp = setupFieldHelp(form)
  const dialog = form.closest('dialog')
  const fields = form.elements
  const group = (name, keys, settings) => {
    form.querySelector('#budget-' + name + '-fields').innerHTML = keys.map(key => settingInput(key, settings)).join('')
  }
  function showScenarioValues() {
    const scenario = fields.scenario.value
    const defaults = activeSettings({}, dataset, scenario)
    for (const key of Object.keys(scenarioSettings)) {
      const input = fields[key]
      const unit = settingsFields[key][1]
      const label = input.closest('label')
      let hint = label.querySelector('small')
      if (!hint) {
        hint = document.createElement('small')
        hint.id = 'budget-default-' + key
        input.setAttribute('aria-describedby', hint.id)
        label.append(hint)
      }
      const value = defaults[key]
      const display = value == null ? 'Onbekend' : value.toLocaleString('nl-NL', {
        minimumFractionDigits: unit.startsWith('€') ? 2 : 0, maximumFractionDigits: 20,
      })
      input.placeholder = display
      hint.textContent = value == null
        ? `${scenarios[scenario]} heeft geen waarde voor dit veld.`
        : `Bij leeg veld · ${scenarios[scenario]} · ${display} ${unit}`
    }
  }
  function updateControls() {
    const finance = fields.finance.value === 'yes'
    const loans = form.querySelector('#budget-loan-fields')
    loans.hidden = !finance
    loans.querySelectorAll('input').forEach(input => { input.disabled = !finance })
    const towFields = form.querySelector('#budget-tow-fields')
    towFields.disabled = !fields.onlyTow.checked
    fields.customKg.disabled = fields.weight.value !== 'custom'
    fields.customKg.closest('label').hidden = fields.customKg.disabled
    const share = ['homeShare', 'workShare', 'fastShare'].reduce((sum, key) => sum + Number(fields[key].value), 0)
    const error = share > 100.000001 ? 'Thuis, werk en snelladen mogen samen maximaal 100% zijn.' : ''
    fields.fastShare.setCustomValidity(error)
    form.querySelector('#budget-public-share').textContent = error || 'Aandeel publiek laden (AC) ' + number(Math.max(0,100-share)) + '%.'
  }
  document.querySelector('#open-assumptions').addEventListener('click', () => {
    const { settings, tow, scenario, mode } = getState()
    group('purchase', ['maxPurchase', 'downPayment', 'maxMonthly', 'maxEconomicMonthly', 'annualKm', 'years', 'rdwTrialPrice'], settings)
    group('loan', ['maxBorrow', 'apr', 'loanMonths', 'loanFee', 'monthlyFee'], settings)
    group('energy', energyFields, settings)
    group('tax', ['taxOverride', 'insuranceOverride'], settings)
    form.querySelector('#budget-tax-fields').insertAdjacentHTML('afterbegin', '<label>Provincie<select name="province"><option value="">Geen provincie gekozen</option>' + provinces.map(p => '<option>' + escape(p) + '</option>').join('') + '</select></label>')
    fields.province.value = settings.province
    fields.scenario.innerHTML = Object.entries(scenarios).map(([key,title]) => '<option value="' + key + '">' + title + '</option>').join('')
    fields.scenario.value = scenario
    showScenarioValues()
    fields.mode.value = mode
    fields.finance.value = settings.maxBorrow === 0 ? 'no' : 'yes'
    fields.maxBorrow.min = '1'
    if (settings.maxBorrow === 0) fields.maxBorrow.value = ''
    fields.onlyTow.checked = tow.onlyTow
    fields.includeUnknown.checked = tow.includeUnknown
    fields.brakeType.value = tow.brakeType
    fields.weight.value = Object.hasOwn(weightNames, tow.minTow) ? String(tow.minTow) : 'custom'
    fields.customKg.value = tow.minTow
    updateControls()
    attachFieldHelp()
    dialog.showModal()
    dialog.scrollTop = 0
  })
  document.querySelector('#cancel-assumptions').addEventListener('click', () => dialog.close())
  fields.scenario.addEventListener('change', showScenarioValues)
  form.addEventListener('input', updateControls)
  form.addEventListener('submit', event => {
    event.preventDefault()
    const { settings } = getState()
    const values = { ...settings, province: fields.province.value }
    for (const key of Object.keys(settingsFields)) {
      if (!fields[key].disabled) values[key] = fields[key].value === '' ? null : fields[key].valueAsNumber
    }
    if (fields.finance.value === 'no') values.maxBorrow = 0
    const tow = { onlyTow: fields.onlyTow.checked, includeUnknown: fields.includeUnknown.checked, brakeType: fields.brakeType.value,
      minTow: fields.weight.value === 'custom' ? fields.customKg.valueAsNumber : Number(fields.weight.value) }
    apply(normalizeSettings(values, settings), tow, fields.scenario.value, fields.mode.value)
    dialog.close()
  })
}

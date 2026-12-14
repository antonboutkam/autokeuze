import { scenarios, scenarioSettings, settingsFields } from './core.mjs'
import { number } from './view.mjs'

export function settingInput(key, values, defaults = null, scenario) {
  const [label, unit, fallback, min, max, step] = settingsFields[key]
  const placeholder = key === 'workPrice' ? 'Onbekend' : Object.hasOwn(scenarioSettings, key) ? 'Volgens scenario' : fallback == null ? 'Geen ingesteld' : ''
  return `<label>${label}<span class="unit-input"><input type="number" name="${key}" min="${min}" max="${max}" step="${step}" ${fallback != null ? 'required' : ''} value="${values[key] ?? ''}" placeholder="${placeholder}"><span>${unit}</span></span>${defaults != null ? `<small>Dataset, ${scenarios[scenario].toLowerCase()} ${number(defaults)} ${unit}</small>` : ''}</label>`
}

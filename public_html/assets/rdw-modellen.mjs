import { loadModelPhotos } from './model-photos.mjs'
import { fuels } from './core.mjs'
import { rdwPhoto, escape, number, shortDate } from './view.mjs'
import { motorLabel, motorLink, searchText } from './rdw-motor.mjs'

const $ = selector => document.querySelector(selector)
const { q, fuel } = $('#motor-filter').elements
const params = new URLSearchParams(location.search)
q.value = params.get('q') ?? ''
for (const key of ['petrol', 'diesel', 'hybrid', 'phev', 'electric', 'lpg']) fuel.add(new Option(fuels[key], key))
fuel.value = params.get('fuel') ?? ''
const size = 12
let entries = []
let matches = []
let page = 0

function render() {
  const pages = Math.ceil(matches.length / size)
  $('#motors').innerHTML = matches.slice(page * size, (page + 1) * size).map(({ make, model, motor, years, count }, i) => {
    const choices = Object.keys(years).sort((a, b) => b - a)
    const popular = choices.reduce((best, y) => years[y] > years[best] ? y : best)
    const options = choices.map(y => `<option value="${y}" ${y === popular ? 'selected' : ''}>${y}</option>`).join('')
    return `<article class="panel rdw-card" data-row="${i}"><h2>${escape(make)} ${escape(model)}</h2>
      <div class="rdw-photo-slot">${rdwPhoto(make, model, popular, motor[4])}</div><p>${escape(motorLabel(motor))}</p><p class="small muted">${number(count)} registraties</p>
      <label>Jaar eerste toelating <select>${options}</select></label>
      <a href="${escape(motorLink(make, model, motor, popular))}">Bekijk kosten en trekgewicht</a></article>`
  }).join('')
  $('#motor-status').textContent = matches.length ? `${number(matches.length)} motoruitvoeringen · meest geregistreerde eerst.` : 'Geen motoruitvoering gevonden. Probeer een kortere zoekterm of een andere aandrijving.'
  $('#pages').hidden = pages <= 1
  $('#page').textContent = `${page + 1} / ${pages}`
  $('#previous').disabled = page === 0
  $('#next').disabled = page + 1 >= pages
}

function filter() {
  const terms = searchText(q.value).trim().split(/\s+/).filter(Boolean)
  matches = entries.filter(row => (!fuel.value || row.motor[0] === fuel.value) && terms.every(t => row.search.includes(t)))
  page = 0
  render()
}

async function load(file) {
  const response = await fetch('data/rdw/' + file)
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

try {
  const [manifest] = await Promise.all([load('index.json'), loadModelPhotos()])
  const rows = await load(manifest.motorIndex)
  entries = rows.map(([make, model, motor, years]) => ({ make, model, motor, years,
    count: Object.values(years).reduce((a, b) => a + b, 0), search: searchText([make, model, motorLabel(motor)].join(' ')) }))
  $('#coverage').textContent = `${number(entries.length)} motoruitvoeringen bij ${number(manifest.motorModels)} merk/modelnamen, op basis van RDW-registraties van ${shortDate(manifest.date)}. Kies een jaar voor de kostenraming en het trekgewicht.`
  filter()
  $('#motor-filter').addEventListener('input', () => {
    const url = new URL(location.href)
    for (const field of [q, fuel]) {
      if (field.value) url.searchParams.set(field.name, field.value)
      else url.searchParams.delete(field.name)
    }
    history.replaceState(null, '', url)
    filter()
  })
  $('#motors').addEventListener('change', event => {
    const card = event.target.closest('[data-row]')
    if (!card || event.target.tagName !== 'SELECT') return
    const row = matches[page * size + Number(card.dataset.row)]
    card.querySelector('.rdw-photo-slot').innerHTML = rdwPhoto(row.make, row.model, event.target.value, row.motor[4])
    card.querySelector('a[href^="rdw.html"]').href = motorLink(row.make, row.model, row.motor, event.target.value)
  })
  $('#previous').addEventListener('click', () => { page--; render(); $('#motor-status').scrollIntoView() })
  $('#next').addEventListener('click', () => { page++; render(); $('#motor-status').scrollIntoView() })
} catch (error) {
  $('#coverage').textContent = 'De RDW-modelselectie kan niet worden geladen. ' + error.message
}
$('#motor-filter').addEventListener('submit', event => event.preventDefault())

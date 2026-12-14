import { offerId } from './offers.mjs'
import { costInputs, dateState, scenarios } from './core.mjs'
import { escape, icon, km, money, name, offerThumbnail, shortDate } from './view.mjs'

const sourceNames = { as24: 'AutoScout24', mp: 'Marktplaats', mg: 'MG Motor Nederland', dealer: 'Dealer', mobile: 'mobile.de', autotrack: 'AutoTrack' }
const scoutBodies = { hatchback: '1', cabriolet: '2', coupé: '3', coupe: '3', SUV: '4', stationwagen: '5', sedan: '6', MPV: '12' }
const scoutFuels = { petrol: 'B', diesel: 'D', electric: 'E', lpg: 'L', hybrid: '2', phev: '2' }
const marktplaatsPriceSteps = [500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000, 14000, 15000, 17500, 20000, 22500, 25000, 27500, 30000, 35000, 40000, 45000, 50000, 55000, 60000, 70000, 80000, 90000, 100000]

export async function loadMarketExamples() {
  try {
    const response = await fetch('data/market-examples.json')
    if (response.ok) return await response.json()
  } catch { /* The search links remain available independently of the snapshot. */ }
  return null
}

function marketRecord(car, snapshot) {
  const entry = snapshot?.models?.[car.modelId]
  return entry?.make === car.model.make && entry.model === car.model.name && entry.year === car.year ? entry : null
}

function estimateRange(car, price) {
  const estimates = car.kind === 'example' ? Object.keys(scenarios).map(scenario => costInputs(car, scenario).price).filter(Number.isFinite) : []
  if (estimates.length > 1) return [Math.floor(Math.min(...estimates)), Math.ceil(Math.max(...estimates))]
  return price == null ? null : [Math.floor(price * .85), Math.ceil(price * 1.15)]
}

export function searchLinks(car, record, range, ceiling) {
  const slug = value => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const brand = slug(car.model.make)
  const model = slug(car.model.name)
  const modelPath = car.model.rdwProfile && model ? `/${model}` : ''
  const autoscout = new URL(record?.autoscoutPath ?? `/lst/${brand}${modelPath}`, 'https://www.autoscout24.nl')
  const filters = { atype: 'C', cy: 'NL', ustate: car.condition === 'new' ? 'N' : 'U', ...record?.filters }
  if (car.model.rdwProfile) {
    if (scoutBodies[car.marketBody]) filters.body = scoutBodies[car.marketBody]
    if (scoutFuels[car.model.fuel]) filters.fuel = scoutFuels[car.model.fuel]
  }
  if (!record && car.year != null) {
    const spread = ceiling == null ? 0 : 2
    filters.fregfrom = car.year - spread
    filters.fregto = car.year + spread
  }
  if (ceiling != null) filters.priceto = ceiling
  else if (range) [filters.pricefrom, filters.priceto] = range
  for (const [key, value] of Object.entries(filters)) autoscout.searchParams.set(key, value)
  const broadSearch = [name(car), car.marketBody].filter(Boolean).join(' ')
  const query = ceiling != null ? broadSearch : record?.marktplaatsQuery ?? [name(car), car.year].filter(Boolean).join(' ')
  const marktplaatsFilters = [`q:${encodeURIComponent(query).replace(/%20/g, '+')}`]
  if (ceiling != null) {
    const max = marktplaatsPriceSteps.findLast(price => price <= ceiling)
    if (max != null) marktplaatsFilters.push(`PriceCentsTo:${max * 100}`)
  } else if (range) {
    const min = marktplaatsPriceSteps.findLast(price => price <= range[0])
    const max = marktplaatsPriceSteps.find(price => price >= range[1])
    if (min != null) marktplaatsFilters.push(`PriceCentsFrom:${min * 100}`)
    if (max != null) marktplaatsFilters.push(`PriceCentsTo:${max * 100}`)
  }
  const marktplaats = `https://www.marktplaats.nl/l/auto-s/#${marktplaatsFilters.join('|')}`
  const links = [['AutoScout24', autoscout.href]]
  if (ceiling == null || ceiling >= marktplaatsPriceSteps[0]) links.push(['Marktplaats', marktplaats])
  return links
}

function comparisonText(price, prices) {
  if (!prices.length) return 'Er zijn te weinig vergelijkbare advertenties gecontroleerd voor een prijsoordeel.'
  if (price == null) return 'Vul een aankoopprijs in om deze naast de gevonden vraagprijzen te zetten.'
  const minimum = Math.min(...prices)
  const maximum = Math.max(...prices)
  if (prices.length === 1) {
    const difference = price - minimum
    if (!difference) return 'De aankoopprijs is gelijk aan deze ene vergelijkbare vraagprijs.'
    return `De aankoopprijs in je berekening ligt ${money(Math.abs(difference))} ${difference < 0 ? 'onder' : 'boven'} deze ene vergelijkbare vraagprijs.`
  }
  if (price < minimum) return `De aankoopprijs in je berekening ligt ${money(minimum - price)} onder de laagste vergelijkbare vraagprijs.`
  if (price > maximum) return `De aankoopprijs in je berekening ligt ${money(price - maximum)} boven de hoogste vergelijkbare vraagprijs.`
  return 'De aankoopprijs in je berekening valt binnen de gevonden vraagprijzen.'
}

const formatRange = values => values[0] === values[1] ? money(values[0]) : `${money(values[0])} – ${money(values[1])}`

export function renderMarket(row, snapshot, offers = null) {
  const { car, cost, scenario, ceiling } = row
  const record = marketRecord(car, snapshot)
  const limit = ceiling?.status === 'limited' ? ceiling.price : null
  const range = limit == null ? estimateRange(car, cost.price) : null
  const modelOffers = (offers ?? []).filter(item => item.vehicle_id === car.modelId)
  const offerUrls = new Set(modelOffers.map(item => item.url))
  const examples = (record?.examples ?? []).filter(item => !offerUrls.has(item.url))
  // Large odometer differences make a listing useful for shopping, but poor price evidence.
  const comparableOffers = modelOffers.filter(item => item.match_quality === 'comparable' &&
    car.year != null && item.year != null && Math.abs(car.year - item.year) <= 1 &&
    car.mileageKm != null && item.odometer_km != null &&
    Math.abs(car.mileageKm - item.odometer_km) <= Math.max(25000, car.mileageKm * 0.2) && offerId(item) !== car.id)
  const comparable = modelOffers.length ? comparableOffers.map(item => item.price_eur) : examples.filter(item => !item.context).map(item => item.price)
  const checkedAt = record?.checkedAt ?? snapshot?.checkedAt
  const stale = record ? dateState(checkedAt, 30) : ''
  const priceLabel = cost.trialPrice ? 'Eigen proefprijs' : car.kind === 'example' ? `Aankoopprijs · ${scenarios[scenario]}` : 'Aankoopprijs in de berekening'
  return `<div class="inventory-heading">
    <h2 id="market-title">Vraagprijzen in advertenties</h2>${record ? `<span class="small muted">Peildatum ${shortDate(checkedAt)}${stale ? ` · ${escape(stale)}` : ''}</span>` : ''}
  </div>
  <div class="panel market-panel">
    <h3>Gevonden occasions</h3>
    ${modelOffers.length ? `<ul class="market-results">${modelOffers.map(item => `<li>
      ${offerThumbnail(item)}<p class="market-result-name"><a href="${escape(item.url)}" target="_blank" rel="noopener">${escape(item.title)}</a> · ${escape(item.source)}</p>
      <p><strong>${money(item.price_eur)}</strong> · ${escape(item.year ?? 'Bouwjaar onbekend')} · ${km(item.odometer_km)} · gezien op ${shortDate(item.observed_at.slice(0, 10))}${dateState(item.observed_at.slice(0, 10), 7) ? ' · opnieuw controleren' : ''}</p>
      <p>${escape(item.comparison_note)}</p>
      <a href="auto.html?id=${encodeURIComponent(offerId(item))}#begroting">Begroting bij deze vraagprijs en tellerstand</a>
      </li>`).join('')}</ul>` : `<p>${offers === null ? 'Het advertentiebestand kon niet worden geladen.' : 'Voor deze uitvoering zijn geen gecontroleerde advertenties in de laatste import gevonden.'}</p>`}
    ${car.databaseOffers?.length ? '<h3>Gekoppelde occasions voor deze motor en dit jaar</h3><ul class="market-results">' + car.databaseOffers.map(o => `<li>${offerThumbnail(o)}<a href="${escape(o.url)}" target="_blank" rel="noopener">${escape(o.title)}</a>${o.source ? ' · ' + escape(o.source) : ''} · ${money(o.price)} · ${km(o.km)} · ${shortDate(o.date)}</li>`).join('') + '</ul>' : ''}
    <h3>Prijsvergelijking</h3>
    <div class="market-stats"><div><span>${priceLabel}</span><strong>${money(cost.price)}</strong></div>
    <div><span>Vergelijkbare vraagprijzen${modelOffers.length ? ' bij de laatste import' : ' bij eerdere prijscontrole'}${comparable.length ? ` (${comparable.length})` : ''}</span><strong>${comparable.length ? formatRange([Math.min(...comparable), Math.max(...comparable)]) : 'Onbekend'}</strong></div></div>
    ${limit != null ? `<p><strong>Maximale vraagprijs binnen je budget ${money(limit)}</strong>. ${cost.price > limit ? 'De huidige rekenprijs ligt hoger.' : ''}</p>`
      : ceiling?.status === 'none' ? '<p>Bij deze gebruikskosten past geen vraagprijs binnen je grenzen.</p>'
      : ceiling?.status === 'unknown' ? '<p>Vul de ontbrekende kosten of rente in om je maximale vraagprijs te berekenen.</p>' : ''}
    <p>${comparisonText(cost.price, comparable)}</p>
    ${modelOffers.length ? '<p class="small muted">De prijsvergelijking gebruikt hoogstens één bouwjaar verschil en een tellerstand binnen 25.000 km of 20% van de gekozen auto, afhankelijk van welke marge groter is.</p>' : ''}
    ${record?.note ? `<p>${escape(record.note)}</p>` : ''}
    <div class="market-links" aria-label="Actueel aanbod zoeken">${searchLinks(car, record, range, limit).map(([platform, url]) => `<a class="button outline" href="${escape(url)}" target="_blank" rel="noopener">Zoek op ${platform} ${icon('arrow-right')}</a>`).join('')}</div>
    ${limit != null ? '<p class="small muted">De zoeklinks gebruiken een maximumprijs. Marktplaats rondt naar beneden af op een beschikbare prijsstap.</p>' : ''}
    ${range ? `<p class="small muted">Startbereik ${formatRange(range)}. Marktplaats gebruikt ruimere prijsstappen.${record ? ' Bij de prijscontrole zijn ook advertenties buiten dit bereik bekeken.' : ''}</p>` : ''}
    ${examples.length ? `<details><summary>Eerdere prijscontrole en referenties (${examples.length})</summary><ul class="market-results">${examples.map(item => `<li>
      <div class="market-result-heading"><span>${sourceNames[item.source]}</span>${item.context ? '<span class="market-context">Ter referentie</span>' : ''}</div>
      ${offerThumbnail(item)}<p class="market-result-name"><a href="${escape(item.url)}" target="_blank" rel="noopener">${escape(item.title)}</a></p>
      <p class="market-result-data"><strong>${money(item.price)}</strong>${item.year != null ? ` · ${item.year}` : ''}${item.mileageKm != null ? ` · ${km(item.mileageKm)}` : ''}${item.location ? ` · ${escape(item.location)}` : ''}</p>
      <p class="small muted">${escape(item.note)}</p>
    </li>`).join('')}</ul><p class="small muted">De voorbeelden tonen vraagprijzen op de peildatum. Beschikbaarheid en prijs kunnen wijzigen.</p></details>` : ''}
  </div>`
}

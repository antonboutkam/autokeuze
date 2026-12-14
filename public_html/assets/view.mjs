import { cataloguePhoto } from './model-photos.mjs'
import { costFields, costInputs, dateState, fuels, riskRemaining, scenarios } from './core.mjs'
import { vehiclePhotos } from './vehicle-photos.mjs'

const int = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 })
const eur = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const cents = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' })
export const money = value => value == null ? 'Onbekend' : eur.format(value)
export const number = value => value == null ? 'Onbekend' : decimal.format(value)
export const km = value => value == null ? 'Onbekend' : `${int.format(value)} km`
export const name = car => `${car.kind === 'owned' ? 'Mijn ' : ''}${car.model.make} ${car.model.name}`
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
export const shortDate = value => value ? value.split('-').reverse().join('-') : 'Onbekend'
export const exactMoney = value => value == null ? 'Onbekend' : cents.format(value)
const priceKm = exactMoney

export function budgetLink(scenario, carId, years) {
  const query = new URLSearchParams({ scenario })
  if (carId) query.set('auto', carId)
  if (years != null) query.set('years', years)
  return `begroting.html?${query}`
}

export function vehicleLink(carId, scenario, years) {
  const query = new URLSearchParams({ id: carId, scenario })
  if (years != null) query.set('years', years)
  return `auto.html?${query}`
}
const towbar = value => value == null ? 'Onbekend' : value ? 'Aanwezig' : 'Ontbreekt'
const towLabel = { suitable: 'Geschikt', unsuitable: 'Ongeschikt', unknown: 'Onbekend' }
const condition = { used: 'Gebruikt', new: 'Nieuw', unknown: 'Conditie onbekend' }
const glyph = {
  car: '<path d="m5 17-1 0a2 2 0 0 1-2-2v-3a2 2 0 0 1 1-1.7L5 9l2-4h10l2 4 2 1.3a2 2 0 0 1 1 1.7v3a2 2 0 0 1-2 2h-1M7 17h10M5 17v2m14-2v2M5 9h14M5.5 13h2m9 0h2"/>',
  sliders: '<path d="M4 7h5m5 0h6M4 17h8m5 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="14" cy="17" r="2"/>',
  settings: '<path d="m10 3-.8 2.5L7 6.7 4.5 6l-2 3.4 1.8 1.9v2.4l-1.8 1.9 2 3.4 2.5-.7 2.2 1.2.8 2.5h4l.8-2.5 2.2-1.2 2.5.7 2-3.4-1.8-1.9v-2.4l1.8-1.9-2-3.4-2.5.7-2.2-1.2L14 3z"/><circle cx="12" cy="12.5" r="3"/>',
  trailer: '<path d="M2 5h14a2 2 0 0 1 2 2v8h-6m-4 0H2zm16 10h4M5 8h6v4H5"/><circle cx="10" cy="16" r="2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
  'arrow-right': '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 4 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  electric: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  petrol: '<path d="M3 21h12m-10 0V4h8v17M5 11h8m0 1h2a2 2 0 0 1 2 2v3a2 2 0 0 0 4 0V9l-3-3"/>',
  hybrid: '<path d="M3 20h18M6 17c0-7 4-11 13-13 0 8-4 13-11 13m-2 3 7-8"/>',
  check: '<path d="m5 12 5 5 9-10"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  gauge: '<path d="M4 18a9 9 0 1 1 16 0M12 14l4-5"/><circle cx="12" cy="15" r="1"/>',
}
export const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyph[key] ?? ''}</svg>`

function listingModelReference(offer) {
  const photo = vehiclePhotos[offer.id]
  return photo?.listingUrl && photo.listingUrl === offer.url && photo.year === offer.year ? photo : null
}

const photoId = car => car.kind === 'owned' || (car.kind === 'listing' && !listingModelReference(car)) ? car.modelId : car.id

function photoFor(car) {
  if (car.fromMarket && car.adPhoto) return car.adPhoto
  const id = photoId(car)
  const photo = vehiclePhotos[id]
  if (photo && photo.make === car.model.make && photo.model === car.model.name && photo.year === car.year) return photo
  if (car.kind !== 'example' && car.kind !== 'owned') return null
  return cataloguePhoto(car.model.make, car.model.name, car.year, car.marketBody, id)
}

function photoImage(id, photo, lazy = true) {
  if (photo.src) return `<img src="${escape(photo.src)}" referrerpolicy="no-referrer" alt="${escape(photo.description)}" ${lazy ? 'loading="lazy" ' : ''}decoding="async">`
  const url = photo.imageUrl ?? `assets/cars/${photo.asset ?? id}.webp`
  return `<img src="${escape(url)}" referrerpolicy="no-referrer" alt="${escape(photo.description)}" width="${photo.width}" height="${photo.height}" ${lazy ? 'loading="lazy" ' : ''}decoding="async">`
}

function photoCredit(photo) {
  if (photo.src) return `Advertentiefoto via <a href="${escape(photo.source)}" target="_blank" rel="noopener">${escape(photo.provider)}</a>`
  const source = `<a href="${escape(photo.source)}" title="${escape(photo.title)}" target="_blank" rel="noopener">Wikimedia Commons</a>`
  const license = `<a href="${escape(photo.licenseUrl)}" target="_blank" rel="noopener">${escape(photo.license)}</a>`
  return `Foto van ${escape(photo.author)} · ${source} · ${license}.`
}

export function offerThumbnail(offer) {
  const photo = offer.adPhoto ?? listingModelReference(offer)
  if (!photo) return ''
  const caption = photo.src ? '' : `<small>Modelfoto · ${photoCredit(photo)}</small>`
  return `<a class="offer-thumbnail" href="${escape(offer.url)}" target="_blank" rel="noopener">${photoImage(offer.id,photo)}</a>${caption}`
}

export function modelPhotoCredit(car) {
  const photo = photoFor(car)
  return photo ? `<p class="photo-credit">${photoCredit(photo)}</p>` : ''
}

function photoLabel(photo) {
  return photo.src ? 'Advertentiefoto' : photo.family ? 'Voorbeeld van de modelreeks' : photo.generation ? 'Modelfoto van deze generatie' : 'Modelfoto'
}

export function rdwPhoto(make, name, year, body) {
  const photo = cataloguePhoto(make, name, Number(year), body)
  if (!photo) return ''
  return `<figure class="rdw-model-photo">${photoImage(null, photo)}<figcaption>${photoLabel(photo)} · <a href="${escape(photo.source)}" target="_blank" rel="noopener">${escape(photo.author || 'Bron')}</a> · <a href="${escape(photo.licenseUrl)}" target="_blank" rel="noopener">${escape(photo.license)}</a></figcaption></figure>`
}

export function modelPhoto(car, detailsHref) {
  const photo = photoFor(car)
  if (!photo) {
    if (detailsHref) return ''
    const search = new URL('https://commons.wikimedia.org/wiki/Special:MediaSearch')
    search.search = new URLSearchParams({type: 'image', search: [car.model.make, car.model.name, car.year].filter(Boolean).join(' ')})
    return `<p class="photo-credit">${car.kind === 'listing' ? 'Geen advertentiefoto beschikbaar.' : 'Nog geen modelfoto beschikbaar.'} <a href="${escape(search.href)}" target="_blank" rel="noopener">Zoek modelfoto’s op Wikimedia Commons</a></p>`
  }
  const image = photoImage(photoId(car), photo)
  if (!detailsHref && photo.src) return `<figure class="detail-photo">${image}<figcaption>${photoCredit(photo)}</figcaption></figure>`
  if (!detailsHref) return `<figure class="detail-photo">${image}<figcaption><strong>${photoLabel(photo)}.</strong> ${photo.family ? 'Bouwjaar, carrosserie en uitvoering kunnen afwijken.' : photo.generation ? 'Carrosserie, uitvoering en kleur kunnen afwijken.' : `${escape(photo.description)}. Uitvoering en kleur kunnen afwijken.`}<br>${photoCredit(photo)}</figcaption></figure>`
  return `<figure class="card-photo"><a class="photo-link" href="${escape(detailsHref)}" aria-label="Details van ${escape(name(car))}">${image}</a><figcaption>${photoLabel(photo)}</figcaption></figure>`
}

export function photoTableLabel(car, { label = escape(name(car)), detailsHref } = {}) {
  const photo = photoFor(car)
  if (!photo) return label
  const caption = photo.src ? 'Advertentiefoto · ' + photo.provider : photoLabel(photo) + ' · ' + photo.author + ' · ' + photo.license
  return `<span class="table-photo-label" data-photo-caption="${escape(caption)}"${detailsHref ? ` data-photo-href="${escape(detailsHref)}" data-photo-link-label="Details van ${escape(name(car))}"` : ''}><span>${label}</span><button class="table-photo-button" type="button" aria-label="${photoLabel(photo)} van ${escape(name(car))}" aria-controls="car-photo-tooltip" aria-expanded="false">${icon('photo')}</button><template>${photoImage(photoId(car),photo,false)}</template></span>`
}

export function card(row, selected, dataset) {
  const { car, cost, tow } = row
  const owned = car.kind === 'owned'
  const actual = row.actual
  const detailsHref = vehicleLink(car.id, row.scenario)
  const fuel = car.model.fuel
  const fuelIcon = fuel === 'phev' ? 'hybrid' : ['diesel', 'lpg'].includes(fuel) ? 'petrol' : fuel
  const dated = dateState(car.checkedAt, dataset.staleAfterDays)
  const caveats = [cost.overBorrow && 'Boven leenlimiet', cost.residualMismatch && 'Restwaarde op referentiebasis', cost.taxMismatch && 'MRB voor andere provincie', dated && `Peildatum ${dated.toLowerCase()}`].filter(Boolean)
  return `<article class="car-card">${modelPhoto(car, detailsHref)}
    <div class="card-head"><span class="fuel-pill ${fuel}">${icon(fuelIcon)} ${escape(fuels[fuel] ?? car.model.fuelLabel ?? 'Onbekend')}</span><span class="record-type">${owned ? 'Mijn auto' : car.kind === 'listing' ? 'Advertentie' : car.fromDatabase ? 'RDW-profiel' : 'Voorbeeld'}</span></div>
    <h3>${escape(name(car))}</h3>
    <p class="trim" title="${escape(car.trim ?? car.model.trim)}">${escape(car.trim ?? car.model.trim ?? 'Uitvoering onbekend')}</p>
    <p class="car-meta">${condition[car.condition]} <span>·</span> ${car.year ?? 'Bouwjaar onbekend'} <span>·</span> ${km(car.mileageKm)}${owned && car.odometerDate ? ` <span>·</span> ${shortDate(car.odometerDate)}` : ''}</p>
    <div class="card-specs"><div><span>${owned ? actual?.price == null ? 'Geschatte startwaarde' : 'Betaalde aanschafprijs' : cost.trialPrice ? 'Eigen proefprijs' : car.kind === 'listing' ? 'Vraagprijs' : 'Aanschafprijs'}</span><strong>${money(actual?.price ?? cost.price)}</strong></div><div><span>Geremd trekgewicht</span><strong>${towWeight(car, 'brakedKg', tow.braked)}</strong></div></div>
    <div class="towing-status"><span class="dot ${tow.status}"></span>${towLabel[tow.status]} bij ${kg(tow.minimum)}${tow.brakeType === 'unknown' ? ' (rem onbekend)' : tow.brakeType === 'unbraked' ? ' ongeremd' : ' geremd'}${car.kind === 'example' ? ' · modelindicatie' : ''} · Trekhaak ${towbar(car.towbar).toLowerCase()}</div>
    <div class="card-cost"><div><span>${owned ? 'Begrote gebruikskosten' : 'Gebruikskosten'}</span><strong>${money(cost.monthly)} ${cost.monthly == null ? '' : '<small>/ maand</small>'}</strong></div><div><span>${actual ? 'Bekende uitgaven p/m' : 'Maanduitgaven'}</span><b>${money(actual ? actual.monthly : cost.cash)}</b></div></div>
    ${car.fromDatabase || row.showRunning ? `<p class="small">Rijden en bezit excl. aanschaf en financiering: <strong>${money(cost.running)}${cost.running == null ? '' : ' / maand'}</strong></p>` : ''}
    ${row.targetPrice ? `<p class="small">Om de ${escape(row.targetPrice.name)} in gebruikskosten te evenaren mag deze auto maximaal <strong>${money(row.targetPrice.amount)}</strong> kosten.</p>` : ''}
    ${row.focusDifference != null ? `<p class="small">T.o.v. de Focus: <strong>${Math.abs(row.focusDifference) < 0.5 ? 'gelijk' : money(Math.abs(row.focusDifference)) + (row.focusDifference < 0 ? ' minder' : ' meer')} per maand</strong></p>` : ''}
    ${row.ceiling?.status === 'limited' ? `<p class="small"><strong>Max. vraagprijs ${money(row.ceiling.price)}</strong>${cost.price > row.ceiling.price ? ' · rekenprijs hoger' : ''}</p>`
      : row.ceiling?.status === 'none' ? '<p class="small">Geen ruimte binnen je budget</p>'
      : row.ceiling?.status === 'unknown' ? '<p class="small">Max. vraagprijs nog onbekend</p>' : ''}
    ${caveats.length ? `<p class="card-caveat">${icon('info')}${caveats.join(' · ')}</p>` : ''}
    <div class="card-actions"><a class="text-button" href="${escape(detailsHref)}" aria-label="Details van ${escape(name(car))}">Details ${icon('arrow-right')}</a><button type="button" class="button select-car" data-action="select" data-id="${escape(car.id)}" aria-pressed="${selected}" aria-label="${escape(name(car))} meenemen in vergelijking">${icon(selected ? 'check' : 'plus')} Vergelijk</button></div>
  </article>`
}

const costRows = [
  ['Startwaarde en financiering', [
    ['Aanschafprijs of huidige waarde', c => money(c.price)], ['Bijkomende aankoopkosten opgenomen', c => money(c.extras)], ['Waarde bij aanvang incl. aankoopkosten', c => money(c.purchase)],
    ['Eigen inleg', c => money(c.contribution)], ['Benodigd leenbedrag', c => money(c.principal)], ['Afsluitkosten bij aanvang', c => money(c.loan?.fee)],
    ['Te betalen bij aanvang', c => money(c.initialCash)], ['Maandtermijn lening (rente en aflossing)', c => priceKm(c.loan?.payment)],
    ['Overige leningkosten per maand', c => c.loan ? priceKm(c.monthlyFee) : 'Onbekend'], ['Totale terugbetaling lening', c => priceKm(c.loan?.totalRepaid)],
    ['Totale rentekosten lening', c => priceKm(c.loan?.interest)], ['Totale terugbetaling inclusief leningkosten', (c, s) => priceKm(c.loan == null ? null : c.loan.totalRepaid + c.loan.fee + c.monthlyFee * s.loanMonths)],
    ['Rentekosten binnen de gebruiksperiode', c => priceKm(c.loan?.paidInterest)], ['Bijkomende leningkosten binnen de gebruiksperiode', c => priceKm(c.financeFees)],
    ['Resterende lening bij verkoop', c => priceKm(c.loan?.balance)],
  ]],
  ['Maandelijkse kasuitgaven', [
    ['Brandstof en stroom', c => money(c.energy)], ['Onderhoud, reparaties en banden', c => money(c.maintenance)],
    ['Motorrijtuigenbelasting', c => money(c.tax)], ['Verzekering', c => money(c.insurance)],
    ['Maanduitgaven tijdens de looptijd', c => c.principal === 0 ? `${money(c.cash)} (geen lening)` : money(c.cash)],
    ['Maanduitgaven na aflossing', c => money(c.running)],
  ]],
  ['Economische gebruikskosten', [
    ['Geschatte restwaarde', c => `${money(c.residual)}${c.residualMismatch ? ' (referentieraming)' : ''}`],
    ['Verkoopopbrengst na aflossing restschuld', c => money(c.saleNet)], ['Afschrijving incl. bijkomende aankoopkosten', c => money(c.depreciation)],
    ['Totale gebruikskosten', c => money(c.total)], ['Gebruikskosten per maand', c => money(c.monthly)], ['Gebruikskosten per kilometer', c => priceKm(c.perKm)],
  ]],
]

export function sourcesList(sources, dataset) {
  if (!sources?.length) return '<p>Bronnen onbekend.</p>'
  return `<ul class="sources">${sources.map(source => {
    const expired = dateState(source.checkedAt, dataset.staleAfterDays)
    const title = escape(source.title)
    return `<li>${source.url ? `<a href="${escape(source.url)}" target="_blank" rel="noopener">${title}</a>` : title}<small>Peildatum ${shortDate(source.checkedAt)}${expired && source.checkedAt ? ` · ${expired}` : ''}${source.note ? ` · ${escape(source.note)}` : ''}</small></li>`
  }).join('')}</ul>`
}

const list = values => values?.length ? `<ul>${values.map(value => `<li>${escape(value)}</li>`).join('')}</ul>` : ''
const values = rows => `<dl class="stat-list">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`
const kg = weight => weight == null ? 'Onbekend' : `${int.format(weight)} kg`

function towWeight(car, field, fallback) {
  const range = car.towRanges?.[field]
  if (range?.[0] != null && range[1] != null && range[0] !== range[1]) return number(range[0]) + '–' + kg(range[1])
  return kg(fallback)
}

function riskInfo(car, settings) {
  const risk = riskRemaining(car, settings.annualKm)
  return `<p><strong>Kilometerband met indicatief hoger kostenrisico</strong> ${risk ? `${km(risk.from)} tot ${km(risk.to)}${risk.model ? ' (modelindicatie)' : ''}` : 'Onbekend'}.</p>
    ${risk ? `<p>${risk.past ? 'De auto heeft de bovenkant van de band bereikt.' : risk.remaining ? `Nog ${km(risk.remaining[0])} tot ${km(risk.remaining[1])} tot de onder- en bovenkant.` : 'Resterende afstand onbekend.'} ${risk.years ? `Geschatte tijd ${number(risk.years[0])} tot ${number(risk.years[1])} jaar.` : 'Resterende tijd onbekend.'}</p>` : ''}
    <p>${escape(car.verified?.riskNote ?? car.model.specs?.riskNote ?? 'Dit is een indicatie voor onderhoud en reparaties. De levensduur kan hier sterk van afwijken.')}</p>
    ${car.model.attention ? `<p>${escape(car.model.attention)}</p>` : ''}`
}

const editableFields = ['price', 'litersPer100Km', 'startupPetrolPer100Km', 'kwhPer100Km', 'maintenanceMonthly', 'taxMonthly', 'insuranceMonthly', 'residualValue']

export function vehicleSummary(row, dataset) {
  const { car, cost, scenario, settings } = row
  const input = costInputs(car, scenario)
  const dated = dateState(car.checkedAt, dataset.staleAfterDays)
  const caveats = [
    cost.overBorrow && `Het benodigde bedrag overschrijdt de ingestelde leenlimiet van ${money(settings.maxBorrow)}. De financieringsberekening is indicatief.`,
    cost.taxMismatch && `De MRB-raming is voor ${cost.taxBasis}. Vul het bedrag voor jouw provincie in.`,
    cost.residualMismatch && `De gebruikte restwaarde is geraamd voor ${input.residualYears != null ? `${number(input.residualYears)} jaar` : 'een onbekende periode'} en ${input.residualAnnualKm != null ? `${km(input.residualAnnualKm)} per jaar` : 'een onbekend jaarkilometrage'}${input.residualOdometer != null ? `, met een eindstand van ${km(input.residualOdometer)}` : ''}. De uitkomst is voorlopig. Vul hieronder een passende restwaarde in.`,
  ].filter(Boolean)
  return `<div class="vehicle-summary-copy">
    <div class="detail-intro"><span class="fuel-pill ${car.model.fuel}">${escape(fuels[car.model.fuel] ?? car.model.fuelLabel ?? 'Onbekend')}</span><span>${car.kind === 'owned' ? 'Mijn auto' : car.kind === 'listing' ? 'Advertentie' : car.fromDatabase ? 'RDW-profiel' : 'Hypothetisch voorbeeld'} · ${condition[car.condition]}</span></div>
    <p>${escape(car.trim ?? car.model.trim ?? 'Uitvoering onbekend')} · ${car.year ?? 'Bouwjaar onbekend'} · ${km(car.mileageKm)}${car.comparisonBasis === 'as_purchased' ? ' bij aankoop' : ''}</p>
    <p class="small muted">Peildatum ${shortDate(car.checkedAt)}${car.checkedAt && dated ? ` · ${dated}` : ''}</p>
    ${car.url ? `<p><a href="${escape(car.url)}" target="_blank" rel="noopener">Bekijk advertentie</a>${car.location ? ` · ${escape(car.location)}` : ''}${car.availability ? ` · Beschikbaarheid ${escape(car.availability)}` : ''}</p>` : ''}
    ${car.history?.purchase != null ? `<p>Aangeschaft op ${shortDate(car.history.from)} voor ${exactMoney(car.history.purchase)}.</p>` : ''}
    ${car.model.fit ? `<p>${escape(car.model.fit)}</p>` : ''}
    ${car.technicalLink ? `<p><a href="${escape(car.technicalLink)}">Bekijk de technische RDW-uitvoeringen</a></p>` : ''}
    ${cost.trialPrice ? '<p>Deze begroting gebruikt je proefprijs voor een RDW-profiel.</p>' : ''}
    ${caveats.length ? `<div class="detail-alert">${list(caveats)}</div>` : ''}
    <div class="detail-totals"><div><span>Gebruikskosten per maand</span><strong>${money(cost.monthly)}</strong></div><div><span>Maanduitgaven</span><strong>${money(cost.cash)}</strong></div><div><span>Per kilometer</span><strong>${priceKm(cost.perKm)}</strong></div></div>
    </div>${modelPhoto(car)}`
}

export function vehicleDetails(row, dataset, override) {
  const { car, cost, tow, scenario, settings } = row
  const input = costInputs(car, scenario, undefined, settings)
  const isLpg = car.model.fuel === 'lpg'
  const brakeLabel = tow.brakeType === 'unknown' ? 'rem onbekend' : tow.brakeType === 'unbraked' ? 'ongeremd' : 'geremd'
  const tech = car.model.rdwTechnical
  const specs = tech ? values([
    ['Commerciële uitvoering', escape(tech.commercial_trim || 'Onbekend')],
    ['Cilinderinhoud', car.model.fuel === 'electric' ? 'Volledig elektrisch' : tech.displacement_cc > 0 ? number(tech.displacement_cc) + ' cm³' : 'Onbekend'],
    ['Vermogen verbrandingsmotor (RDW-gemiddelde)', tech.combustion_kw > 0 ? number(tech.combustion_kw) + ' kW' : '—'],
    ['Elektrisch vermogen (RDW-gemiddelde)', tech.electric_kw > 0 ? number(tech.electric_kw) + ' kW' : '—'],
    ...(tech.scope === 'variant' ? [['RDW-variantcode', escape(tech.variant_code || 'Onbekend')],
      ['RDW-uitvoeringscode', escape(tech.version_code || 'Onbekend')], ['Typegoedkeuring', escape(tech.approval || 'Onbekend')]] : []),
  ]) : ''
  return `${tech ? '<h3>Motor en uitvoering</h3>' + specs : ''}<h3>Caravan of aanhanger</h3>
    ${values([['Beoordeling bij minimaal ' + kg(tow.minimum) + ' (' + brakeLabel + ')', towLabel[tow.status]], ['Geremd trekgewicht', towWeight(car, 'brakedKg', tow.braked)], ['Ongeremd trekgewicht', towWeight(car, 'unbrakedKg', tow.unbraked)], ['Trekhaak', towbar(car.towbar)]])}
    ${car.kind === 'listing' && tow.weight == null && tow.modelWeight != null ? `<p>De modelreferentie vermeldt ${kg(tow.modelWeight)} ${brakeLabel}. Bij dit exemplaar wacht het trekgewicht op controle.</p>` : ''}
    ${list(car.model.towNote)}
    <p>Controleer toegestaan trekgewicht, kogeldruk, trekhaak en rijbewijs voor de combinatie. <a href="https://www.rdw.nl/paginas/gegevens-op-het-kentekenbewijs" target="_blank" rel="noopener">RDW</a> · <a href="https://www.rijksoverheid.nl/documenten/vraag-en-antwoord/rijbewijs/met-welk-rijbewijs-mag-ik-een-motorvoertuig-met-aanhangwagen-besturen" target="_blank" rel="noopener">Rijksoverheid</a></p>
    ${costRows.map(([group, rows]) => `<h3>${group}</h3>${values(rows.map(([label, format]) => [label, format(cost, settings)]))}`).join('')}
    <p>${car.purchaseCosts?.length ? `In de aankoopkosten zitten ${car.purchaseCosts.map(item => `${escape(item.label)} (${money(item.amount)})`).join(', ')}.` : 'De dataset vermeldt geen bijkomende aankoopkosten. In de berekening staat hiervoor € 0.'}</p>
    <p>${cost.alreadyOwned ? 'Bij doorrijden gebruiken we de huidige waarde voor afschrijving en rekenen we € 0 voor nieuwe financiering.'
      : `${cost.loan?.balance > 0 ? `Bij verkoop na ${cost.months} maanden resteert ${priceKm(cost.loan.balance)} schuld.` : cost.principal === 0 ? 'Met deze eigen inleg is geen lening nodig.' : cost.loan ? 'Aan het eind van de gebruiksperiode is de lening afgelost.' : 'De financiering kan pas worden berekend met een aankoopprijs en een rente.'} ${settings.apr != null ? `Rekenvoorbeeld bij ${number(settings.apr)}% per jaar en ${settings.loanMonths} maanden.` : ''}`}</p>
    <h3>Gebruikte aannames</h3>
    ${values([
      ['Afstand in de gebruiksperiode', km(cost.distance)],
      ...(cost.measuredEnergy ? [['Brandstofkosten per km uit betalingen', priceKm(car.observedCosts.energyPerKm)]]
        : [[isLpg ? 'LPG-verbruik per 100 km' : 'Brandstofverbruik per 100 km', cost.fuelUse == null ? 'Onbekend' : `${number(cost.fuelUse)} l`],
          [car.comparisonBasis === 'as_purchased' && settings.petrolPriceOverride == null ? 'Geschatte literprijs uit de betaalde kilometerkosten' : isLpg ? 'LPG-prijs per liter' : 'Brandstofprijs per liter', priceKm(cost.fuelPrice)]]),
      ...(isLpg ? [['Benzine naast LPG per 100 km', cost.startupPetrolUse == null ? 'Onbekend' : `${number(cost.startupPetrolUse)} l`], ['Benzineprijs per liter', priceKm(settings.petrolPrice)]] : []),
      ['Stroomverbruik auto per 100 km', cost.powerUse == null ? 'Onbekend' : `${number(cost.powerUse)} kWh`], ['Laadverlies', settings.chargingLoss == null ? 'Onbekend' : `${number(settings.chargingLoss)}%`],
      ['Gemiddelde stroomprijs per kWh', priceKm(cost.powerPrice)], ['MRB-grondslag', `${escape(cost.taxBasis)}${settings.taxYear && cost.taxBasis !== 'Eigen bedrag' ? ` · ${escape(settings.taxYear)}` : ''}`],
    ])}
    <p>${escape(dataset.semantics?.[scenario])}</p>
    ${list([...new Set([...(car.assumptions ?? []), ...(car.model.assumptions ?? []), ...(car.uncertainties ?? [])])])}
    <p class="small muted">${escape(dataset.exclusions)}</p>
    <details class="adjustment"><summary>Aannames aanpassen voor dit scenario</summary><form id="adjust-form">
      <p>Laat een veld leeg om de datasetwaarde te gebruiken. Je aanpassingen blijven in deze browser.</p>
      <div class="fields dialog-grid">${editableFields.filter(field => field !== 'litersPer100Km' || car.model.fuel !== 'electric').filter(field => field !== 'startupPetrolPer100Km' || isLpg).filter(field => field !== 'kwhPer100Km' || ['electric', 'phev'].includes(car.model.fuel)).map(field => {
        const [label, unit, max] = costFields[field]
        const fieldLabel = isLpg && field === 'litersPer100Km' ? 'LPG-verbruik' : label
        const original = field === 'price' && car.kind === 'listing' ? car.price : input[field]
        return `<label>${fieldLabel}<span class="unit-input"><input type="number" step="any" min="0" max="${max}" name="${field}" value="${override?.[field] ?? ''}" placeholder="${original == null ? 'Onbekend' : number(original)}"><span>${unit}</span></span></label>`
      }).join('')}</div><button class="button accent" type="submit">Aannames opslaan</button>
    </form></details>
    <h3>Kilometerstand en risico</h3>${riskInfo(car, settings)}
    ${car.kind === 'listing' ? `<h3>Advertentiebronnen</h3>${sourcesList([{ title: 'Advertentie', url: car.url, checkedAt: car.checkedAt }, ...car.sources], dataset)}` : ''}
    <h3>Modelbronnen</h3>${sourcesList(car.model.sources, dataset)}`
}

export function comparison(groups, all) {
  if (!groups.length) return '<p class="empty">Klik bij één of meer auto’s op <strong>Vergelijk</strong> om hier hun kosten naast elkaar te zien.</p>'
  const columns = groups.flatMap(group => group.rows)
  const summaries = groups.map(({ rows }) => {
    const row = rows.find(entry => entry.scenario === 'realistic') ?? rows[0]
    return { row, colspan: rows.length, detailsHref: vehicleLink(row.car.id, row.scenario) }
  })
  const summary = summaries.map(({ row, detailsHref }) => {
    return `<article class="compare-tile">${modelPhoto(row.car, detailsHref)}<div class="compare-tile-content"><h3>${escape(name(row.car))}</h3><span>${scenarios[row.scenario]} · Gebruikskosten per maand</span><strong>${money(row.cost.monthly)}</strong><a class="text-button" href="${escape(detailsHref)}" aria-label="Details van ${escape(name(row.car))}">Bekijk details ${icon('arrow-right')}</a></div></article>`
  }).join('')
  const rows = [...costRows, ['Gegevens en onzekerheden', [
    ['Geremd trekgewicht', (c, s, row) => kg(row.tow.braked)], ['Ongeremd trekgewicht', (c, s, row) => kg(row.tow.unbraked)], ['Beoordeling trekgewicht', (c, s, row) => towLabel[row.tow.status]], ['Trekhaak', (c, s, row) => towbar(row.car.towbar)],
    ['Binnen maximale lening', c => c.principal == null ? 'Onbekend' : c.overBorrow ? 'Nee' : 'Ja'],
    ['MRB-basis', c => `${escape(c.taxBasis)}${c.taxMismatch ? ' (andere provincie)' : ''}`],
  ]]]
  return `<div class="compare-tiles">${summary}</div>
    <div class="table-scroll" tabindex="0" role="region" aria-label="Vergelijkingstabel, horizontaal scrollbaar"><table>
      <caption class="sr-only">Kosten en geschiktheid per geselecteerde auto</caption>
      ${all ? `<colgroup span="1"></colgroup>${groups.map(group => `<colgroup span="${group.rows.length}"></colgroup>`).join('')}` : ''}
      <thead><tr><th scope="col"${all ? ' rowspan="2"' : ''}>Kostenpost</th>${summaries.map(({ row, colspan, detailsHref }) => `<th scope="${all ? 'colgroup' : 'col'}" colspan="${colspan}">${photoTableLabel(row.car, { detailsHref })}</th>`).join('')}</tr>
      ${all ? `<tr>${columns.map(row => `<th scope="col">${scenarios[row.scenario]}</th>`).join('')}</tr>` : ''}</thead>
      ${rows.map(([group, groupRows]) => `<tbody><tr class="table-group"><th scope="rowgroup" colspan="${columns.length + 1}">${group}</th></tr>${groupRows.map(([label, format]) => `<tr><th scope="row">${label}</th>${columns.map(row => `<td>${format(row.cost, row.settings, row)}</td>`).join('')}</tr>`).join('')}</tbody>`).join('')}
    </table></div>`
}

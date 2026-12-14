import { motorLabel, motorLink } from './rdw-motor.mjs'
import { rdwMassBand } from './rdw-finance.mjs'

import { listingPhoto, loadListingPhotos } from './listing-photos.mjs'

let pending
function snapshot() {
  pending ??= fetch('data/comparison.json').then(response => {
    if (!response.ok) throw new Error('De vergelijkingsdatabase is niet beschikbaar.')
    return response.json()
  })
  return pending
}

export const databaseId = id => typeof id === 'string' && /^(motor-|stock-)/.test(id)

export function comparedDatabaseIds() {
  try {
    const ids = JSON.parse(sessionStorage.getItem('autokeuze.comparison.v1'))?.selected
    return Array.isArray(ids) ? ids.filter(databaseId) : []
  } catch { return [] }
}

export async function databaseCars(ids = null) {
  const wanted = ids == null ? null : new Set(ids.filter(databaseId))
  if (wanted?.size === 0) return []
  const [data, photos] = await Promise.all([snapshot(), loadListingPhotos()])
  const byModel = new Map()
  for (const record of data.offers) {
    const offer = {...record, adPhoto: listingPhoto(photos, record)}
    const id = 'motor-' + offer.motor + '-' + offer.year
    if (!byModel.has(id)) byModel.set(id, [])
    byModel.get(id).push(offer)
  }
  const sources = [{title: 'RDW · gekentekende voertuigen', checkedAt: data.date, url: 'https://opendata.rdw.nl/d/m9d7-ebf2'},
    {title: 'RDW · brandstofgegevens', checkedAt: data.date, url: 'https://opendata.rdw.nl/d/8ys7-d773'}]
  const cars = []
  for (const [key, make, name, motor, years] of data.motors) {
    const [fuel, cc, combustion, electric, body] = motor
    const trim = motorLabel(motor)
    for (const [year, count, mass, liters, kwh, brakedMin, brakedMax, unbrakedMin, unbrakedMax, brakedKnown, unbrakedKnown] of years) {
      const id = 'motor-' + key + '-' + year
      const offers = byModel.get(id) ?? []
      if (wanted && !wanted.has(id) && !offers.some(o => wanted.has(o.id))) continue
      const coverage = brakedKnown != null && unbrakedKnown != null ? {brakedKg: brakedKnown, unbrakedKg: unbrakedKnown, total: count} : null
      const towNote = coverage ? ` Trekgewicht ingevuld bij ${brakedKnown.toLocaleString('nl-NL')} registraties geremd en ${unbrakedKnown.toLocaleString('nl-NL')} ongeremd.` : ''
      const model = {id, make, name, trim, fuel, sources, checkedAt: data.date,
        fit: 'RDW-profiel op basis van ' + count.toLocaleString('nl-NL') + ' registraties. Gewicht en testverbruik komen uit de meest geregistreerde technische variant van dit jaar. Onderhoud, verzekering en restwaarde zijn ramingen.' + towNote,
        rdwTechnical: {scope: 'group', displacement_cc: cc, combustion_kw: combustion, electric_kw: electric},
        specs: {brakedKg: (!coverage || brakedKnown === count) && brakedMin === brakedMax ? brakedMin : null, unbrakedKg: (!coverage || unbrakedKnown === count) && unbrakedMin === unbrakedMax ? unbrakedMin : null},
        rdwProfile: {year, fuel, massBand: rdwMassBand(mass), liters, kwh}}
      const base = {id, motorKey: key, registrations: count, modelId: id, model, fromDatabase: true, kind: 'example', year, condition: 'used', marketBody: body,
        checkedAt: data.date, databaseOffers: offers, technicalLink: motorLink(make, name, motor, year),
        towCoverage: coverage, towRanges: {brakedKg: [brakedMin,brakedMax], unbrakedKg: [unbrakedMin,unbrakedMax]}}
      if (!wanted || wanted.has(id)) cars.push(base)
      for (const o of offers) if (!wanted || wanted.has(o.id)) {
        cars.push({...base, kind: 'listing', id: o.id, fromMarket: true, adPhoto: o.adPhoto, trim: o.title,
          price: o.price, mileageKm: o.km, url: o.url, checkedAt: o.date, availability: 'aangeboden op controledatum',
          verified: {brakedKg:o.braked, unbrakedKg:o.unbraked}, sources: [{title: o.source ?? "Occasion", url: o.url, checkedAt: o.date}], towCoverage: null, towRanges: null})
      }
    }
  }
  return cars
}

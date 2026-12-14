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
  return snapshotCars(data, photos, wanted)
}

export function snapshotCars(data, photos = {}, wanted = null) {
  const cars = []
  const byModel = new Map()
  for (const record of data.offers) {
    const offer = {...record, adPhoto: listingPhoto(photos, record)}
    if (offer.vehicle) {
      const v = offer.vehicle
      if (typeof v.image === 'string' && v.image.startsWith('https://')) {
        offer.adPhoto = {src: v.image, provider: offer.source, source: offer.url, description: offer.title}
      }
      if (!offer.motor) {
        if (!wanted || wanted.has(offer.id)) {
          const model = {make:v.make, name:v.model, trim:v.trim, fuel:v.fuel, fuelLabel:v.fuelLabel,
            fit:'De aanbieder vermeldt deze prijs en kilometerstand. Een eenduidig RDW-kostenprofiel ontbreekt. Verbruik, belasting en trekgewicht staan open.'}
          cars.push(stockCar({model, year:offer.year, fromDatabase:true, condition:'used'}, offer))
        }
        continue
      }
    }
    const id = 'motor-' + offer.motor + '-' + offer.year
    if (!byModel.has(id)) byModel.set(id, [])
    byModel.get(id).push(offer)
  }
  const sources = [{title: 'RDW · gekentekende voertuigen', checkedAt: data.date, url: 'https://opendata.rdw.nl/d/m9d7-ebf2'},
    {title: 'RDW · brandstofgegevens', checkedAt: data.date, url: 'https://opendata.rdw.nl/d/8ys7-d773'}]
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
        cars.push(stockCar(base, o))
      }
    }
  }
  return cars
}

function stockCar(base, offer) {
  const model = base.model
  const referenced = offer.vehicle && offer.motor
  return {...base, model: referenced ? {...model, fit:model.fit + ' Dit is een kostenreferentie op basis van de advertentiekenmerken. Het kenteken is onbevestigd.'} : model,
    kind:'listing', id:offer.id, fromMarket:true, adPhoto:offer.adPhoto, trim:offer.title,
    price:offer.price, mileageKm:offer.km, url:offer.url, checkedAt:offer.date, availability:'aangeboden op controledatum',
    verified:{brakedKg:offer.braked, unbrakedKg:offer.unbraked}, sources:[{title:offer.source, url:offer.url, checkedAt:offer.date}],
    towCoverage:null, towRanges:null}
}

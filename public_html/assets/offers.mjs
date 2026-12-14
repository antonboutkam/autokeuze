import { listingPhoto, loadListingPhotos } from './listing-photos.mjs'

const platforms = new Map([
  ['Marktplaats', 'marktplaats.nl'], ['AutoScout24', 'autoscout24.nl'],
])

export async function loadOffers() {
  try {
    const [response, photos, checks] = await Promise.all([
      fetch('data/market-listings.json', { cache: 'no-cache' }),
      loadListingPhotos(),
      fetch('data/offer-checks.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    ])
    if (!response.ok) return null
    const feed = await response.json()
    return Array.isArray(feed.listings) ? feed.listings.filter(validOffer).map(item => ({ ...item, adPhoto: listingPhoto(photos, item), check: checks?.[offerId(item)] })) : null
  } catch { return null }
}

export function validOffer(item) {
  const host = platforms.get(item?.source)
  if (!host || item.status !== 'active' || !Number.isFinite(item.price_eur) || item.price_eur <= 0 ||
      typeof item.vehicle_id !== 'string' || typeof item.title !== 'string' ||
      (item.year != null && (!Number.isInteger(item.year) || item.year < 1880 || item.year > 2200)) ||
      (item.odometer_km != null && (!Number.isFinite(item.odometer_km) || item.odometer_km < 0)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.observed_at)) return false
  try {
    const url = new URL(item.url)
    return url.protocol === 'https:' && [host, 'www.' + host].includes(url.hostname)
  } catch { return false }
}

export function offerId(item) {
  // The detail URL identifies a listing independently of its position in the feed.
  const slug = new URL(item.url).pathname.split('/').filter(Boolean).pop()
  const id = item.source === 'Marktplaats' ? /^[ma]\d+/i.exec(slug)?.[0]
    : /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.exec(slug)?.[0]
  return 'aanbod-' + item.source + '-' + (id ?? slug)
}

export function resolveOffers(offers, cars) {
  const models = new Map(cars.filter(car => car.kind === 'example').map(car => [car.id, car]))
  return (offers ?? []).filter(item => models.has(item.vehicle_id)).map(item => {
    const base = models.get(item.vehicle_id)
    const check = item.check?.vehicle_id === base.id ? item.check : null
    return { kind: 'listing', fromMarket: true, id: offerId(item), modelId: base.id, adPhoto: item.adPhoto, model: base.model, marketBody: base.marketBody,
      price: item.price_eur, year: item.year, mileageKm: item.odometer_km, condition: item.condition ?? base.condition, trim: item.title,
      verified: check?.weights, towbar: check?.towbar, sources: check ? [{
        title: 'RDW · controle van deze advertentie', url: check.source, checkedAt: check.checked_on, note: check.note,
      }] : [],
      url: item.url, checkedAt: item.observed_at.slice(0, 10), availability: 'actief op controledatum', uncertainties: [item.comparison_note, check?.note].filter(Boolean) }
  })
}

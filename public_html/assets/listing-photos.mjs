const imageHosts = new Map([
  ['Marktplaats', 'images.marktplaats.com'], ['AutoScout24', 'prod.pictures.autoscout24.net'],
  ['AutoTrack', 'cdn.autotrack.nl'], ['Autocoach', 'cdn.autocoach.nl'],
])

let pending
export function loadListingPhotos() {
  pending ??= fetch('data/listing-photos.json', {cache: 'no-cache'})
    .then(r => r.ok ? r.json() : {}).catch(() => ({}))
  return pending
}

export function listingPhoto(index, offer) {
  const src = offer.image ?? index?.[offer.url]
  if (typeof src !== 'string') return null
  try {
    const url = new URL(src)
    if (url.protocol !== 'https:' || url.host !== imageHosts.get(offer.source) || url.username || url.password) return null
    return {src, provider: offer.source, source: offer.url, description: 'Advertentiefoto van ' + offer.title}
  } catch { return null }
}

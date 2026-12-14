import { listingPhoto } from './listing-photos.mjs'
import { escape, money, km, offerThumbnail } from './view.mjs'

const https = value => {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? escape(u.href) : null }
  catch { return null }
}

export async function showSearchReport(car, section) {
  if (car.kind !== 'example' || !/^[a-f0-9]{16}$/.test(car.motorKey ?? '')) return
  const response = await fetch('data/uitvoering-zoekwerk/' + car.motorKey + '.json', {cache:'no-cache'})
  if (!response.ok) return
  const report = await response.json()
  if (report.motor !== car.motorKey) return
  const steps = report.steps
  const photo = steps.foto?.photo
  const rows = []
  if (photo && https(photo.imageUrl) && https(photo.source) && https(photo.licenseUrl) && !document.querySelector('.detail-photo img')) {
    rows.push(`<figure class="detail-photo"><img loading="lazy" src="${https(photo.imageUrl)}" referrerpolicy="no-referrer" alt="${escape(photo.description)}"><figcaption>Voorbeeld van de modelreeks · <a href="${https(photo.source)}">${escape(photo.author || 'Wikimedia Commons')}</a> · <a href="${https(photo.licenseUrl)}">${escape(photo.license)}</a></figcaption></figure>`)
  }
  for (const [source,label] of [['mp','Marktplaats'],['as24','AutoScout24']]) {
    const s = steps[source]
    rows.push(`<h3>${label}</h3>`)
    if (!s) { rows.push('<p>Nog niet doorzocht.</p>'); continue }
    rows.push(`<p>${escape(s.checked.slice(0,10))} · ${s.ok ? `${s.pages} pagina(’s), ${s.inspected} resultaten bekeken.` : 'Zoeken mislukt. Deze stap staat nog open.'}</p>`)
    if (!s.ok) continue
    const links = s.candidates.filter(c => https(c.url)).map(c => {
      const offer = {...c, source:label}
      offer.adPhoto = listingPhoto(null,offer)
      const photo = offer.adPhoto ? offerThumbnail(offer) + ' ' : ''
      return `<li>${photo}<a href="${https(c.url)}" target="_blank" rel="noopener">${escape(c.title)}</a> · ${money(c.price_eur)} · ${escape(c.year ?? 'bouwjaar onbekend')} · ${km(c.odometer_km)} · ${c.verified ? 'RDW-match bevestigd' : 'uitvoering te controleren'}</li>`
    })
    rows.push(links.length ? '<ul>'+links.join('')+'</ul>' : '<p>Geen passende kandidaat op de bekeken pagina’s.</p>')
  }
  section.innerHTML = '<h2>Zoekresultaten voor deze motoruitvoering</h2>'+rows.join('')
  section.hidden = false
}

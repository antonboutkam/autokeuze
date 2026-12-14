// Use the same price, financing and ownership calculations as the browser.
import {readFileSync} from 'node:fs'
import {activeSettings, calculateCost, defaultSettings, resolveCars, towing} from '../public_html/assets/core.mjs'
import {readDataset} from '../public_html/assets/dataset.mjs'
import {snapshotCars} from '../public_html/assets/comparison-db.mjs'
import {offerId, resolveOffers, validOffer} from '../public_html/assets/offers.mjs'

const read = file => JSON.parse(readFileSync(new URL('../public_html/data/' + file, import.meta.url)))
const {dataset, errors} = readDataset(read('cars.json'))
if (errors.length) throw Error(errors.join('\n'))
const source = read('comparison.json')
let checks = {}
try { checks = read('offer-checks.json') }
catch (error) { if (error.code !== 'ENOENT') throw error }
const market = read('market-listings.json').listings.filter(validOffer).map(o => ({...o, check:checks[offerId(o)]}))
const candidates = [...resolveOffers(market, resolveCars(dataset)), ...snapshotCars(source).filter(c => c.kind === 'listing')]
const active = activeSettings(defaultSettings(dataset), dataset, 'realistic')
const unique = new Map(candidates.map(car => [car.url, car]))
const ranked = [...unique.values()].map(car => ({car, cost:calculateCost(car, 'realistic', active)}))
const priced = ranked.filter(r => Number.isFinite(r.cost.monthly)).sort((a,b) => a.cost.monthly - b.cost.monthly)
console.log(`${source.motors.length} RDW-uitvoeringen, ${unique.size} unieke advertenties, waarvan ${priced.length} met berekenbare maandkosten.`)
console.log(`Realistisch scenario: ${active.annualKm} km per jaar, ${active.years} jaar. Goedkoopste advertenties qua gebruikskosten:`)
for (const {car,cost} of priced.slice(0,5)) {
  console.log(`  € ${Math.round(cost.monthly)}/mnd · € ${car.price} aanschaf · ${car.model.make} ${car.model.name} (${car.year}) · ${car.url}`)
}
const caravan = priced.find(({car}) => towing(car, 900, 'braked').status === 'suitable')
if (caravan) {
  const {car, cost} = caravan
  console.log(`Met bevestigd trekgewicht van minimaal 900 kg geremd: € ${Math.round(cost.monthly)}/mnd · € ${car.price} aanschaf · ${car.model.make} ${car.model.name} (${car.year}) · ${car.url}`)
}

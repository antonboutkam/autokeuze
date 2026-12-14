import { databaseCars, comparedDatabaseIds } from './comparison-db.mjs'
import { mountTowingControls } from './towing-controls.mjs'
import { loadOffers, offerId, resolveOffers, validOffer } from './offers.mjs'
import { activeSettings, defaultSettings, normalizeSettings, resolveCars, riskRemaining, scenarios, towing } from './core.mjs'
import { bridgeOutcome, monthDifference, phase, repairOutcome, requiredSale } from './decision.mjs'
import { keys, loadAdjustments, loadDataset } from './saved-data.mjs'
import { escape, km, money, name, number } from './view.mjs'

const form = document.querySelector('#choices')
const f = form.elements
const status = document.querySelector('#status')
const results = document.querySelector('#results')
const store = key => { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } }
const numeric = field => Number.isFinite(f[field].valueAsNumber) ? f[field].valueAsNumber : null
const yearMonth = (date, offset) => {
  const d = new Date(date.getFullYear(), date.getMonth() + offset, 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
const query = new URLSearchParams(location.search)
function snapshot() {
  try {
    const data = JSON.parse(new URLSearchParams(location.hash.slice(1)).get('keuze'))
    return data?.version === 1 && data.form && typeof data.form === 'object' ? data : null
  } catch { return null }
}

try {
  const presetResponse = await fetch('data/keuzes.json', {cache: 'no-cache'}).catch(() => null)
  const presets = presetResponse?.ok ? await presetResponse.json().catch(() => []) : []
  const presetList = Array.isArray(presets) ? presets : []
  const chosen = presetList.find(item => item.id === query.get('config'))
  if (query.has('config') && !chosen) throw new Error('Deze opgeslagen configuratie ontbreekt.')
  const saved = snapshot() ?? chosen
  const nav = document.querySelector('#presets')
  for (const preset of presetList) {
    const link = document.createElement('a')
    link.className = 'button outline'
    link.href = 'scenario.html?' + new URLSearchParams({config: preset.id})
    link.textContent = preset.label
    nav.append(link)
  }
  nav.hidden = !nav.childElementCount
  const [{ dataset }, offers] = await Promise.all([loadDataset(store), loadOffers()])
  const baseCars = resolveCars(dataset).filter(car => car.kind !== 'owned')
  const present = new Map((offers ?? []).map(offer => [offerId(offer), offer]))
  const records = new Map(present)
  for (const offer of Array.isArray(saved?.offers) ? saved.offers : []) {
    if (validOffer(offer)) records.set(offerId(offer), offer)
  }
  const additional = await databaseCars([...comparedDatabaseIds(), query.get('car'), saved?.form?.car, saved?.form?.other])
  const cars = [...baseCars, ...resolveOffers([...records.values()], baseCars), ...additional]
  if (!cars.length) throw new Error('Voeg eerst een kandidaat toe aan de dataset.')
  const base = normalizeSettings(saved ? saved.settings : store(keys.settings), defaultSettings(dataset))
  const adjustments = saved ? loadAdjustments(() => saved.adjustments) : loadAdjustments(store)
  for (const select of [f.car, f.other]) {
    for (const car of cars) select.add(new Option([name(car), car.trim ?? car.model.trim, car.year].filter(Boolean).join(' · '), car.id))
  }
  f.other.selectedIndex = Math.min(1, cars.length - 1)
  const now = new Date()
  f.start.value = yearMonth(now, 0)
  f.end.value = yearMonth(now, Math.round(base.years * 12))
  f.switchMonth.value = '2027-08' > f.start.value ? '2027-08' : yearMonth(now, 8)
  for (const key of ['annualKm', 'downPayment', 'loanMonths']) f[key].value = base[key]
  f.apr.value = base.apr ?? ''
  const limits = ['maxPurchase', 'maxBorrow', 'maxMonthly', 'maxEconomicMonthly']
  for (const key of limits) f[key].value = base[key] ?? ''
  const chargingKeys = ['homeShare', 'workShare', 'fastShare', 'homePrice', 'workPrice', 'publicPrice', 'fastPrice']
  for (const key of chargingKeys) f[key].value = base[key] ?? ''
  if (query.has('car')) f.car.value = query.get('car')
  if (Object.hasOwn(scenarios, query.get('scenario'))) f.scenario.value = query.get('scenario')
  if (saved) {
    for (const control of f) {
      if (!control.name || !Object.hasOwn(saved.form, control.name)) continue
      if (control.type === 'checkbox') control.checked = saved.form[control.name] === true
      else control.value = String(saved.form[control.name] ?? '')
    }
  }
  const setTowingControls = mountTowingControls(document.querySelector('#knaus-controls'))
  const prefs = store(keys.towing)
  const savedWeight = saved?.form?.minTow
  const minimum = savedWeight != null && savedWeight !== '' ? Number(savedWeight) : prefs?.minTow
  setTowingControls(Number.isInteger(minimum) && minimum >= 0 && minimum <= 100000 ? minimum : dataset.minTow,
    saved?.form?.brakeType ?? prefs?.brakeType)
  const carFor = field => cars.find(car => car.id === f[field].value)
  const override = car => adjustments.get(car.id)?.[f.scenario.value] ?? {}
  function draw() {
    const mode = f.mode.value
    for (const group of form.querySelectorAll('[data-for], [data-except]')) {
      group.hidden = group.dataset.for ? !group.dataset.for.split(' ').includes(mode) : group.dataset.except === mode
    }
    const rentEnabled = mode !== 'repair' && f.rent.checked
    document.querySelector('#rent-details').hidden = !rentEnabled
    const invalid = [...f].find(control => control.willValidate && !control.closest('[hidden]') && !control.validity.valid)
    const car = carFor('car'), other = carFor('other')
    const fit = vehicle => {
      const weight = numeric('minTow')
      if (!vehicle || weight == null || !f.minTow.validity.valid) return 'Onbekend'
      const status = towing(vehicle, weight, f.brakeType.value).status
      return { suitable: 'Voldoet', unsuitable: 'Onvoldoende', unknown: 'Onbekend' }[status] + ' bij ' + weight + ' kg'
    }
    const fitText = ['Trekgewicht gewenste auto: ' + fit(car)]
    if (mode === 'bridge') fitText.push('Tijdelijke auto: ' + fit(other))
    document.querySelector('#knaus-fit').textContent = fitText.join(' · ')
    const charging = Object.fromEntries(chargingKeys.map(k => [k, numeric(k) ?? (k.endsWith('Share') ? 0 : null)]))
    const budgetLimits = Object.fromEntries(limits.map(key => [key, numeric(key)]))
    const settings = activeSettings({ ...base, ...charging, ...budgetLimits, annualKm: numeric('annualKm'), downPayment: numeric('downPayment'),
      apr: numeric('apr'), loanMonths: numeric('loanMonths') }, dataset, f.scenario.value)
    const usesCharger = item => ['electric', 'phev'].includes(item.model.fuel)
    function run(item, duration, price, sale, options = settings, alreadyInstalled = false) {
      const cost = phase(item, f.scenario.value, options, duration, price, sale, override(item))
      if (!usesCharger(item)) return cost
      const install = options.homeShare > 0 && !alreadyInstalled ? numeric('install') : 0
      const fees = numeric('chargeFees') ?? 0
      const total = cost.total != null && install != null ? cost.total + install + fees * duration : null
      return { ...cost, install, total, monthly: total == null ? null : total / duration,
        initialCash: cost.initialCash == null || install == null ? null : cost.initialCash + install,
        cash: cost.cash == null ? null : cost.cash + fees }
    }
    const error = message => { results.textContent = message }
    if (!car || !other) return error('Selecteer de auto’s uit de actieve dataset. Een gedeelde link kan een lokaal toegevoegde auto bevatten.')
    if (charging.homeShare + charging.workShare + charging.fastShare > 100) return error('De laadaandelen mogen samen maximaal 100% zijn.')
    if (invalid) return error('Controleer de gemarkeerde waarden en verplichte velden.')
    let months = monthDifference(f.start.value, f.end.value)
    if (mode === 'end') {
      if (car.mileageKm == null || numeric('endKm') == null || numeric('endKm') <= car.mileageKm)
        return error('Vul een verwachte eindstand boven de bekende aankooptellerstand (' + km(car.mileageKm) + ') in.')
      months = Math.max(1, Math.round((numeric('endKm') - car.mileageKm) * 12 / settings.annualKm))
    }
    if (!(months >= 1 && months <= 360)) return error('Kies een rekenperiode van 1 tot 360 maanden.')
    const rental = !rentEnabled ? 0 : numeric('trips') == null || numeric('tripCost') == null ? null : numeric('trips') * numeric('tripCost')
    const cashDown = mode === 'repair' ? settings.downPayment + (numeric('currentValue') ?? 0) : settings.downPayment
    const direct = run(car, months, numeric('price'), numeric('residual'), { ...settings, downPayment: cashDown })
    const rows = []
    const notes = []
    const row = (label, value) => rows.push([label, money(value)])
    row('Koopprijs gewenste auto', direct.price)
    row('Eigen geld bij aankoop incl. afsluitkosten en laadinstallatie', direct.initialCash)
    row('Benodigde lening', direct.principal)
    row('Maanduitgaven bij aanvang incl. eventuele lening', direct.cash)
    if (usesCharger(car) || (['bridge','repair'].includes(mode) && usesCharger(other))) {
      if (settings.homeShare > 0 && numeric('install') == null) notes.push('Vul de installatiekosten in om thuisladen mee te rekenen.')
      if (settings.workShare > 0 && settings.workPrice == null) notes.push('Vul je tarief op het werk in om de laadkosten te bepalen.')
    }
    if (usesCharger(car) && direct.install > 0 && direct.powerUse > 0 && settings.publicPrice != null && settings.homePrice != null && settings.chargingLoss != null) {
      const yearlyKwh = direct.powerUse / (1 - settings.chargingLoss / 100) * settings.annualKm / 100
      const saved = yearlyKwh * settings.homeShare / 100 * (settings.publicPrice - settings.homePrice)
      notes.push(saved > 0 ? 'Installatie terugverdiend in circa ' + number(direct.install / saved) + ' jaar bij vervanging van laden aan de buurtpaal.' : 'Bij deze tarieven levert thuisladen geen energiebesparing in euro’s op.')
    }
    if (direct.needsSale) notes.push('Vul een eindwaarde in die past bij deze gebruiksduur en tellerstand voor een volledig totaal.')
    if (direct.overBorrow || (settings.maxPurchase != null && direct.purchase > settings.maxPurchase) ||
        (settings.maxMonthly != null && direct.cash > settings.maxMonthly) ||
        (settings.maxEconomicMonthly != null && direct.monthly > settings.maxEconomicMonthly))
      notes.push('De gewenste auto overschrijdt ten minste één ingestelde budgetgrens.')
    const risk = riskRemaining(car, settings.annualKm)
    if (risk) notes.push('Indicatie van verhoogde onderhoudskosten volgens de dataset: ' + km(risk.from) + ' tot ' + km(risk.to) + '. Dit is geen voorspelde sloopstand.')
    if (car.mileageKm != null) notes.push('Verwachte eindstand na ' + months + ' maanden: ' + km(car.mileageKm + direct.distance) + '.')
    if (mode === 'bridge') {
      const firstMonths = monthDifference(f.start.value, f.switchMonth.value)
      if (!(firstMonths > 0 && firstMonths < months)) return error('De wisselmaand moet tussen de start- en eindmaand liggen.')
      const temp = run(other, firstMonths, numeric('otherPrice'), numeric('otherSale'))
      const released = temp.initialCash != null && temp.saleNet != null
        ? settings.downPayment - temp.initialCash + temp.saleNet + (numeric('extraSavings') ?? 0) : null
      const next = released == null ? null : run(car, months - firstMonths, numeric('laterPrice') ?? direct.price,
        numeric('laterSale'), { ...settings, downPayment: Math.max(0, released) }, usesCharger(other))
      const route = bridgeOutcome(direct, temp, next, rental)
      row('Direct kopen · totale gebruikskosten', direct.total)
      row('Tijdelijke auto · gebruikskosten tot wissel', temp.total)
      row('Openstaande lening tijdelijke auto bij verkoop', temp.loan?.balance)
      row('Beschikbaar bij overstap na aflossing', released)
      if (released < 0) notes.push('Er is extra geld nodig om de tijdelijke lening bij de overstap af te lossen.')
      row('Lening voor opvolger', next?.principal)
      if (rentEnabled) row('Vervangende trekauto tijdens tussenperiode', rental)
      row('Tijdelijke auto en daarna opvolger · totale kosten', route.total)
      row('Gemiddelde kosten per maand via tijdelijke auto', route.total == null ? null : route.total / months)
      row('Meerkosten tijdelijke route over dezelfde periode', route.difference)
      if (other.mileageKm != null) notes.push('Tellerstand tijdelijke auto bij overstap: ' + km(other.mileageKm + temp.distance) + '.')
      const threshold = requiredSale(temp.price, sale => {
        const first = run(other, firstMonths, numeric('otherPrice'), sale)
        if (first.initialCash == null || first.saleNet == null) return null
        const contribution = Math.max(0, settings.downPayment - first.initialCash + first.saleNet + (numeric('extraSavings') ?? 0))
        const later = run(car, months - firstMonths, numeric('laterPrice') ?? direct.price, numeric('laterSale'), { ...settings, downPayment: contribution }, usesCharger(other))
        return bridgeOutcome(direct, first, later, rental).difference
      })
      row('Minimale verkoopopbrengst tijdelijke auto voor gelijke of lagere kosten', threshold)
      if (threshold > temp.price) notes.push('Voor deze uitkomst zou de tijdelijke auto meer moeten opbrengen dan de koopprijs.')
      if (threshold == null) notes.push('Met de huidige invoer kan geen omslagpunt voor de verkoopprijs worden bepaald.')
      notes.push('Vul beide verkoopopbrengsten in voor hun eigen verkoopmoment. Een negatief verschil is een besparing. Gewone maanduitgaven worden uit het maandinkomen betaald.')
    } else if (mode === 'repair') {
      const value = numeric('currentValue'), bill = numeric('repairBill')
      const downtime = (numeric('days') ?? 0) * (numeric('dailyRent') ?? 0)
      const held = { ...other, purchaseCosts: [] }
      const retained = run(held, months, value, numeric('otherSale'), { ...settings, downPayment: value ?? 0 })
      if (value == null) retained.total = null
      const repair = repairOutcome(direct, retained, bill, downtime)
      row('Vervangen · kosten over dezelfde periode', direct.total)
      row('Repareren en doorrijden incl. stilstand', repair.total)
      row('Maximale reparatieprijs om voordeliger uit te komen', repair.limit)
      if (value != null && bill != null && repair.limit != null && direct.price != null && direct.residual != null && retained.residual != null) {
        const repairedStart = numeric('repairedValue') ?? value
        let first = null
        for (let m = 1; m <= months; m++) {
          const fraction = m / months
          const alt = run(car, m, direct.price, direct.price + fraction * (direct.residual - direct.price), { ...settings, downPayment: cashDown })
          const keep = run(held, m, value, repairedStart + fraction * (retained.residual - repairedStart), { ...settings, downPayment: value })
          const interim = repairOutcome(alt, keep, bill, downtime)
          if (interim.total != null && alt.total != null && interim.total <= alt.total) { first = m; break }
        }
        notes.push(first == null ? 'Repareren wordt binnen deze periode bij de aangenomen waardedaling geen maand voordeliger.' :
          'Repareren is bij de aangenomen waardedaling voor het eerst even duur of voordeliger na ' + first + ' maand(en), circa ' + km(first * settings.annualKm / 12) + '.')
        notes.push('Voor tussenliggende maanden verandert de verkoopwaarde gelijkmatig tussen de begin- en eindwaarde. De aflossing en rente volgen de lening.')
      }
      notes.push('Een negatieve reparatiegrens betekent dat vervangen al bij € 0 reparatiekosten voordeliger is.')
    } else {
      const total = direct.total == null || rental == null ? null : direct.total + rental
      row('Totale gebruikskosten', total)
      row('Gemiddelde gebruikskosten per maand', total == null ? null : total / months)
      if (rentEnabled) {
        row('Vervangend vervoer caravanritten', rental)
        const cashWithRent = direct.cash != null && rental != null ? direct.cash + rental / months : null
        row('Maandbudget incl. reservering voor caravanhuur', cashWithRent)
        if (settings.maxMonthly != null && cashWithRent > settings.maxMonthly)
          notes.push('Inclusief reservering voor de caravanritten liggen je maanduitgaven boven de ingestelde grens.')
      }
      if (settings.maxEconomicMonthly != null && total != null && total / months > settings.maxEconomicMonthly)
        notes.push('De gemiddelde kosten inclusief caravanritten overschrijden je ingestelde maximum.')
      const buffer = numeric('savings') == null || direct.initialCash == null ? null : numeric('savings') - direct.initialCash
      row('Buffer direct na aankoop', buffer)
      row('Buffer na één extra tegenvaller', buffer == null || numeric('shock') == null ? null : buffer - numeric('shock'))
      notes.push('De tegenvaller komt boven op het gewone onderhoud. Een negatieve buffer geeft aan hoeveel geld je tekortkomt.')
    }
    if (direct.trialPrice) notes.push('De aankoopprijs van de gewenste auto is je eigen proefprijs voor een RDW-profiel.')
    notes.push('Uitgangspunten: ' + km(settings.annualKm) + '/jaar · ' + (settings.apr == null ? 'rente onbekend' : number(settings.apr) + '% rente') + ' · ' + number(settings.homeShare) + '% thuisladen.')
    results.innerHTML = '<h2>Uitkomst</h2><dl class="decision-values">' + rows.map(([l,v]) => '<div><dt>' + escape(l) + '</dt><dd>' + escape(v) + '</dd></div>').join('') + '</dl>' + notes.map(n => '<p>' + escape(n) + '</p>').join('')
  }
  form.addEventListener('input', draw)
  form.addEventListener('submit', event => event.preventDefault())
  document.querySelector('#share').addEventListener('click', async () => {
    const values = Object.fromEntries([...f].filter(c => c.name && (c.type !== 'radio' || c.checked)).map(c => [c.name, c.type === 'checkbox' ? c.checked : c.value]))
    const relevant = [...adjustments].filter(([id]) => [f.car.value, f.other.value].includes(id))
    const url = new URL(location.href)
    const usedIds = [f.car.value, ...(['bridge','repair'].includes(f.mode.value) ? [f.other.value] : [])]
    const offersInChoice = usedIds.filter(id => records.has(id)).map(id => records.get(id))
    url.hash = new URLSearchParams({ keuze: JSON.stringify({ version: 1, form: values, settings: base, adjustments: relevant, offers: offersInChoice }) })
    history.replaceState(null, '', url)
    try { await navigator.clipboard.writeText(url.href); status.textContent = 'Configuratielink gekopieerd.' }
    catch { status.textContent = 'Kopieer de configuratielink uit de adresbalk.' }
  })
  status.textContent = 'Bedragen uit de dataset zijn schattingen. Je kunt koopprijzen en opbrengsten hier zelf invullen.'
  if (chosen && !snapshot()) status.textContent = chosen.note || status.textContent
  if (Array.isArray(saved?.offers) && saved.offers.length) status.textContent += ' De advertentiegegevens zijn bewaard op hun peildatum.'
  if (Array.isArray(saved?.offers) && saved.offers.some(offer => validOffer(offer) && !present.has(offerId(offer)))) {
    status.textContent += ' Een van deze advertenties ontbreekt inmiddels in de actuele selectie.'
  }
  form.hidden = false
  results.hidden = false
  draw()
} catch(error) { status.textContent = 'Kon de vergelijking niet openen. ' + error.message }

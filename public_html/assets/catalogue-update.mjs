// Values shipped before the December market review. An imported price is updated
// only if the previous price, its provenance and the vehicle identity still match.
const oldNotes = [
  "Brede indicatieve eigen scenario-aanname, geen offerte of gecontroleerde advertentie; verifieer bij aankoop.",
  "Indicatieve vraagprijsband voor circa 225.000 km. Onderhoudshistorie, APK en staat kunnen het bedrag sterk beïnvloeden.",
  "Raming rond de vraagprijs van de Corolla Active in Emmen.",
  "Raming rond de vraagprijs van het handgeschakelde TS-exemplaar in Deventer.",
  "Raming rond de vraagprijs van de vijfzits Comfort in Leiderdorp.",
  "Middenwaarde is de vraagprijs van het zeldzame LPG-exemplaar in Leek. De band is een schatting bij schaars vergelijkbaar aanbod.",
  "Duitse bruto vraagprijs in het middenscenario. De invoerreserve komt er apart bij."
]
const oldPrices = {
  "honda_jazz_2014_14": [6000, 7000, 8400, 0, []],
  "kia_ceed_sw_2019_10": [12300, 14500, 17400, 0, []],
  "kia_ceed_sw_2020_10_gt": [14900, 17500, 21000, 0, []],
  "skoda_octavia_2018_16tdi": [8900, 10500, 12600, 0, []],
  "toyota_auris_ts_2018_hybrid": [14000, 16500, 19800, 0, []],
  "toyota_prius_wagon_2015": [11000, 13000, 15600, 0, []],
  "hyundai_kona_2020_64": [16200, 19000, 22800, 0, []],
  "mg_zs_2022_standard": [15700, 18500, 22200, 0, []],
  "mg4_2023_64": [17800, 21000, 25200, 0, []],
  "kia_niro_ev_2023_648": [23000, 27000, 32400, 0, []],
  "tesla_model3_2021_pana": [19100, 22500, 27000, 0, []],
  "mg4_2026_premium_new": [28900, 34000, 40800, 0, []],
  "ford_focus_wagon_2010_18": [2500, 3250, 4000, 1, ["focus_18_markt"]],
  "toyota_corolla_ts_2020_18": [15500, 17950, 19500, 2, ["corolla_ts_emmen"]],
  "mazda6_sportbreak_2018_145": [17000, 19895, 21500, 3, ["mazda6_ts_deventer"]],
  "dacia_jogger_2022_ecog": [14000, 15735, 18000, 4, ["jogger_comfort_markt"]],
  "volvo_245_1983_lpg": [17000, 23900, 27000, 5, ["volvo_245_leek"]],
  "vw_id4_2021_pro_performance_import": [20500, 23380, 25500, 6, ["id4_2021_de"]],
}
const oldChargingShares = {"home": 0.6, "public_ac": 0.3, "fast_dc": 0.1, "status": "assumption", "note": "Aanpasbare mix; thuisladen is niet bevestigd. Aandelen moeten optellen tot 1."}
const oldElectricity = {
  home: {"unit": "EUR/kWh", "status": "estimate", "values": {"optimistic": 0.22, "realistic": 0.32, "pessimistic": 0.45}, "source_ids": [], "assumptions": "Illustratieve leveringstarieven inclusief belastingen; persoonlijk contract onbekend."},
  public_ac: {"unit": "EUR/kWh", "status": "estimate", "values": {"optimistic": 0.35, "realistic": 0.55, "pessimistic": 0.75}, "source_ids": ["fuel2"], "assumptions": "Scenario, tarieven verschillen per paal, aanbieder en laadpas."},
  fast_dc: {"unit": "EUR/kWh", "status": "estimate", "values": {"optimistic": 0.49, "realistic": 0.69, "pessimistic": 0.95}, "source_ids": [], "assumptions": "Illustratie inclusief mogelijk laadpastoelage; controleer provider."},
}
const oldQualityNote = "Alle prijzen, onderhoud, verzekering, belasting en restwaarde zijn indicatieve scenario-inschattingen; er zijn geen actuele occasionadvertenties, persoonlijke verzekeringspremies of koerslijsttaxaties gecontroleerd. De modelbronnen onderbouwen het bestaan en enkele specificaties, niet deze prijsramingen."
const revision = '2026-12-14'
const newModelId = 'toyota_aygo_2010_10_comfort'

function equal(left, right) {
  if (left === right) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && equal(left[key], right[key]))
}

export function updateCatalogue(source, bundled) {
  if (!source || bundled?.catalogue_revision !== revision || source.catalogue_revision
    || source.dataset_title !== bundled.dataset_title || !Array.isArray(source.vehicle_examples)
    || !source.sources || !source.general_settings) return source

  const byId = new Map(bundled.vehicle_examples.map(car => [car.id, car]))
  const sources = { ...source.sources }
  function includeSources(ids) {
    if (ids.some(id => !bundled.sources[id] || (sources[id] && !equal(sources[id], bundled.sources[id])))) return false
    for (const id of ids) sources[id] = bundled.sources[id]
    return true
  }

  const models = source.vehicle_examples.map(car => {
    const current = byId.get(car?.id)
    const previous = oldPrices[car?.id]
    if (!Array.isArray(previous) || !current || !equal(car.identification, current.identification)) return car
    const [optimistic, realistic, pessimistic, note, source_ids] = previous
    const before = { unit: 'EUR', status: 'estimate', values: { optimistic, realistic, pessimistic }, source_ids, assumptions: oldNotes[note] }
    const after = current.costs.purchase_price
    if (!equal(car.costs?.purchase_price, before) || !includeSources(after.source_ids)) return car
    return { ...car, costs: { ...car.costs, purchase_price: after } }
  })

  // Extend the complete bundled catalogue. A deliberately smaller import stays small.
  const ids = new Set(models.map(car => car?.id))
  const extra = byId.get(newModelId)
  if (extra && !ids.has(newModelId) && Object.keys(oldPrices).every(id => ids.has(id))) {
    const refs = [...extra.identification.source_ids, ...extra.towing.source_ids, ...extra.aging_risk.source_ids,
      ...Object.values(extra.costs).flatMap(field => field.source_ids ?? [])]
    if (includeSources(refs)) models.push(extra)
  }

  const settings = { ...source.general_settings }
  if (equal(settings.charging_shares, oldChargingShares)) settings.charging_shares = bundled.general_settings.charging_shares
  if (settings.electricity_prices) {
    const rates = { ...settings.electricity_prices }
    for (const [mode, before] of Object.entries(oldElectricity)) {
      const after = bundled.general_settings.electricity_prices[mode]
      if (equal(rates[mode], before) && includeSources(after.source_ids)) rates[mode] = after
    }
    settings.electricity_prices = rates
  }
  const updated = { ...source, catalogue_revision: revision, vehicle_examples: models, general_settings: settings, sources }
  if (source.provenance_and_quality?.price_note === oldQualityNote) {
    updated.provenance_and_quality = { ...source.provenance_and_quality, price_note: bundled.provenance_and_quality.price_note }
  }
  return updated
}

import { validRdwProfile } from './rdw-finance.mjs'
import { provinces, scenarios, validateDataset } from './core.mjs'
import { readHistory, withObservedCosts } from './history.mjs'

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const fuelMap = new Map([['petrol', 'petrol'], ['diesel', 'diesel'], ['lpg', 'lpg'], ['hybrid_petrol', 'hybrid'], ['hybrid', 'hybrid'], ['electric', 'electric'], ['phev', 'phev'], ['plug_in_hybrid', 'phev']])
const towbar = value => value === true || value === 'present' ? true : value === false || value === 'absent' ? false : null
const textList = (...values) => values.filter(value => typeof value === 'string' && value.trim())

// Keep the source JSON intact for future schema additions and round-trip export.
export function readDataset(raw) {
  const errors = []
  const error = (path, message) => errors.push(`${path} ${message}`)
  if (!isObject(raw)) return { errors: ['Het JSON-bestand moet één datasetobject bevatten.'] }
  if (typeof raw.schema_version !== 'string' || !/^1\.\d+\.\d+$/.test(raw.schema_version)) {
    return { errors: ['schema_version moet 1.x.x zijn. Gebruik de versie in de meegeleverde dataset.'] }
  }
  if (raw.currency != null && raw.currency !== 'EUR') error('currency', 'moet EUR zijn.')
  for (const key of ['vehicle_examples', 'listings']) {
    if (!Array.isArray(raw[key])) error(key, 'moet een lijst zijn.')
  }
  for (const key of ['general_settings', 'sources']) {
    if (!isObject(raw[key])) error(key, 'moet een object zijn.')
  }
  if (errors.length) return { errors }
  const mappedSources = new Map()
  for (const [id, source] of Object.entries(raw.sources)) {
    if (!isObject(source)) { error(`sources.${id}`, 'moet een bronobject zijn.'); continue }
    mappedSources.set(id, { title: source.title, url: source.url, checkedAt: source.accessed_on, note: source.note })
  }
  const sourcesFor = (path, ...collections) => {
    const ids = new Set()
    for (const collection of collections) {
      if (collection == null) continue
      if (!Array.isArray(collection)) { error(path, 'source_ids moet een lijst zijn.'); continue }
      for (const id of collection) {
        if (mappedSources.has(id)) ids.add(id)
        else error(path, `verwijst naar onbekende bron ${String(id)}.`)
      }
    }
    return [...ids].map(id => mappedSources.get(id))
  }
  const scenariosFor = (path, original, fallbackFuel) => {
    if (original == null) return {}
    if (!isObject(original)) { error(path, 'moet een kostenobject zijn.'); return {} }
    const map = {
      purchase_price: ['price', 'EUR'],
      maintenance_repair_tires: ['maintenanceMonthly', 'EUR/year', 12],
      motor_vehicle_tax: ['taxMonthly', 'EUR/year', 12],
      insurance: ['insuranceMonthly', 'EUR/year', 12],
      residual_value: ['residualValue', 'EUR'],
      petrol_consumption: [fallbackFuel === 'lpg' ? 'startupPetrolPer100Km' : 'litersPer100Km', 'L/100_km'],
      electricity_consumption: ['kwhPer100Km', 'kWh/100_km_vehicle'],
      consumption: fallbackFuel === 'electric' ? ['kwhPer100Km', 'kWh/100_km_vehicle'] : ['litersPer100Km', 'L/100_km'],
    }
    const result = Object.fromEntries(Object.keys(scenarios).map(key => [key, {}]))
    for (const [input, [output, unit, divisor = 1]] of Object.entries(map)) {
      const field = original[input]
      if (field == null) continue
      if (!isObject(field) || field.unit !== unit || !isObject(field.values)) {
        error(`${path}.${input}`, `heeft eenheid ${unit} en een scenario-object values nodig.`)
        continue
      }
      for (const key of Object.keys(scenarios)) {
        if (!Object.hasOwn(field.values, key)) continue
        const value = field.values[key]
        if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) error(`${path}.${input}.values.${key}`, 'moet een getal vanaf 0 of null zijn.')
        else result[key][output] = value == null ? null : value / divisor
      }
    }
    for (const input of Object.values(result)) {
      if (original.motor_vehicle_tax?.status === 'exempt' && input.taxMonthly === 0) {
        input.taxByProvince = Object.fromEntries(provinces.map(province => [province, 0]))
      }
      if (original.residual_reference?.years != null) input.residualYears = original.residual_reference.years
      if (original.residual_reference?.annual_km != null) input.residualAnnualKm = original.residual_reference.annual_km
      if (original.residual_reference?.odometer_at_sale_km != null) input.residualOdometer = original.residual_reference.odometer_at_sale_km
    }
    return result
  }
  const costNotes = costs => Object.values(costs ?? {}).flatMap(field => textList(field?.assumptions))
  const riskSpec = (risk, path) => {
    const band = risk?.higher_cost_odometer_band_km
    if (band == null) return { riskNote: risk?.explanation }
    if (Array.isArray(band) && band.length === 2) return { riskKm: { from: band[0], to: band[1] }, riskNote: risk.explanation }
    if (isObject(band) && band.from != null && band.to != null) return { riskKm: { from: band.from, to: band.to }, riskNote: risk.explanation }
    error(path, 'moet twee kilometerstanden bevatten, als lijst of als object met from en to.')
    return { riskNote: risk?.explanation }
  }
  const modelById = new Map()
  const models = []
  const cars = []
  raw.vehicle_examples.forEach((entry, index) => {
    const path = `vehicle_examples[${index}]`
    if (!isObject(entry) || !isObject(entry.identification)) { error(path, 'heeft een identification-object nodig.'); return }
    const { identification: ident, towing, aging_risk: risk, costs } = entry
    const fuel = fuelMap.get(ident.powertrain)
    const model = {
      id: entry.id, make: ident.make, name: ident.model, trim: ident.variant, fuel,
      rdwTechnical: isObject(entry.rdw_technical) ? entry.rdw_technical : undefined,
      rdwProfile: validRdwProfile(entry.rdw_profile, fuel) ? entry.rdw_profile : undefined, checkedAt: entry.checked_on ?? raw.as_of_date,
      specs: { brakedKg: towing?.braked_kg, unbrakedKg: towing?.unbraked_kg, ...riskSpec(risk, `${path}.aging_risk.higher_cost_odometer_band_km`) },
      fit: entry.practical_fit, attention: risk?.attention_points, towNote: textList(towing?.notes, towing?.braked_unknown_reason, towing?.unbraked_unknown_reason),
      sources: sourcesFor(path, ident.source_ids, towing?.source_ids, risk?.source_ids, ...Object.values(costs ?? {}).map(item => item?.source_ids)),
      assumptions: [...new Set(costNotes(costs))], scenarios: scenariosFor(`${path}.costs`, costs, fuel),
    }
    modelById.set(model.id, model)
    models.push(model)
    if (entry.record_type !== 'hypothetical_example') error(`${path}.record_type`, 'moet hypothetical_example zijn.')
    cars.push({ id: entry.id, modelId: entry.id, kind: 'example', marketBody: typeof ident.body === 'string' ? ident.body : undefined, year: ident.model_year, condition: ident.condition, mileageKm: ident.purchase_odometer_km,
      towbar: towbar(towing?.towbar_presence), purchaseCosts: purchaseCosts(entry.purchase_costs, `${path}.purchase_costs`), checkedAt: model.checkedAt })
  })

  function purchaseCosts(value, path) {
    if (value == null) return undefined
    if (!Array.isArray(value)) { error(path, 'moet een lijst zijn.'); return undefined }
    return value.map(cost => ({ label: cost?.label, amount: cost?.amount_eur }))
  }

  if (raw.owned_vehicles != null && !Array.isArray(raw.owned_vehicles)) error('owned_vehicles', 'moet een lijst zijn.')
  if (Array.isArray(raw.owned_vehicles)) raw.owned_vehicles.forEach((entry, index) => {
    const path = `owned_vehicles[${index}]`
    if (!isObject(entry) || !modelById.has(entry.base_vehicle_id)) {
      error(path, 'heeft een geldig basismodel nodig.')
      return
    }
    const model = cars.find(car => car.id === entry.base_vehicle_id)
    let history
    try {
      if (entry.actual_costs != null) [history] = readHistory({ schemaVersion: 1, cars: [entry.actual_costs] })
    } catch (reason) { error(`${path}.actual_costs`, reason.message) }
    const costs = entry.forecast_costs
    if (entry.comparison_basis != null && !['keep', 'as_purchased'].includes(entry.comparison_basis)) {
      error(`${path}.comparison_basis`, 'moet keep of as_purchased zijn.')
    }
    cars.push(withObservedCosts({ id: entry.id, modelId: entry.base_vehicle_id, kind: 'owned', condition: 'used', year: model.year,
      comparisonBasis: entry.comparison_basis ?? 'keep',
      mileageKm: entry.odometer_km, odometerDate: entry.odometer_checked_on, checkedAt: entry.checked_on,
      verified: { brakedKg: entry.towing?.braked_kg, unbrakedKg: entry.towing?.unbraked_kg },
      towbar: towbar(entry.towing?.towbar_presence),
      scenarios: scenariosFor(`${path}.forecast_costs`, costs, modelById.get(entry.base_vehicle_id).fuel),
      assumptions: costNotes(costs),
    }, history))
  })

  raw.listings.forEach((entry, index) => {
    const path = `listings[${index}]`
    if (!isObject(entry)) { error(path, 'moet een advertentieobject zijn.'); return }
    if (entry.record_type !== 'verified_listing') error(`${path}.record_type`, 'moet verified_listing zijn.')
    if (entry.overrides != null && !isObject(entry.overrides)) error(`${path}.overrides`, 'moet een object zijn.')
    const override = entry.overrides ?? {}
    const model = modelById.get(entry.base_vehicle_id)
    const listingCondition = entry.condition ?? cars.find(car => car.id === entry.base_vehicle_id)?.condition
    const registration = entry.first_registration_date
    const dateValid = registration == null || (typeof registration === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(registration) && Number.isFinite(Date.parse(registration)) && new Date(registration).toISOString().slice(0, 10) === registration)
    if (!dateValid) error(`${path}.first_registration_date`, 'moet een kalenderdatum (JJJJ-MM-DD) zijn.')
    const verifiedTow = override.towing?.verified === true ? override.towing : null
    cars.push({ id: entry.id, modelId: entry.base_vehicle_id, kind: 'listing', url: entry.url, availability: entry.availability,
      condition: listingCondition, year: dateValid && registration ? Number(registration.slice(0, 4)) : undefined,
      trim: entry.advertised_variant, price: entry.asking_price_eur, mileageKm: entry.odometer_km, location: entry.location, checkedAt: entry.checked_on,
      purchaseCosts: purchaseCosts(entry.purchase_costs, `${path}.purchase_costs`), towbar: towbar(verifiedTow?.towbar_presence ?? entry.towbar_presence),
      verified: { brakedKg: verifiedTow?.braked_kg, unbrakedKg: verifiedTow?.unbraked_kg, ...riskSpec(override.aging_risk, `${path}.overrides.aging_risk.higher_cost_odometer_band_km`) },
      sources: sourcesFor(path, entry.source_ids, override.towing?.source_ids, override.aging_risk?.source_ids, ...Object.values(override.costs ?? {}).map(item => item?.source_ids)),
      scenarios: scenariosFor(`${path}.overrides.costs`, override.costs, model?.fuel),
      assumptions: [...new Set(costNotes(override.costs))], uncertainties: textList(entry.verification_notes, override.towing?.notes),
    })
  })

  const settings = raw.general_settings
  const fields = {
    petrolPrice: settings.fuel_prices?.petrol, dieselPrice: settings.fuel_prices?.diesel, lpgPrice: settings.fuel_prices?.lpg,
    homePrice: settings.electricity_prices?.home, publicPrice: settings.electricity_prices?.public_ac, fastPrice: settings.electricity_prices?.fast_dc,
    chargingLoss: settings.charging_loss_fraction, apr: settings.loan?.annual_interest_percent,
  }
  const scenarioDefaults = Object.fromEntries(Object.keys(scenarios).map(key => [key, {}]))
  for (const [field, input] of Object.entries(fields)) {
    if (input != null && (!isObject(input) || !isObject(input.values))) error(`general_settings (${field})`, 'heeft een scenario-object values nodig.')
    for (const [key, target] of Object.entries(scenarioDefaults)) {
      const value = input?.values?.[key]
      const isLoss = field === 'chargingLoss'
      if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (isLoss ? value >= 1 : value > 100))) error(`general_settings (${field}.${key})`, 'heeft een getal binnen het toegestane bereik nodig.')
      target[field] = value == null ? null : value * (isLoss ? 100 : 1)
    }
  }
  const shares = settings.charging_shares
  if (shares != null && (!isObject(shares) || [shares.home, shares.public_ac, shares.fast_dc].some(x => typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 1) || Math.abs(shares.home + shares.public_ac + shares.fast_dc - 1) > 0.000001)) {
    error('general_settings.charging_shares', 'heeft drie aandelen tussen 0 en 1 nodig die samen 1 zijn.')
  }
  const minTow = settings.towing_filter?.required_braked_kg
  if (minTow != null && (!Number.isInteger(minTow) || minTow < 0 || minTow > 100000)) error('general_settings.towing_filter.required_braked_kg', 'moet een geheel getal tussen 0 en 100.000 zijn.')
  const dataset = {
    schemaVersion: 1, name: raw.dataset_title, checkedAt: raw.as_of_date, staleAfterDays: raw.stale_after_days,
    sources: [...mappedSources.values()], models, cars, scenarioDefaults, minTow: minTow ?? 0,
    defaults: { annualKm: settings.annual_distance_km, years: settings.comparison_years, downPayment: settings.own_funds_eur,
      maxBorrow: settings.maximum_borrowing_eur, maxPurchase: settings.maximum_purchase_eur, maxMonthly: settings.maximum_monthly_eur,
      homeShare: shares?.home == null ? undefined : shares.home * 100, fastShare: shares?.fast_dc == null ? undefined : shares.fast_dc * 100,
      apr: null, loanMonths: settings.loan?.term_months, loanFee: settings.loan?.one_off_fee_eur, monthlyFee: settings.loan?.monthly_fee_eur,
      province: settings.tax_assumptions?.province },
    taxYear: settings.tax_assumptions?.reference_year, taxNote: settings.tax_assumptions?.note,
    insurance: settings.insurance_assumptions, quality: raw.provenance_and_quality,
    assumptions: textList(...Object.values(fields).map(field => field?.assumptions), shares?.note, settings.tax_assumptions?.note),
    semantics: raw.scenario_semantics, exclusions: raw.calculation_contract?.excluded,
  }
  return { dataset, errors: [...errors, ...validateDataset(dataset)] }
}

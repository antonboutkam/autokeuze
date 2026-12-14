import { scenarios } from './core.mjs'
import { money } from './view.mjs'

const vehicleSource = 'rdw_open_vehicles'
const fuelSource = 'rdw_open_fuels'

export function rdwPowertrain(car) {
  switch (car.fuel) {
    case 'BENZINE': return 'petrol'
    case 'DIESEL': return 'diesel'
    case 'ELEKTRICITEIT': return 'electric'
    case 'BENZINE + ELEKTRICITEIT': return car.plugin ? 'phev' : 'hybrid'
    case 'LPG':
    case 'BENZINE + LPG': return 'lpg'
    default: return null
  }
}

export function rdwTrim(car) {
  return [car.variant, car.version].filter(Boolean).join(' · ')
}

export function rdwConsumption(car) {
  const values = {
    electric: [['electric_wltp', 'kWh/100_km_vehicle', 'WLTP']],
    lpg: [['lpg_wltp', 'L/100_km', 'WLTP LPG'], ['lpg_older', 'L/100_km', 'Gecombineerd LPG']],
    phev: [['plugin_petrol', 'L/100_km', 'Gewogen WLTP']],
  }
  const ordinary = [['petrol_wltp', 'L/100_km', 'WLTP'], ['petrol_older', 'L/100_km', 'Gecombineerd']]
  const fuel = rdwPowertrain(car)
  if (!fuel) return null
  const field = (values[fuel] ?? ordinary).find(([key]) => car[key] != null)
  return field ? { value: car[field[0]], unit: field[1], label: field[2] } : null
}

export function addRdwEntry(source, make, year, car, date, price) {
  const id = 'rdw-' + car.id
  const technical = {
    scope: car.isGroup ? 'group' : 'variant',
    displacement_cc: car.cc > 0 ? car.cc : null,
    combustion_kw: car.combustion_kw ?? null, electric_kw: car.electric_kw ?? null,
    variant_code: car.isGroup ? null : car.variant || null, version_code: car.version || null,
    approval: car.approval || null, commercial_trim: car.commercialTrim || null,
  }
  const existing = source.vehicle_examples.find(item => item.id === id)
  if (existing) {
    // Older browser imports can gain technical fields without changing the saved budget.
    if (existing.rdw_technical && (!car.commercialTrim || existing.rdw_technical.commercial_trim)) return { id, source }
    const updated = { ...existing, rdw_technical: { ...technical, ...existing.rdw_technical } }
    if (car.commercialTrim) {
      updated.rdw_technical.commercial_trim = car.commercialTrim
      updated.identification = { ...existing.identification, variant: car.commercialTrim }
    }
    return { id, source: { ...source, vehicle_examples: source.vehicle_examples.map(item => item === existing ? updated : item) } }
  }
  const powertrain = rdwPowertrain(car)
  if (!powertrain) throw new Error('Deze aandrijving wordt nog niet ondersteund in de kostenberekening.')

  const field = (unit, value, assumptions, sourceIds = []) => ({
    unit, status: 'reference',
    values: Object.fromEntries(Object.keys(scenarios).map(scenario => [scenario, value])),
    assumptions, source_ids: sourceIds,
  })
  const use = rdwConsumption(car)
  const costs = {}
  if (price != null) costs.purchase_price = field('EUR', price, 'Je verwachte aankoopprijs bij het toevoegen van deze RDW-uitvoering.')
  if (use && powertrain !== 'phev' && !car.rdwProfile) {
    costs.consumption = field(use.unit, use.value, `Gemiddeld geregistreerd testverbruik (${use.label}). Stel het verbruik bij voor je eigen ritten.`, [fuelSource])
  }
  const record = {
    id, record_type: 'hypothetical_example', checked_on: date, rdw_profile: car.rdwProfile, rdw_technical: technical,
    identification: {
      make, model: car.model, variant: car.commercialTrim || rdwTrim(car) || undefined, body: car.body || undefined, model_year: year, powertrain,
      condition: 'used', status: 'model_reference', source_ids: [vehicleSource, fuelSource],
    },
    practical_fit: car.isGroup
      ? 'RDW-raming voor een groep. Verbruik gebruikt de bovenkant van het geregistreerde testbereik met een praktijkschatting. Onderhoud, verzekering en restwaarde zijn rekenaannames. MRB is voor Noord-Holland 2026. Vul gegevens van een concrete occasion in zodra je die hebt.'
      : car.catalogue_price == null ? 'Uit de RDW-catalogus. Vul ontbrekende kosten in bij de scenario-aannames.'
      : `Uit de RDW-catalogus. De mediane oorspronkelijke catalogusprijs is ${money(car.catalogue_price)}. Vul ontbrekende kosten in bij de scenario-aannames.`,
    costs,
    towing: {
      braked_kg: (car.braked_count == null || car.braked_count === car.registrations) && car.braked === car.braked_max ? car.braked : null,
      unbraked_kg: (car.unbraked_count == null || car.unbraked_count === car.registrations) && car.unbraked === car.unbraked_max ? car.unbraked : null,
      status: 'model_reference', source_ids: [vehicleSource],
      notes: 'Gebaseerd op RDW-registraties voor deze groep. Controleer het trekgewicht van het specifieke kenteken.',
    },
  }
  return { id, source: {
    ...source,
    sources: {
      ...source.sources,
      [vehicleSource]: {
        title: 'RDW Open Data · Gekentekende voertuigen (CC0)',
        url: 'https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen/m9d7-ebf2',
        accessed_on: date,
      },
      [fuelSource]: {
        title: 'RDW Open Data · Brandstofgegevens (CC0)',
        url: 'https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen_brandstof/8ys7-d773',
        accessed_on: date,
      },
    },
    vehicle_examples: [...source.vehicle_examples, record],
  } }
}

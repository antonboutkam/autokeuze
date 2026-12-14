import { loadModelPhotos } from './model-photos.mjs'
import { updateCatalogue } from './catalogue-update.mjs'
import { readDataset } from './dataset.mjs'

export const keys = {
  settings: 'autokeuze.settings.v1', dataset: 'autokeuze.dataset.v1',
  adjustments: 'autokeuze.adjustments.v1', towing: 'autokeuze.towing.v1',
  history: 'autokeuze.history.v1',
}

export function updateOwnedVehicles(source, bundled) {
  return updateCatalogue(mergeOwnedVehicles(source, bundled), bundled)
}

function mergeOwnedVehicles(source, bundled) {
  if (!Array.isArray(bundled?.owned_vehicles) || !Array.isArray(source?.vehicle_examples)
    || !source.sources || source.dataset_title !== bundled.dataset_title) return source
  if (Array.isArray(source.owned_vehicles)) {
    const defaults = new Map(bundled.owned_vehicles.map(car => [car.id, car]))
    return { ...source, owned_vehicles: source.owned_vehicles.map(car => {
      const standard = defaults.get(car?.id)
      if (!standard) return car
      if (standard.comparison_basis === 'as_purchased' && !Object.hasOwn(car, 'comparison_basis')) {
        return { ...car, ...standard, actual_costs: car.actual_costs ?? standard.actual_costs }
      }
      return { ...standard, ...car }
    }) }
  }
  if (Object.hasOwn(source, 'owned_vehicles')) return source
  const missing = new Set(bundled.owned_vehicles.map(car => car.base_vehicle_id))
  for (const model of source.vehicle_examples) missing.delete(model?.id)
  const baseModels = bundled.vehicle_examples.filter(model => missing.has(model.id))
  return { ...source, owned_vehicles: bundled.owned_vehicles,
    vehicle_examples: [...source.vehicle_examples, ...baseModels],
    sources: baseModels.length ? { ...bundled.sources, ...source.sources } : source.sources }
}

export async function loadDataset(readStorage) {
  const [response] = await Promise.all([fetch('data/cars.json'), loadModelPhotos()])
  if (!response.ok) throw new Error(`Dataset ontbreekt (HTTP ${response.status}).`)
  const bundled = await response.json()
  const datasetStore = readStorage(keys.dataset)
  const storedSource = updateOwnedVehicles(datasetStore?.current, bundled)
  const stored = storedSource ? readDataset(storedSource) : null
  const invalidStored = Boolean(stored?.errors.length)
  const source = stored && !invalidStored ? storedSource : bundled
  const { dataset, errors } = stored && !invalidStored ? stored : readDataset(source)
  if (errors.length) throw new Error(errors.slice(0, 5).join(' '))
  return { bundled, datasetStore, source, dataset, invalidStored }
}

export function loadAdjustments(readStorage) {
  const saved = readStorage(keys.adjustments)
  return new Map(Array.isArray(saved) ? saved.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string') : [])
}

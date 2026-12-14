import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readDataset } from '../public_html/assets/dataset.mjs'
import { updateOwnedVehicles } from '../public_html/assets/saved-data.mjs'

const bundled = JSON.parse(readFileSync(new URL('../public_html/data/cars.example.json', import.meta.url)))
const kiaId = 'kia_ceed_sw_2019_10'
const aygoId = 'toyota_aygo_2010_10_comfort'
const model = (source, id) => source.vehicle_examples.find(car => car.id === id)

function previousDataset() {
  const previous = structuredClone(bundled)
  delete previous.catalogue_revision
  previous.vehicle_examples = previous.vehicle_examples.filter(car => car.id !== aygoId)
  model(previous, kiaId).costs.purchase_price = {
    unit: 'EUR', status: 'estimate',
    values: { optimistic: 12300, realistic: 14500, pessimistic: 17400 }, source_ids: [],
    assumptions: 'Brede indicatieve eigen scenario-aanname, geen offerte of gecontroleerde advertentie; verifieer bij aankoop.',
  }
  for (const id of model(bundled, kiaId).costs.purchase_price.source_ids) delete previous.sources[id]
  return previous
}

test('updates the old stock price with its references and adds the city car once', () => {
  const previous = previousDataset()
  const migrated = updateOwnedVehicles(previous, bundled)
  assert.deepEqual(model(migrated, kiaId).costs.purchase_price, model(bundled, kiaId).costs.purchase_price)
  assert.ok(model(migrated, aygoId))
  assert.deepEqual(readDataset(migrated).errors, [])
  assert.deepEqual(updateOwnedVehicles(migrated, bundled), migrated)
  assert.equal(model(previous, kiaId).costs.purchase_price.values.realistic, 14500)
  assert.equal(model(previous, aygoId), undefined)
})

test('preserves custom prices, partial imports and personal charging mixes', () => {
  const previous = previousDataset()
  previous.vehicle_examples = [model(previous, kiaId)]
  previous.owned_vehicles = []
  model(previous, kiaId).costs.purchase_price.values.realistic = 13000
  previous.general_settings.charging_shares.home = 0.4
  previous.general_settings.charging_shares.public_ac = 0.5
  const migrated = updateOwnedVehicles(previous, bundled)
  assert.deepEqual(migrated.vehicle_examples, previous.vehicle_examples)
  assert.deepEqual(migrated.general_settings.charging_shares, previous.general_settings.charging_shares)
})

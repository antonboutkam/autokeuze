import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateCost, matches, normalizeSettings, towing } from '../public_html/assets/core.mjs'
import { groupRdwCars } from '../public_html/assets/rdw-groups.mjs'

const car = {
  kind: 'example', model: { make: 'Test', name: 'Auto', fuel: 'electric',
    specs: { brakedKg: 1000, unbrakedKg: 500 } },
}
const settings = normalizeSettings({ annualKm: 25000, years: 10 / 12, downPayment: 6000, apr: 0, loanMonths: 20,
  homeShare: 0, workShare: 50, fastShare: 0, publicPrice: 0.4, chargingLoss: 0 })
const override = { price: 10000, residualValue: 7000, kwhPer100Km: 20, maintenanceMonthly: 0, taxMonthly: 0, insuranceMonthly: 0 }

test('budget separates own cash, loan and sale proceeds at mid-term', () => {
  const cost = calculateCost(car, 'realistic', settings, override)
  assert.equal(cost.principal, 4000)
  assert.equal(cost.loan.payment, 200)
  assert.equal(cost.saleNet, 5000)
  assert.equal(cost.depreciation, 3000)
})

test('work charging requires a known price, including a confirmed zero', () => {
  assert.equal(calculateCost(car, 'realistic', settings, override).energy, null)
  const free = calculateCost(car, 'realistic', { ...settings, workPrice: 0 }, override)
  assert.equal(free.powerPrice, 0.2)
  assert.equal(free.energy, 1000 / 12)
  const publicOnly = calculateCost(car, 'realistic', { ...settings, workShare: 0 }, override)
  assert.equal(publicOnly.powerPrice, 0.4)
})

test('all four budget limits apply to an actual price when requested', () => {
  const cost = { purchase: 10200, principal: 4200, cash: 480, monthly: 400 }
  const row = { car, cost, tow: towing(car) }
  for (const limits of [{ maxBorrow: 4000 }, { maxPurchase: 10000 }, { maxMonthly: 470 }, { maxEconomicMonthly: 390 }]) {
    assert.equal(matches(row, { onlyAffordable: true }, limits), false)
    assert.equal(matches(row, { onlyAffordable: false }, limits), true)
  }
  assert.equal(matches({ ...row, cost: { ...cost, monthly: null } }, { onlyAffordable: true }, { maxEconomicMonthly: 600 }), false)
})

test('brake choice and exact weight govern catalogue and candidate results', () => {
  const rdw = { model: 'TEST', fuel: 'ELEKTRICITEIT', registrations: 1, braked: 1000, braked_max: 1000, unbraked: 500, unbraked_max: 500 }
  for (const [mode, status, rdwStatus] of [['braked', 'suitable', 'Voldoet'], ['unbraked', 'unsuitable', 'Onder je grens'], ['unknown', 'unknown', 'Onbekend']]) {
    assert.equal(towing(car, 750, mode).status, status)
    assert.equal(groupRdwCars('MERK', [rdw], 750, mode)[0].tow, rdwStatus)
  }
  assert.equal(towing(car, 500, 'unknown').status, 'suitable')
  assert.equal(towing(car, 1001, 'unknown').status, 'unsuitable')
})

test('crossover scan retains ties, reports unavailable inputs and distinguishes the two sides', async () => {
  const { compareRates } = await import('../public_html/assets/breakeven.mjs')
  const active = { ...settings, annualKm: 12000, workShare: 0 }
  const overrides = [{ ...override, kwhPer100Km: 10, insuranceMonthly: 20 }, { ...override, kwhPer100Km: 20 }]
  const spans = compareRates(car, car, 'realistic', active, overrides, 'publicPrice', 0.1, 4)
  assert.deepEqual(spans.map(span => span.winner), [1, 0, -1])
  assert.equal(spans[1].start, 0.2)
  assert.equal(compareRates(car, car, 'realistic', { ...active, chargingLoss: null }, overrides, 'publicPrice', 0.1, 4), null)
})

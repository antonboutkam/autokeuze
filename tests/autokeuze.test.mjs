import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { activeSettings, annualEconomicCosts, calculateBudget, calculateCost, calculateLoan, defaultSettings, matches, resolveCars, riskRemaining, towing } from '../public_html/assets/core.mjs'
import { readDataset } from '../public_html/assets/dataset.mjs'
import { economicBreakdown } from '../public_html/assets/budget-view.mjs'
import { addRdwEntry } from '../public_html/assets/rdw-entry.mjs'

const raw = JSON.parse(readFileSync(new URL('../public_html/data/cars.example.json', import.meta.url)))
raw.owned_vehicles = [JSON.parse(readFileSync(new URL("./owned-example.json", import.meta.url)))]
const { dataset, errors } = readDataset(raw)
const initial = defaultSettings(dataset)
const cars = resolveCars(dataset)
const honda = cars.find(car => car.id === 'honda_jazz_2014_14')
const testPrice = 7000
const loanFixture = { ...honda, price: testPrice, kind: 'listing' }
const niro = cars.find(car => car.id === 'kia_niro_ev_2023_648')
const real = activeSettings(initial, dataset, 'realistic')
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} should equal ${expected}`)

test('loads the catalogue examples, owned reference and current scenario defaults', () => {
  assert.deepEqual(errors, [])
  assert.equal(cars.length, raw.vehicle_examples.length + raw.owned_vehicles.length + raw.listings.length)
  assert.ok(cars.some(car => car.id === 'toyota_aygo_2010_10_comfort'))
  assert.equal(cars.find(car => car.id === 'eigen-focus-2010').mileageKm, 150000)
  assert.equal(initial.annualKm, 25000)
  assert.equal(initial.years, 4)
  assert.equal(initial.downPayment, 5000)
  assert.equal(initial.province, 'Noord-Holland')
  assert.equal(real.apr, 8)
  assert.equal(activeSettings(initial, dataset, 'optimistic').apr, 5)
  assert.equal(activeSettings(initial, dataset, 'pessimistic').apr, 12)
  assert.equal(calculateCost(honda, 'realistic', real).price, raw.vehicle_examples.find(car => car.id === honda.id).costs.purchase_price.values.realistic)
  assert.ok(calculateCost(honda, 'pessimistic', activeSettings(initial, dataset, 'pessimistic')).price > calculateCost(honda, 'realistic', real).price)
})

test('a purchase without a loan uses no loan costs and caps the contribution', () => {
  const car = { ...loanFixture, purchaseCosts: [{ label: 'Aflevering', amount: 350 }] }
  const cost = calculateCost(car, 'realistic', { ...real, downPayment: 9000, loanFee: 200, monthlyFee: 5 })
  assert.equal(cost.purchase, 7350)
  assert.equal(cost.contribution, 7350)
  assert.equal(cost.principal, 0)
  assert.equal(cost.initialCash, 7350)
  assert.equal(cost.loan.payment, 0)
  assert.equal(cost.financeFees, 0)
  assert.equal(cost.cash, cost.running)
  near(cost.total, 7350 - 2500 + cost.running * 48)
})

test('buying the owned Focus again uses original purchase terms and observed running costs', () => {
  const focus = cars.find(car => car.id === 'eigen-focus-2010')
  const settings = { ...real, annualKm: 25000, years: 4, downPayment: 0 }
  const cost = calculateCost(focus, 'realistic', settings)
  assert.equal(focus.history.purchase, 4000)
  assert.equal(cost.price, 4000)
  assert.equal(cost.principal, 4000)
  assert.equal(cost.depreciation, 3500)
  assert.equal(cost.tax, 720 / 12)
  assert.equal(cost.fuelUse, 9)
  assert.ok(Math.abs(cost.energy - (3000 / 20000) * 25000 / 12) < 0.00001)
  assert.ok(Math.abs(cost.insurance - focus.observedCosts.insuranceMonthly) < 0.00001)
  assert.ok(Math.abs(cost.maintenance - focus.observedCosts.maintenanceMonthly) < 0.00001)
  assert.equal(calculateCost(focus, 'pessimistic', settings).maintenance, cost.maintenance)
  near(calculateCost(focus, 'realistic', { ...settings, petrolPriceOverride: 2.25 }).energy, 421.875)
})

test('zero percent loan with an outstanding balance includes only explicit fees', () => {
  const cost = calculateCost(loanFixture, 'realistic', { ...real, apr: 0, loanFee: 150, monthlyFee: 4 })
  near(cost.loan.payment, 2000 / 60)
  near(cost.loan.balance, 400)
  assert.equal(cost.loan.paidInterest, 0)
  assert.equal(cost.loan.interest, 0)
  assert.equal(cost.loan.totalRepaid, 2000)
  assert.equal(cost.financeFees, 150 + 4 * 48)
})

test('five-year annuity compared over four years matches a monthly ledger and net sale cash', () => {
  const cost = calculateCost(honda, 'realistic', { ...real, loanFee: 70, monthlyFee: 3 })
  const { loan } = cost
  let balance = cost.principal
  let interest = 0
  for (let month = 1; month <= 48; month++) {
    const monthInterest = balance * 0.08 / 12
    interest += monthInterest
    balance += monthInterest - loan.payment
  }
  near(loan.balance, balance)
  near(loan.paidInterest, interest)
  const outlay = cost.initialCash + cost.cash * 48
  near(cost.total, outlay + balance - cost.residual)
  near(cost.perKm, cost.total / 100000)
})

test('loan paid off within the comparison period never accrues more interest or monthly fees', () => {
  const loan = calculateLoan(12000, 5, 24, 48, 120)
  assert.equal(loan.balance, 0)
  assert.equal(loan.paidMonths, 24)
  near(loan.paidInterest, loan.interest)
  const cost = calculateCost(honda, 'realistic', { ...real, loanMonths: 24, monthlyFee: 5, loanFee: 120 })
  near(cost.total, cost.initialCash + cost.cash * 24 + cost.running * 24 - cost.residual)
})

test('EV consumption uses all three charging prices and charging losses once', () => {
  assert.equal(initial.homeShare, 0)
  assert.equal(real.publicPrice, 0.35)
  const mixed = { ...real, homeShare: 60, fastShare: 10, homePrice: 0.32, publicPrice: 0.55, fastPrice: 0.69 }
  const cost = calculateCost(niro, 'realistic', mixed)
  const price = 0.6 * 0.32 + 0.3 * 0.55 + 0.1 * 0.69
  near(cost.energy, (25000 / 1200) * cost.powerUse * price / (1 - 0.12))
  assert.equal(calculateCost(honda, 'realistic', { ...real, annualKm: 0 }).perKm, null)
  assert.equal(calculateCost(niro, 'realistic', { ...mixed, homePrice: null }).total, null)
  assert.equal(calculateCost(honda, 'realistic', { ...real, apr: null }).loan, null)
})

test('unknown towing stays unknown and is included only by choice under a towing filter', () => {
  const tow = towing(honda, 750)
  const row = { car: honda, cost: calculateCost(honda, 'realistic', real), tow }
  const filter = { onlyTow: true, minTow: 750 }
  assert.equal(tow.status, 'unknown')
  assert.equal(matches(row, filter, real), false)
  assert.equal(matches(row, { ...filter, includeUnknown: true }, real), true)
  assert.equal(towing(niro, 750).status, 'suitable')
  assert.equal(towing(niro, 751).status, 'unsuitable')
  assert.equal(towing({ ...niro, verified: { brakedKg: 0 } }, 0).status, 'unsuitable')
  assert.equal(riskRemaining(honda, 25000), null)
  const risk = riskRemaining({ ...honda, verified: { riskKm: { from: 175000, to: 200000 } } }, 25000)
  assert.deepEqual(risk.remaining, [25000, 50000])
  assert.deepEqual(risk.years, [1, 2])
})

test('an advert uses separately verified facts, while preserving the original example', () => {
  const listing = {
    ...raw.listing_template, id: 'test-listing', base_vehicle_id: niro.id, asking_price_eur: 22000, odometer_km: 62000,
    url: 'https://example.com/auto', overrides: { towing: { verified: true, braked_kg: 1000, towbar_presence: 'absent' } },
    purchase_costs: [{ label: 'Aflevering', amount_eur: 400 }],
  }
  const input = { ...raw, listings: [listing] }
  const result = readDataset(input)
  assert.deepEqual(result.errors, [])
  const advert = resolveCars(result.dataset).at(-1)
  assert.equal(advert.towbar, false)
  assert.equal(towing(advert, 750).weight, 1000)
  assert.equal(towing(advert, 750).modelWeight, 750)
  assert.equal(towing({ ...advert, verified: {} }, 750).status, 'unknown')
  assert.equal(calculateCost(advert, 'pessimistic', real).purchase, 22400)
  assert.equal(calculateCost(advert, 'realistic', real).residualMismatch, true)
  assert.equal(calculateCost(advert, 'realistic', real, { residualValue: 11500 }).residualMismatch, false)
  assert.equal(raw.listings.length, 0)
})

test('import reports malformed data and keeps forward-compatible fields untouched', () => {
  assert.ok(readDataset({ schema_version: '2.0.0' }).errors.length)
  const copy = structuredClone(raw)
  copy.future_metadata = { verified: true }
  copy.schema_version = '1.1.0'
  assert.deepEqual(readDataset(copy).errors, [])
  assert.deepEqual(copy.future_metadata, { verified: true })
  copy.vehicle_examples[0].costs.residual_value.values.realistic = -1
  copy.vehicle_examples[1].id = copy.vehicle_examples[0].id
  copy.sources.tax.url = 'javascript:alert(1)'
  assert.ok(readDataset(copy).errors.length >= 3)
})

test('budget separates purchase, use and sale and reconciles with total economic costs', () => {
  const settings = { ...real, years: 2.5, loanFee: 85, monthlyFee: 5 }
  const cost = calculateCost(honda, 'realistic', settings)
  const budget = calculateBudget(cost, settings)
  assert.deepEqual(budget.years.map(year => year.months), [12, 12, 6])
  assert.equal(budget.opening.net, 5085)
  near(budget.years[2].energy, cost.energy * 6)
  near(budget.total.principalPaid + budget.closing.debtSettlement, cost.principal)
  near(budget.total.interestPaid, cost.loan.paidInterest)
  near(budget.closing.net, cost.loan.balance - cost.residual)
  near(budget.total.net, cost.total)
  assert.equal(budget.total.monthlyFees, 150)
})

test('a budget with a 0% loan stops repayments and monthly fees in the right year', () => {
  const settings = { ...real, loanMonths: 15, apr: 0, monthlyFee: 5 }
  const cost = calculateCost(loanFixture, 'realistic', settings)
  const budget = calculateBudget(cost, settings)
  assert.deepEqual(budget.years.map(year => year.principalPaid), [1600, 400, 0, 0])
  assert.deepEqual(budget.years.map(year => year.monthlyFees), [60, 15, 0, 0])
  assert.equal(budget.total.interestPaid, 0)
  assert.equal(budget.closing.debtSettlement, 0)
  near(budget.total.net, cost.total)
})

test('a missing rate leaves debt and total unknown while known budget posts remain visible', () => {
  const settings = { ...real, apr: null }
  const budget = calculateBudget(calculateCost(honda, 'realistic', settings), settings)
  assert.equal(budget.total.net, null)
  assert.equal(budget.years[0].endBalance, null)
  assert.equal(budget.opening.net, 5000)
  assert.ok(budget.total.energy > 0)
  assert.equal(budget.closing.sale, -2500)
})

test('annual economic costs allocate depreciation by month and charge interest and fees in the payment years', () => {
  const settings = { ...real, years: 2.5, loanMonths: 15, loanFee: 85, monthlyFee: 5 }
  const cost = calculateCost(honda, 'realistic', settings)
  const budget = calculateBudget(cost, settings)
  const years = annualEconomicCosts(cost, budget)
  const annualBase = cost.running * 12 + cost.depreciation * 12 / 30
  assert.deepEqual(years.map(year => year.months), [12, 12, 6])
  near(years[0].annual, annualBase + budget.years[0].interestPaid + 12 * 5 + 85)
  near(years[1].annual, annualBase + budget.years[1].interestPaid + 3 * 5)
  near(years[2].annual, annualBase / 2)
  near(years[1].cumulative, years[0].annual + years[1].annual)
  near(years[2].cumulative, cost.total)
})

test('tooltipbedragen sluiten aan op de gekozen periode, ook bij onbekende posten', () => {
  const settings = { ...real, years: 2.5, loanMonths: 15, loanFee: 85, monthlyFee: 5 }
  for (const apr of [8, 0, null]) {
    const active = { ...settings, apr }
    const cost = calculateCost(honda, 'realistic', active)
    const row = {cost, years: annualEconomicCosts(cost, calculateBudget(cost, active))}
    for (const [period, index, months, total] of [
      ['monthly', null, 30, cost.monthly], ['annual', 2, 6, row.years[2].annual],
      ['cumulative', 1, 24, row.years[1].cumulative], ['total', null, 30, cost.total],
    ]) {
      const result = economicBreakdown(row, period, index)
      assert.equal(result.months, months)
      assert.equal(result.total, total)
      if (apr == null) {
        assert.equal(result.items.find(item => item.label === 'Rente').value, null)
        assert.ok(result.items.find(item => item.label === 'Verzekering').value > 0)
      } else {
        near(result.items.reduce((sum, item) => sum + item.value, 0), total)
      }
    }
  }
})

test('all vehicle scenarios reconcile cumulative economic costs with the existing period total', () => {
  for (const car of cars) {
    for (const scenario of ['optimistic', 'realistic', 'pessimistic']) {
      const settings = activeSettings(initial, dataset, scenario)
      const cost = calculateCost(car, scenario, settings)
      const series = annualEconomicCosts(cost, calculateBudget(cost, settings))
      near(series.at(-1).cumulative, cost.total)
    }
  }
  const settings = { ...real, apr: null }
  const cost = calculateCost(honda, 'realistic', settings)
  assert.ok(annualEconomicCosts(cost, calculateBudget(cost, settings)).every(year => year.annual === null && year.cumulative === null))
})

test('LPG and cold-start petrol use independent scenario prices and overrides', () => {
  const jogger = cars.find(car => car.id === 'dacia_jogger_2022_ecog')
  const cost = calculateCost(jogger, 'realistic', real)
  near(cost.energy, (8.5 * 1.05 + 0.2 * 2.25) * 25000 / 1200)
  const custom = activeSettings({ ...initial, lpgPrice: 1.2, petrolPrice: 2 }, dataset, 'realistic')
  near(calculateCost(jogger, 'realistic', custom).energy, (8.5 * 1.2 + 0.2 * 2) * 25000 / 1200)
  near(calculateCost(jogger, 'realistic', custom, { startupPetrolPer100Km: 0 }).energy, 8.5 * 1.2 * 25000 / 1200)
  assert.equal(calculateCost(jogger, 'realistic', { ...real, lpgPrice: null }).energy, null)
  near(calculateCost(honda, 'realistic', custom).energy, 6.6 * 2 * 25000 / 1200)
})

test('oldtimer exemption applies across provinces and import costs are financed once', () => {
  const volvo = cars.find(car => car.id === 'volvo_245_1983_lpg')
  const cost = calculateCost(volvo, 'realistic', { ...real, province: 'Utrecht' })
  assert.equal(cost.tax, 0)
  assert.equal(cost.taxMismatch, false)
  const id4 = cars.find(car => car.id === 'vw_id4_2021_pro_performance_import')
  const imported = calculateCost(id4, 'realistic', real)
  assert.equal(imported.price, 23380)
  assert.equal(imported.purchase, 24280)
  assert.equal(imported.principal, 19280)
})

test('adding an RDW group never uses the original catalogue price in the budget', () => {
  const group = {
    id: 'toyota-example', model: 'COROLLA', fuel: 'BENZINE + ELEKTRICITEIT', plugin: false,
    catalogue_price: 31687, petrol_wltp: 4.78, braked: 750, braked_max: 800, unbraked: 450, unbraked_max: 450,
  }
  const candidate = addRdwEntry(raw, 'TOYOTA', 2020, group, '2026-12-12', null)
  const result = readDataset(candidate.source)
  assert.deepEqual(result.errors, [])
  const car = resolveCars(result.dataset).find(item => item.id === candidate.id)
  assert.equal(car.model.fuel, 'hybrid')
  const cost = calculateCost(car, 'realistic', real)
  assert.equal(cost.price, null)
  assert.equal(cost.fuelUse, 4.78)
  assert.equal(towing(car, 750).status, 'unknown')
  assert.equal(addRdwEntry(candidate.source, 'TOYOTA', 2020, group, '2026-12-12', 15000).source, candidate.source)
  const withPrice = addRdwEntry(raw, 'TOYOTA', 2020, group, '2026-12-12', 15000)
  assert.equal(withPrice.source.vehicle_examples.at(-1).costs.purchase_price.values.realistic, 15000)
})

test('maximum asking price satisfies both budgets and includes acquisition fees once', async () => {
  const { maximumAskingPrice } = await import('../public_html/assets/core.mjs')
  const candidate = { ...honda, purchaseCosts: [{ label: 'Kosten', amount: 350 }] }
  const limits = { ...real, maxBorrow: 5000, maxPurchase: 10000, maxMonthly: 550, maxEconomicMonthly: 550 }
  const result = maximumAskingPrice(candidate, 'realistic', limits)
  assert.equal(result.status, 'limited')
  const atLimit = calculateCost(candidate, 'realistic', limits, { price: result.price })
  const overLimit = calculateCost(candidate, 'realistic', limits, { price: result.price + 1 })
  assert.ok(atLimit.cash <= 550 && atLimit.monthly <= 550 && atLimit.purchase <= 10000)
  assert.ok(overLimit.cash > 550 || overLimit.monthly > 550 || overLimit.purchase > 10000)
  assert.equal(maximumAskingPrice(candidate, 'realistic', { ...real, maxBorrow: 0 }).price, 4650)
  assert.equal(maximumAskingPrice(candidate, 'realistic', { ...limits, maxMonthly: 1 }).status, 'none')
  assert.equal(maximumAskingPrice(candidate, 'realistic', { ...limits, petrolPrice: null }).status, 'unknown')
})

test('financial catalogue merges codes and motor power while keeping separate body styles and MRB classes', async () => {
  const { groupRdwCars } = await import('../public_html/assets/rdw-groups.mjs')
  const base = { model: 'FOCUS', fuel: 'BENZINE', mass: 1390, braked: 800, braked_max: 800, petrol_older: 6.7, registrations: 1 }
  const groups = groupRdwCars('FORD', [
    { ...base, body: 'stationwagen', combustion_kw: 74 },
    { ...base, body: 'stationwagen', combustion_kw: 85, variant: 'andere code', braked: 1200, braked_max: 1200 },
    { ...base, body: 'sedan' },
    { ...base, body: 'stationwagen', mass: 1470 },
  ], 750)
  assert.equal(groups.length, 3)
  assert.equal(groups.find(group => group.body === 'stationwagen' && group.massBand === 1400).cars.length, 2)
  assert.equal(groups.find(group => group.body === 'sedan').cars.length, 1)
})

test('RDW motor selection retains motor, separate technical codes and an optional advertised trim', async () => {
  const { motorKey, motorLink, searchText } = await import('../public_html/assets/rdw-motor.mjs')
  const variant = { id: 'fabia-test', model: 'FABIA', fuel: 'BENZINE', cc: 1197, combustion_kw: 65.8,
    body: 'stationwagen', variant: 'RDW-V', version: 'RDW-U', approval: 'RDW-T' }
  const key = motorKey(variant)
  assert.deepEqual(key, ['petrol', 1197, 66, null, 'stationwagen'])
  assert.deepEqual(JSON.parse(new URL(motorLink('SKODA', variant.model, key, 2016), 'http://localhost').searchParams.get('motor')), key)
  assert.equal(searchText('Škoda 1,2'), searchText('Skoda 1.2'))
  const saved = addRdwEntry(raw, 'SKODA', 2016, variant, '2026-12-13', 6500)
  const enriched = addRdwEntry(saved.source, 'SKODA', 2016, { ...variant, commercialTrim: 'Ambition' }, '2026-12-13', 9999)
  const car = resolveCars(readDataset(enriched.source).dataset).find(item => item.id === saved.id)
  assert.equal(car.model.trim, 'Ambition')
  assert.equal(car.model.rdwTechnical.displacement_cc, 1197)
  assert.equal(car.model.rdwTechnical.version_code, 'RDW-U')
  assert.equal(car.model.rdwTechnical.combustion_kw, 65.8)
  assert.equal(enriched.source.vehicle_examples.at(-1).costs.purchase_price.values.realistic, 6500)
})

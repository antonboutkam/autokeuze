import test from 'node:test'
import assert from 'node:assert/strict'
import { bridgeOutcome, monthDifference, phase, repairOutcome, requiredSale } from '../public_html/assets/decision.mjs'
import { calculateLoan, normalizeSettings } from '../public_html/assets/core.mjs'
import { offerId, resolveOffers } from '../public_html/assets/offers.mjs'

test('short holding periods require a matching sale value, unknowns survive a two-car comparison', () => {
  const car = { kind: 'example', mileageKm: 100000, model: { fuel: 'petrol', scenarios: { realistic: { price: 6000, residualValue: 2000, residualYears: 5, litersPer100Km: 5, maintenanceMonthly: 60, taxMonthly: 50, insuranceMonthly: 40 } } } }
  const settings = { ...normalizeSettings({ downPayment: 6000, annualKm: 25000 }), petrolPrice: 2, apr: 0 }
  assert.equal(phase(car,'realistic',settings,8,null,null).total,null)
  const temporary = phase(car,'realistic',settings,8,null,5200)
  assert.equal(temporary.total, 800 + (25000 * .05 * 2 / 12 + 150) * 8)
  assert.equal(bridgeOutcome(temporary,temporary,null,0).difference,null)
  assert.equal(repairOutcome({total:1500},{total:750},500,100).limit,650)
  assert.equal(requiredSale(6000, v => 5250-v),5250)
  assert.equal(requiredSale(6000, v => 6400-v),6400)
  assert.equal(requiredSale(6000, () => null),null)
  assert.equal(monthDifference('2026-12','2027-08'),8)
})
test('example loan settles after ten payments without counting principal twice', () => {
  const loan=calculateLoan(4000,0,20,10)
  assert.equal(loan.payment,200)
  assert.equal(7000-loan.balance,5000)
})
test('a linked live listing uses its actual asking price and odometer and has unconfirmed towing', () => {
  const base={ id:'jazz',kind:'example',model:{make:'Honda',fuel:'petrol'},mileageKm:150000 }
  const offer={vehicle_id:'jazz',url:'https://www.marktplaats.nl/v/auto-s/honda/m100-test',title:'Jazz',source:'Marktplaats',price_eur:7350,year:2013,odometer_km:153001,observed_at:'2026-12-14'}
  const [car]=resolveOffers([offer],[base])
  assert.equal(car.price,7350)
  assert.equal(car.mileageKm,153001)
  assert.equal(car.id,offerId(offer))
  assert.equal(car.verified?.brakedKg,undefined)
})

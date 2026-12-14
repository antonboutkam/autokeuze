import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculateCost, defaultSettings, towing } from '../public_html/assets/core.mjs'
import { databaseCars } from '../public_html/assets/comparison-db.mjs'

test('one motor with two years and a priced occasion remains comparable on its stable ID', async t => {
  const snapshot = {date: '2026-12-13', motors: [['abc', 'TEST', 'Model', ['petrol',999,60,null,'hatchback'], [
    [2010,200,1000,5,null,800,1100,500,500], [2012,50,1000,5,null,900,900,0,0,49,50]]]],
    offers: [{id:'stock-123',motor:'abc',year:2010,price:4200,km:120000,title:'Model Comfort',date:'2026-12-14',
      url:'https://example.org/occasion',braked:1000,unbraked:500}]}
  t.mock.method(globalThis, 'fetch', async () => ({ok:true,json:async () => snapshot}))
  const cars = await databaseCars()
  assert.equal(cars.length,3)
  const [profile, offer] = await databaseCars(['stock-123','motor-abc-2010'])
  assert.equal(profile.id, 'motor-abc-2010')
  assert.equal(offer.modelId, profile.id)
  assert.equal(profile.databaseOffers.length,1)
  assert.equal(towing(profile,900,'braked').status,'unknown')
  assert.equal(towing(profile,750,'braked').status,'suitable')
  assert.equal(towing(offer,900,'braked').status,'suitable')
  const [partial] = await databaseCars(['motor-abc-2012'])
  assert.equal(towing(partial,900,'braked').status,'unknown')
  assert.equal(towing(partial,900,'unbraked').status,'unsuitable')
  assert.equal(partial.model.specs.brakedKg,null)
  const settings = {...defaultSettings({defaults:{}}), petrolPrice:2}
  assert.equal(calculateCost(profile,'realistic',settings).price,null)
  settings.rdwTrialPrice=5500
  assert.equal(calculateCost(profile,'realistic',settings).price,5500)
  assert.equal(calculateCost(offer,'realistic',settings).price,4200)
  assert.equal(calculateCost(profile,'realistic',settings,{price:5000}).trialPrice,false)
})

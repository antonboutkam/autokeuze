import test from 'node:test'
import assert from 'node:assert/strict'
import { cataloguePhoto } from '../public_html/assets/model-photos.mjs'

test('voorbeeldauto, carrosserie en bouwjaar krijgen voorrang op de algemene modelreeks', () => {
  const catalogue = {photos: [{asset:'aygo'},{asset:'aygo-2010'}], families:{'TOYOTA|AYGO':0},
    examples:{aygo:{key:'TOYOTA|AYGO',year:2010,photo:1}},
    variants:{'TOYOTA|AYGO':[{from:2009,to:2011,body:'hatchback',photo:1}]}}
  const lookup = (make,name,year,body,id) => cataloguePhoto(make,name,year,body,id,catalogue)
  assert.equal(lookup('Toyota','Aygo',2010,null,'aygo').asset,'aygo-2010')
  assert.equal(lookup('TOYOTA','AYGO',2009,'hatchback').asset,'aygo-2010')
  assert.equal(lookup('TOYOTA','AYGO',2009,'sedan').family,true)
  assert.equal(lookup('TOYOTA','AYGO',2020,'hatchback','aygo').family,true)
  assert.equal(lookup('Peugeot','108',2010,'hatchback','aygo'),null)
})

test('overlappende productiejaren vallen terug op de modelreeks', () => {
  const catalogue = {photos:[{asset:'serie'},{asset:'oud'},{asset:'nieuw'}],families:{'MERK|MODEL':0},
    generations:{'MERK|MODEL':[{from:2010,to:2016,photo:1},{from:2016,to:2022,photo:2}]}}
  const lookup = year => cataloguePhoto('Merk','Model',year,'sedan',null,catalogue)
  assert.equal(lookup(2015).generation,true)
  assert.equal(lookup(2016).family,true)
  assert.equal(lookup(2018).asset,'nieuw')
})

test('een Wikimedia-bronfoto houdt het bijschrift van een modelfoto', async () => {
  const { modelPhoto } = await import('../public_html/assets/view.mjs')
  const car = { id:'honda_jazz_2014_14', kind:'example', year:2014, model:{make:'Honda', name:'Jazz'} }
  const html = modelPhoto(car)
  assert.match(html, /<img src="https:\/\/(thumb|upload)\.wikimedia\.org\//)
  assert.match(html, /Modelfoto/)
  assert.match(html, /creativecommons\.org/)
  assert.doesNotMatch(html, /Advertentiefoto/)
})

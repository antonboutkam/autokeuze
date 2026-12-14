import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listingPhoto } from '../public_html/assets/listing-photos.mjs'
import { modelPhoto, photoTableLabel } from '../public_html/assets/view.mjs'

test('advertentiefoto blijft gekoppeld aan de juiste advertentie en heeft een eigen fotobijschrift', () => {
  const ad = {url: 'https://www.autotrack.nl/a/voorbeeld-1234567', source: 'AutoTrack', title: 'Voorbeeld 1.0'}
  const image = 'https://cdn.autotrack.nl/1234567/test.jpg'
  const car = {id: 'stock-one', kind: 'listing', model: {make:'Test',name:'Model'}, year:2020, fromMarket:true,
    adPhoto:listingPhoto({[ad.url]:image}, ad)}
  assert.match(modelPhoto(car,'auto.html?id=stock-one'), /Advertentiefoto/)
  assert.match(modelPhoto(car), /cdn\.autotrack\.nl/)
  assert.match(photoTableLabel(car), /<template>/)
  assert.equal(listingPhoto({[ad.url]:image}, {...ad,url:ad.url+'8'}),null)
  assert.equal(listingPhoto({[ad.url]:'https://example.com/image'}, ad),null)
  assert.match(modelPhoto({...car,adPhoto:null}), /Wikimedia Commons/)
})

test('Marktplaats-zoekresultaat gebruikt de eigen externe hoofdfoto', () => {
  const ad = {url:'https://www.marktplaats.nl/v/auto-s/toyota/m123456789-aygo', source:'Marktplaats',
    title:'Toyota Aygo', image:'https://images.marktplaats.com/api/v1/test.jpg'}
  assert.equal(listingPhoto({},ad).src, ad.image)
  assert.equal(listingPhoto({}, {...ad, image:'https://example.com/test.jpg'}), null)
})

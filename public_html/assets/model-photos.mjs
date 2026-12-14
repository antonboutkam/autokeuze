import { vehiclePhotos } from './vehicle-photos.mjs'

// A few checked example photos describe the exact year and body in the RDW catalogue.
const examplesByBody = {
  'FORD|FOCUS|2010|stationwagen': 'ford_focus_wagon_2010_18',
  'HONDA|JAZZ|2014|hatchback': 'honda_jazz_2014_14',
  'KIA|CEED|2019|stationwagen': 'kia_ceed_sw_2019_10',
  'KIA|CEED|2020|stationwagen': 'kia_ceed_sw_2020_10_gt',
  'SKODA|OCTAVIA|2018|stationwagen': 'skoda_octavia_2018_16tdi',
  'TESLA|MODEL 3|2021|sedan': 'tesla_model3_2021_pana',
  'TOYOTA|PRIUS PLUS|2015|mpv': 'toyota_prius_wagon_2015',
  'MG|MG4 ELECTRIC|2023|hatchback': 'mg4_2023_64',
  'MG|ZS EV|2022|hatchback': 'mg_zs_2022_standard',
}

let catalogue
let pending

export function loadModelPhotos() {
  pending ??= fetch('data/model-photos.json').then(r => r.ok ? r.json() : null)
    .then(data => { catalogue = data }).catch(() => {})
  return pending
}

export function cataloguePhoto(make, name, year, body, exampleId, data = catalogue) {
  if (!make || !name) return null
  const key = make.trim().toUpperCase() + '|' + name.trim().toUpperCase()
  const asset = examplesByBody[[key,year,body].join('|')]
  if (asset) return {...vehiclePhotos[asset], asset}
  if (!data) return null
  const example = data.examples?.[exampleId]
  if (example && example.key === key && example.year === year && data.photos[example.photo]) {
    return {...data.photos[example.photo], description: 'Modelfoto van ' + make + ' ' + name}
  }
  const specific = data.variants?.[key]?.find(item => year >= item.from && year <= item.to && body === item.body)
  if (specific) return data.photos[specific.photo] ?? null
  const periods = data.generations?.[key]?.filter(item => year >= item.from && year <= item.to)
  if (periods?.length === 1 && data.photos[periods[0].photo]) return {...data.photos[periods[0].photo], generation:true, description:'Generatie van ' + make + ' ' + name + ' uit ' + year}
  const photo = data.photos?.[data.families?.[key]]
  return photo ? {...photo, family: true, description:'Voorbeeldfoto bij ' + make + ' ' + name} : null
}

const emptyWeight = 641
const maximumWeight = 900

export function mountTowingControls(host) {
  host.classList.add('knaus-controls')
  host.innerHTML = `<div data-slider>
    <label>Rekengewicht Knaus <output></output>
      <input type="range" min="${emptyWeight}" max="${maximumWeight}" step="1" value="${maximumWeight}" aria-label="Rekengewicht Knaus in kilogram">
    </label>
    <div class="weight-scale"><span>${emptyWeight} kg leeg</span><span>${maximumWeight} kg maximaal</span></div>
  </div>
  <label class="check"><input type="checkbox" data-exact>Gewicht zelf invoeren</label>
  <label data-number hidden>Trekgewicht in kg<input name="minTow" type="number" min="0" max="100000" step="1" required></label>
  <fieldset class="brake-options"><legend>Rem van de caravan</legend>
    <label class="check"><input name="brakeType" type="radio" value="unknown" checked>Onbekend</label>
    <label class="check"><input name="brakeType" type="radio" value="braked">Geremd</label>
    <label class="check"><input name="brakeType" type="radio" value="unbraked">Ongeremd</label>
  </fieldset>`
  const range = host.querySelector('[type=range]')
  const exact = host.querySelector('[data-exact]')
  const weight = host.querySelector('[name=minTow]')
  const output = host.querySelector('output')
  const brake = host.closest('form').elements.brakeType

  function sync() {
    host.querySelector('[data-slider]').hidden = exact.checked
    host.querySelector('[data-number]').hidden = !exact.checked
    output.value = range.value + ' kg'
    range.setAttribute('aria-valuetext', output.value)
  }
  host.addEventListener('input', ({target}) => {
    if (target === weight && weight.validity.valid) range.value = weight.value
    if (target === range || (target === exact && !exact.checked)) weight.value = range.value
    sync()
  })
  return (minimum, brakeType) => {
    weight.value = minimum
    range.value = minimum
    exact.checked = minimum < emptyWeight || minimum > maximumWeight
    brake.value = ['braked', 'unbraked'].includes(brakeType) ? brakeType : 'unknown'
    sync()
  }
}

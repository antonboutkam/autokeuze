import { settingsFields } from './core.mjs'
import { positionTooltip } from './photo-tooltip.mjs'

const help = {
  maxPurchase: 'Dit is je grens voor de koopprijs plus bijkomende aankoopkosten. Laat dit leeg om ook duurdere auto’s te zien.',
  downPayment: 'Hoeveel eigen geld wil je bij aankoop inzetten? Bij € 10.000 aankoopkosten en € 6.000 eigen inleg blijft € 4.000 over om te lenen.',
  maxMonthly: 'Hoeveel mag er per maand van je rekening gaan tijdens de lening? De begroting telt de lopende autokosten, de maandtermijn en eventuele maandelijkse leningkosten bij elkaar op.',
  maxEconomicMonthly: 'Je grens voor de gemiddelde kosten over de hele gebruiksperiode. Hier tellen onder andere afschrijving, rente, brandstof, onderhoud, belasting en verzekering mee.',
  annualKm: 'Hoeveel kilometer verwacht je per jaar te rijden? De begroting gebruikt dit om onder meer je brandstof- of stroomkosten te berekenen.',
  years: 'Hoelang verwacht je de auto te houden? De begroting rondt de periode af op hele maanden. Een half jaar vul je in als 0,5.',
  rdwTrialPrice: 'Met dit bedrag kun je RDW-profielen zonder concrete advertentie doorrekenen. De tabel markeert de gebruikte aanname als eigen proefprijs.',
  'finance-yes': 'Je kunt het deel boven je beschikbare eigen inleg lenen. Stel hieronder de leenlimiet, rente en looptijd in.',
  'finance-no': 'Je ziet alleen koopopties die je volledig uit je eigen inleg kunt betalen, inclusief bijkomende aankoopkosten.',
  maxBorrow: 'De hoogste lening die je wilt aangaan. Laat het veld leeg als je geen afzonderlijke leenlimiet wilt instellen.',
  apr: 'De jaarrente bepaalt samen met het leenbedrag en de looptijd je maandtermijn. Vul 0 in voor een renteloze lening.',
  loanMonths: 'Het aantal maanden waarin je de lening aflost. Verkoop je de auto eerder, dan zie je de resterende schuld in de kasbegroting.',
  loanFee: 'Een bedrag dat je één keer bij het afsluiten van een lening betaalt. Het telt mee bij de aankoopuitgaven en in de kosten van het eerste jaar.',
  monthlyFee: 'Vaste kosten die de kredietverstrekker elke maand boven op rente en aflossing rekent. Vul 0 in als die er niet zijn.',
  onlyTow: 'Zet dit aan om de koopopties te filteren op het gewicht en het remtype van je Knaus. Zet het uit om ook auto’s met minder trekvermogen te vergelijken.',
  'weight-641': 'De Knaus weegt leeg 641 kg volgens het kentekenregister. Voor een beladen rit telt ook het gewicht van de bagage mee.',
  'weight-750': 'Gebruik 750 kg om een lichtere belading te verkennen. Dit gewicht is een schatting. Het werkelijke beladen gewicht is nog onbekend.',
  'weight-900': '900 kg is de toegestane maximummassa van je Knaus. Kies dit als je tot dat gewicht wilt kunnen beladen.',
  'weight-custom': 'Kies deze optie om met een ander gewicht te rekenen, bijvoorbeeld het gemeten gewicht van je reisklare caravan.',
  customKg: 'Vul het totale gewicht van de caravan met alle bagage in kilogram in.',
  'brakeType-unknown': 'De begroting controleert beide trekgewichten. Als de geschiktheid afhangt van het remtype, blijft de uitkomst onbekend.',
  'brakeType-braked': 'Kies dit als je hebt vastgesteld dat de caravan geremd is. De vergelijking gebruikt dan het geremde trekgewicht van de auto.',
  'brakeType-unbraked': 'Kies dit voor een caravan zonder eigen rem. De vergelijking gebruikt dan het ongeremde trekgewicht van de auto.',
  includeUnknown: 'Laat ook auto’s zien waarvoor de beschikbare trekgegevens nog geen uitsluitsel geven. Controleer bij zo’n auto de specifieke uitvoering.',
  petrolPrice: 'De prijs per liter benzine waarmee je de brandstofkosten wilt berekenen. Laat het veld leeg voor de getoonde scenariowaarde.',
  dieselPrice: 'De literprijs voor diesel waarmee de begroting het verbruik van dieselauto’s omrekent naar euro’s.',
  lpgPrice: 'De prijs per liter LPG. Eventuele benzine voor het starten wordt apart berekend met de benzineprijs.',
  homePrice: 'Je stroomtarief per afgenomen kWh thuis. Het telt mee voor het deel dat je thuis laadt.',
  workPrice: 'Wat je op het werk per kWh betaalt. Vul 0 in als laden gratis is. Bij een onbekend tarief en een positief werkaandeel blijven de stroomkosten onbekend.',
  publicPrice: 'Je tarief per kWh aan een gewone openbare laadpaal. Dit geldt voor het aandeel dat overblijft na thuisladen, werkladen en snelladen.',
  fastPrice: 'Je tarief per kWh bij een snellader. De begroting past dit toe op het ingestelde aandeel snelladen.',
  homeShare: 'Welk percentage van je stroom verwacht je thuis te laden? Gebruik 0 zolang je thuis niet laadt.',
  workShare: 'Welk percentage van je stroom laad je op het werk? Vul bij een positief aandeel ook je werktarief in.',
  fastShare: 'Welk percentage van je stroom laad je bij snelladers? Het resterende percentage na thuis, werk en snel gaat naar openbare laadpalen.',
  chargingLoss: 'Het deel van de afgenomen stroom dat de accu niet bereikt. Bij 10% verlies koop je 10 kWh in om 9 kWh in de accu te krijgen.',
  province: 'Kies de provincie waarvoor je de motorrijtuigenbelasting wilt ramen. De begroting gebruikt een provinciaal bedrag als dat beschikbaar is.',
  taxOverride: 'Vul een maandbedrag in om voor alle auto’s met dezelfde motorrijtuigenbelasting te rekenen. Laat het leeg om de bedragen per auto te gebruiken.',
  insuranceOverride: 'Vul een maandpremie in om alle auto’s met hetzelfde verzekeringsbedrag door te rekenen. Laat het veld leeg voor de premie per auto.',
  scenario: 'Kies optimistisch, realistisch of pessimistisch. De kostenramingen en de getoonde standaardtarieven volgen die keuze. Je eigen ingevulde bedragen blijven gelden.',
  mode: 'Per jaar toont de kosten van elk afzonderlijk gebruiksjaar. Tot en met het jaar telt de kosten vanaf de aankoop bij elkaar op.',
}

export function setupFieldHelp(form) {
  let open, pinned, timer
  function close() {
    clearTimeout(timer)
    if (!open) return
    open.hidden = true
    open.previousElementSibling.setAttribute('aria-expanded', 'false')
    open = null
    pinned = false
  }
  function show(button, pin = false) {
    clearTimeout(timer)
    const tip = button.nextElementSibling
    if (open !== tip) close()
    open = tip
    pinned ||= pin
    tip.hidden = false
    button.setAttribute('aria-expanded', 'true')
    positionTooltip(tip, button)
  }
  form.addEventListener('keydown', event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  })
  const dialog = form.closest('dialog')
  dialog.addEventListener('close', close)
  dialog.addEventListener('scroll', () => {
    if (!open) return
    const button = open.previousElementSibling
    const rect = button.getBoundingClientRect()
    const bounds = dialog.getBoundingClientRect()
    if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) close()
    else positionTooltip(open, button)
  }, { capture: true, passive: true })
  window.addEventListener('resize', close)
  form.addEventListener('click', event => {
    if (!event.target.closest('.field-help-button, .field-help-text')) close()
  })
  return function attach() {
    for (const field of form.querySelectorAll('input[name], select[name]')) {
      const label = field.closest('label')
      if (label.parentElement.classList.contains('budget-help-field')) continue
      const key = field.type === 'radio' ? field.name + '-' + field.value : field.name
      const wrapper = document.createElement('div')
      wrapper.className = 'budget-help-field'
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'field-help-button'
      button.textContent = '?'
      const title = settingsFields[field.name]?.[0] ?? (label.firstChild.textContent.trim() || label.textContent.trim())
      button.setAttribute('aria-label', 'Uitleg bij ' + title)
      const tip = document.createElement('span')
      tip.className = 'field-help-text'
      tip.id = 'budget-help-' + key
      tip.hidden = true
      tip.setAttribute('role', 'tooltip')
      tip.textContent = help[key]
      button.setAttribute('aria-expanded', 'false')
      button.setAttribute('aria-controls', tip.id)
      button.setAttribute('aria-describedby', tip.id)
      field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), tip.id].filter(Boolean).join(' '))
      label.before(wrapper)
      wrapper.append(label, button, tip)
      button.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') show(button) })
      button.addEventListener('focus', () => show(button))
      button.addEventListener('blur', close)
      button.addEventListener('click', () => { if (open === tip && pinned) close(); else show(button, true) })
      const leave = () => { if (!pinned && open === tip && document.activeElement !== button) timer = setTimeout(close, 180) }
      button.addEventListener('pointerleave', leave)
      tip.addEventListener('pointerenter', () => clearTimeout(timer))
      tip.addEventListener('pointerleave', leave)
    }
  }
}

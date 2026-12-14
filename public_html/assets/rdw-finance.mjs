const quarterlyTax = {
  petrol: [43, 53, 70, 92, 119, 145, 172, 199, 226, 253, 280, 307, 333, 360, 387, 414, 441, 468, 495, 522],
  diesel: [142, 168, 201, 245, 288, 332, 375, 418, 462, 505, 549, 592, 636, 679, 722, 766, 809, 853, 896, 940],
  lpg: [161, 191, 227, 264, 309, 354, 399, 444, 489, 534, 579, 624, 670, 715, 760, 805, 850, 895, 940, 985],
  electric: [30, 37, 49, 64, 83, 102, 120, 139, 158, 177, 196, 214, 233, 252, 271, 290, 309, 327, 346, 365],
}

export const rdwTax = {
  province: 'Noord-Holland',
  year: 2026,
  url: 'https://www.autoplaat.nl/wegenbelasting/noord-holland',
}

export function rdwMassBand(mass) {
  return Number.isFinite(mass) && mass > 0 ? Math.ceil((mass - 50) / 100) * 100 : null
}

export function rdwBudgetCosts(profile, scenario, settings) {
  const age = Math.max(0, rdwTax.year - profile.year)
  const { annualKm, years } = settings
  const factor = { optimistic: 0.8, realistic: 1, pessimistic: 1.35 }[scenario]
  const maintenance = (45 + Math.min(age, 20) * 4 + annualKm * .02 / 12) * (profile.fuel === 'electric' ? .85 : 1)
  const insurance = 70
  const taxFuel = ['hybrid', 'phev'].includes(profile.fuel) ? 'petrol' : profile.fuel
  const tax = quarterlyTax[taxFuel]?.[(profile.massBand - 700) / 100]
  const retained = Math.pow(age < 7 ? .87 : .92, years) * Math.pow(.96, annualKm * years / 10000)
  const useFactor = { optimistic: 1, realistic: 1.12, pessimistic: 1.28 }[scenario]
  return {
    maintenanceMonthly: Math.round(maintenance * factor),
    insuranceMonthly: Math.round(insurance * factor),
    taxMonthly: settings.province === rdwTax.province && tax != null ? tax / 3 : null,
    litersPer100Km: profile.liters == null ? null : profile.liters * useFactor,
    kwhPer100Km: profile.kwh == null ? null : profile.kwh * useFactor,
    startupPetrolPer100Km: profile.fuel === 'lpg' ? .2 * factor : 0,
    residualPercent: Math.min(100, 100 * retained / factor),
  }
}

export function validRdwProfile(profile, fuel) {
  return profile?.fuel === fuel && Number.isInteger(profile.year) && profile.year >= 2005 && profile.year <= rdwTax.year
    && ['massBand', 'liters', 'kwh'].every(key => profile[key] === null || (Number.isFinite(profile[key]) && profile[key] > 0))
}

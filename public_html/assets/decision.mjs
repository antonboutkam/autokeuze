import { calculateCost } from './core.mjs'

const known = (...values) => values.every(Number.isFinite)
const sum = (...values) => known(...values) ? values.reduce((a, b) => a + b, 0) : null

// A missing period-specific sale price is an unknown, especially for a short bridge.
export function phase(car, scenario, settings, months, purchasePrice, salePrice, assumptions = {}) {
  const overrides = { ...assumptions }
  if (purchasePrice != null) overrides.price = purchasePrice
  if (salePrice != null) overrides.residualValue = salePrice
  const cost = calculateCost(car, scenario, { ...settings, years: months / 12 }, overrides)
  if (cost.residualMismatch || (salePrice == null && cost.residual == null)) {
    return { ...cost, total: null, monthly: null, saleNet: null, needsSale: true }
  }
  return cost
}

export function bridgeOutcome(direct, temporary, successor, rental) {
  const total = sum(temporary.total, successor?.total, rental)
  const difference = known(total, direct.total) ? total - direct.total : null
  return { total, difference }
}

export function repairOutcome(replacement, retained, repair, downtimeCost) {
  const limit = known(replacement.total, retained.total, downtimeCost)
    ? replacement.total - retained.total - downtimeCost : null
  return { limit, total: sum(retained.total, repair, downtimeCost) }
}

export function monthDifference(start, end) {
  const serial = value => {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value)
    return m ? Number(m[1]) * 12 + Number(m[2]) : NaN
  }
  return serial(end) - serial(start)
}

// A higher sale receipt can also reduce interest on the successor's loan.
export function requiredSale(maximum, differenceAt) {
  const cheap = differenceAt(0)
  if (cheap == null || !Number.isFinite(maximum)) return null
  if (cheap <= 0) return 0
  let low = 0, high = Math.max(1, Math.ceil(maximum))
  let upper = differenceAt(high)
  while (upper != null && upper > 0 && high < 10000000) {
    high = Math.min(10000000, high * 2)
    upper = differenceAt(high)
  }
  if (upper == null || upper > 0) return null
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (differenceAt(mid) > 0) low = mid + 1
    else high = mid
  }
  return low
}

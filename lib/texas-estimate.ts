import { requiredHivesFor } from '@/lib/hive-requirement';
import type { CountyRules } from '@/lib/county-types';

export function positiveNumber(value: unknown): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function texasEstimate(county: CountyRules, inputs: {
  acres?: unknown; beeAcres?: unknown; propertyValue?: unknown; landValue?: unknown; improvementValue?: unknown;
}) {
  const totalAcres = positiveNumber(inputs.acres);
  const totalValue = positiveNumber(inputs.propertyValue);
  const explicitArea = inputs.beeAcres != null && String(inputs.beeAcres).trim() !== '';
  const improvement = positiveNumber(inputs.improvementValue);
  const homesteadAcres = improvement > 0 ? Math.min(1, totalAcres) : 0;
  const available = Math.max(0, totalAcres - homesteadAcres);
  const agEligibleAcres = explicitArea ? positiveNumber(inputs.beeAcres) : available;
  const minimum = Math.max(5, county.minAcres);
  const issue = !totalAcres ? 'missing-acres'
    : totalAcres < minimum ? 'too-small'
    : !explicitArea && totalAcres > 20 ? 'choose-portion'
    : agEligibleAcres < minimum || agEligibleAcres > 20 || agEligibleAcres > available ? 'invalid-portion'
    : !totalValue ? 'missing-value' : null;
  const qualifies = issue === null;
  const effectiveTaxRate = county.avgTaxRate / 100;
  const landValue = Math.min(totalValue, positiveNumber(inputs.landValue) ||
    (improvement > 0 && improvement < totalValue ? totalValue - improvement : totalValue * 0.6));
  const agLandMarketValue = qualifies ? landValue * agEligibleAcres / totalAcres : 0;
  // Improvements and every acre outside the modeled beekeeping area stay at market value.
  const homesteadValue = totalValue - agLandMarketValue;
  const currentTaxes = totalValue * effectiveTaxRate;
  const homesteadTaxes = homesteadValue * effectiveTaxRate;
  const agTaxes = qualifies ? agEligibleAcres * county.agProductivityValue * effectiveTaxRate : 0;
  const totalWithAg = homesteadTaxes + agTaxes;
  const annualSavings = qualifies ? Math.max(0, currentTaxes - totalWithAg) : 0;
  const savingsPercent = currentTaxes > 0 ? annualSavings / currentTaxes * 100 : 0;
  const requiredHives = qualifies ? requiredHivesFor(county, agEligibleAcres) : 0;
  const hiveCost = 197;
  const nucCost = 260;
  const totalUpfront = requiredHives * (hiveCost + nucCost);
  const annualMgmt = requiredHives * 75;
  const netAnnualSavings = annualSavings - annualMgmt;
  const roiMonths = netAnnualSavings > 0 ? Math.ceil(totalUpfront / netAnnualSavings * 12) : null;
  return { issue, qualifies, totalAcres, totalValue, agEligibleAcres, homesteadAcres, hasHomestead: homesteadAcres > 0,
    effectiveTaxRate, currentTaxes, homesteadValue, homesteadTaxes, agLandMarketValue, agTaxes, totalWithAg,
    annualSavings, savingsPercent, requiredHives, hiveCost, nucCost, totalUpfront, annualMgmt, netAnnualSavings, roiMonths };
}

export function texasEstimateParams(params: URLSearchParams) {
  return { acres: params.get('acres'), beeAcres: params.get('beeAcres'), propertyValue: params.get('propertyValue'),
    landValue: params.get('landValue'), improvementValue: params.get('improvementValue') };
}

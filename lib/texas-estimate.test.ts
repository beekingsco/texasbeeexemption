import test from 'node:test';
import assert from 'node:assert/strict';
import { texasEstimate, texasEstimateParams } from '@/lib/texas-estimate';

const county = {
  name: 'Test', region: 'East TX', cad: { name: '', website: '', phone: '' },
  minAcres: 5, minHives: 6, additionalHivesPer: 5,
  avgTaxRate: 2, agProductivityValue: 145, notes: '',
};

test('rejects undersized, oversized, missing and impossible acreage', () => {
  for (const [acres, beeAcres, issue] of [
    [2.06, undefined, 'too-small'],
    [24, undefined, 'choose-portion'],
    [24, 23, 'invalid-portion'],
    [24, 20.01, 'invalid-portion'],
    [10, 11, 'invalid-portion'],
    [10, 4.99, 'invalid-portion'],
    ['', undefined, 'missing-acres'],
  ] as const) {
    const result = texasEstimate(county, { acres, beeAcres, propertyValue: 300000 });
    assert.equal(result.issue, issue);
    assert.equal(result.annualSavings, 0);
    assert.equal(result.requiredHives, 0);
    assert.equal(result.roiMonths, null);
  }
});

test('accepts boundary acreage and preserves the market value of land outside the area', () => {
  assert.equal(texasEstimate(county, { acres: 5, propertyValue: 100000 }).qualifies, true);
  const estimate = texasEstimate(county, texasEstimateParams(new URLSearchParams(
    'acres=24&beeAcres=20&propertyValue=300000&landValue=240000&improvementValue=60000&taxRate=20',
  )));
  assert.equal(estimate.qualifies, true);
  assert.equal(estimate.agLandMarketValue, 200000);
  assert.equal(estimate.currentTaxes, 6000);
  assert.equal(estimate.totalWithAg, 2058);
  assert.equal(estimate.annualSavings, 3942);
});

test('never invents a property value or includes gross honey sales in payback', () => {
  assert.equal(texasEstimate(county, { acres: 7 }).issue, 'missing-value');
  const estimate = texasEstimate(county, {
    acres: 7, propertyValue: 130161, landValue: 61182.3333333333, improvementValue: 59900,
  });
  assert.equal(estimate.requiredHives, 7);
  assert.equal(Math.round(estimate.annualSavings * 100), 103144);
  assert.equal(estimate.roiMonths, 76);
  assert.equal(texasEstimate(county, { acres: 7, propertyValue: 10000 }).roiMonths, null);
});

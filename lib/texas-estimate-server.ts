import { loadTexasCounties } from './county-rules';
import { texasEstimate } from './texas-estimate';

export async function verifiedTexasEstimate(countyName: unknown, inputs: Record<string, unknown>) {
  if (typeof countyName !== 'string' || !countyName.trim()) return null;
  const { counties } = await loadTexasCounties();
  const county = counties.find(c => c.name.toLowerCase() === countyName.trim().toLowerCase());
  if (!county) return null;
  const estimate = texasEstimate(county, inputs);
  return estimate.qualifies ? estimate : null;
}

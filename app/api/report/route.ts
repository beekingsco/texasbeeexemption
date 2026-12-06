import { NextRequest, NextResponse } from 'next/server';
import suppliersData from '@/data/texas-nuc-suppliers.json';
import { loadTexasCounties } from '@/lib/county-rules';
import type { CountyRules } from '@/lib/county-types';
import { texasEstimate, texasEstimateParams } from '@/lib/texas-estimate';

type County = CountyRules;

interface Supplier {
  name: string;
  county: string;
  region: string;
  city: string;
  contact: {
    phone: string;
    email: string;
    website: string;
    facebook: string;
  };
  nucTypes: string[];
  priceRange: string;
  season: string;
  notes: string;
}

// Map county regions to supplier regions
const regionMapping: Record<string, string[]> = {
  'Central TX': ['Central', 'Southeast'],
  'East TX': ['East', 'North Central', 'Southeast'],
  'Gulf Coast': ['Gulf Coast', 'Southeast', 'Central'],
  'Hill Country': ['Hill Country', 'Central', 'South'],
  'North TX': ['North Central', 'East', 'Central'],
  'Panhandle': ['Panhandle', 'North Central', 'West'],
  'South TX': ['South', 'Gulf Coast', 'Central'],
  'West TX': ['West', 'Panhandle', 'Central'],
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const countyName = searchParams.get('county');
  const name = searchParams.get('name') || 'Property Owner';
  const email = searchParams.get('email') || '';

  if (!countyName) {
    return NextResponse.json({ error: 'County is required' }, { status: 400 });
  }

  const { counties } = await loadTexasCounties();
  const county = counties.find(
    (c) => c.name.toLowerCase() === countyName.toLowerCase()
  );

  if (!county) {
    return NextResponse.json({ error: 'County not found' }, { status: 404 });
  }

  const estimate = texasEstimate(county, texasEstimateParams(searchParams));
  if (!estimate.qualifies) {
    return NextResponse.json({ error: 'Enter valid acreage and market value in the Texas calculator before requesting a report.' }, { status: 400 });
  }
  // Supplier matching
  const suppliers = suppliersData as Supplier[];
  const matchedRegions = regionMapping[county.region] || ['Central'];
  const nearbySuppliers = suppliers.filter((s) =>
    matchedRegions.includes(s.region)
  );

  return NextResponse.json({
    county,
    calculations: {
      ...estimate,
      acres: estimate.totalAcres,
      propertyValue: estimate.totalValue,
      taxRate: county.avgTaxRate,
      annualMaintenance: estimate.annualMgmt,
      netAnnualBenefit: estimate.netAnnualSavings,
      fiveYearSavings: estimate.annualSavings * 5,
      tenYearSavings: estimate.annualSavings * 10,
    },
    personalInfo: {
      name,
      email,
    },
    suppliers: nearbySuppliers,
    generatedAt: new Date().toISOString(),
  });
}

import { verifiedTexasEstimate } from '@/lib/texas-estimate-server';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { stripe, getOrCreatePrice, TierKey, TIERS } from '@/lib/stripe';
import { validateCoupon, redeemCoupon } from '@/lib/coupons';
import { captureBeeLead, LeadInputError } from '@/lib/capture-bee-lead';
import { isValidLeadEmail } from '@/lib/lead-qualification';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { tier, propertyData, county, couponCode, customerEmail, customerName } = body as {
      tier: TierKey;
      propertyData?: Record<string, string>;
      county?: string;
      couponCode?: string;
      customerEmail?: string;
      customerName?: string;
    };

    if (!tier || !TIERS[tier]) {
      return NextResponse.json({ error: 'Invalid tier' }, { status: 400 });
    }

    let checkoutEmail = typeof customerEmail === 'string' ? customerEmail.trim() : '';
    if (!checkoutEmail && typeof propertyData?.email === 'string') checkoutEmail = propertyData.email.trim();

    if (tier === 'single') {
      if (!isValidLeadEmail(checkoutEmail)) {
        return NextResponse.json(
          { error: 'Enter a valid email to continue to checkout.', code: 'email_required' },
          { status: 400 },
        );
      }
      const estimate = await verifiedTexasEstimate(county, propertyData ?? {});
      if (!estimate) {
        return NextResponse.json({ error: 'Start with a valid Texas property estimate before buying a report.' }, { status: 400 });
      }
      try {
        await captureBeeLead(req, {
          ...propertyData,
          email: checkoutEmail,
          name: customerName || propertyData?.name || '',
          address: propertyData?.address || '',
          county: county || '',
          state: propertyData?.state || '',
          acres: propertyData?.acres,
          appraisedValue: propertyData?.propertyValue,
          estimatedSavings: estimate.annualSavings,
          lat: propertyData?.lat,
          lng: propertyData?.lng,
        }, 'report_checkout');
      } catch (error) {
        if (error instanceof LeadInputError) {
          return NextResponse.json({ error: error.message, code: 'email_required' }, { status: 400 });
        }
        console.error('report lead save failed', error);
        return NextResponse.json({ error: 'We could not save your email. Please try again.' }, { status: 500 });
      }
      if (propertyData) propertyData.email = checkoutEmail;
    }

    const priceId = await getOrCreatePrice(tier);
    const tierConfig = TIERS[tier];

    // Build metadata from property data
    const metadata: Record<string, string> = {
      tier,
      ...(county && { county }),
      ...(propertyData?.name && { customer_name: propertyData.name }),
      ...(propertyData?.email && { customer_email: propertyData.email }),
      ...(propertyData?.acres && { acres: propertyData.acres }),
      ...(propertyData?.propertyValue && { property_value: propertyData.propertyValue }),
      ...(propertyData?.taxRate && { tax_rate: propertyData.taxRate }),
    };

    // Build the success URL — redirect back to report with access token
    const origin = req.headers.get('origin') || 'https://beeexemption.com';
    
    // Build report params from propertyData
    const reportParams = new URLSearchParams();
    if (propertyData) {
      Object.entries(propertyData).forEach(([key, value]) => {
        if (value) reportParams.set(key, value);
      });
    }
    if (county) reportParams.set('county', county);
    
    // Agent tier gets its own onboarding success page
    const successUrl = tier === 'agent'
      ? `${origin}/agent/onboard?session_id={CHECKOUT_SESSION_ID}`
      : `${origin}/report/success?session_id={CHECKOUT_SESSION_ID}&${reportParams.toString()}`;
    const cancelUrl = tier === 'agent'
      ? `${origin}/agents`
      : `${origin}/report?${reportParams.toString()}`;

    // Handle coupon logic for all tiers
    let trialDays: number | undefined;
    let stripeCouponId: string | undefined;

    if (couponCode) {
      const couponResult = validateCoupon(couponCode);
      if (couponResult.valid && couponResult.coupon) {
        const c = couponResult.coupon;
        
        // Fix 6: Tier compatibility check - trial promos only for subscriptions
        if (c.type === 'trial' && tierConfig.mode !== 'subscription') {
          return NextResponse.json(
            { error: 'This promo code cannot be applied to one-time payments' },
            { status: 400 }
          );
        }
        
        metadata.coupon_code = c.code;
        metadata.coupon_campaign = c.campaign;

        if (c.type === 'trial') {
          trialDays = c.value;
        } else if (c.type === 'discount') {
          // Create a one-time Stripe coupon for the discount
          const sc = await stripe.coupons.create({
            percent_off: c.value,
            duration: 'once',
            name: `Promo ${c.code}`,
          });
          stripeCouponId = sc.id;
        }
        try { await redeemCoupon(couponCode); } catch { /* file-system write not available in serverless — non-fatal */ }
      }
    }

    // Fix 7: Default 7-day trial for all agents; coupon can extend it
    // Use !== undefined to handle 0-day trials correctly
    const subscriptionTrialDays: number | undefined = tier === 'agent' 
      ? (trialDays !== undefined ? trialDays : 7) 
      : ('trialDays' in tierConfig ? (tierConfig as { trialDays?: number }).trialDays : undefined);

    // Create checkout session params
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: tierConfig.mode,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata,
      ...(stripeCouponId ? { discounts: [{ coupon: stripeCouponId }] } : {}),
      payment_intent_data: tierConfig.mode === 'payment' ? { metadata } : undefined,
      subscription_data: tierConfig.mode === 'subscription' ? {
        metadata,
        ...(subscriptionTrialDays ? { trial_period_days: subscriptionTrialDays } : {}),
      } : undefined,
    };

    // Prefill Stripe with the captured lead email. An explicit customerEmail still wins for agent checkout.
    if (tier === 'single' && checkoutEmail) {
      sessionParams.customer_email = checkoutEmail;
    } else if (customerEmail) {
      sessionParams.customer_email = customerEmail;
    } else if (propertyData?.email) {
      sessionParams.customer_email = propertyData.email;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Stripe checkout error:', error);
    return NextResponse.json(
      { error: 'Failed to create checkout session' },
      { status: 500 }
    );
  }
}

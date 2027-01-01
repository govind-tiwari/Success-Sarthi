import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { getBillingSettings, mapFeeOffer, todayDateIso } from '@/lib/server/fees';

export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const url = new URL(req.url);
  const schoolId = getAuthorizedSchoolId(url.searchParams.get('schoolId'));
  const today = todayDateIso();

  // STRICTLY public, active, non-expired, global or class-scoped offers only.
  // NEVER return scope === 'student' or target_student_ids!
  const [settings, offersRes] = await Promise.all([
    getBillingSettings(supabase, schoolId),
    supabase
      .from('fee_offers')
      .select(
        'id, school_id, code, title, description, offer_type, scope, is_public, target_class_names, discount_paise, discount_bps, bundle_months, bundle_total_paise, applicable_periods, min_months, start_date, expiry_date, max_redemptions, redemptions_count, is_active, created_at, updated_at'
      )
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .eq('is_public', true)
      .in('scope', ['global', 'class'])
      .gte('expiry_date', today)
      .order('expiry_date', { ascending: true }),
  ]);

  if (!settings.publicOfferBannerEnabled) {
    return NextResponse.json({ offers: [], bannerEnabled: false });
  }

  const { data, error } = offersRes;

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Failed to load public offers.' },
      { status: 500 }
    );
  }

  const offers = (data || [])
    .map((row) => mapFeeOffer(row as Record<string, unknown>))
    .filter((offer) => {
      if (offer.scope !== 'global' && offer.scope !== 'class') return false;
      if (offer.startDate && offer.startDate > today) return false;
      if (offer.maxRedemptions !== null && offer.redemptionsCount >= offer.maxRedemptions) {
        return false;
      }
      return true;
    })
    .map((offer) => ({
      id: offer.id,
      schoolId: offer.schoolId,
      code: offer.code,
      title: offer.title,
      description: offer.description,
      offerType: offer.offerType,
      scope: offer.scope,
      targetClassNames: offer.targetClassNames,
      discountPaise: offer.discountPaise,
      discountBps: offer.discountBps,
      bundleMonths: offer.bundleMonths,
      bundleTotalPaise: offer.bundleTotalPaise,
      applicablePeriods: offer.applicablePeriods,
      minMonths: offer.minMonths,
      startDate: offer.startDate,
      expiryDate: offer.expiryDate,
    }));

  return NextResponse.json(
    { offers, bannerEnabled: true },
    { headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' } }
  );
}

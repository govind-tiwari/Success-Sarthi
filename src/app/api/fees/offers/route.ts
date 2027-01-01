import crypto from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  isValidBillingPeriod,
  isValidIsoDate,
  mapFeeOffer,
  parseNonNegativeIntPaise,
  recordBillingAuditLog,
  requireFeeAdmin,
  requireFeeStaff,
  sanitizeOfferForStudentOrPublic,
  todayDateIso,
  getStudentRecordFromErp,
  getStudentRedeemedOfferIds,
} from '@/lib/server/fees';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';
import { notifyFeeOfferMutation } from '@/lib/server/notificationTriggers';
import type { FeeOffer, FeeOfferScope, FeeOfferType } from '@/types/erp';

function offerNotificationInput(offer: FeeOffer) {
  return {
    id: offer.id,
    code: offer.code,
    title: offer.title,
    description: offer.description,
    offerType: offer.offerType,
    scope: offer.scope,
    isPublic: offer.isPublic,
    isActive: offer.isActive,
    targetClassNames: offer.targetClassNames,
    targetStudentIds: offer.targetStudentIds,
    discountPaise: offer.discountPaise,
    discountBps: offer.discountBps,
    bundleMonths: offer.bundleMonths,
    bundleTotalPaise: offer.bundleTotalPaise,
    applicablePeriods: offer.applicablePeriods,
    minMonths: offer.minMonths,
    startDate: offer.startDate,
    expiryDate: offer.expiryDate,
    maxRedemptions: offer.maxRedemptions,
  };
}

const VALID_OFFER_TYPES = new Set<FeeOfferType>(['fixed', 'percentage', 'bundle', 'advance']);
const VALID_SCOPES = new Set<FeeOfferScope>(['global', 'class', 'student']);

function normalizeStringArray(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(new Set(input.map((v) => String(v || '').trim()).filter(Boolean)));
}

export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const url = new URL(req.url);
  const requestedSchool = getAuthorizedSchoolId(url.searchParams.get('schoolId'));

  // 1. Check if caller is a student/parent
  const studentCtx = await resolveStudentAccessContext(supabase, req);
  if (studentCtx) {
    const today = todayDateIso();
    const [offersRes, student, redeemedIds] = await Promise.all([
      supabase
        .from('fee_offers')
        .select('*')
        .eq('school_id', studentCtx.schoolId)
        .eq('is_active', true)
        .gte('expiry_date', today)
        .order('expiry_date', { ascending: true }),
      getStudentRecordFromErp(supabase, studentCtx.schoolId, studentCtx.studentId),
      getStudentRedeemedOfferIds(supabase, studentCtx.schoolId, studentCtx.studentId),
    ]);

    if (offersRes.error) {
      return NextResponse.json({ error: offersRes.error.message || 'Failed to load offers.' }, { status: 500 });
    }

    const redeemedSet = new Set(redeemedIds);
    const studentClass = (student?.className || '').trim().toLowerCase();

    const eligibleOffers = (offersRes.data || [])
      .map((r) => mapFeeOffer(r as Record<string, unknown>))
      .filter((offer) => {
        if (offer.startDate && offer.startDate > today) return false;
        if (offer.maxRedemptions !== null && offer.redemptionsCount >= offer.maxRedemptions) {
          return false;
        }
        if (redeemedSet.has(offer.id)) return false;
        if (offer.scope === 'global') return true;
        if (offer.scope === 'class') {
          return (
            Boolean(studentClass) &&
            offer.targetClassNames.some((c) => c.trim().toLowerCase() === studentClass)
          );
        }
        if (offer.scope === 'student') {
          return offer.targetStudentIds.includes(studentCtx.studentId);
        }
        return false;
      })
      .map(sanitizeOfferForStudentOrPublic);

    return NextResponse.json({ offers: eligibleOffers });
  }

  // 2. Otherwise require staff/admin
  const authCheck = await requireFeeStaff(supabase, req, requestedSchool);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const schoolId = authCheck.user.impersonation?.schoolId || requestedSchool;
  const { data, error } = await supabase
    .from('fee_offers')
    .select('*')
    .eq('school_id', schoolId)
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message || 'Failed to load offers.' }, { status: 500 });
  }

  return NextResponse.json({
    offers: (data || []).map((r) => mapFeeOffer(r as Record<string, unknown>)),
  });
}

export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const schoolId = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  const authCheck = await requireFeeAdmin(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const title = String(body.title || '').trim();
  const offerType = String(body.offerType || '') as FeeOfferType;
  const scope = String(body.scope || 'global') as FeeOfferScope;

  if (!code || code.length > 40) {
    return NextResponse.json({ error: 'Valid offer code (1-40 alphanumeric chars) is required.' }, { status: 400 });
  }
  if (!title || title.length > 160) {
    return NextResponse.json({ error: 'Offer title (1-160 chars) is required.' }, { status: 400 });
  }
  if (!VALID_OFFER_TYPES.has(offerType)) {
    return NextResponse.json({ error: 'offerType must be one of: fixed, percentage, bundle, advance.' }, { status: 400 });
  }
  if (!VALID_SCOPES.has(scope)) {
    return NextResponse.json({ error: 'scope must be one of: global, class, student.' }, { status: 400 });
  }

  const discountPaise = body.discountPaise !== undefined ? parseNonNegativeIntPaise(body.discountPaise) : 0;
  if (discountPaise === null) {
    return NextResponse.json({ error: 'discountPaise must be a non-negative integer.' }, { status: 400 });
  }

  const discountBps = body.discountBps !== undefined ? Number(body.discountBps) : 0;
  if (!Number.isInteger(discountBps) || discountBps < 0 || discountBps > 10000) {
    return NextResponse.json({ error: 'discountBps must be an integer between 0 and 10000.' }, { status: 400 });
  }

  const bundleMonths =
    body.bundleMonths !== undefined && body.bundleMonths !== null && body.bundleMonths !== ''
      ? Number(body.bundleMonths)
      : 0;
  if (!Number.isInteger(bundleMonths) || bundleMonths < 0) {
    return NextResponse.json({ error: 'bundleMonths must be a non-negative integer.' }, { status: 400 });
  }

  const bundleTotalPaise =
    body.bundleTotalPaise !== undefined && body.bundleTotalPaise !== null && body.bundleTotalPaise !== ''
      ? parseNonNegativeIntPaise(body.bundleTotalPaise)
      : 0;
  if (bundleTotalPaise === null) {
    return NextResponse.json({ error: 'bundleTotalPaise must be a non-negative integer.' }, { status: 400 });
  }

  const minMonths = body.minMonths !== undefined ? Number(body.minMonths) : 1;
  if (!Number.isInteger(minMonths) || minMonths < 0) {
    return NextResponse.json({ error: 'minMonths must be a non-negative integer.' }, { status: 400 });
  }

  const startDate = body.startDate ? String(body.startDate).trim() : todayDateIso();
  if (!isValidIsoDate(startDate)) {
    return NextResponse.json({ error: 'startDate must be in YYYY-MM-DD format.' }, { status: 400 });
  }

  const expiryDate = body.expiryDate ? String(body.expiryDate).trim() : '';
  if (!isValidIsoDate(expiryDate)) {
    return NextResponse.json({ error: 'expiryDate must be in YYYY-MM-DD format.' }, { status: 400 });
  }
  if (expiryDate < startDate) {
    return NextResponse.json({ error: 'expiryDate must be on or after startDate.' }, { status: 400 });
  }

  let maxRedemptions: number | null = null;
  if (body.maxRedemptions !== undefined && body.maxRedemptions !== null && body.maxRedemptions !== '') {
    const mr = Number(body.maxRedemptions);
    if (!Number.isInteger(mr) || mr < 1) {
      return NextResponse.json({ error: 'maxRedemptions must be a positive integer or null.' }, { status: 400 });
    }
    maxRedemptions = mr;
  }

  const applicablePeriods = normalizeStringArray(body.applicablePeriods);
  for (const p of applicablePeriods) {
    if (!isValidBillingPeriod(p)) {
      return NextResponse.json({ error: `Invalid billing period "${p}" in applicablePeriods.` }, { status: 400 });
    }
  }

  // Enforce: student-scoped offers are NEVER public
  const isPublic = scope === 'student' ? false : Boolean(body.isPublic);

  const insertPayload = {
    id: `ofr_${crypto.randomBytes(8).toString('hex')}`,
    school_id: schoolId,
    code,
    title,
    description: String(body.description || '').trim().slice(0, 600),
    offer_type: offerType,
    scope,
    is_public: isPublic,
    target_class_names: scope === 'class' ? normalizeStringArray(body.targetClassNames) : [],
    target_student_ids: scope === 'student' ? normalizeStringArray(body.targetStudentIds) : [],
    discount_paise: discountPaise,
    discount_bps: discountBps,
    bundle_months: bundleMonths,
    bundle_total_paise: bundleTotalPaise,
    applicable_periods: applicablePeriods,
    min_months: minMonths,
    start_date: startDate,
    expiry_date: expiryDate,
    max_redemptions: maxRedemptions,
    is_active: body.isActive !== false,
  };

  const { data, error } = await supabase
    .from('fee_offers')
    .insert(insertPayload)
    .select('*')
    .single();

  if (error) {
    const status = error.code === '23505' ? 409 : 500;
    return NextResponse.json(
      { error: error.code === '23505' ? `Offer code "${code}" already exists.` : error.message },
      { status }
    );
  }

  const offer = mapFeeOffer(data as Record<string, unknown>);
  const user = authCheck.user;
  after(async () => {
    await notifyFeeOfferMutation(supabase, {
      schoolId,
      action: 'created',
      offer: offerNotificationInput(offer),
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
    }).catch(() => {});
    await recordBillingAuditLog(supabase, {
      schoolId,
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
      actorRole: user.role,
      action: 'offer.created',
      entityType: 'fee_offer',
      entityId: offer.id,
      metadata: { code: offer.code, offerType: offer.offerType, scope: offer.scope, isPublic: offer.isPublic },
    });
  });

  return NextResponse.json({ offer }, { status: 201 });
}

export async function PATCH(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const schoolId = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  const authCheck = await requireFeeAdmin(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const offerId = String(body.id || '').trim();
  if (!offerId) {
    return NextResponse.json({ error: 'Offer id is required.' }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await supabase
    .from('fee_offers')
    .select('*')
    .eq('school_id', schoolId)
    .eq('id', offerId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json({ error: 'Offer not found.' }, { status: 404 });
  }

  const updates: Record<string, unknown> = {};

  if (body.code !== undefined) {
    const c = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!c || c.length > 40) {
      return NextResponse.json({ error: 'Valid offer code (1-40 alphanumeric chars) is required.' }, { status: 400 });
    }
    updates.code = c;
  }
  if (body.offerType !== undefined) {
    const ot = String(body.offerType || '') as FeeOfferType;
    if (!VALID_OFFER_TYPES.has(ot)) {
      return NextResponse.json({ error: 'offerType must be one of: fixed, percentage, bundle, advance.' }, { status: 400 });
    }
    updates.offer_type = ot;
  }
  if (body.title !== undefined) {
    const t = String(body.title || '').trim();
    if (!t || t.length > 160) return NextResponse.json({ error: 'Invalid title.' }, { status: 400 });
    updates.title = t;
  }
  if (body.description !== undefined) {
    updates.description = String(body.description ?? '').trim().slice(0, 600);
  }
  if (body.isActive !== undefined) {
    updates.is_active = Boolean(body.isActive);
  }
  if (body.scope !== undefined) {
    const s = String(body.scope) as FeeOfferScope;
    if (!VALID_SCOPES.has(s)) return NextResponse.json({ error: 'Invalid scope.' }, { status: 400 });
    updates.scope = s;
    if (s === 'student') updates.is_public = false;
  }
  const effectiveScope = (updates.scope ?? existing.scope) as FeeOfferScope;
  if (body.isPublic !== undefined) {
    updates.is_public = effectiveScope === 'student' ? false : Boolean(body.isPublic);
  }
  if (body.targetClassNames !== undefined) {
    updates.target_class_names = normalizeStringArray(body.targetClassNames);
  }
  if (body.targetStudentIds !== undefined) {
    updates.target_student_ids = normalizeStringArray(body.targetStudentIds);
  }
  if (body.discountPaise !== undefined) {
    const dp = parseNonNegativeIntPaise(body.discountPaise);
    if (dp === null) return NextResponse.json({ error: 'discountPaise must be a non-negative integer.' }, { status: 400 });
    updates.discount_paise = dp;
  }
  if (body.discountBps !== undefined) {
    const bps = Number(body.discountBps);
    if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
      return NextResponse.json({ error: 'discountBps must be between 0 and 10000.' }, { status: 400 });
    }
    updates.discount_bps = bps;
  }
  if (body.bundleMonths !== undefined) {
    if (body.bundleMonths === null || body.bundleMonths === '') {
      updates.bundle_months = 0;
    } else {
      const bm = Number(body.bundleMonths);
      if (!Number.isInteger(bm) || bm < 0) {
        return NextResponse.json({ error: 'bundleMonths must be a non-negative integer.' }, { status: 400 });
      }
      updates.bundle_months = bm;
    }
  }
  if (body.bundleTotalPaise !== undefined) {
    if (body.bundleTotalPaise === null || body.bundleTotalPaise === '') {
      updates.bundle_total_paise = 0;
    } else {
      const bt = parseNonNegativeIntPaise(body.bundleTotalPaise);
      if (bt === null) return NextResponse.json({ error: 'bundleTotalPaise must be a non-negative integer.' }, { status: 400 });
      updates.bundle_total_paise = bt;
    }
  }
  if (body.applicablePeriods !== undefined) {
    const ap = normalizeStringArray(body.applicablePeriods);
    for (const p of ap) {
      if (!isValidBillingPeriod(p)) {
        return NextResponse.json({ error: `Invalid billing period "${p}".` }, { status: 400 });
      }
    }
    updates.applicable_periods = ap;
  }
  if (body.minMonths !== undefined) {
    const mm = Number(body.minMonths);
    if (!Number.isInteger(mm) || mm < 0) {
      return NextResponse.json({ error: 'minMonths must be a non-negative integer.' }, { status: 400 });
    }
    updates.min_months = mm;
  }
  if (body.startDate !== undefined) {
    const sd = String(body.startDate || '').trim();
    if (!isValidIsoDate(sd)) return NextResponse.json({ error: 'Invalid startDate.' }, { status: 400 });
    updates.start_date = sd;
  }
  if (body.expiryDate !== undefined) {
    const ed = String(body.expiryDate || '').trim();
    if (!isValidIsoDate(ed)) return NextResponse.json({ error: 'Invalid expiryDate.' }, { status: 400 });
    updates.expiry_date = ed;
  }
  if (body.maxRedemptions !== undefined) {
    if (body.maxRedemptions === null || body.maxRedemptions === '') {
      updates.max_redemptions = null;
    } else {
      const mr = Number(body.maxRedemptions);
      if (!Number.isInteger(mr) || mr < 1) {
        return NextResponse.json({ error: 'maxRedemptions must be a positive integer or null.' }, { status: 400 });
      }
      updates.max_redemptions = mr;
    }
  }

  const effectiveStartDate = String(updates.start_date ?? existing.start_date ?? '').trim();
  const effectiveExpiryDate = String(updates.expiry_date ?? existing.expiry_date ?? '').trim();
  if (effectiveStartDate && effectiveExpiryDate && effectiveExpiryDate < effectiveStartDate) {
    return NextResponse.json({ error: 'expiryDate must be on or after startDate.' }, { status: 400 });
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ offer: mapFeeOffer(existing as Record<string, unknown>) });
  }

  const { data, error } = await supabase
    .from('fee_offers')
    .update(updates)
    .eq('school_id', schoolId)
    .eq('id', offerId)
    .select('*')
    .single();

  if (error) {
    const status = error.code === '23505' ? 409 : 500;
    return NextResponse.json(
      { error: error.code === '23505' ? `Offer code "${updates.code}" already exists.` : (error.message || 'Failed to update offer.') },
      { status }
    );
  }

  const offer = mapFeeOffer(data as Record<string, unknown>);
  const previousOffer = mapFeeOffer(existing as Record<string, unknown>);
  const user = authCheck.user;
  after(async () => {
    await notifyFeeOfferMutation(supabase, {
      schoolId,
      action: 'updated',
      offer: offerNotificationInput(offer),
      previous: offerNotificationInput(previousOffer),
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
    }).catch(() => {});
    await recordBillingAuditLog(supabase, {
      schoolId,
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
      actorRole: user.role,
      action: 'offer.updated',
      entityType: 'fee_offer',
      entityId: offer.id,
      metadata: { updatedKeys: Object.keys(updates) },
    });
  });

  return NextResponse.json({ offer });
}

export async function DELETE(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const url = new URL(req.url);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const schoolId = getAuthorizedSchoolId(
    url.searchParams.get('schoolId') ?? (typeof body?.schoolId === 'string' ? body.schoolId : undefined)
  );
  const authCheck = await requireFeeAdmin(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const offerId = String(url.searchParams.get('id') || body?.id || '').trim();
  if (!offerId) {
    return NextResponse.json({ error: 'Offer id is required.' }, { status: 400 });
  }

  const effectiveSchoolId = authCheck.user.impersonation?.schoolId || schoolId;
  const { data: existing, error: fetchError } = await supabase
    .from('fee_offers')
    .select('*')
    .eq('school_id', effectiveSchoolId)
    .eq('id', offerId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json({ error: 'Offer not found.' }, { status: 404 });
  }

  const { error: deleteError } = await supabase
    .from('fee_offers')
    .delete()
    .eq('school_id', effectiveSchoolId)
    .eq('id', offerId);

  if (deleteError) {
    const status = deleteError.code === '23503' ? 409 : 500;
    return NextResponse.json(
      {
        error:
          deleteError.code === '23503'
            ? 'This offer has already been redeemed and cannot be deleted. Deactivate it instead.'
            : deleteError.message || 'Failed to delete offer.',
      },
      { status }
    );
  }

  const deletedOffer = mapFeeOffer(existing as Record<string, unknown>);
  const user = authCheck.user;
  after(async () => {
    await notifyFeeOfferMutation(supabase, {
      schoolId: effectiveSchoolId,
      action: 'deleted',
      offer: offerNotificationInput(deletedOffer),
      previous: offerNotificationInput(deletedOffer),
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
    }).catch(() => {});
    await recordBillingAuditLog(supabase, {
      schoolId: effectiveSchoolId,
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
      actorRole: user.role,
      action: 'offer.deleted',
      entityType: 'fee_offer',
      entityId: offerId,
      metadata: { code: existing.code },
    });
  });

  return NextResponse.json({ ok: true, id: offerId });
}

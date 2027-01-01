import { after, NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';
import {
  getBillingSettings,
  mapBillingSettings,
  parseNonNegativeIntPaise,
  recordBillingAuditLog,
  requireFeeAdmin,
} from '@/lib/server/fees';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';
import { notifyBillingSettingsUpdated } from '@/lib/server/notificationTriggers';
import { changedSettingsLabels } from '@/lib/notifications/adminChanges';

const BILLING_SETTINGS_LABELS: Record<string, string> = {
  currency: 'currency',
  receipt_prefix: 'receipt format',
  receipt_padding: 'receipt format',
  due_day_of_month: 'due day',
  late_fee_paise: 'late fee',
  auto_generate_monthly: 'monthly auto-generation',
  public_offer_banner_enabled: 'public offer banner',
  upi_id: 'payment details',
  upi_payee_name: 'payment details',
  bank_account_name: 'bank details',
  bank_account_number: 'bank details',
  bank_ifsc: 'bank details',
  bank_name: 'bank details',
  qr_code_url: 'payment QR',
  payment_instructions: 'payment instructions',
};

export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const url = new URL(req.url);
  const requestedSchool = getAuthorizedSchoolId(url.searchParams.get('schoolId'));

  // 1. Check student session (cookie, Bearer token, or Super Admin student impersonation)
  const studentCtx = await resolveStudentAccessContext(supabase, req);
  if (studentCtx) {
    const settings = await getBillingSettings(supabase, studentCtx.schoolId);
    return NextResponse.json({
      settings: {
        schoolId: settings.schoolId,
        currency: settings.currency,
        dueDayOfMonth: settings.dueDayOfMonth,
        lateFeePaise: settings.lateFeePaise,
        upiId: settings.upiId,
        upiPayeeName: settings.upiPayeeName,
        bankAccountName: settings.bankAccountName,
        bankAccountNumber: settings.bankAccountNumber,
        bankIfsc: settings.bankIfsc,
        bankName: settings.bankName,
        qrCodeUrl: /^blob:/i.test(settings.qrCodeUrl) ? '' : settings.qrCodeUrl,
        paymentInstructions: settings.paymentInstructions,
        publicOfferBannerEnabled: settings.publicOfferBannerEnabled,
      },
    });
  }

  // 2. Otherwise require staff/admin
  const authCheck = await requireStaffOrAdmin(supabase, req, requestedSchool);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const schoolId = authCheck.user.impersonation?.schoolId || requestedSchool;
  const settings = await getBillingSettings(supabase, schoolId);
  return NextResponse.json({
    settings: /^blob:/i.test(settings.qrCodeUrl) ? { ...settings, qrCodeUrl: '' } : settings,
  });
}

export async function PUT(req: Request) {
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

  const updates: Record<string, unknown> = {
    school_id: schoolId,
  };

  if (body.currency !== undefined) {
    const c = String(body.currency || '').trim().toUpperCase();
    if (!c || c.length > 8) {
      return NextResponse.json({ error: 'Invalid currency code.' }, { status: 400 });
    }
    updates.currency = c;
  }

  if (body.receiptPrefix !== undefined) {
    const p = String(body.receiptPrefix || '').trim();
    if (!p || p.length > 20) {
      return NextResponse.json({ error: 'receiptPrefix must be 1-20 characters.' }, { status: 400 });
    }
    updates.receipt_prefix = p;
  }

  if (body.receiptPadding !== undefined) {
    const pad = Number(body.receiptPadding);
    if (!Number.isInteger(pad) || pad < 1 || pad > 12) {
      return NextResponse.json({ error: 'receiptPadding must be an integer between 1 and 12.' }, { status: 400 });
    }
    updates.receipt_padding = pad;
  }

  if (body.dueDayOfMonth !== undefined) {
    const day = Number(body.dueDayOfMonth);
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      return NextResponse.json({ error: 'dueDayOfMonth must be an integer between 1 and 28.' }, { status: 400 });
    }
    updates.due_day_of_month = day;
  }

  if (body.lateFeePaise !== undefined) {
    const lateFee = parseNonNegativeIntPaise(body.lateFeePaise);
    if (lateFee === null) {
      return NextResponse.json({ error: 'lateFeePaise must be a non-negative integer.' }, { status: 400 });
    }
    updates.late_fee_paise = lateFee;
  }

  if (body.autoGenerateMonthly !== undefined) {
    updates.auto_generate_monthly = Boolean(body.autoGenerateMonthly);
  }

  if (body.publicOfferBannerEnabled !== undefined) {
    updates.public_offer_banner_enabled = Boolean(body.publicOfferBannerEnabled);
  }

  const textFields: Array<[string, string, number]> = [
    ['upiId', 'upi_id', 120],
    ['upiPayeeName', 'upi_payee_name', 120],
    ['bankAccountName', 'bank_account_name', 120],
    ['bankAccountNumber', 'bank_account_number', 64],
    ['bankIfsc', 'bank_ifsc', 24],
    ['bankName', 'bank_name', 120],
    ['qrCodeUrl', 'qr_code_url', 600],
    ['paymentInstructions', 'payment_instructions', 1500],
  ];

  for (const [camel, snake, maxLen] of textFields) {
    if (body[camel] !== undefined) {
      const value = String(body[camel] ?? '').trim().slice(0, maxLen);
      if (camel === 'qrCodeUrl' && /^blob:/i.test(value)) {
        return NextResponse.json(
          { error: 'Temporary blob: URLs cannot be saved as QR code URL. Please upload the QR image first.' },
          { status: 400 }
        );
      }
      updates[snake] = value;
    }
  }

  const { data: previousSettings } = await supabase
    .from('billing_settings')
    .select('*')
    .eq('school_id', schoolId)
    .maybeSingle();
  const billingChangedLabels = changedSettingsLabels(
    (previousSettings as Record<string, unknown> | null) ?? {},
    updates,
    Object.fromEntries(
      Object.entries(BILLING_SETTINGS_LABELS).filter(([key]) => key in updates)
    )
  );

  const { data, error } = await supabase
    .from('billing_settings')
    .upsert(updates, { onConflict: 'school_id' })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Failed to save billing settings.' },
      { status: 500 }
    );
  }

  const user = authCheck.user;
  after(async () => {
    await notifyBillingSettingsUpdated(supabase, {
      schoolId,
      changedLabels: billingChangedLabels,
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
    }).catch(() => {});
    await recordBillingAuditLog(supabase, {
      schoolId,
      actorId: user.internalUserId,
      actorName: user.displayName || user.email || user.role,
      actorRole: user.role,
      action: 'billing.settings_updated',
      entityType: 'billing_settings',
      entityId: schoolId,
      metadata: { updatedKeys: Object.keys(updates).filter((k) => k !== 'school_id') },
    });
  });

  return NextResponse.json({
    settings: mapBillingSettings(data as Record<string, unknown>, schoolId),
  });
}

import { NextResponse } from 'next/server';
import { computeEnrollmentInitialPeriod } from '@/lib/fees/engine';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  ensureInvoiceForPeriod,
  getBillingSettings,
  getStudentRecordFromErp,
  isValidBillingPeriod,
  isValidIsoDate,
  mapStudentFeeEnrollment,
  parseNonNegativeIntPaise,
  recordBillingAuditLog,
  requireFeeStaff,
  syncLegacyStudentFeeDue,
  todayDateIso,
} from '@/lib/server/fees';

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
  const authCheck = await requireFeeStaff(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const user = authCheck.user;
  const effectiveSchoolId = user.impersonation?.schoolId || schoolId;

  const studentId = String(body.studentId || '').trim();
  if (!studentId) {
    return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
  }

  const monthlyFeePaise = parseNonNegativeIntPaise(body.monthlyFeePaise);
  if (monthlyFeePaise === null) {
    return NextResponse.json(
      { error: 'monthlyFeePaise must be a non-negative integer in paise.' },
      { status: 400 }
    );
  }

  const enrollmentDate = body.enrollmentDate ? String(body.enrollmentDate).trim() : todayDateIso();
  if (!isValidIsoDate(enrollmentDate)) {
    return NextResponse.json(
      { error: 'enrollmentDate must be in YYYY-MM-DD format.' },
      { status: 400 }
    );
  }

  // Full-month rule: initial billed period is always the FULL calendar month of enrollment
  const startPeriod = computeEnrollmentInitialPeriod(enrollmentDate);

  let endPeriod: string | null = null;
  if (body.endPeriod !== undefined && body.endPeriod !== null && body.endPeriod !== '') {
    const ep = String(body.endPeriod).trim();
    if (!isValidBillingPeriod(ep)) {
      return NextResponse.json({ error: 'endPeriod must be in YYYY-MM format or null.' }, { status: 400 });
    }
    if (ep < startPeriod) {
      return NextResponse.json({ error: 'endPeriod cannot be before startPeriod.' }, { status: 400 });
    }
    endPeriod = ep;
  }

  const statusRaw = String(body.status || 'active');
  const status: 'active' | 'paused' | 'withdrawn' =
    statusRaw === 'paused' || statusRaw === 'withdrawn' ? statusRaw : 'active';
  const isActive = body.isActive !== undefined ? Boolean(body.isActive) : status === 'active';

  const erpStudent = await getStudentRecordFromErp(supabase, effectiveSchoolId, studentId);
  const studentName = String(body.studentName || erpStudent?.name || studentId).trim().slice(0, 160);
  const className = String(body.className || erpStudent?.className || '').trim().slice(0, 80);
  const section = String(body.section || erpStudent?.section || '').trim().slice(0, 40);
  const notes = String(body.notes || '').trim().slice(0, 600);

  const { data: enrollmentRow, error: enrollError } = await supabase
    .from('student_fee_enrollments')
    .upsert(
      {
        school_id: effectiveSchoolId,
        student_id: studentId,
        student_name: studentName,
        class_name: className,
        section,
        monthly_fee_paise: monthlyFeePaise,
        enrollment_date: enrollmentDate,
        start_period: startPeriod,
        end_period: endPeriod,
        status,
        is_active: isActive,
        notes,
      },
      { onConflict: 'school_id,student_id' }
    )
    .select('*')
    .single();

  if (enrollError) {
    return NextResponse.json(
      { error: enrollError.message || 'Failed to save fee enrollment.' },
      { status: 500 }
    );
  }

  const enrollment = mapStudentFeeEnrollment(enrollmentRow as Record<string, unknown>);
  const generateInitial = body.generateInitialInvoice !== false && isActive && status === 'active' && monthlyFeePaise > 0;

  let initialInvoice = null;
  let initialInvoiceCreated = false;

  if (generateInitial) {
    const settings = await getBillingSettings(supabase, effectiveSchoolId);
    const invResult = await ensureInvoiceForPeriod(supabase, {
      schoolId: effectiveSchoolId,
      studentId,
      studentName,
      className,
      billingPeriod: startPeriod,
      monthlyFeePaise,
      dueDayOfMonth: settings.dueDayOfMonth,
      notes: `Full-month enrollment invoice (${enrollmentDate})`,
      actorId: user.internalUserId,
    });
    initialInvoice = invResult.invoice;
    initialInvoiceCreated = invResult.created;
  }

  const syncedOutstandingPaise = await syncLegacyStudentFeeDue(supabase, effectiveSchoolId, studentId);

  await recordBillingAuditLog(supabase, {
    schoolId: effectiveSchoolId,
    actorId: user.internalUserId,
    actorName: user.displayName || user.email || user.role,
    actorRole: user.role,
    action: 'enrollment.upserted',
    entityType: 'student_fee_enrollment',
    entityId: enrollment.id,
    metadata: {
      studentId,
      monthlyFeePaise,
      enrollmentDate,
      startPeriod,
      initialInvoiceCreated,
      status,
    },
  });

  return NextResponse.json({
    enrollment,
    initialInvoice,
    initialInvoiceCreated,
    syncedOutstandingPaise,
  });
}

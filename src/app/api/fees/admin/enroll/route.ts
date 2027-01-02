import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { computeEnrollmentInitialPeriod, normalizeAndDedupePhones } from '@/lib/fees/engine';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  ensureInvoiceForPeriod,
  getBillingSettings,
  getStudentRecordFromErp,
  isValidBillingPeriod,
  isValidIsoDate,
  mapFeeInvoice,
  mapStudentFeeEnrollment,
  parseNonNegativeIntPaise,
  recordBillingAuditLog,
  seedFeeHistoryAtEnrollment,
  requireFeeStaff,
  currentBillingPeriodIso,
  syncLegacyStudentFeeDue,
  todayDateIso,
} from '@/lib/server/fees';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  const admissionTypeRaw =
    body.admissionType !== undefined && body.admissionType !== null && body.admissionType !== ''
      ? String(body.admissionType).trim().toLowerCase()
      : 'new';
  if (admissionTypeRaw !== 'new' && admissionTypeRaw !== 'old') {
    return NextResponse.json(
      { error: 'admissionType must be "new" or "old".' },
      { status: 400 }
    );
  }
  const admissionType: 'new' | 'old' = admissionTypeRaw;

  const joiningDateRaw = body.joiningDate ?? body.enrollmentDate;
  const joiningDate = joiningDateRaw ? String(joiningDateRaw).trim() : todayDateIso();
  if (!isValidIsoDate(joiningDate)) {
    return NextResponse.json(
      { error: 'joiningDate / enrollmentDate must be in YYYY-MM-DD format.' },
      { status: 400 }
    );
  }

  // Full-month rule for 'new' students: always full joining calendar month.
  // For 'old' students: allow overriding startPeriod with pendingFromMonth.
  let startPeriod = computeEnrollmentInitialPeriod(joiningDate);
  if (
    body.pendingFromMonth !== undefined &&
    body.pendingFromMonth !== null &&
    String(body.pendingFromMonth).trim() !== ''
  ) {
    const pfm = String(body.pendingFromMonth).trim();
    if (!isValidBillingPeriod(pfm)) {
      return NextResponse.json(
        { error: 'pendingFromMonth must be in YYYY-MM format.' },
        { status: 400 }
      );
    }
    if (admissionType === 'old') {
      startPeriod = pfm;
    }
  }

  let openingBalancePaise = 0;
  if (body.openingBalancePaise !== undefined && body.openingBalancePaise !== null) {
    const parsedOpening = parseNonNegativeIntPaise(body.openingBalancePaise);
    if (parsedOpening === null) {
      return NextResponse.json(
        { error: 'openingBalancePaise must be a non-negative integer in paise.' },
        { status: 400 }
      );
    }
    openingBalancePaise = parsedOpening;
  }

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

  let normalizedGuardianPhones: string[] | undefined;
  if (Array.isArray(body.guardianPhones)) {
    normalizedGuardianPhones = normalizeAndDedupePhones(
      body.guardianPhones.map((p) => String(p ?? ''))
    );
  }

  let normalizedGuardianEmail: string | undefined;
  if (body.guardianEmail !== undefined && body.guardianEmail !== null) {
    const emailCandidate = String(body.guardianEmail).trim();
    if (emailCandidate && !EMAIL_RE.test(emailCandidate)) {
      return NextResponse.json({ error: 'guardianEmail must be a valid email address.' }, { status: 400 });
    }
    normalizedGuardianEmail = emailCandidate;
  }

  const statusRaw = String(body.status || 'active');
  const status: 'active' | 'paused' | 'withdrawn' =
    statusRaw === 'paused' || statusRaw === 'withdrawn' ? statusRaw : 'active';
  const isActive = body.isActive !== undefined ? Boolean(body.isActive) : status === 'active';

  const [erpStudent, existingEnrollRes] = await Promise.all([
    getStudentRecordFromErp(supabase, effectiveSchoolId, studentId),
    supabase
      .from('student_fee_enrollments')
      .select('*')
      .eq('school_id', effectiveSchoolId)
      .eq('student_id', studentId)
      .maybeSingle(),
  ]);

  const existingEnrollment = existingEnrollRes.data ? mapStudentFeeEnrollment(existingEnrollRes.data as Record<string, unknown>) : null;
  const isAdmin = ['owner','super_admin','superadmin'].includes(String(user.role).toLowerCase().replace(/[\s-]/g,'_'));
  if (existingEnrollment && !isAdmin) {
    const changesHistory = existingEnrollment.monthlyFeePaise !== monthlyFeePaise
      || existingEnrollment.enrollmentDate !== joiningDate
      || existingEnrollment.startPeriod !== startPeriod
      || openingBalancePaise > 0;
    if (changesHistory) {
      return NextResponse.json({ error: 'Only an admin can change fee/joining/start month or opening balance for an already-enrolled student; use fee correction with reason.' }, { status: 403 });
    }
  }
  if (existingEnrollment && isAdmin && (existingEnrollment.monthlyFeePaise !== monthlyFeePaise || existingEnrollment.enrollmentDate !== joiningDate || existingEnrollment.startPeriod !== startPeriod)
      && !String(body.reason || '').trim()) {
    return NextResponse.json({ error: 'A reason is required when changing fee/joining/start month for an enrolled student.' }, { status: 400 });
  }
  const studentName = String(body.studentName || erpStudent?.name || studentId).trim().slice(0, 160);
  const className = String(body.className || erpStudent?.className || '').trim().slice(0, 80);
  const section = String(body.section || erpStudent?.section || '').trim().slice(0, 40);
  const notes = String(body.notes || '').trim().slice(0, 600);
  const explicitEnrollmentId = existingEnrollRes.data?.id
    ? String(existingEnrollRes.data.id)
    : `sfe_${randomBytes(8).toString('hex')}`;

  const { data: enrollmentRow, error: enrollError } = await supabase
    .from('student_fee_enrollments')
    .upsert(
      {
        id: explicitEnrollmentId,
        school_id: effectiveSchoolId,
        student_id: studentId,
        student_name: studentName,
        class_name: className,
        section,
        monthly_fee_paise: monthlyFeePaise,
        enrollment_date: joiningDate,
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
  const generateInitial =
    body.generateInitialInvoice !== false && isActive && status === 'active' && monthlyFeePaise > 0 && startPeriod <= currentBillingPeriodIso();

  let initialInvoice = null;
  let initialInvoiceCreated = false;
  let openingInvoice = null;
  let openingInvoiceCreated = false;

  const settings = generateInitial ? await getBillingSettings(supabase, effectiveSchoolId) : null;

  const feeHistorySeed = await seedFeeHistoryAtEnrollment(supabase, {
    schoolId: effectiveSchoolId, studentId, className, section, monthlyFeePaise, startPeriod,
    isSpecialFee: body.isSpecialFee === true, actorId: user.internalUserId,
    actorName: user.displayName || user.email || user.role, actorRole: user.role,
  });
  if (generateInitial && settings) {
    const invResult = await ensureInvoiceForPeriod(supabase, {
      schoolId: effectiveSchoolId,
      studentId,
      studentName,
      className,
      section,
      billingPeriod: startPeriod,
      monthlyFeePaise,
      // Joining month is due on the joining date; later months on the 1st.
      dueDate: startPeriod === joiningDate.slice(0, 7) ? joiningDate : `${startPeriod}-01`,
      notes:
        admissionType === 'old'
          ? `Full-month tuition invoice (old student pending from ${startPeriod})`
          : `Full-month enrollment invoice (${joiningDate})`,
      actorId: user.internalUserId,
    });
    initialInvoice = invResult.invoice;
    initialInvoiceCreated = invResult.created;
  }

  if (openingBalancePaise > 0) {
    const { error: openingErr } = await supabase.rpc('record_fee_adjustment_v2', {
      p_school_id: effectiveSchoolId, p_student_id: studentId, p_signed_amount_paise: openingBalancePaise,
      p_kind: 'opening_balance', p_reason: String(body.reason || 'Opening balance recorded at enrollment').slice(0,500),
      p_actor_id: user.internalUserId, p_actor_name: user.displayName || user.email || user.role, p_actor_role: user.role,
      p_idempotency_key: `enroll-opening:${studentId}:${openingBalancePaise}`,
    });
    if (openingErr) return NextResponse.json({ error: openingErr.message }, { status: 400 });
    openingInvoiceCreated = true; // non-month ledger entry, no fake-period invoice
  }

  // Persist admission & optional contact metadata cleanly onto ERP student record
  if (erpStudent) {
    const updatedStudentData: Record<string, unknown> = {
      ...erpStudent,
      admissionType,
      joiningDate,
      pendingFromMonth: startPeriod,
      openingBalancePaise: openingBalancePaise > 0 ? openingBalancePaise : erpStudent.openingBalancePaise ?? 0,
    };
    if (normalizedGuardianPhones !== undefined) {
      updatedStudentData.guardianPhones = normalizedGuardianPhones;
      if (normalizedGuardianPhones.length > 0) {
        updatedStudentData.guardianPhone = normalizedGuardianPhones[0];
      }
    }
    if (normalizedGuardianEmail !== undefined) {
      updatedStudentData.guardianEmail = normalizedGuardianEmail;
    }

    await supabase
      .from('erp_records')
      .update({ data: updatedStudentData })
      .eq('school_id', effectiveSchoolId)
      .eq('collection', 'students')
      .eq('id', studentId);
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
      admissionType,
      joiningDate,
      pendingFromMonth: startPeriod,
      monthlyFeePaise,
      openingBalancePaise,
      openingInvoiceId: openingInvoice?.id || null,
      openingInvoiceCreated,
      initialInvoiceCreated,
      status,
    },
  });

  return NextResponse.json({
    feeHistorySeed,
    enrollment,
    admissionType,
    joiningDate,
    pendingFromMonth: startPeriod,
    openingBalancePaise,
    initialInvoice,
    initialInvoiceCreated,
    openingInvoice,
    openingInvoiceCreated,
    syncedOutstandingPaise,
  });
}

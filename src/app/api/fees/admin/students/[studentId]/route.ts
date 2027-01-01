import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  computeEnrollmentInitialPeriod,
  computeOpeningAndAdjustmentBalancePaise,
  normalizeAndDedupePhones,
  paiseToRupees,
  previousPeriod,
} from '@/lib/fees/engine';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  applyFeeChange,
  currentBillingPeriodIso,
  getStudentFinancialSnapshot,
  getStudentRecordFromErp,
  isValidBillingPeriod,
  isValidIsoDate,
  mapBillingAuditLog,
  mapFeeInvoice,
  mapFeeOffer,
  mapStudentFeeEnrollment,
  parseNonNegativeIntPaise,
  recordBillingAuditLog,
  requireFeeAdmin,
  requireFeeStaff,
  syncLegacyStudentFeeDue,
  todayDateIso,
} from '@/lib/server/fees';
import { notifyStudentFeeChanged } from '@/lib/server/notificationTriggers';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveGuardianPhones(student: { guardianPhone?: string; guardianPhones?: string[] } | null): string[] {
  if (!student) return [];
  const raw: string[] = [];
  if (Array.isArray(student.guardianPhones)) {
    raw.push(...student.guardianPhones);
  }
  if (student.guardianPhone) {
    raw.push(student.guardianPhone);
  }
  return normalizeAndDedupePhones(raw);
}

async function findUnusedAdjustmentPeriod(
  usedPeriods: Set<string>,
  basePeriod: string
): Promise<string> {
  let cursor = previousPeriod(basePeriod);
  for (let i = 0; i < 60; i += 1) {
    if (!usedPeriods.has(cursor)) return cursor;
    cursor = previousPeriod(cursor);
  }
  throw new Error('Could not allocate an unused billing period for adjustment invoice.');
}

export async function GET(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { studentId: rawStudentId } = await context.params;
  const studentId = decodeURIComponent(rawStudentId || '').trim();
  if (!studentId) {
    return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
  }

  const url = new URL(req.url);
  const requestedSchool = getAuthorizedSchoolId(url.searchParams.get('schoolId'));
  const authCheck = await requireFeeStaff(supabase, req, requestedSchool);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const schoolId = authCheck.user.impersonation?.schoolId || requestedSchool;

  const [snapshot, offersRes, auditRes] = await Promise.all([
    getStudentFinancialSnapshot(supabase, schoolId, studentId),
    supabase
      .from('fee_offers')
      .select('*')
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .order('expiry_date', { ascending: true }),
    supabase
      .from('billing_audit_logs')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  const studentClass = (snapshot.student?.className || snapshot.enrollment?.className || '')
    .trim()
    .toLowerCase();

  const activeOffers = (offersRes.data || [])
    .map((r) => mapFeeOffer(r as Record<string, unknown>))
    .filter((offer) => {
      if (offer.scope === 'global') return true;
      if (offer.scope === 'class') {
        return (
          Boolean(studentClass) &&
          offer.targetClassNames.some((c) => c.trim().toLowerCase() === studentClass)
        );
      }
      if (offer.scope === 'student') {
        return offer.targetStudentIds.includes(studentId);
      }
      return false;
    });

  const relatedIds = new Set<string>([
    studentId,
    ...snapshot.invoices.map((i) => i.id),
    ...snapshot.submissions.map((s) => s.id),
    ...snapshot.receipts.map((r) => r.id),
  ]);

  const auditLogs = (auditRes.data || [])
    .map((r) => mapBillingAuditLog(r as Record<string, unknown>))
    .filter((log) => relatedIds.has(log.entityId) || log.metadata?.studentId === studentId);

  const adjustmentBalancePaise = computeOpeningAndAdjustmentBalancePaise(snapshot.ledgerEntries);
  const openingBalancePaise =
    typeof snapshot.student?.openingBalancePaise === 'number' && snapshot.student.openingBalancePaise >= 0
      ? snapshot.student.openingBalancePaise
      : Math.max(0, adjustmentBalancePaise);
  const guardianPhones = resolveGuardianPhones(snapshot.student);

  return NextResponse.json({
    student: snapshot.student
      ? {
          id: snapshot.student.id,
          name: snapshot.student.name,
          className: snapshot.student.className,
          section: snapshot.student.section,
          guardianName: snapshot.student.guardianName,
          guardianPhone: snapshot.student.guardianPhone || guardianPhones[0] || '',
          guardianPhones,
          guardianEmail: snapshot.student.guardianEmail || '',
          admissionType: snapshot.student.admissionType || 'new',
          joiningDate: snapshot.student.joiningDate || snapshot.enrollment?.enrollmentDate || '',
          pendingFromMonth: snapshot.student.pendingFromMonth || snapshot.enrollment?.startPeriod || '',
          openingBalancePaise,
          status: snapshot.student.status,
          feeDue: paiseToRupees(snapshot.summary.outstandingPaise),
        }
      : {
          id: studentId,
          name: snapshot.enrollment?.studentName || studentId,
          className: snapshot.enrollment?.className || '',
          section: snapshot.enrollment?.section || '',
          guardianName: '',
          guardianPhone: '',
          guardianPhones: [],
          guardianEmail: '',
          admissionType: 'new' as const,
          joiningDate: snapshot.enrollment?.enrollmentDate || '',
          pendingFromMonth: snapshot.enrollment?.startPeriod || '',
          openingBalancePaise,
          status: 'active',
          feeDue: paiseToRupees(snapshot.summary.outstandingPaise),
        },
    openingBalancePaise,
    adjustmentBalancePaise,
    enrollment: snapshot.enrollment,
    summary: snapshot.summary,
    monthlyLedger: snapshot.monthlyLedger,
    reconciliation: snapshot.reconciliation,
    feeHistoryMigrationPending: snapshot.feeHistory.migrationPending,
    invoices: snapshot.invoices,
    submissions: snapshot.submissions,
    ledgerEntries: snapshot.ledgerEntries,
    receipts: snapshot.receipts,
    allocations: snapshot.allocations,
    activeOffers,
    redeemedOfferIds: snapshot.redeemedOfferIds,
    auditLogs,
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { studentId: rawStudentId } = await context.params;
  const studentId = decodeURIComponent(rawStudentId || '').trim();
  if (!studentId) {
    return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const requestedSchool = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  // Strictly owner / super_admin only
  const authCheck = await requireFeeAdmin(supabase, req, requestedSchool);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const user = authCheck.user;
  const schoolId = user.impersonation?.schoolId || requestedSchool;
  const actorName = user.displayName || user.email || user.role;

  // Validate optional fields before any writes
  let admissionType: 'new' | 'old' | undefined;
  if (body.admissionType !== undefined && body.admissionType !== null && body.admissionType !== '') {
    const raw = String(body.admissionType).trim().toLowerCase();
    if (raw !== 'new' && raw !== 'old') {
      return NextResponse.json({ error: 'admissionType must be "new" or "old".' }, { status: 400 });
    }
    admissionType = raw;
  }

  let joiningDate: string | undefined;
  if (body.joiningDate !== undefined && body.joiningDate !== null && body.joiningDate !== '') {
    const raw = String(body.joiningDate).trim();
    if (!isValidIsoDate(raw)) {
      return NextResponse.json({ error: 'joiningDate must be in YYYY-MM-DD format.' }, { status: 400 });
    }
    joiningDate = raw;
  }

  let pendingFromMonth: string | undefined;
  if (body.pendingFromMonth !== undefined && body.pendingFromMonth !== null && body.pendingFromMonth !== '') {
    const raw = String(body.pendingFromMonth).trim();
    if (!isValidBillingPeriod(raw)) {
      return NextResponse.json({ error: 'pendingFromMonth must be in YYYY-MM format.' }, { status: 400 });
    }
    pendingFromMonth = raw;
  }

  let monthlyFeePaise: number | undefined;
  if (body.monthlyFeePaise !== undefined && body.monthlyFeePaise !== null) {
    const parsed = parseNonNegativeIntPaise(body.monthlyFeePaise);
    if (parsed === null) {
      return NextResponse.json(
        { error: 'monthlyFeePaise must be a non-negative integer in paise.' },
        { status: 400 }
      );
    }
    monthlyFeePaise = parsed;
  }

  let adjustmentPaise = 0;
  if (body.adjustmentPaise !== undefined && body.adjustmentPaise !== null) {
    if (
      typeof body.adjustmentPaise !== 'number' ||
      !Number.isFinite(body.adjustmentPaise) ||
      !Number.isInteger(body.adjustmentPaise)
    ) {
      return NextResponse.json(
        { error: 'adjustmentPaise must be a signed integer in paise.' },
        { status: 400 }
      );
    }
    adjustmentPaise = body.adjustmentPaise;
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
  if (adjustmentPaise !== 0 && !reason) {
    return NextResponse.json(
      { error: 'A non-empty reason is required when applying a balance adjustment.' },
      { status: 400 }
    );
  }

  // Explicit fee change for intended month(s): historical/current/future.
  // scope=month needs periods[]; scope=special|class needs
  // effectiveFromPeriod. A reason is always required (audit + other-admin
  // notification). Payment transactions are never rewritten.
  let feeChange: {
    scope: 'month' | 'special' | 'class';
    monthlyFeePaise: number;
    periods?: string[];
    effectiveFromPeriod?: string;
    effectiveToPeriod?: string | null;
    className?: string;
    section?: string;
    reason: string;
  } | undefined;
  if (body.feeChange !== undefined && body.feeChange !== null) {
    if (typeof body.feeChange !== 'object' || Array.isArray(body.feeChange)) {
      return NextResponse.json({ error: 'feeChange must be an object.' }, { status: 400 });
    }
    const raw = body.feeChange as Record<string, unknown>;
    const scope = String(raw.scope || '').trim().toLowerCase();
    if (scope !== 'month' && scope !== 'special' && scope !== 'class') {
      return NextResponse.json(
        { error: 'feeChange.scope must be "month", "special", or "class".' },
        { status: 400 }
      );
    }
    const feePaise = parseNonNegativeIntPaise(raw.monthlyFeePaise ?? body.monthlyFeePaise);
    if (feePaise === null) {
      return NextResponse.json(
        { error: 'feeChange.monthlyFeePaise must be a non-negative integer in paise.' },
        { status: 400 }
      );
    }
    const feeReason =
      typeof raw.reason === 'string' && raw.reason.trim()
        ? raw.reason.trim().slice(0, 500)
        : reason;
    if (!feeReason) {
      return NextResponse.json(
        { error: 'A non-empty reason is required for a fee change.' },
        { status: 400 }
      );
    }
    let periods: string[] | undefined;
    let effectiveFromPeriod: string | undefined;
    let effectiveToPeriod: string | null | undefined;
    if (scope === 'month') {
      const rawPeriods = Array.isArray(raw.periods) ? raw.periods : [];
      periods = Array.from(
        new Set(rawPeriods.map((p) => String(p || '').trim()).filter(Boolean))
      ).sort();
      if (periods.length === 0 || periods.some((p) => !isValidBillingPeriod(p))) {
        return NextResponse.json(
          { error: 'feeChange.periods must list the intended month(s) in YYYY-MM format.' },
          { status: 400 }
        );
      }
    } else {
      effectiveFromPeriod = String(raw.effectiveFromPeriod || '').trim();
      if (!isValidBillingPeriod(effectiveFromPeriod)) {
        return NextResponse.json(
          { error: 'feeChange.effectiveFromPeriod must be in YYYY-MM format.' },
          { status: 400 }
        );
      }
      if (raw.effectiveToPeriod !== undefined && raw.effectiveToPeriod !== null && raw.effectiveToPeriod !== '') {
        const to = String(raw.effectiveToPeriod).trim();
        if (!isValidBillingPeriod(to) || to < effectiveFromPeriod) {
          return NextResponse.json(
            { error: 'feeChange.effectiveToPeriod must be YYYY-MM on or after effectiveFromPeriod.' },
            { status: 400 }
          );
        }
        effectiveToPeriod = to;
      } else {
        effectiveToPeriod = null;
      }
    }
    feeChange = {
      scope,
      monthlyFeePaise: feePaise,
      periods,
      effectiveFromPeriod,
      effectiveToPeriod,
      className: typeof raw.className === 'string' ? raw.className.trim().slice(0, 80) : undefined,
      section: typeof raw.section === 'string' ? raw.section.trim().slice(0, 40) : undefined,
      reason: feeReason,
    };
  }

  let guardianPhones: string[] | undefined;
  if (Array.isArray(body.guardianPhones)) {
    guardianPhones = normalizeAndDedupePhones(body.guardianPhones.map((p) => String(p ?? '')));
  }

  let guardianEmail: string | undefined;
  if (body.guardianEmail !== undefined && body.guardianEmail !== null) {
    const candidate = String(body.guardianEmail).trim();
    if (candidate && !EMAIL_RE.test(candidate)) {
      return NextResponse.json({ error: 'guardianEmail must be a valid email address.' }, { status: 400 });
    }
    guardianEmail = candidate;
  }

  const [erpStudent, enrollRes, invoicesRes] = await Promise.all([
    getStudentRecordFromErp(supabase, schoolId, studentId),
    supabase
      .from('student_fee_enrollments')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .maybeSingle(),
    supabase
      .from('fee_invoices')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .order('billing_period', { ascending: true }),
  ]);

  const existingEnrollment = enrollRes.data
    ? mapStudentFeeEnrollment(enrollRes.data as Record<string, unknown>)
    : null;
  const previousValues = {
    admissionType: erpStudent?.admissionType || 'new',
    joiningDate: erpStudent?.joiningDate || existingEnrollment?.enrollmentDate || '',
    pendingFromMonth: erpStudent?.pendingFromMonth || existingEnrollment?.startPeriod || '',
    monthlyFeePaise: existingEnrollment?.monthlyFeePaise ?? 0,
    openingBalancePaise: erpStudent?.openingBalancePaise ?? 0,
  };

  // Apply an explicit fee change first: if fee-history migration 0017 has
  // not been run, fail cleanly with no partial writes instead of silently
  // overwriting the single current fee (which would reprice history).
  let feeChangeResult: Awaited<ReturnType<typeof applyFeeChange>> | null = null;
  if (feeChange) {
    feeChangeResult = await applyFeeChange(supabase, {
      schoolId,
      studentId,
      studentName: erpStudent?.name || existingEnrollment?.studentName || studentId,
      className: erpStudent?.className || existingEnrollment?.className || '',
      section: erpStudent?.section || existingEnrollment?.section || '',
      change: feeChange,
      actorId: user.internalUserId,
      actorName,
      actorRole: user.role,
    });
    if (!feeChangeResult.applied) {
      return NextResponse.json(
        {
          error: feeChangeResult.migrationPending
            ? 'Fee history migration (0017) has not been run yet; historical/special/class fee changes cannot be recorded safely.'
            : 'Failed to record the fee change.',
          feeHistoryMigrationPending: feeChangeResult.migrationPending,
          previousFees: feeChangeResult.previousFees,
        },
        { status: feeChangeResult.migrationPending ? 409 : 500 }
      );
    }
  }

  let updatedEnrollment = existingEnrollment;
  const effectiveJoiningDate = joiningDate || existingEnrollment?.enrollmentDate || todayDateIso();
  const effectiveStartPeriod =
    pendingFromMonth ||
    existingEnrollment?.startPeriod ||
    computeEnrollmentInitialPeriod(effectiveJoiningDate);
  const effectiveMonthlyFeePaise =
    feeChange?.scope === 'special' &&
    (feeChange.effectiveFromPeriod || '') <= currentBillingPeriodIso()
      ? feeChange.monthlyFeePaise
      : !feeChange && monthlyFeePaise !== undefined
        ? monthlyFeePaise
        : existingEnrollment?.monthlyFeePaise ?? 0;

  if (
    (!feeChange && monthlyFeePaise !== undefined) ||
    (feeChange?.scope === 'special' &&
      (feeChange.effectiveFromPeriod || '') <= currentBillingPeriodIso()) ||
    joiningDate !== undefined ||
    pendingFromMonth !== undefined
  ) {
    const explicitId = existingEnrollment?.id || `sfe_${randomBytes(8).toString('hex')}`;
    const { data: savedEnroll, error: enrollErr } = await supabase
      .from('student_fee_enrollments')
      .upsert(
        {
          id: explicitId,
          school_id: schoolId,
          student_id: studentId,
          student_name: erpStudent?.name || existingEnrollment?.studentName || studentId,
          class_name: erpStudent?.className || existingEnrollment?.className || '',
          section: erpStudent?.section || existingEnrollment?.section || '',
          monthly_fee_paise: effectiveMonthlyFeePaise,
          enrollment_date: effectiveJoiningDate,
          start_period: effectiveStartPeriod,
          end_period: existingEnrollment?.endPeriod ?? null,
          status: existingEnrollment?.status || 'active',
          is_active: existingEnrollment ? existingEnrollment.isActive : true,
          notes: existingEnrollment?.notes || '',
        },
        { onConflict: 'school_id,student_id' }
      )
      .select('*')
      .single();

    if (enrollErr) {
      return NextResponse.json(
        { error: enrollErr.message || 'Failed to update fee enrollment.' },
        { status: 500 }
      );
    }
    updatedEnrollment = mapStudentFeeEnrollment(savedEnroll as Record<string, unknown>);
  }

  // Legacy student monthly-fee edit = a student-specific (special) fee
  // from the current month onward. Historical months keep the fee
  // applicable then; they are never repriced at the new amount.
  let feeHistoryMigrationPending = false;
  if (
    !feeChange &&
    monthlyFeePaise !== undefined &&
    monthlyFeePaise !== previousValues.monthlyFeePaise
  ) {
    const legacyChange = await applyFeeChange(supabase, {
      schoolId,
      studentId,
      studentName: erpStudent?.name || existingEnrollment?.studentName || studentId,
      className: erpStudent?.className || existingEnrollment?.className || '',
      section: erpStudent?.section || existingEnrollment?.section || '',
      change: {
        scope: 'special',
        monthlyFeePaise,
        effectiveFromPeriod: currentBillingPeriodIso(),
        reason: reason || 'Student monthly fee updated by admin (from current month).',
        source: 'admin_student_fee',
      },
      actorId: user.internalUserId,
      actorName,
      actorRole: user.role,
    });
    if (legacyChange.applied) {
      feeChangeResult = legacyChange;
    } else {
      // Pre-migration fallback: refresh only the current month's invoice
      // cache (paid/discount/late preserved) so current dues recalculate
      // identically; historical invoices are untouched.
      feeHistoryMigrationPending = legacyChange.migrationPending;
      const currentPeriod = currentBillingPeriodIso();
      const currentInvoice = (invoicesRes.data || []).find(
        (inv) => String(inv.billing_period) === currentPeriod && inv.status !== 'void'
      );
      if (currentInvoice) {
        const discount = Math.max(0, Math.trunc(Number(currentInvoice.discount_paise || 0)));
        const late = Math.max(0, Math.trunc(Number(currentInvoice.late_fee_paise || 0)));
        const paid = Math.max(0, Math.trunc(Number(currentInvoice.amount_paid_paise || 0)));
        const amountDuePaise = Math.max(0, monthlyFeePaise - discount + late);
        await supabase
          .from('fee_invoices')
          .update({
            base_amount_paise: monthlyFeePaise,
            amount_due_paise: amountDuePaise,
            status: paid >= amountDuePaise ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
            due_date: `${currentPeriod}-01`,
          })
          .eq('school_id', schoolId)
          .eq('id', String(currentInvoice.id));
      }
      await notifyStudentFeeChanged(supabase, {
        schoolId,
        studentId,
        studentName: erpStudent?.name || existingEnrollment?.studentName || studentId,
        scope: 'special',
        periods: [currentPeriod],
        effectiveFromPeriod: currentPeriod,
        monthlyFeePaise,
        actorId: user.internalUserId,
        actorName,
      }).catch(() => {});
    }
  }

  let adjustmentInvoice = null;
  let adjustedInvoiceIds: string[] = [];
  let unappliedCreditPaise = 0;

  if (adjustmentPaise > 0) {
    const usedPeriods = new Set<string>(
      (invoicesRes.data || []).map((inv) => String(inv.billing_period || ''))
    );
    const adjPeriod = await findUnusedAdjustmentPeriod(usedPeriods, effectiveStartPeriod);
    const adjInvoiceId = `inv_${randomBytes(8).toString('hex')}`;

    const { data: insertedAdj, error: adjErr } = await supabase
      .from('fee_invoices')
      .insert({
        id: adjInvoiceId,
        school_id: schoolId,
        student_id: studentId,
        student_name: erpStudent?.name || existingEnrollment?.studentName || studentId,
        class_name: erpStudent?.className || existingEnrollment?.className || '',
        billing_period: adjPeriod,
        due_date: todayDateIso(),
        base_amount_paise: adjustmentPaise,
        discount_paise: 0,
        late_fee_paise: 0,
        amount_due_paise: adjustmentPaise,
        amount_paid_paise: 0,
        status: 'unpaid',
        notes: `Lump-sum adjustment [ADJUSTMENT] — ${reason}`.slice(0, 600),
      })
      .select('*')
      .single();

    if (adjErr) {
      return NextResponse.json(
        { error: adjErr.message || 'Failed to record adjustment invoice.' },
        { status: 500 }
      );
    }
    adjustmentInvoice = mapFeeInvoice(insertedAdj as Record<string, unknown>);
    adjustedInvoiceIds.push(adjustmentInvoice.id);

    await supabase.from('fee_ledger_entries').insert({
      id: `led_${randomBytes(8).toString('hex')}`,
      school_id: schoolId,
      student_id: studentId,
      invoice_id: adjustmentInvoice.id,
      entry_type: 'adjustment',
      amount_paise: adjustmentPaise,
      direction: 'debit',
      description: reason,
      created_by: user.internalUserId,
    });
  } else if (adjustmentPaise < 0) {
    // Credit/waiver adjustment: NEVER touch paid invoices!
    let remainingCredit = Math.abs(adjustmentPaise);
    const unpaidOrPartial = (invoicesRes.data || []).filter(
      (inv) => inv.status === 'unpaid' || inv.status === 'partial'
    );

    for (const inv of unpaidOrPartial) {
      if (remainingCredit <= 0) break;
      const due = Math.max(0, Math.trunc(Number(inv.amount_due_paise || 0)));
      const paid = Math.max(0, Math.trunc(Number(inv.amount_paid_paise || 0)));
      const reducible = Math.max(0, due - paid);
      if (reducible <= 0) continue;

      const delta = Math.min(remainingCredit, reducible);
      const nextDue = due - delta;
      const nextStatus =
        nextDue === 0 && paid === 0 ? 'void' : paid >= nextDue ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      const nextDiscount = Math.max(0, Math.trunc(Number(inv.discount_paise || 0))) + delta;

      await supabase
        .from('fee_invoices')
        .update({
          discount_paise: nextDiscount,
          amount_due_paise: nextDue,
          status: nextStatus,
          notes: `${inv.notes ? `${inv.notes} | ` : ''}Adjustment credit: ${reason}`.slice(0, 600),
        })
        .eq('school_id', schoolId)
        .eq('id', String(inv.id));

      remainingCredit -= delta;
      adjustedInvoiceIds.push(String(inv.id));
    }

    unappliedCreditPaise = remainingCredit;

    await supabase.from('fee_ledger_entries').insert({
      id: `led_${randomBytes(8).toString('hex')}`,
      school_id: schoolId,
      student_id: studentId,
      invoice_id: adjustedInvoiceIds[0] || null,
      entry_type: 'adjustment',
      amount_paise: Math.abs(adjustmentPaise),
      direction: 'credit',
      description: reason,
      created_by: user.internalUserId,
    });
  }

  // Recompute authoritative net adjustment balance from ledger
  const { data: ledgerRows } = await supabase
    .from('fee_ledger_entries')
    .select('entry_type, direction, amount_paise')
    .eq('school_id', schoolId)
    .eq('student_id', studentId);

  const adjustmentBalancePaise = computeOpeningAndAdjustmentBalancePaise(
    (ledgerRows || []).map((r) => ({
      entryType: r.entry_type as 'adjustment',
      direction: r.direction === 'credit' ? 'credit' : 'debit',
      amountPaise: Math.max(0, Math.trunc(Number(r.amount_paise || 0))),
    }))
  );

  // Persist updated student admission / contact fields on erp_records
  if (erpStudent) {
    const updatedStudentData: Record<string, unknown> = {
      ...erpStudent,
      admissionType: admissionType ?? erpStudent.admissionType ?? 'new',
      joiningDate: joiningDate ?? erpStudent.joiningDate ?? effectiveJoiningDate,
      pendingFromMonth: pendingFromMonth ?? erpStudent.pendingFromMonth ?? effectiveStartPeriod,
      openingBalancePaise:
        adjustmentPaise !== 0
          ? Math.max(0, adjustmentBalancePaise)
          : erpStudent.openingBalancePaise ?? Math.max(0, adjustmentBalancePaise),
    };
    if (guardianPhones !== undefined) {
      updatedStudentData.guardianPhones = guardianPhones;
      if (guardianPhones.length > 0) {
        updatedStudentData.guardianPhone = guardianPhones[0];
      }
    }
    if (guardianEmail !== undefined) {
      updatedStudentData.guardianEmail = guardianEmail;
    }
    await supabase
      .from('erp_records')
      .update({ data: updatedStudentData })
      .eq('school_id', schoolId)
      .eq('collection', 'students')
      .eq('id', studentId);
  }

  const syncedOutstandingPaise = await syncLegacyStudentFeeDue(supabase, schoolId, studentId);

  await recordBillingAuditLog(supabase, {
    schoolId,
    actorId: user.internalUserId,
    actorName,
    actorRole: user.role,
    action: 'student_billing.updated',
    entityType: 'student',
    entityId: studentId,
    reason: reason || undefined,
    metadata: {
      previousValues,
      nextValues: {
        admissionType: admissionType ?? previousValues.admissionType,
        joiningDate: joiningDate ?? previousValues.joiningDate,
        pendingFromMonth: pendingFromMonth ?? previousValues.pendingFromMonth,
        monthlyFeePaise: effectiveMonthlyFeePaise,
        adjustmentPaise,
        adjustmentBalancePaise,
        adjustedInvoiceIds,
        unappliedCreditPaise,
        feeChange: feeChange || null,
        feeChangeHistoryIds: feeChangeResult?.historyIds || [],
        feeHistoryMigrationPending,
      },
    },
  });

  const finalSnapshot = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
  return NextResponse.json({
    ok: true,
    studentId,
    summary: finalSnapshot.summary,
    monthlyLedger: finalSnapshot.monthlyLedger,
    reconciliation: finalSnapshot.reconciliation,
    feeChange: feeChangeResult,
    feeHistoryMigrationPending,
    enrollment: updatedEnrollment,
    admissionType: admissionType ?? erpStudent?.admissionType ?? 'new',
    joiningDate: joiningDate ?? erpStudent?.joiningDate ?? effectiveJoiningDate,
    pendingFromMonth: pendingFromMonth ?? erpStudent?.pendingFromMonth ?? effectiveStartPeriod,
    adjustmentBalancePaise,
    openingBalancePaise: Math.max(0, adjustmentBalancePaise),
    adjustmentInvoice,
    adjustedInvoiceIds,
    unappliedCreditPaise,
    syncedOutstandingPaise,
  });
}

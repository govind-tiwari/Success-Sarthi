import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { formatClassLabel } from '@/lib/erpHelpers';
import {
  getServerSupabaseForUat,
  resolveAuthorizedUser,
  verifyFirebaseBearerToken,
} from '@/lib/server/auth';
import { readStudentSessionFromRequest } from '@/lib/server/studentAuth';
import {
  DEV_TEST_HCE_AID,
  DEV_TEST_HCE_TOKEN,
  loadSchoolErpCollectionsForNfc,
} from '@/lib/server/nfcAttendance';

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const requestedSchoolId = String(
    searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);

  const isProd = resolveAppEnvironment() === 'production';

  // 1. Authenticated student session (Bearer token or cookie)
  const studentSession = readStudentSessionFromRequest(request);
  if (studentSession) {
    if (studentSession.mustChangePassword) {
      return NextResponse.json(
        { error: 'Please change your default password before enabling your virtual card.' },
        { status: 403 }
      );
    }

    try {
      const state = await loadSchoolErpCollectionsForNfc(supabase, studentSession.schoolId);
      const student = state.students.find(
        (s) =>
          s.id === studentSession.studentId ||
          s.loginId.toUpperCase() === studentSession.loginId.toUpperCase()
      );
      if (!student) {
        return NextResponse.json({ error: 'Student profile not found.' }, { status: 404 });
      }

      const revoked = student.cardStatus === 'revoked';
      // Never expose raw password or PII; return only credential token & display labels
      const credential =
        student.virtualCardToken?.trim() ||
        student.cardCode?.trim() ||
        (isProd ? '' : DEV_TEST_HCE_TOKEN);

      return NextResponse.json({
        enabled: !revoked && Boolean(credential),
        isDevTestCard: !isProd && credential.toUpperCase() === DEV_TEST_HCE_TOKEN,
        aid: DEV_TEST_HCE_AID,
        credentialType: 'HCE_TOKEN',
        credential: revoked ? '' : credential,
        cardStatus: revoked ? 'revoked' : credential ? 'active' : 'unassigned',
        studentName: student.name,
        className: formatClassLabel(student.className, student.section, state.sectionsEnabled),
        message: revoked
          ? 'Your NFC card has been revoked by the school admin.'
          : 'Virtual card ready for HCE emulation.',
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Failed to load virtual card.' },
        { status: 500 }
      );
    }
  }

  // 2. Authenticated staff/admin session in non-production for phone-to-phone HCE testing
  const verifiedStaff = await verifyFirebaseBearerToken(request);
  if (verifiedStaff) {
    const authUser = await resolveAuthorizedUser(supabase, verifiedStaff, requestedSchoolId);
    if (
      !authUser.isProtectedAdmin &&
      (authUser.approvalStatus === 'pending_review' || authUser.approvalStatus === 'suspended')
    ) {
      return NextResponse.json({ error: 'Account is not approved for virtual card testing.' }, { status: 403 });
    }
    if (isProd) {
      return NextResponse.json(
        { error: 'Staff HCE test card emulation is disabled in Production.' },
        { status: 403 }
      );
    }
    const state = await loadSchoolErpCollectionsForNfc(supabase, requestedSchoolId);
    const sampleStudent = state.students[0];
    return NextResponse.json({
      enabled: true,
      isDevTestCard: true,
      aid: DEV_TEST_HCE_AID,
      credentialType: 'HCE_TOKEN',
      credential: DEV_TEST_HCE_TOKEN,
      cardStatus: 'active',
      studentName: sampleStudent ? `${sampleStudent.name} (Test Card)` : 'PoC Test Card',
      className: sampleStudent
        ? formatClassLabel(sampleStudent.className, sampleStudent.section, state.sectionsEnabled)
        : 'DEV-TEST',
      message: 'Development-only HCE test credential (maps to first student in UAT).',
    });
  }

  return NextResponse.json({ error: 'Authentication required to retrieve virtual card.' }, { status: 401 });
}

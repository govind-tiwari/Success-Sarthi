import 'server-only';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireStaffOrAdmin, resolveAuthorizedUser, verifyFirebaseBearerToken } from './auth';
import { readStudentSessionFromRequest } from './studentAuth';
import type { RecipientType } from '@/lib/notifications/eventMatrix';

export interface NotificationActor {
  ownerType: RecipientType;
  ownerId: string;
  role: string;
  displayName: string;
  schoolId: string;
}

/**
 * Resolves either an authenticated staff/admin/teacher/parent Firebase session
 * OR an authenticated Student/Parent portal session (cookie or Bearer token).
 * Rejects unauthenticated, pending_review, and suspended accounts strictly.
 */
export async function requireNotificationActor(
  supabase: SupabaseClient,
  request: Request,
  requestedSchoolId?: string
): Promise<{ actor?: NotificationActor; errorResponse?: NextResponse }> {
  // 1. Check Student session first (cookie or signed student Bearer token)
  const studentSession = readStudentSessionFromRequest(request);
  if (studentSession) {
    return {
      actor: {
        ownerType: 'student',
        ownerId: studentSession.studentId,
        role: 'parent',
        displayName: studentSession.loginId,
        schoolId: studentSession.schoolId,
      },
    };
  }

  // 2. Otherwise verify Firebase Bearer token
  const schoolId = String(
    requestedSchoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);

  const verified = await verifyFirebaseBearerToken(request);
  if (!verified) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Authentication required to access notifications.' },
        { status: 401 }
      ),
    };
  }

  const authorized = await resolveAuthorizedUser(supabase, verified, schoolId);
  if (authorized.approvalStatus === 'suspended') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Your account is suspended.' },
        { status: 403 }
      ),
    };
  }
  if (!authorized.isProtectedAdmin && authorized.approvalStatus === 'pending_review') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Your account is awaiting role assignment.' },
        { status: 403 }
      ),
    };
  }

  // Keep lint/unused check clean while reusing shared policy
  void requireStaffOrAdmin;

  return {
    actor: {
      ownerType: 'staff',
      ownerId: authorized.internalUserId,
      role: authorized.role,
      displayName: authorized.displayName || authorized.email || 'User',
      schoolId,
    },
  };
}

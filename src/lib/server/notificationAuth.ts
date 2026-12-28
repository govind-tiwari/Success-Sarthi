import 'server-only';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSuperAdminRole } from '@/lib/auth/permissions';
import { resolveAuthorizedUser, verifyFirebaseBearerToken } from './auth';
import { readImpersonationTokenFromRequest, resolveActiveImpersonation } from './impersonation';
import { readStudentSessionFromRequest, verifyLiveStudentTokenVersion } from './studentAuth';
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
 * Rejects unauthenticated, revoked, password-change-pending, pending_review,
 * and suspended accounts strictly. During Super Admin impersonation, blocks
 * mutations (e.g. fcm-token registration/removal) and scopes reads to target.
 */
export async function requireNotificationActor(
  supabase: SupabaseClient,
  request: Request,
  requestedSchoolId?: string
): Promise<{ actor?: NotificationActor; errorResponse?: NextResponse }> {
  // 1. Check Student session first (cookie or signed student Bearer token)
  const studentSession = readStudentSessionFromRequest(request);
  if (studentSession) {
    const live = await verifyLiveStudentTokenVersion(supabase, studentSession);
    if (!live.valid) {
      return {
        errorResponse: NextResponse.json(
          { error: live.error || 'Student session has been revoked. Please sign in again.' },
          { status: 401 }
        ),
      };
    }
    if (studentSession.mustChangePassword || live.mustChangePassword) {
      return {
        errorResponse: NextResponse.json(
          { error: 'Please change your default password before accessing notifications.' },
          { status: 403 }
        ),
      };
    }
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

  // 3. Super Admin impersonation: fail closed on invalid/cross-school tokens,
  //    disallow mutating notifications or FCM push tokens, and scope reads to target.
  if (isSuperAdminRole(authorized.role) && readImpersonationTokenFromRequest(request)) {
    const active = await resolveActiveImpersonation(supabase, request, authorized);
    if (!active || active.schoolId !== schoolId) {
      return {
        errorResponse: NextResponse.json(
          { error: 'Impersonation session is invalid, expired, revoked, or targets a different school.' },
          { status: 403 }
        ),
      };
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return {
        errorResponse: NextResponse.json(
          { error: 'Cannot modify notifications or push tokens during an impersonation session.' },
          { status: 403 }
        ),
      };
    }
    return {
      actor: {
        ownerType: active.targetUserType,
        ownerId: active.targetUserId,
        role: active.targetUserRole,
        displayName: active.targetUserName || active.targetUserEmail || 'User',
        schoolId: active.schoolId,
      },
    };
  }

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

import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { calculateGrade, formatClassLabel } from '@/lib/erpHelpers';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import { getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';
import { notifyMarksPublished } from '@/lib/server/notificationTriggers';
import type { AuditEntry, NoticeRecord, SchoolClass, StaffRecord, StudentMark, StudentRecord } from '@/types/erp';

interface MarkSubmissionEntry {
  studentId: string;
  score: number;
  maxScore: number;
}

/**
 * Allows Owner, Executive, and authorized Teachers to submit subject marks for a specific exam
 * directly to students (updating their report card) and optionally publishing direct notices
 * to each student plus logging a class-teacher notification/audit record.
 */
export async function POST(request: Request) {
  const tStart = Date.now();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    examName?: string;
    subject?: string;
    className?: string;
    section?: string;
    notifyStudent?: boolean;
    notifyClassTeacher?: boolean;
    sendToStudent?: boolean;
    sendToClassTeacher?: boolean;
    remarks?: string;
    entries?: MarkSubmissionEntry[];
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const authStart = Date.now();
  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  const authMs = Date.now() - authStart;
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const role = normalizeRole(authCheck.user.role);
  if (role !== 'owner' && role !== 'executive' && role !== 'teacher') {
    return NextResponse.json(
      { error: 'Only Owner, Executive, or Teachers can submit exam marks.' },
      { status: 403 }
    );
  }

  const examName = String(body?.examName || '').trim().slice(0, 80);
  const subject = String(body?.subject || '').trim().slice(0, 80);
  const className = String(body?.className || '').trim().slice(0, 40);
  const section = String(body?.section ?? '').trim().slice(0, 20);
  const entries = Array.isArray(body?.entries) ? body!.entries : [];
  const sendToStudent = (body?.notifyStudent ?? body?.sendToStudent) !== false;
  const sendToClassTeacher = (body?.notifyClassTeacher ?? body?.sendToClassTeacher) !== false;

  if (!examName || !subject || entries.length === 0) {
    return NextResponse.json(
      { error: 'Exam name, subject, and at least one student score are required.' },
      { status: 400 }
    );
  }
  if (entries.length > 200) {
    return NextResponse.json({ error: 'Cannot submit more than 200 entries in a single request.' }, { status: 400 });
  }

  const dbStart = Date.now();
  const { data: rows, error } = await supabase
    .from('erp_records')
    .select('collection, id, data')
    .eq('school_id', schoolId)
    .in('collection', ['students', 'staff', 'classes']);
  const dbReadMs = Date.now() - dbStart;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const students: StudentRecord[] = [];
  const staff: StaffRecord[] = [];
  const classes: SchoolClass[] = [];
  for (const r of rows ?? []) {
    if (r.collection === 'students') students.push(r.data as StudentRecord);
    if (r.collection === 'staff') staff.push(r.data as StaffRecord);
    if (r.collection === 'classes') classes.push(r.data as SchoolClass);
  }

  // Enforce subject/class assignment check for teachers strictly by verified email (fail closed if missing or unassigned)
  let teacherAssignedClasses: string[] = [];
  const requestedClassLabel = formatClassLabel(className, section, Boolean(section));
  const isOwnerOrSuper = isSuperAdminRole(authCheck.user.role) || role === 'owner';
  if (role === 'teacher' && !isOwnerOrSuper) {
    const emailLower = (authCheck.user.email || '').trim().toLowerCase();
    if (!emailLower) {
      return NextResponse.json(
        { error: 'A verified email address is required to link your teacher staff profile.' },
        { status: 403 }
      );
    }
    const matchedStaff = staff.find(
      (st) => (st.email || '').trim().toLowerCase() === emailLower
    );
    if (!matchedStaff) {
      return NextResponse.json(
        { error: 'No staff profile is linked to your teacher email. Contact the school Owner.' },
        { status: 403 }
      );
    }
    const assignedSubjects = (matchedStaff.assignedSubjects ?? [])
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    if (assignedSubjects.length === 0) {
      return NextResponse.json(
        { error: 'No subjects are assigned to your teacher profile. Contact the school Owner.' },
        { status: 403 }
      );
    }
    if (!assignedSubjects.includes(subject.toLowerCase())) {
      return NextResponse.json(
        { error: `You are not assigned to submit marks for "${subject}". Assigned: ${matchedStaff.assignedSubjects!.join(', ')}.` },
        { status: 403 }
      );
    }
    teacherAssignedClasses = (matchedStaff.assignedClasses ?? [])
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    if (teacherAssignedClasses.length === 0) {
      return NextResponse.json(
        { error: 'No classes are assigned to your teacher profile. Contact the school Owner.' },
        { status: 403 }
      );
    }
    const classTag = requestedClassLabel.toLowerCase();
    if (
      className &&
      !teacherAssignedClasses.includes(classTag) &&
      !teacherAssignedClasses.includes(className.toLowerCase())
    ) {
      return NextResponse.json(
        { error: `You are not assigned to class ${requestedClassLabel}. Assigned: ${matchedStaff.assignedClasses.join(', ')}.` },
        { status: 403 }
      );
    }
  }

  const classMatch = classes.find(
    (c) =>
      c.name.trim().toLowerCase() === className.toLowerCase() &&
      (!section || c.section.trim().toLowerCase() === section.toLowerCase())
  );
  const classTeacherLabel = classMatch?.teacherName || 'Class Teacher';
  const teacherActor = authCheck.user.displayName || authCheck.user.email || 'Teacher';
  const nowIso = new Date().toISOString();
  const displayTime = nowIso.slice(0, 16).replace('T', ' ');

  const updatedStudents: StudentRecord[] = [];
  const createdNotices: NoticeRecord[] = [];
  const studentResults: { student: StudentRecord; score: number; maxScore: number; grade: string }[] = [];

  for (const entry of entries) {
    const target = students.find((s) => s.id === entry.studentId);
    if (!target) continue;
    if (role === 'teacher' && teacherAssignedClasses.length > 0) {
      const targetClass = (target.className || '').trim().toLowerCase();
      const targetTag = formatClassLabel(targetClass, target.section, Boolean(target.section)).toLowerCase();
      if (!teacherAssignedClasses.includes(targetTag) && !teacherAssignedClasses.includes(targetClass)) {
        return NextResponse.json(
          { error: `You are not assigned to student ${target.name} (${formatClassLabel(target.className, target.section, Boolean(target.section))}).` },
          { status: 403 }
        );
      }
    }
    const rawMax = Number(entry.maxScore ?? 100);
    const rawScore = Number(entry.score);
    if (!Number.isFinite(rawMax) || rawMax <= 0 || rawMax > 1000) {
      return NextResponse.json({ error: `Invalid maxScore for student ${target.name}. Must be between 1 and 1000.` }, { status: 400 });
    }
    if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > rawMax) {
      return NextResponse.json({ error: `Invalid score for student ${target.name}. Must be between 0 and ${rawMax}.` }, { status: 400 });
    }
    const maxScore = rawMax;
    const score = rawScore;
    const grade = calculateGrade(score, maxScore);

    const nextMark: StudentMark = {
      subject,
      score,
      maxScore,
      grade,
      examName,
      enteredBy: teacherActor,
      updatedAt: nowIso.slice(0, 10),
      notifiedStudent: sendToStudent,
      notifiedClassTeacher: sendToClassTeacher,
    };

    const existingMarks = Array.isArray(target.marks) ? target.marks : [];
    const matchIdx = existingMarks.findIndex(
      (m) =>
        m.subject.trim().toLowerCase() === subject.toLowerCase() &&
        (m.examName || '').trim().toLowerCase() === examName.toLowerCase()
    );
    const mergedMarks =
      matchIdx >= 0
        ? existingMarks.map((m, idx) => (idx === matchIdx ? nextMark : m))
        : [...existingMarks, nextMark];

    const updatedStudent: StudentRecord = {
      ...target,
      marks: mergedMarks,
      lastRemarks: body?.remarks?.trim() ? body.remarks.trim().slice(0, 300) : target.lastRemarks,
    };
    updatedStudents.push(updatedStudent);
    studentResults.push({ student: updatedStudent, score, maxScore, grade });

    if (sendToStudent) {
      createdNotices.push({
        id: `ntc_mrk_${crypto.randomUUID()}`,
        schoolId,
        title: `${examName} Marks Published: ${subject}`,
        body: `Your score in ${subject} for ${examName} is ${score}/${maxScore} (Grade ${grade}). Shared by ${teacherActor}.${sendToClassTeacher ? ` Copy sent to ${classTeacherLabel}.` : ''}`,
        audience: 'student',
        targetValue: target.loginId || target.id,
        channel: 'portal_push',
        templateName: 'exam_marks_v1',
        scheduledAt: displayTime,
        status: 'sent',
        recipientCount: 1,
        optInCount: 1,
        senderName: teacherActor,
        senderRole: authCheck.user.role,
      });
    }
  }

  if (updatedStudents.length === 0) {
    return NextResponse.json({ error: 'No matching students found for submitted marks.' }, { status: 404 });
  }

  const upsertRows: { school_id: string; collection: string; id: string; data: unknown; updated_at: string }[] = [
    ...updatedStudents.map((s) => ({
      school_id: schoolId,
      collection: 'students',
      id: s.id,
      data: s,
      updated_at: nowIso,
    })),
    ...createdNotices.map((n) => ({
      school_id: schoolId,
      collection: 'notices',
      id: n.id,
      data: n,
      updated_at: nowIso,
    })),
  ];

  const auditEntry: AuditEntry = {
    id: `aud_mrk_${crypto.randomUUID()}`,
    actorName: teacherActor,
    actorRole: authCheck.user.role,
    action: 'SUBMIT_EXAM_MARKS',
    entityType: 'marks',
    entityId: `${examName}:${requestedClassLabel}:${subject}`,
    reason: `Submitted ${subject} marks (${examName}) for ${updatedStudents.length} student(s). Student alert=${sendToStudent}, Class teacher (${classTeacherLabel})=${sendToClassTeacher}`,
    createdAt: displayTime,
  };

  upsertRows.push({
    school_id: schoolId,
    collection: 'audit_logs',
    id: auditEntry.id,
    data: auditEntry,
    updated_at: nowIso,
  });

  const writeStart = Date.now();
  const { error: writeErr } = await supabase
    .from('erp_records')
    .upsert(upsertRows, { onConflict: 'school_id,collection,id' });
  const dbWriteMs = Date.now() - writeStart;

  if (writeErr) {
    return NextResponse.json({ error: writeErr.message }, { status: 500 });
  }

  await notifyMarksPublished(supabase, {
    schoolId,
    examName,
    subject,
    className,
    section,
    teacherActorId: authCheck.user.internalUserId,
    teacherActorName: teacherActor,
    sendToStudent,
    sendToClassTeacher,
    studentResults,
  }).catch(() => {});

  return NextResponse.json(
    {
      ok: true,
      updatedCount: updatedStudents.length,
      notifiedCount: createdNotices.length,
      classTeacherName: classTeacherLabel,
      updatedStudents,
      createdNotices,
      auditEntry,
    },
    {
      headers: {
        'Server-Timing': `auth;dur=${authMs}, db;dur=${dbReadMs + dbWriteMs}, total;dur=${Date.now() - tStart}`,
      },
    }
  );
}

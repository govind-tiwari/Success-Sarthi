# Security Specification — Success Sarthi Firestore Rules

## 1. Data Invariants
- Every document carries `schoolId` matching `^[a-zA-Z0-9_\-]+$` (max 64 chars).
- Document IDs must match `^[a-zA-Z0-9_\-]+$` and stay under 128 chars.
- Users cannot self-assign `admin`, `office_staff`, or `teacher` roles on signup.
- Public website content (`public_content`) is readable publicly only when `visible == true`.
- Admission enquiries (`admissions`) allow validated public creation, while read/list/update/delete require verified Admin access.
- Student PII (`students`), billing (`bills`), attendance (`attendance`), and audit logs (`audit_logs`) forbid blanket signed-in reads.
- `audit_logs` are strictly append-only (no client updates or deletes).
- All timestamps on create/update must validate against `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (All Rejected)
1. Self-escalation: User creating `/users/{uid}` with `role: "admin"`.
2. Shadow field injection: Writing `isVerified: true` into `/public_content/{id}`.
3. Oversized ID poisoning: Creating `/students/{1500_char_string}`.
4. Unverified email spoof: Spoofing `Govindtiwari1998@gmail.com` with `email_verified: false`.
5. Public PII scrape: Unauthenticated `list` on `/students` or `/admissions`.
6. Cross-parent read: Signed-in parent reading another student's `/bills/{billId}`.
7. Client timestamp tampering: Setting `createdAt` to a past fake year on `/audit_logs`.
8. Audit tampering: Attempting `update` or `delete` on `/audit_logs/{logId}`.
9. Invalid status enum: Creating `/admissions/{id}` with `status: "approved"` directly from public form.
10. Negative bill total: Updating `/bills/{id}` with `total: -500`.
11. Hidden CMS leak: Unauthenticated `get` on `/public_content/{id}` where `visible == false`.
12. Role swap update: Non-admin updating their own `/users/{uid}` `role` field.

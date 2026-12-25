import { defineAuth } from '@aws-amplify/backend';

export const auth = defineAuth({
  loginWith: {
    email: true,
    phone: true, // Supports OTP reset & mobile login per PRD section 2
  },
  groups: ['ADMIN', 'OFFICE_STAFF', 'TEACHER', 'STUDENT_PARENT'],
});

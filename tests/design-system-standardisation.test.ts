import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const read=(p:string)=>readFileSync(p,'utf8');
function walk(dir:string):string[]{return readdirSync(dir).flatMap(n=>{const p=join(dir,n);return statSync(p).isDirectory()?walk(p):[p]})}
test('central radius tokens are deliberate and limited',()=>{
 const css=read('src/app/globals.css');
 for(const t of ['--ds-radius-control: 0.5rem','--ds-radius-button: 0.5rem','--ds-radius-card: 0.75rem','--ds-radius-dialog: 1rem','--ds-radius-chip: 999px']) assert.ok(css.includes(t),t);
 assert.ok(css.includes('.portal-shell :where(button'));
});
test('Billing Audit Logs visible UI removed, backend data untouched',()=>{
 const fee=read('src/components/erp/FeeManagementSubTabs.tsx');
 assert.ok(!fee.includes('Billing Audit Logs'));
 assert.ok(fee.includes('BillingAuditLog'));
});
test('phone input fixed +91 prefix and Indian validation',()=>{
 const f=read('src/components/ui/FormControls.tsx');
 assert.ok(f.includes('PHONE_COUNTRIES')); assert.ok(f.includes("code: '+91'")); assert.ok(!f.includes('+971')); assert.ok(!f.includes('Country code'));
 assert.ok(f.includes('validatePhoneValue')); assert.ok(f.includes('inputMode="tel"'));
 const a=read('android/app/src/main/java/com/successsarthi/app/ui/components/FormControls.kt');
 assert.ok(a.includes('SarthiPhoneField')); assert.ok(a.includes('KeyboardType.Phone')); assert.ok(!a.includes('+971')); assert.ok(a.includes('prefix = { Text("+91") }'));
});
test('android radius values standardised',()=>{
 const files=walk('android/app/src/main/java').filter(p=>p.endsWith('.kt'));
 const bad:string[]=[];
 for(const f of files){const s=read(f); for(const m of s.matchAll(/RoundedCornerShape\((\d+)\.dp\)/g)){if(![0,8,12,16,999].includes(Number(m[1]))) bad.push(`${f}:${m[1]}`)}}
 assert.deepEqual(bad,[]);
});
test('sms diagnostics integrated without secrets',()=>{
 const s=read('src/lib/server/sms.ts')+read('src/app/api/sms/status/route.ts');
 assert.ok(s.includes('SMS_ENABLED')); assert.ok(!s.includes('HTTPSMS_API_KEY:'));
});

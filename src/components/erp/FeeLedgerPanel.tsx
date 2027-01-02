'use client';
import React, { useMemo, useState } from 'react';
import { formatPaiseInr } from '@/lib/fees/engine';
import type { FeeAllocationInput, MonthlyFeeLedger } from '@/types/erp';
import type { FeeLedgerDto } from '@/lib/fees/dto';
import { PremiumDateInput, friendlyMonthLabel } from '@/components/ui/FormControls';

export function rupeesTextToPaise(text: string): number | null {
  const clean = text.trim().replace(/,/g, '').replace('₹', '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0') || 0);
}

/** Explicit per-month allocation editor. Amounts default to month outstanding; staff/payer edits exact split. */
export const AllocationEditor: React.FC<{
  ledger: MonthlyFeeLedger | null;
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  allowFuture?: boolean;
}> = ({ ledger, value, onChange }) => {
  const rows = (ledger?.rows || []).filter((r) => (r.outstandingPaise ?? 0) > 0 || r.status === 'unknown_fee');
  if (!ledger) return <p className="text-xs text-amber-700">Month ledger unavailable; allocations cannot be guessed.</p>;
  if (rows.length === 0) return <p className="text-xs text-slate-600">No month outstanding. Any payment will be identifiable unallocated advance only if explicitly chosen.</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <label key={row.period} className="grid grid-cols-1 items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 p-3 text-xs min-[520px]:grid-cols-[minmax(0,1fr)_9rem]">
          <span className="min-w-0">
            <span className="block font-semibold text-slate-800">{friendlyMonthLabel(row.period)} <span className="font-normal text-slate-500">· due {row.dueDate}</span></span>
            <span className="mt-0.5 block leading-5 text-slate-500">{row.feePaise === null ? 'Fee unknown' : `Fee ${formatPaiseInr(row.feePaise)} (${row.feeSource})`} · Paid {formatPaiseInr(row.allocatedPaise)} · Outstanding {row.outstandingPaise === null ? 'unknown' : formatPaiseInr(row.outstandingPaise)}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden="true" className="shrink-0 font-semibold text-slate-500">₹</span>
            <input aria-label={`Allocation for ${friendlyMonthLabel(row.period)} in rupees`} inputMode="decimal" placeholder="0"
              disabled={row.outstandingPaise === null}
              className="min-h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-2 tabular-nums outline-none focus:border-[#0F2942] focus:ring-4 focus:ring-[#0F2942]/10 disabled:bg-slate-100"
              value={value[row.period] ?? ''}
              onChange={(e) => onChange({ ...value, [row.period]: e.target.value })} />
          </span>
        </label>
      ))}
    </div>
  );
};

export function allocationsFromEditor(value: Record<string, string>): FeeAllocationInput[] | null {
  const out: FeeAllocationInput[] = [];
  for (const [period, text] of Object.entries(value)) {
    if (!text.trim()) continue;
    const paise = rupeesTextToPaise(text);
    if (paise === null || paise <= 0) return null;
    out.push({ period, amountPaise: paise });
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

export interface FeeCorrectionInput {
  scope: 'month' | 'special' | 'class';
  periods: string[]; effectiveFromPeriod?: string; effectiveToPeriod?: string | null;
  monthlyFeePaise: number; reason: string;
}

/** Central ledger view used by admin, student/parent portal and reports. Renders DTO rows only. */
export const FeeLedgerPanel: React.FC<{
  dto?: FeeLedgerDto | null;
  ledger?: MonthlyFeeLedger | null;
  canCorrect?: boolean;
  onCorrect?: (input: FeeCorrectionInput) => Promise<void>;
  onApplyAdvance?: (sourceSubmissionId: string, allocations: FeeAllocationInput[], reason: string) => Promise<void>;
  onReverse?: (submissionId: string, kind: 'reversal' | 'refund', amountPaise: number, allocations: FeeAllocationInput[], unallocatedPaise: number, reason: string) => Promise<void>;
}> = ({ dto, ledger: ledgerProp, canCorrect, onCorrect, onApplyAdvance, onReverse }) => {
  const ledger = dto?.monthlyLedger ?? ledgerProp ?? null;
  const [scope, setScope] = useState<'month' | 'special' | 'class'>('month');
  const [period, setPeriod] = useState(ledger?.currentPeriod || '');
  const [effectiveTo, setEffectiveTo] = useState('');
  const [feeText, setFeeText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advanceAlloc, setAdvanceAlloc] = useState<Record<string, string>>({});
  const selectedRow = useMemo(() => ledger?.rows.find((r) => r.period === period), [ledger, period]);
  const revisedPaise = rupeesTextToPaise(feeText);
  const updatedDue = selectedRow && revisedPaise !== null
    ? Math.max(0, revisedPaise - selectedRow.discountPaise + selectedRow.lateFeePaise - selectedRow.allocatedPaise)
    : null;

  const submitCorrection = async () => {
    if (!onCorrect || revisedPaise === null || !reason.trim() || !period) { setError('Scope, month, revised fee and reason are required.'); return; }
    setBusy(true); setError(null);
    try {
      await onCorrect({
        scope, periods: scope === 'month' ? [period] : [],
        effectiveFromPeriod: scope === 'month' ? undefined : period,
        effectiveToPeriod: scope === 'month' ? undefined : effectiveTo || null,
        monthlyFeePaise: revisedPaise, reason: reason.trim(),
      });
      setReason(''); setFeeText('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Correction failed.'); }
    finally { setBusy(false); }
  };

  if (!ledger) return <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">Month-wise ledger unavailable. Dues are not estimated from legacy balance.</div>;
  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4" aria-label="Month-wise fee ledger">
      <div className="flex flex-wrap gap-4 text-xs">
        <span>Monthly outstanding <strong>{formatPaiseInr(ledger.monthlyOutstandingPaise)}</strong></span>
        <span>Non-month balance <strong>{formatPaiseInr(ledger.nonMonthOutstandingPaise)}</strong></span>
        <span>Total outstanding <strong>{formatPaiseInr(ledger.totalOutstandingPaise)}</strong>{ledger.unknownFeePeriods.length > 0 && ' (excludes unknown-fee months)'}</span>
        <span>Unallocated advance <strong>{formatPaiseInr(dto?.advance.unallocatedPaise || 0)}</strong></span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead><tr className="border-b text-slate-500"><th className="py-2">Month</th><th>Fee (source)</th><th>Discount / late</th><th>Allocated</th><th>Outstanding</th><th>Status</th></tr></thead>
          <tbody>
            {ledger.rows.map((row) => (
              <tr key={row.period} className="border-b last:border-0">
                <td className="py-2">{row.period}<div className="text-slate-500">due {row.dueDate}</div></td>
                <td>{row.feePaise === null ? 'Unknown — reconciliation needed' : `${formatPaiseInr(row.feePaise)} (${row.feeSource})`}</td>
                <td>{formatPaiseInr(row.discountPaise)} / {formatPaiseInr(row.lateFeePaise)}</td>
                <td>{formatPaiseInr(row.allocatedPaise)}
                  {(row.allocations || []).map((a) => <div key={a.id} className="text-slate-500">{a.kind || 'payment'} {formatPaiseInr(a.amountPaise)}</div>)}
                </td>
                <td>{row.outstandingPaise === null ? 'Unknown' : formatPaiseInr(row.outstandingPaise)}{row.overAllocatedPaise > 0 && <div className="text-amber-700">over {formatPaiseInr(row.overAllocatedPaise)}</div>}</td>
                <td>{row.status}{row.flags.length > 0 && <div className="text-slate-500">{row.flags.join(', ')}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(dto?.reconciliation || ledger.reconciliation).length > 0 && (
        <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Reconciliation</strong>
          <ul className="mt-1 list-disc pl-4">{(dto?.reconciliation || ledger.reconciliation).map((i, idx) => <li key={idx}>{i.period ? `${i.period}: ` : ''}{i.detail}{i.amountPaise ? ` (${formatPaiseInr(i.amountPaise)})` : ''}</li>)}</ul>
        </div>
      )}
      {canCorrect && onCorrect && (
        <div className="space-y-2 rounded-md border border-slate-200 p-3">
          <h3 className="text-sm font-semibold">Correct fee</h3>
          <div className="flex flex-wrap gap-2 text-xs">
            <select aria-label="Correction scope" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="min-h-11 min-w-0 flex-1 rounded-md border px-2.5 py-2 sm:flex-none">
              <option value="month">One month</option><option value="special">Student special from month</option><option value="class">Class from month</option>
            </select>
            <PremiumDateInput aria-label="Month" mode="month" value={period} onChange={(e) => setPeriod(e.target.value)} required className="min-w-[10rem] flex-1 sm:flex-none" />
            {scope !== 'month' && <PremiumDateInput aria-label="Effective to month optional" mode="month" value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} className="min-w-[10rem] flex-1 sm:flex-none" />}
            <input aria-label="Revised monthly fee rupees" value={feeText} onChange={(e) => setFeeText(e.target.value)} placeholder="Revised fee ₹" inputMode="decimal" className="min-h-11 min-w-[9rem] flex-1 rounded-md border px-2.5 py-2 tabular-nums sm:flex-none" />
          </div>
          <p className="text-xs text-slate-600">Original fee: {selectedRow?.feePaise == null ? 'unknown' : formatPaiseInr(selectedRow.feePaise)} · Revised: {revisedPaise === null ? '—' : formatPaiseInr(revisedPaise)} · Updated due for {period ? friendlyMonthLabel(period) : 'month'}: {updatedDue === null ? '—' : formatPaiseInr(updatedDue)}</p>
          <input aria-label="Correction reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required, audited and other admins notified)" className="w-full rounded-md border px-2 py-1.5 text-xs" />
          {error && <p className="text-xs text-red-700">{error}</p>}
          <button type="button" disabled={busy} onClick={() => void submitCorrection()} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs text-white disabled:opacity-50">Apply correction</button>
        </div>
      )}
      {canCorrect && onApplyAdvance && (dto?.advance.sources || []).map((src) => (
        <div key={src.submissionId} className="space-y-2 rounded-md border border-slate-200 p-3 text-xs">
          <strong>Apply advance {formatPaiseInr(src.amountPaise)}</strong> from payment {src.submissionId}
          <AllocationEditor ledger={ledger} value={advanceAlloc} onChange={setAdvanceAlloc} />
          <button type="button" className="rounded-md bg-slate-900 px-3 py-1.5 text-white" onClick={() => {
            const allocs = allocationsFromEditor(advanceAlloc);
            if (!allocs || allocs.length === 0) { setError('Enter explicit month allocation amounts.'); return; }
            void onApplyAdvance(src.submissionId, allocs, reason.trim() || 'Admin applied unallocated advance to selected month(s)');
          }}>Apply advance to selected months</button>
        </div>
      ))}
      {canCorrect && onReverse && (dto?.submissions || []).filter((s) => ['verified','partially_refunded','partially_reversed'].includes(s.status)).map((sub) => (
        <div key={sub.id} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 p-3 text-xs">
          <span>Payment {sub.id} · {formatPaiseInr(sub.verifiedAmountPaise ?? sub.submittedAmountPaise)} · unallocated {formatPaiseInr(sub.unallocatedPaise || 0)}</span>
          <button type="button" className="rounded-md border px-2 py-1" onClick={() => {
            const allocs = (sub.requestedAllocations || []);
            const amount = allocs.reduce((a, b) => a + b.amountPaise, 0) + (sub.unallocatedPaise || 0);
            if (!reason.trim()) { setError('Enter a reason above before reversal/refund.'); return; }
            void onReverse(sub.id, 'reversal', amount, allocs, sub.unallocatedPaise || 0, reason.trim());
          }}>Reverse full payment</button>
          <button type="button" className="rounded-md border px-2 py-1" onClick={() => {
            const allocs = (sub.requestedAllocations || []);
            const amount = allocs.reduce((a, b) => a + b.amountPaise, 0) + (sub.unallocatedPaise || 0);
            if (!reason.trim()) { setError('Enter a reason above before reversal/refund.'); return; }
            void onReverse(sub.id, 'refund', amount, allocs, sub.unallocatedPaise || 0, reason.trim());
          }}>Refund full payment</button>
        </div>
      ))}
    </section>
  );
};

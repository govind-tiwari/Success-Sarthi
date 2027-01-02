'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, Package, Printer, Receipt, RotateCcw, Search, Trash2 } from 'lucide-react';
import { formatClassLabel, newRecordId } from '../../lib/erpHelpers';
import { auth } from '../../lib/firebase';
import type { FeeBill, InventoryItem, SchoolClass, StudentRecord } from '../../types/erp';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { AdminPageHeader } from '../ui/AdminPrimitives';
import {
  FeeManagementSubTabs,
  FeeSubTabBar,
  type FeeSubTabKey,
} from './FeeManagementSubTabs';
import { PremiumNumberInput } from '@/components/ui/FormControls';
import { AllocationEditor, allocationsFromEditor } from './FeeLedgerPanel';
import type { FeeLedgerDto } from '../../lib/fees/dto';

interface Props {
  schoolId: string;
  students: StudentRecord[];
  classes?: SchoolClass[];
  inventory: InventoryItem[];
  bills: FeeBill[];
  sectionsEnabled?: boolean;
  /** Website Builder toggle: when false, inventory items are not sellable here. */
  inventoryEnabled?: boolean;
  currentUserRole?: string;
  onCreateBill: (bill: FeeBill, stockChanges: { sku: string; qty: number }[]) => Promise<void>;
  onMarkBillPaid: (billId: string, billOverride?: FeeBill) => void;
  onReturnBill: (billId: string, reason: string) => void;
  onDeleteBill: (billId: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const BillingCounterModule: React.FC<Props> = ({
  schoolId,
  students,
  classes = [],
  inventory,
  bills,
  sectionsEnabled = true,
  inventoryEnabled = false,
  currentUserRole,
  onCreateBill,
  onMarkBillPaid,
  onReturnBill,
  onDeleteBill,
  onAddAudit,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<FeeSubTabKey>('counter');
  const [pendingVerificationsCount, setPendingVerificationsCount] = useState(0);
  const [lookup, setLookup] = useState(students[0]?.loginId || '');
  const lookupTouchedRef = useRef(false);
  const [includeTuition, setIncludeTuition] = useState(true);
  const [tuitionAmountText, setTuitionAmountText] = useState('');
  const [feeDto, setFeeDto] = useState<FeeLedgerDto | null>(null);
  const [counterAllocText, setCounterAllocText] = useState<Record<string,string>>({});
  const [selectedSkus, setSelectedSkus] = useState<string[]>([]);
  const [discount, setDiscount] = useState(0);
  const [lateFee, setLateFee] = useState(0);
  const [paymentMode, setPaymentMode] = useState<FeeBill['paymentMode']>('razorpay');
  const [billStatus, setBillStatus] = useState<'paid' | 'pending'>('paid');
  const [gatewayOrderId, setGatewayOrderId] = useState('');
  const [gatewayPaymentId, setGatewayPaymentId] = useState('');
  const [gatewaySignature, setGatewaySignature] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string; seq?: number } | null>(null);
  const [isIssuing, setIsIssuing] = useState(false);
  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null);
  const [activeReceiptFallback, setActiveReceiptFallback] = useState<FeeBill | null>(null);
  const activeReceipt =
    bills.find((b) => b.id === activeReceiptId) ??
    (activeReceiptFallback?.id === activeReceiptId ? activeReceiptFallback : null);
  const showReceipt = (bill: FeeBill) => {
    setActiveReceiptId(bill.id);
    setActiveReceiptFallback(bill);
  };
  const [returnBillId, setReturnBillId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | FeeBill['status']>('all');

  const matchedStudent = useMemo(() => {
    const q = lookup.trim().toUpperCase();
    if (!q) return null;
    return (
      students.find(
        (s) =>
          s.loginId.toUpperCase() === q ||
          s.cardCode.toUpperCase() === q ||
          s.name.toUpperCase().includes(q)
      ) ?? null
    );
  }, [lookup, students]);

  const noLookupMatch = lookup.trim().length > 0 && !matchedStudent;
  useEffect(() => {
    if (!matchedStudent) { setFeeDto(null); return; }
    let cancelled = false;
    void (async () => {
      try {
        const token = await auth.currentUser?.getIdToken?.().catch(() => undefined);
        const res = await fetch(`/api/fees/admin/students/${encodeURIComponent(matchedStudent.id)}?schoolId=${encodeURIComponent(schoolId)}`, {
          credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setFeeDto(data.feeDto || null);
      } catch { if (!cancelled) setFeeDto(null); }
    })();
    return () => { cancelled = true; };
  }, [matchedStudent?.id, schoolId]);

  // Sellable only when the PUBLISHED builder config enables inventory
  // (the inventoryEnabled prop comes from published settings; a draft
  // toggle alone never makes items sellable), with stock and SKU present.
  const sellableItems = !inventoryEnabled
    ? []
    : inventory.filter(
        (i) =>
          (i.kind === 'book_set' || i.kind === 'book' || i.kind === 'stationery' || i.kind === 'uniform') &&
          i.stock > 0 &&
          i.sku.trim() !== '' &&
          i.price >= 0
      );

  // Zero feeDue never silently charges a hardcoded amount. Suggest the
  // class monthly fee in an editable field; staff confirm the exact amount.
  const suggestedTuition = useMemo(() => {
    if (!matchedStudent || matchedStudent.feeDue > 0) return 0;
    const cls =
      classes.find(
        (c) =>
          c.name.toLowerCase() === matchedStudent.className.toLowerCase() &&
          (c.section || '').toLowerCase() === (matchedStudent.section || '').toLowerCase()
      ) || classes.find((c) => c.name.toLowerCase() === matchedStudent.className.toLowerCase());
    return cls?.monthlyFee && cls.monthlyFee > 0 ? cls.monthlyFee : 0;
  }, [matchedStudent, classes]);

  // Apply the suggested tuition once per matched student. Depending on
  // suggestedTuition alone overwrote a manually edited amount whenever a
  // snapshot changed the class fee / feeDue for the same student.
  const tuitionSuggestionStudentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!matchedStudent) return;
    if (tuitionSuggestionStudentRef.current === matchedStudent.id) return;
    if (suggestedTuition > 0) {
      tuitionSuggestionStudentRef.current = matchedStudent.id;
      setTuitionAmountText(String(suggestedTuition));
    } else if (matchedStudent.feeDue > 0) {
      tuitionSuggestionStudentRef.current = matchedStudent.id;
      setTuitionAmountText('');
    }
  }, [matchedStudent, suggestedTuition]);

  // Lookup default chosen before hydration must not stick at ''.
  useEffect(() => {
    if (!lookupTouchedRef.current && !lookup && students.length > 0) {
      setLookup(students[0].loginId);
    }
  }, [students, lookup]);

  // Once the receipt bill is in the authoritative list, drop the local
  // fallback so a later delete/status change is reflected immediately.
  useEffect(() => {
    if (activeReceiptId && activeReceiptFallback && bills.some((b) => b.id === activeReceiptId)) {
      setActiveReceiptFallback(null);
    }
  }, [bills, activeReceiptId, activeReceiptFallback]);

  // Prune selections/confirms for records a snapshot removed or sold out.
  useEffect(() => {
    if (inventoryEnabled && inventory.length > 0 && selectedSkus.length > 0) {
      const sellable = new Set(sellableItems.map((i) => i.sku));
      if (selectedSkus.some((sku) => !sellable.has(sku))) {
        setSelectedSkus((prev) => prev.filter((sku) => sellable.has(sku)));
      }
    }
    if (returnBillId && !bills.some((b) => b.id === returnBillId)) {
      setReturnBillId(null);
      setReturnReason('');
    }
    if (confirmDeleteId && !bills.some((b) => b.id === confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
    // sellableItems is derived from inventory/inventoryEnabled each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, inventoryEnabled, selectedSkus, bills, returnBillId, confirmDeleteId]);

  const counterAllocations = allocationsFromEditor(counterAllocText) || [];
  const tuitionPrice = counterAllocations.reduce((sum, a) => sum + a.amountPaise, 0) / 100;

  const cartItems = useMemo(() => {
    const lines: { label: string; qty: number; price: number; sku?: string }[] = [];
    if (includeTuition && matchedStudent && tuitionPrice > 0) {
      lines.push({
        label: `Tuition ${counterAllocations.map((a) => a.period).join(', ')} (${formatClassLabel(matchedStudent.className, matchedStudent.section, sectionsEnabled)})`,
        qty: 1,
        price: tuitionPrice,
      });
    }
    selectedSkus.forEach((sku) => {
      const inv = sellableItems.find((i) => i.sku === sku);
      if (inv) lines.push({ label: inv.title, qty: 1, price: inv.price, sku: inv.sku });
    });
    return lines;
  }, [includeTuition, matchedStudent, selectedSkus, sellableItems, sectionsEnabled, tuitionPrice]);

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.qty, 0);
  const total = Math.max(0, subtotal - Number(discount || 0) + Number(lateFee || 0));

  const filteredBills = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return bills.filter((b) => {
      const matchStatus = ledgerFilter === 'all' || b.status === ledgerFilter;
      const matchQ =
        !q ||
        b.billNumber.toLowerCase().includes(q) ||
        b.studentName.toLowerCase().includes(q) ||
        b.className.toLowerCase().includes(q);
      return matchStatus && matchQ;
    });
  }, [bills, ledgerSearch, ledgerFilter]);

  const toggleSku = (sku: string) => {
    setSelectedSkus((prev) => (prev.includes(sku) ? prev.filter((s) => s !== sku) : [...prev, sku]));
  };

  const handleIssueBill = async () => {
    if (!matchedStudent || cartItems.length === 0 || isIssuing) return;
    if (includeTuition && tuitionPrice <= 0) {
      setFeedback({
        tone: 'err',
        text: 'No fee due is recorded for this student. Enter and confirm the exact tuition amount before billing.',
      });
      return;
    }
    if (includeTuition && counterAllocations.length === 0) {
      setFeedback({ tone: 'err', text: 'Enter explicit amount for each tuition month; lump feeDue cannot be billed.' });
      return;
    }
    setIsIssuing(true);
    setFeedback(null);
    try {
      let counterReceipt = '';
      if (includeTuition && billStatus === 'paid') {
        const token = await auth.currentUser?.getIdToken?.().catch(() => undefined);
        const res = await fetch('/api/fees/admin/counter', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ schoolId, studentId: matchedStudent.id, amountPaise: Math.round(tuitionPrice * 100),
            allocations: counterAllocations, paymentMode: paymentMode === 'razorpay' || paymentMode === 'cashfree' ? 'online' : paymentMode,
            idempotencyKey: `counter-${matchedStudent.id}-${Date.now()}` }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Counter tuition payment failed; bill not issued.');
        counterReceipt = data.receiptNumber || '';
        setFeeDto(data.feeDto || feeDto);
      } else if (includeTuition && billStatus !== 'paid') {
        throw new Error('Tuition allocation is recorded only when payment is received (paid). Remove tuition or mark paid.');
      }
      const billNumber = `SS-2026-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const orderId = gatewayOrderId.trim();
      const paymentId = gatewayPaymentId.trim();
      const signature = gatewaySignature.trim();
      const hasAnyGatewayField = Boolean(orderId || paymentId || signature);
      const wantsGatewayVerify =
        billStatus === 'paid' && (paymentMode === 'razorpay' || paymentMode === 'cashfree') && hasAnyGatewayField;

      if (wantsGatewayVerify && (!orderId || !paymentId || !signature)) {
        setFeedback((prev) => ({
          tone: 'err',
          text: 'To cryptographically verify an online payment, enter Order ID, Payment ID, and Signature together (or leave all three blank to record as a manual counter reference).',
          seq: (prev?.seq ?? 0) + 1,
        }));
        return;
      }
      if (wantsGatewayVerify && paymentMode !== 'razorpay') {
        // The server verifier only implements Razorpay HMAC today. Do not
        // pretend a Cashfree signature was verified; manual reference only.
        setFeedback((prev) => ({
          tone: 'err',
          text: 'Cashfree signature verification is not configured on the server. Leave the three verification fields blank to record a manual counter reference, or use Razorpay verification.',
          seq: (prev?.seq ?? 0) + 1,
        }));
        return;
      }

      const gatewayEventId = wantsGatewayVerify
        ? paymentId
        : billStatus === 'paid' && (paymentMode === 'razorpay' || paymentMode === 'cashfree')
          ? `manual_ref_${paymentMode}_${billNumber}`
          : undefined;

      const bill: FeeBill = {
        id: newRecordId('bil'),
        schoolId,
        billNumber,
        studentId: matchedStudent.id,
        studentName: matchedStudent.name,
        className: formatClassLabel(matchedStudent.className, matchedStudent.section, sectionsEnabled),
        items: cartItems,
        subtotal,
        discount: Number(discount || 0),
        lateFee: Number(lateFee || 0),
        total,
        paymentMode,
        // Gateway-verified bills start pending: the verifier looks the bill
        // up server-side and marks it paid only after the HMAC check passes.
        status: wantsGatewayVerify ? 'pending' : billStatus,
        gatewayEventId,
        dateKey: new Date().toISOString().slice(0, 10),
        createdAt: new Date().toISOString().slice(0, 10),
      };

      await onCreateBill(
        bill,
        inventoryEnabled ? selectedSkus.map((sku) => ({ sku, qty: 1 })) : []
      );

      let finalBill = bill;
      if (wantsGatewayVerify) {
        const token = await auth.currentUser?.getIdToken?.().catch(() => undefined);
        if (!token) {
          setFeedback((prev) => ({
            tone: 'err',
            text: `Bill ${billNumber} saved as PENDING, but payment was not verified: staff sign-in token unavailable. Sign in again, then verify or mark paid manually.`,
            seq: (prev?.seq ?? 0) + 1,
          }));
          showReceipt(bill);
          return;
        }
        const res = await fetch('/api/payments/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            gateway: paymentMode,
            eventId: paymentId,
            orderId,
            paymentId,
            signature,
            billNumber,
            amount: total,
            schoolId,
          }),
        });
        const verify = (await res.json().catch(() => null)) as { verified?: boolean; error?: string } | null;
        if (!res.ok || !verify?.verified) {
          setFeedback((prev) => ({
            tone: 'err',
            text: `Bill ${billNumber} saved as PENDING. Payment verification failed: ${verify?.error || `HTTP ${res.status}`}. The bill was not marked paid.`,
            seq: (prev?.seq ?? 0) + 1,
          }));
          showReceipt(bill);
          return;
        }
        finalBill = { ...bill, status: 'paid' };
        // Server already marked the stored bill paid; this settles feeDue
        // locally/server-side exactly like a manual mark-paid.
        onMarkBillPaid(bill.id, bill);
      }

      onAddAudit('ISSUE_BILL', 'bill', billNumber, `Issued ${finalBill.status} bill ₹${total} via ${paymentMode.toUpperCase()}`);
      showReceipt(finalBill);
      setSelectedSkus([]);
      setDiscount(0);
      setLateFee(0);
      setGatewayOrderId('');
      setGatewayPaymentId('');
      setGatewaySignature('');
      const refNote =
        gatewayEventId && gatewayEventId.startsWith('manual_ref_')
          ? ' (recorded as manual payment reference — unverified online)'
          : wantsGatewayVerify
            ? ' (gateway signature verified)'
            : '';
      setFeedback((prev) => ({
        tone: 'ok',
        text: `Bill ${billNumber} issued (${finalBill.status.toUpperCase()} · ${paymentMode.toUpperCase()})${counterReceipt ? ` · Tuition receipt ${counterReceipt}` : ''}${refNote}.`,
        seq: (prev?.seq ?? 0) + 1,
      }));
    } catch (err) {
      setFeedback((prev) => ({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to issue receipt.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } finally {
      setIsIssuing(false);
    }
  };

  const handleExportCsv = () => {
    const csvSafe = (val: unknown) => {
      let s = String(val ?? '');
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };
    const headers = ['Bill Number', 'Date', 'Student', 'Class', 'Subtotal', 'Discount', 'Late Fee', 'Total', 'Mode', 'Status', 'Reason'];
    const rows = bills.map((b) =>
      [b.billNumber, b.dateKey, b.studentName, b.className, b.subtotal, b.discount, b.lateFee, b.total, b.paymentMode, b.status, b.reason || '']
        .map(csvSafe)
        .join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schoolId}-billing-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const paidTotal = bills.filter((b) => b.status === 'paid').reduce((s, b) => s + b.total, 0);
  const pendingTotal = bills.filter((b) => b.status === 'pending').reduce((s, b) => s + b.total, 0);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Receipt}
        title="Unified Billing Counter"
        subtitle="Fees, book sets, stationery & uniforms · Mark paid, return with stock restore, delete cancelled/returned bills"
        className="no-print"
        actions={
          activeSubTab === 'counter' ? (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#0F2942] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          ) : undefined
        }
      />

      <FeeSubTabBar
        activeTab={activeSubTab}
        onTabChange={setActiveSubTab}
        pendingCount={pendingVerificationsCount}
      />

      {activeSubTab !== 'counter' ? (
        <FeeManagementSubTabs
          schoolId={schoolId}
          students={students}
          classes={classes}
          sectionsEnabled={sectionsEnabled}
          currentUserRole={currentUserRole}
          activeTab={activeSubTab}
          onPendingCountChange={setPendingVerificationsCount}
          onAddAudit={onAddAudit}
        />
      ) : (
        <>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 no-print">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Collected Total</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700">₹{paidTotal.toLocaleString('en-IN')}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Pending Dues</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-700">₹{pendingTotal.toLocaleString('en-IN')}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Issued Receipts</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0F2942]">{bills.length}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Books &amp; Uniforms</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0F2942]">{sellableItems.length}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 no-print">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="billing-student-lookup" className="block text-xs font-medium text-slate-700">
                Search Student by ID, Card Code or Name
              </label>
              <input
                id="billing-student-lookup"
                type="text"
                value={lookup}
                onChange={(e) => { lookupTouchedRef.current = true; setLookup(e.target.value); }}
                placeholder="SS-2026-101 or NTAG-..."
                aria-invalid={noLookupMatch ? 'true' : undefined}
                className={`mt-1 w-full rounded-md border px-3 py-2 text-xs font-mono ${
                  noLookupMatch ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                }`}
              />
            </div>
            <div>
              <p className="block text-xs font-medium text-slate-700">Matched Student</p>
              {matchedStudent ? (
                <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-900">{matchedStudent.name}</span> ·{' '}
                  {formatClassLabel(matchedStudent.className, matchedStudent.section, sectionsEnabled)}
                </div>
              ) : noLookupMatch ? (
                <div
                  key="no-lookup-match"
                  role="alert"
                  className="anim-shake-error mt-1 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  No student matches &ldquo;{lookup.trim()}&rdquo;
                </div>
              ) : (
                <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  Enter a Student ID, card code, or name
                </div>
              )}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
            <input type="checkbox" checked={includeTuition} onChange={(e) => setIncludeTuition(e.target.checked)} />
            {matchedStudent && matchedStudent.feeDue > 0
              ? `Include tuition (ledger outstanding ₹${((feeDto?.summary.outstandingPaise || 0) / 100).toLocaleString('en-IN')})`
              : 'Include tuition fee (select months below)'}
          </label>
          {includeTuition && matchedStudent && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-700">Tuition amount for each month (₹) *</p>
              <AllocationEditor ledger={feeDto?.monthlyLedger || null} value={counterAllocText} onChange={setCounterAllocText} />
              <p className="text-[11px] text-slate-500">Month dues come from the authoritative ledger, not lump balance. Excess is not auto-applied.</p>
            </div>
          )}

          {inventoryEnabled && (
          <div>
            <p className="text-xs font-medium text-slate-700">Add Books, Stationery & Uniforms</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {sellableItems.length === 0 ? (
                <div className="sm:col-span-2">
                  <EmptyStateCard
                    compact
                    icon={Package}
                    title="No store items available"
                    subtitle="Add book sets, stationery, or uniforms in Inventory to include them on receipts."
                  />
                </div>
              ) : (
                sellableItems.map((item) => {
                  const checked = selectedSkus.includes(item.sku);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleSku(item.sku)}
                      disabled={item.stock <= 0}
                      className={`flex items-center justify-between rounded-md border px-3 py-2.5 text-left text-xs transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                        checked ? 'border-[#0F2942] bg-[#0F2942]/5 text-[#0F2942] shadow-xs' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <div>
                        <p className="font-medium">{item.title}</p>
                        <p className="text-[11px] text-slate-500">Stock: {item.stock} · {item.sku}</p>
                      </div>
                      <span className="font-mono font-semibold tabular-nums">₹{item.price}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
          )}

          <div className="grid grid-cols-1 gap-3 pt-2 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0">
              <label htmlFor="billing-discount" className="block text-xs font-medium text-slate-700">Discount (₹)</label>
              <PremiumNumberInput
                id="billing-discount"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="billing-late-fee" className="block text-xs font-medium text-slate-700">Late Fee (₹)</label>
              <PremiumNumberInput
                id="billing-late-fee"
                min={0}
                value={lateFee}
                onChange={(e) => setLateFee(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
              />
            </div>
            <div className="min-w-0 min-[420px]:col-span-2 xl:col-span-1">
              <label htmlFor="billing-payment-mode" className="block text-xs font-medium text-slate-700">Payment Mode</label>
              <select
                id="billing-payment-mode"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as FeeBill['paymentMode'])}
                className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="razorpay">Razorpay</option>
                <option value="cashfree">Cashfree</option>
                <option value="upi">Counter UPI</option>
                <option value="cash">Cash</option>
                <option value="cheque">Cheque</option>
              </select>
              {(paymentMode === 'razorpay' || paymentMode === 'cashfree') && (
                <p className="mt-1 text-[11px] leading-4 text-slate-500">Manual reference or signature verification below.</p>
              )}
            </div>
            <div className="min-w-0">
              <label htmlFor="billing-status" className="block text-xs font-medium text-slate-700">Status</label>
              <select
                id="billing-status"
                value={billStatus}
                onChange={(e) => setBillStatus(e.target.value as 'paid' | 'pending')}
                className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="paid">Mark Paid</option>
                <option value="pending">Pending Due</option>
              </select>
            </div>
          </div>

          {billStatus === 'paid' && (paymentMode === 'razorpay' || paymentMode === 'cashfree') && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
              <p className="font-medium text-slate-700">
                Optional {paymentMode === 'razorpay' ? 'Razorpay' : 'Cashfree'} Verification Fields
              </p>
              <p className="text-[11px] text-slate-500">
                Leave blank to record this receipt as a manual counter payment reference. Fill all three to verify the cryptographic signature via <span className="font-mono">/api/payments/verify</span>.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  aria-label="Gateway Order ID"
                  value={gatewayOrderId}
                  onChange={(e) => setGatewayOrderId(e.target.value)}
                  placeholder="order_..."
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <input
                  type="text"
                  aria-label="Gateway Payment ID"
                  value={gatewayPaymentId}
                  onChange={(e) => setGatewayPaymentId(e.target.value)}
                  placeholder="pay_..."
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <input
                  type="text"
                  aria-label="Gateway Signature"
                  value={gatewaySignature}
                  onChange={(e) => setGatewaySignature(e.target.value)}
                  placeholder="Signature hash"
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <div>
              <p className="text-xs text-slate-500">Payable Total</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">₹{total.toLocaleString('en-IN')}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleIssueBill()}
              disabled={!matchedStudent || cartItems.length === 0 || isIssuing}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0F2942] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-[color,background-color,border-color,transform] duration-150 ease-out hover:bg-[#1A3D5C] hover:shadow-md active:scale-[0.97] disabled:opacity-50 disabled:shadow-none cursor-pointer"
            >
              {isIssuing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Receipt className="h-4 w-4" aria-hidden="true" />}
              {isIssuing ? 'Issuing Receipt...' : 'Issue Receipt'}
            </button>
          </div>

          {feedback && (
            <p
              key={`${feedback.tone}-${feedback.seq ?? feedback.text}`}
              role={feedback.tone === 'err' ? 'alert' : 'status'}
              aria-live="polite"
              className={`rounded-md border px-3.5 py-2.5 text-xs font-medium transition-colors ${
                feedback.tone === 'err'
                  ? 'anim-shake-error border-rose-200 bg-rose-50 text-rose-900'
                  : 'anim-pulse-confirm border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0F2942]">Printable Bill Preview</h3>
            {activeReceipt && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print PDF
              </button>
            )}
          </div>
          {activeReceipt ? (
            <div key={activeReceipt.id} className="print-only-area mt-4 space-y-3 rounded-lg border-t border-slate-200 pt-4 text-xs">
              <div className="flex justify-between">
                <div>
                  <p className="font-display text-lg font-semibold text-[#0F2942]">Success Sarthi</p>
                  <p className="text-slate-500">Official Fee & Store Receipt</p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-semibold text-slate-900">{activeReceipt.billNumber}</p>
                  <p className="text-slate-500">{activeReceipt.dateKey}</p>
                </div>
              </div>
              <p className="text-slate-700">
                <strong>Student:</strong> {activeReceipt.studentName} ({activeReceipt.className})
              </p>
              <div className="divide-y divide-slate-100 border-y border-slate-200">
                {activeReceipt.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between py-2">
                    <span>{it.label} × {it.qty}</span>
                    <span className="font-mono tabular-nums">₹{it.price * it.qty}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 text-right font-mono tabular-nums">
                <p>Subtotal: ₹{activeReceipt.subtotal}</p>
                {activeReceipt.discount > 0 && <p>Discount: −₹{activeReceipt.discount}</p>}
                {activeReceipt.lateFee > 0 && <p>Late Fee: +₹{activeReceipt.lateFee}</p>}
                <p className="text-sm font-semibold text-[#0F2942]">Total: ₹{activeReceipt.total}</p>
                <p className="text-[11px] text-slate-500">Mode: {activeReceipt.paymentMode.toUpperCase()} · Status: {activeReceipt.status.toUpperCase()}</p>
              </div>
            </div>
          ) : (
            <EmptyStateCard
              compact
              icon={Receipt}
              title="Ready to preview a receipt"
              subtitle="Select items and click Issue Receipt, or choose any row below to preview and print a numbered PDF bill."
              className="mt-4"
            />
          )}
        </div>
      </div>

      {/* Bills Ledger with search/filter & CRUD */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white no-print">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-[#0F2942]">Billing Ledger ({filteredBills.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                aria-label="Search bills by number or student"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search bill # or student..."
                className="rounded-md border border-slate-300 pl-8 pr-3 py-1 text-xs"
              />
            </div>
            <select
              aria-label="Filter bills by status"
              value={ledgerFilter}
              onChange={(e) => setLedgerFilter(e.target.value as 'all' | FeeBill['status'])}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="all">All Status</option>
              <option value="paid">Paid</option>
              <option value="pending">Pending</option>
              <option value="returned">Returned</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
        <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Bill #</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Student</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Mode</th>
                <th scope="col" className="px-4 py-2.5 font-medium text-right">Amount</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBills.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-medium text-[#0F2942]">{b.billNumber}</td>
                  <td className="px-4 py-2.5">{b.studentName} <span className="text-slate-400">· {b.className}</span></td>
                  <td className="px-4 py-2.5 font-mono uppercase text-[11px]">{b.paymentMode}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">₹{b.total.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-2.5">
                    {b.status === 'paid' && <span className="text-emerald-700 font-medium">Paid</span>}
                    {b.status === 'pending' && <span className="text-amber-700 font-medium">Pending</span>}
                    {(b.status === 'returned' || b.status === 'cancelled') && (
                      <span className="text-rose-700 font-medium">Returned ({b.reason})</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => showReceipt(b)}
                        className="text-[#0F2942] hover:underline cursor-pointer"
                      >
                        PDF
                      </button>
                      {b.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => {
                            onMarkBillPaid(b.id);
                            onAddAudit('MARK_BILL_PAID', 'bill', b.billNumber, `Marked pending bill ₹${b.total} as paid`);
                          }}
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Paid
                        </button>
                      )}
                      {b.status === 'paid' && (
                        <button
                          type="button"
                          onClick={() => setReturnBillId(b.id)}
                          className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" /> Return
                        </button>
                      )}
                      {(b.status === 'returned' || b.status === 'cancelled' || b.status === 'pending') && (
                        confirmDeleteId === b.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteBill(b.id);
                                onAddAudit('DELETE_BILL', 'bill', b.billNumber, `Deleted ${b.status} bill`);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                            >
                              Del
                            </button>
                            <button type="button" onClick={() => setConfirmDeleteId(null)} className="text-[10px] text-slate-500 cursor-pointer">
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(b.id)}
                            aria-label={`Delete bill ${b.billNumber}`}
                            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete bill"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredBills.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-4">
                    {ledgerSearch.trim() || ledgerFilter !== 'all' ? (
                      <EmptyStateCard
                        compact
                        icon={Receipt}
                        title="No matching bills"
                        subtitle="We couldn't find any billing receipts matching your current search or status filter."
                        actionLabel="Clear filters"
                        onAction={() => {
                          setLedgerSearch('');
                          setLedgerFilter('all');
                        }}
                      />
                    ) : (
                      <EmptyStateCard
                        compact
                        icon={Receipt}
                        title="No bills issued yet"
                        subtitle="You're all set. Issue your first fee or store receipt above to start tracking collections."
                      />
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {returnBillId && (
          <div className="border-t border-slate-200 bg-rose-50/60 p-4 flex flex-wrap items-center gap-3">
            <input
              type="text"
              aria-label="Reason for return or cancellation"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Mandatory reason for return / cancellation..."
              className="flex-1 min-w-[240px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (returnReason.trim().length < 4) return;
                onReturnBill(returnBillId, returnReason.trim());
                setReturnBillId(null);
                setReturnReason('');
              }}
              className="inline-flex min-h-[38px] items-center rounded-md bg-rose-700 px-4 py-2 text-xs font-semibold text-white transition-[color,background-color,border-color,transform] duration-150 hover:bg-rose-800 active:scale-[0.97] cursor-pointer"
            >
              Confirm Return
            </button>
            <button
              type="button"
              onClick={() => setReturnBillId(null)}
              className="text-xs text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      <details className="rounded-lg border border-slate-200 bg-white px-5 py-3 text-xs no-print">
        <summary className="cursor-pointer font-semibold text-slate-700 select-none">
          System Diagnostics (Payment Gateway Verification)
        </summary>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <p className="text-slate-600">
            Cryptographic payment verification on <span className="font-mono">/api/payments/verify</span> requires a valid{' '}
            <span className="font-mono">orderId</span>, <span className="font-mono">paymentId</span>, and{' '}
            <span className="font-mono">signature</span> from Razorpay Checkout plus the server{' '}
            <span className="font-mono">RAZORPAY_KEY_SECRET</span>. The bill is saved pending first and marked paid
            only after verification passes. Cashfree verification is not configured; Cashfree entries are manual
            counter references only.
          </p>
        </div>
      </details>
        </>
      )}
    </div>
  );
};

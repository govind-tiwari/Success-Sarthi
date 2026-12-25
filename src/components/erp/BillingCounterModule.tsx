import React, { useMemo, useState } from 'react';
import { Download, Printer, Receipt, RotateCcw } from 'lucide-react';
import type { FeeBill, InventoryItem, StudentRecord } from '../../types/erp';

interface Props {
  students: StudentRecord[];
  inventory: InventoryItem[];
  bills: FeeBill[];
  onCreateBill: (bill: FeeBill, stockChanges: { sku: string; qty: number }[]) => void;
  onReturnBill: (billId: string, reason: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const BillingCounterModule: React.FC<Props> = ({
  students,
  inventory,
  bills,
  onCreateBill,
  onReturnBill,
  onAddAudit,
}) => {
  const [lookup, setLookup] = useState(students[0]?.loginId || '');
  const [includeTuition, setIncludeTuition] = useState(true);
  const [selectedSkus, setSelectedSkus] = useState<string[]>([]);
  const [discount, setDiscount] = useState(0);
  const [lateFee, setLateFee] = useState(0);
  const [paymentMode, setPaymentMode] = useState<FeeBill['paymentMode']>('razorpay');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<FeeBill | null>(null);
  const [returnBillId, setReturnBillId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');

  const matchedStudent = useMemo(() => {
    const q = lookup.trim().toUpperCase();
    return (
      students.find((s) => s.loginId.toUpperCase() === q || s.cardCode.toUpperCase() === q || s.name.toUpperCase().includes(q)) ||
      students[0]
    );
  }, [lookup, students]);

  const sellableItems = inventory.filter((i) => i.kind === 'book_set' || i.kind === 'book' || i.kind === 'stationery' || i.kind === 'uniform');

  const cartItems = useMemo(() => {
    const lines: { label: string; qty: number; price: number; sku?: string }[] = [];
    if (includeTuition && matchedStudent) {
      lines.push({
        label: `School Fee Due (${matchedStudent.className}-${matchedStudent.section})`,
        qty: 1,
        price: matchedStudent.feeDue > 0 ? matchedStudent.feeDue : 3200,
      });
    }
    selectedSkus.forEach((sku) => {
      const inv = sellableItems.find((i) => i.sku === sku);
      if (inv) lines.push({ label: inv.title, qty: 1, price: inv.price, sku: inv.sku });
    });
    return lines;
  }, [includeTuition, matchedStudent, selectedSkus, sellableItems]);

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.qty, 0);
  const total = Math.max(0, subtotal - Number(discount || 0) + Number(lateFee || 0));

  const toggleSku = (sku: string) => {
    setSelectedSkus((prev) => (prev.includes(sku) ? prev.filter((s) => s !== sku) : [...prev, sku]));
  };

  const handleIssueBill = async () => {
    if (!matchedStudent || cartItems.length === 0) return;
    const billNumber = `SS-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    let gatewayEventId: string | undefined;

    if (paymentMode === 'razorpay' || paymentMode === 'cashfree') {
      const eventId = `evt_${paymentMode}_${billNumber}`;
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gateway: paymentMode,
          eventId,
          billNumber,
          amount: total,
        }),
      });
      const verify = await res.json();
      if (!res.ok || !verify.verified) {
        setFeedback(`Payment verification failed: ${verify.error || 'Unknown error'}`);
        return;
      }
      gatewayEventId = eventId;
    }

    const bill: FeeBill = {
      id: `bil-${Date.now()}`,
      schoolId: 'success-sarthi',
      billNumber,
      studentId: matchedStudent.id,
      studentName: matchedStudent.name,
      className: `${matchedStudent.className}-${matchedStudent.section}`,
      items: cartItems,
      subtotal,
      discount: Number(discount || 0),
      lateFee: Number(lateFee || 0),
      total,
      paymentMode,
      status: 'paid',
      gatewayEventId,
      dateKey: new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString().slice(0, 10),
    };

    onCreateBill(
      bill,
      selectedSkus.map((sku) => ({ sku, qty: 1 }))
    );
    onAddAudit('ISSUE_BILL', 'bill', billNumber, `Collected ₹${total} via ${paymentMode.toUpperCase()}`);
    setActiveReceipt(bill);
    setSelectedSkus([]);
    setDiscount(0);
    setLateFee(0);
    setFeedback(`Bill ${billNumber} issued and marked paid (${paymentMode.toUpperCase()}). Stock updated.`);
  };

  const handleTestDuplicateWebhook = async () => {
    const sampleBill = bills.find((b) => b.gatewayEventId);
    if (!sampleBill?.gatewayEventId) {
      setFeedback('Issue a Razorpay/Cashfree bill first to test duplicate webhook protection.');
      return;
    }
    const res = await fetch('/api/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'razorpay',
        eventId: sampleBill.gatewayEventId,
        billNumber: sampleBill.billNumber,
        amount: sampleBill.total,
      }),
    });
    const data = await res.json();
    setFeedback(
      data.duplicate
        ? `Idempotency verified: ${data.message}`
        : 'Recorded initial webhook event. Click again to verify duplicate rejection.'
    );
  };

  const handleExportCsv = () => {
    const headers = ['Bill Number', 'Date', 'Student', 'Class', 'Subtotal', 'Discount', 'Late Fee', 'Total', 'Mode', 'Status', 'Reason'];
    const rows = bills.map((b) =>
      [b.billNumber, b.dateKey, b.studentName, b.className, b.subtotal, b.discount, b.lateFee, b.total, b.paymentMode, b.status, b.reason || '']
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `success-sarthi-billing-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const paidTotal = bills.filter((b) => b.status === 'paid').reduce((s, b) => s + b.total, 0);
  const pendingTotal = bills.filter((b) => b.status === 'pending').reduce((s, b) => s + b.total, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 no-print">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Unified Billing Counter</h2>
          <p className="mt-1 text-sm text-slate-600">
            Fees, book sets, stationery & uniforms in one numbered receipt · Stock auto-deducts · Webhook idempotency enabled
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTestDuplicateWebhook}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Test Duplicate Webhook
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Summary Row */}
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
          <p className="text-xs text-slate-500">Sellable SKUs</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0F2942]">{sellableItems.length}</p>
        </div>
      </div>

      {/* Billing Form + Live Receipt */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 no-print">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Search Student by ID, Card Code or Name</label>
              <input
                type="text"
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
                placeholder="SS-2026-101 or NTAG-..."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Matched Student</label>
              <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-semibold text-slate-900">{matchedStudent?.name}</span> · {matchedStudent?.className}-{matchedStudent?.section}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
            <input type="checkbox" checked={includeTuition} onChange={(e) => setIncludeTuition(e.target.checked)} />
            Include pending tuition fee ({matchedStudent?.feeDue ? `₹${matchedStudent.feeDue}` : '₹3,200 standard monthly'})
          </label>

          <div>
            <p className="text-xs font-medium text-slate-700">Add Books, Stationery & Uniforms</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {sellableItems.map((item) => {
                const checked = selectedSkus.includes(item.sku);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleSku(item.sku)}
                    disabled={item.stock <= 0}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      checked ? 'border-[#0F2942] bg-[#0F2942]/5 text-[#0F2942]' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <div>
                      <p className="font-medium">{item.title}</p>
                      <p className="text-[11px] text-slate-500">Stock: {item.stock} · {item.sku}</p>
                    </div>
                    <span className="font-mono font-semibold tabular-nums">₹{item.price}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Discount (₹)</label>
              <input
                type="number"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Late Fee (₹)</label>
              <input
                type="number"
                min={0}
                value={lateFee}
                onChange={(e) => setLateFee(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Mode</label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as FeeBill['paymentMode'])}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="razorpay">Razorpay Online</option>
                <option value="cashfree">Cashfree Online</option>
                <option value="upi">Counter UPI</option>
                <option value="cash">Cash</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <div>
              <p className="text-xs text-slate-500">Payable Total</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">₹{total.toLocaleString('en-IN')}</p>
            </div>
            <button
              type="button"
              onClick={handleIssueBill}
              disabled={cartItems.length === 0}
              className="inline-flex items-center gap-2 rounded-md bg-[#0F2942] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
            >
              <Receipt className="h-4 w-4" />
              Issue Receipt
            </button>
          </div>

          {feedback && (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
              {feedback}
            </p>
          )}
        </div>

        {/* Printable Receipt Preview */}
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
            <div className="print-only-area mt-4 space-y-3 border-t border-slate-200 pt-4 text-xs">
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
                <p className="text-sm font-semibold text-[#0F2942]">Total Paid: ₹{activeReceipt.total}</p>
                <p className="text-[11px] text-slate-500">Mode: {activeReceipt.paymentMode.toUpperCase()} · Status: {activeReceipt.status.toUpperCase()}</p>
              </div>
            </div>
          ) : (
            <p className="mt-6 text-xs text-slate-500">Select items and click Issue Receipt (or click any row below) to preview and print a numbered PDF bill.</p>
          )}
        </div>
      </div>

      {/* Bills History */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white no-print">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-[#0F2942]">Billing Ledger</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Bill #</th>
                <th className="px-4 py-2.5 font-medium">Student</th>
                <th className="px-4 py-2.5 font-medium">Mode</th>
                <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bills.map((b) => (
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
                  <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setActiveReceipt(b)}
                      className="text-[#0F2942] hover:underline cursor-pointer"
                    >
                      View PDF
                    </button>
                    {b.status === 'paid' && (
                      <button
                        type="button"
                        onClick={() => setReturnBillId(b.id)}
                        className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Return
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {returnBillId && (
          <div className="border-t border-slate-200 bg-rose-50/60 p-4 flex flex-wrap items-center gap-3">
            <input
              type="text"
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
              className="rounded-md bg-rose-700 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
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
    </div>
  );
};

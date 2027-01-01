'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Loader2,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Tag,
  Upload,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { formatPaiseInr, nextPeriod, periodFromDate, rupeesToPaise } from '@/lib/fees/engine';
import { getPresignedDownloadUrl } from '@/lib/storage/r2';
import { toIstDateKey } from '@/lib/erpHelpers';
import { SafeImage } from '../SafeImage';
import type {
  BillingSettings,
  FeeBill,
  FeeInvoice,
  FeeLedgerEntry,
  FeeOffer,
  FeePaymentSubmission,
  FeeQuote,
  FeeReceipt,
  StudentFinancialSummary,
  StudentRecord,
} from '@/types/erp';
import { PremiumDateInput, PremiumNumberInput } from '@/components/ui/FormControls';

type BillingSettingsCompat = BillingSettings & {
  qrPublicUrl?: string | null;
  qrStorageKey?: string | null;
};

type StudentAdmissionMeta = {
  admissionType?: 'new' | 'old' | string | null;
  joiningDate?: string | null;
  pendingFromMonth?: string | null;
  openingBalancePaise?: number | null;
  guardianPhones?: string[];
  guardianEmail?: string | null;
};

type StudentSummaryCompat = StudentFinancialSummary & {
  openingBalancePaise?: number | null;
  lumpSumDuePaise?: number | null;
  monthlyDuePaise?: number | null;
};

interface StudentFeesOverviewResponse {
  student?: ({
    id?: string;
    name?: string;
    className?: string;
    section?: string;
    guardianName?: string;
  } & StudentAdmissionMeta) | null;
  summary?: StudentSummaryCompat;
  invoices?: FeeInvoice[];
  submissions?: FeePaymentSubmission[];
  ledgerEntries?: FeeLedgerEntry[];
  ledger?: FeeLedgerEntry[];
  receipts?: FeeReceipt[];
  offers?: FeeOffer[];
  paymentSettings?: BillingSettingsCompat | null;
  settings?: BillingSettingsCompat | null;
  enrollment?: ({
    monthlyFeePaise?: number;
    enrollmentDate?: string;
    startPeriod?: string;
    status?: string;
  } & StudentAdmissionMeta) | null;
}

interface StudentFeesTabProps {
  schoolId: string;
  schoolName: string;
  student: StudentRecord;
  fallbackBills: FeeBill[];
}

const ALLOWED_PROOF_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

function formatPeriodLabel(period: string): string {
  const [yStr, mStr] = (period || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m || m < 1 || m > 12) return period;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(y, m - 1, 1)));
  } catch {
    return period;
  }
}

function formatDateLabel(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return dateStr;
  const [, yStr, mStr, dStr] = match;
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!y || !m || !d) return dateStr;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return dateStr;
  }
}

function formatDateTimeIst(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return iso;
  }
}

function makeIdempotencyKey(studentId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `fee-${studentId}-${rand}`;
}

function isLikelyHttpUrl(val?: string | null): boolean {
  if (!val) return false;
  return val.startsWith('http://') || val.startsWith('https://') || val.startsWith('data:') || val.startsWith('/');
}

function detectProofMimeFromMagicBytes(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }
  return null;
}

function computeOfferSavingsHint(offer: FeeOffer, monthlyFeePaise: number): string | null {
  if (offer.offerType === 'fixed' && offer.discountPaise > 0) {
    return `Save ${formatPaiseInr(offer.discountPaise)}`;
  }
  if (offer.offerType === 'percentage' && offer.discountBps > 0) {
    const pct = (offer.discountBps / 100).toFixed(offer.discountBps % 100 === 0 ? 0 : 1);
    return `${pct}% OFF`;
  }
  if (offer.offerType === 'bundle' && offer.bundleMonths > 0 && offer.bundleTotalPaise > 0) {
    if (monthlyFeePaise > 0) {
      const regular = monthlyFeePaise * offer.bundleMonths;
      const savings = regular - offer.bundleTotalPaise;
      if (savings > 0) {
        return `Save ${formatPaiseInr(savings)} on ${offer.bundleMonths} mo`;
      }
    }
    return `${offer.bundleMonths} mo for ${formatPaiseInr(offer.bundleTotalPaise)}`;
  }
  if (offer.offerType === 'advance') {
    if (offer.discountBps > 0) {
      const pct = (offer.discountBps / 100).toFixed(offer.discountBps % 100 === 0 ? 0 : 1);
      return `${pct}% OFF Advance`;
    }
    if (offer.discountPaise > 0) {
      return `Save ${formatPaiseInr(offer.discountPaise)} on Advance`;
    }
  }
  return null;
}

export const StudentFeesTab: React.FC<StudentFeesTabProps> = ({
  schoolId,
  schoolName,
  student,
  fallbackBills,
}) => {
  const todayIst = useMemo(() => toIstDateKey(Date.now()), []);
  const currentPeriod = useMemo(() => periodFromDate(todayIst), [todayIst]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [summary, setSummary] = useState<StudentSummaryCompat | null>(null);
  const [overviewStudent, setOverviewStudent] = useState<StudentFeesOverviewResponse['student']>(null);
  const [enrollmentMeta, setEnrollmentMeta] = useState<StudentFeesOverviewResponse['enrollment']>(null);
  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [submissions, setSubmissions] = useState<FeePaymentSubmission[]>([]);
  const [ledger, setLedger] = useState<FeeLedgerEntry[]>([]);
  const [receipts, setReceipts] = useState<FeeReceipt[]>([]);
  const [offers, setOffers] = useState<FeeOffer[]>([]);
  const [settings, setSettings] = useState<BillingSettingsCompat | null>(null);
  const [monthlyFeePaise, setMonthlyFeePaise] = useState<number>(0);

  // Resolved QR image URL (handles direct public URL or R2 key presign)
  const [resolvedQrUrl, setResolvedQrUrl] = useState<string | null>(null);

  // Selection & quote state
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>([]);
  const [selectedOfferId, setSelectedOfferId] = useState<string>('');
  const [quote, setQuote] = useState<FeeQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Payment proof form state
  const [utrRef, setUtrRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIst);
  const [claimedAmountRupees, setClaimedAmountRupees] = useState('');
  const [amountEditedByUser, setAmountEditedByUser] = useState(false);
  const [paymentMode, setPaymentMode] = useState<'upi' | 'bank_transfer' | 'cheque' | 'cash'>('upi');
  const [remarks, setRemarks] = useState('');
  const [proofFileName, setProofFileName] = useState<string | null>(null);
  const [proofStorageKey, setProofStorageKey] = useState<string | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofUploading, setProofUploading] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const proofInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<{
    submissionId?: string;
    amountPaise: number;
    periods: string[];
  } | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeIdempotencyKey(student.id));

  // Clipboard state
  const [copiedUpi, setCopiedUpi] = useState(false);

  // Receipt modal state
  const [activeReceipt, setActiveReceipt] = useState<FeeReceipt | null>(null);
  const [receiptLoadingId, setReceiptLoadingId] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  const fetchOverview = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const res = await fetch(
          `/api/fees/student/overview?schoolId=${encodeURIComponent(schoolId)}`,
          {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
          }
        );

        if (res.status === 404 || res.status === 501 || res.status === 503) {
          setApiUnavailable(true);
          return;
        }

        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error || `Unable to load fee details (HTTP ${res.status}).`);
        }

        const data = (await res.json()) as StudentFeesOverviewResponse;
        setApiUnavailable(false);
        setSummary(data.summary ?? null);
        setOverviewStudent(data.student ?? null);
        setEnrollmentMeta(data.enrollment ?? null);
        setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
        setSubmissions(Array.isArray(data.submissions) ? data.submissions : []);
        setLedger(
          Array.isArray(data.ledgerEntries)
            ? data.ledgerEntries
            : Array.isArray(data.ledger)
              ? data.ledger
              : []
        );
        setReceipts(Array.isArray(data.receipts) ? data.receipts : []);
        setOffers(Array.isArray(data.offers) ? data.offers : []);
        setSettings(data.paymentSettings ?? data.settings ?? null);

        const inferredMonthly =
          data.enrollment?.monthlyFeePaise && data.enrollment.monthlyFeePaise > 0
            ? data.enrollment.monthlyFeePaise
            : data.invoices?.[0]?.baseAmountPaise ?? 0;
        setMonthlyFeePaise(inferredMonthly);

        // Pre-select unpaid/partial invoices on initial load only
        if (!isManualRefresh && Array.isArray(data.invoices)) {
          const duePeriods = data.invoices
            .filter((inv) => inv.status === 'unpaid' || inv.status === 'partial')
            .map((inv) => inv.billingPeriod)
            .sort();
          if (duePeriods.length > 0) {
            setSelectedPeriods((prev) => (prev.length > 0 ? prev : duePeriods));
          }
        }
      } catch (err) {
        setApiUnavailable(true);
        setLoadError(err instanceof Error ? err.message : 'Unable to reach fee service.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [schoolId]
  );

  useEffect(() => {
    void fetchOverview(false);
  }, [fetchOverview]);

  // Resolve QR image URL (never pass blob: URLs to presign-download)
  useEffect(() => {
    let cancelled = false;
    const rawUrl = (settings?.qrPublicUrl || settings?.qrCodeUrl || '').trim();
    const storageKey = (settings?.qrStorageKey || '').trim();

    if (isLikelyHttpUrl(rawUrl)) {
      setResolvedQrUrl(rawUrl);
      return;
    }
    const candidateKey =
      storageKey && !storageKey.startsWith('blob:') && !isLikelyHttpUrl(storageKey)
        ? storageKey
        : rawUrl && !rawUrl.startsWith('blob:') && !isLikelyHttpUrl(rawUrl)
          ? rawUrl
          : '';
    if (!candidateKey) {
      setResolvedQrUrl(null);
      return;
    }
    void getPresignedDownloadUrl(candidateKey)
      .then((res) => {
        if (!cancelled) setResolvedQrUrl(res.downloadUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedQrUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [settings?.qrPublicUrl, settings?.qrCodeUrl, settings?.qrStorageKey]);

  const unpaidInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => inv.status === 'unpaid' || inv.status === 'partial')
        .sort((a, b) => a.billingPeriod.localeCompare(b.billingPeriod)),
    [invoices]
  );

  const invoiceByPeriod = useMemo(() => {
    const map = new Map<string, FeeInvoice>();
    for (const inv of invoices) {
      map.set(inv.billingPeriod, inv);
    }
    return map;
  }, [invoices]);

  // Advance periods selected beyond existing unpaid invoices
  const advancePeriodsSelected = useMemo(
    () =>
      selectedPeriods
        .filter((p) => {
          const inv = invoiceByPeriod.get(p);
          return !inv || inv.status === 'paid';
        })
        .sort(),
    [selectedPeriods, invoiceByPeriod]
  );

  const isAdvanceSelection = useMemo(() => {
    return (
      selectedPeriods.length > 0 &&
      selectedPeriods.some((p) => {
        const inv = invoiceByPeriod.get(p);
        return !inv || inv.status === 'paid';
      })
    );
  }, [selectedPeriods, invoiceByPeriod]);

  // Compute quote from server whenever selection or offer changes
  useEffect(() => {
    if (selectedPeriods.length === 0) {
      setQuote(null);
      setQuoteError(null);
      setQuoteLoading(false);
      if (!amountEditedByUser) setClaimedAmountRupees('');
      return;
    }

    const controller = new AbortController();
    setQuoteLoading(true);
    setQuoteError(null);

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch('/api/fees/quote', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            signal: controller.signal,
            body: JSON.stringify({
              schoolId,
              studentId: student.id,
              selectedPeriods: [...selectedPeriods].sort(),
              offerId: selectedOfferId || undefined,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            quote?: FeeQuote;
            error?: string;
          };
          if (!res.ok || !data.quote) {
            throw new Error(data.error || 'Could not calculate fee quote.');
          }
          setQuote(data.quote);
          if (!amountEditedByUser) {
            const payable = data.quote.payablePaise;
            const rupees = payable % 100 === 0 ? String(payable / 100) : (payable / 100).toFixed(2);
            setClaimedAmountRupees(rupees);
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Unable to fetch quote.');
        } finally {
          if (!controller.signal.aborted) {
            setQuoteLoading(false);
          }
        }
      })();
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [schoolId, student.id, student.className, selectedPeriods, selectedOfferId, amountEditedByUser]);

  const togglePeriod = (period: string) => {
    setAmountEditedByUser(false);
    setSelectedPeriods((prev) =>
      prev.includes(period) ? prev.filter((p) => p !== period) : [...prev, period].sort()
    );
  };

  const handleQuickAddAdvanceMonths = (count: number) => {
    setAmountEditedByUser(false);
    const unpaid = unpaidInvoices.map((inv) => inv.billingPeriod);
    let cursor = currentPeriod;
    const allExistingPaidOrUnpaid = invoices
      .map((inv) => inv.billingPeriod)
      .sort();
    if (allExistingPaidOrUnpaid.length > 0) {
      const latestInv = allExistingPaidOrUnpaid[allExistingPaidOrUnpaid.length - 1];
      cursor = latestInv >= currentPeriod ? nextPeriod(latestInv) : currentPeriod;
    }

    const future: string[] = [];
    for (let i = 0; i < count; i += 1) {
      future.push(cursor);
      cursor = nextPeriod(cursor);
    }

    const combined = Array.from(new Set([...unpaid, ...future])).sort();
    setSelectedPeriods(combined);
  };

  const handleApplyOffer = (offer: FeeOffer) => {
    setAmountEditedByUser(false);
    setSelectedOfferId(offer.id);

    const requiredMonths =
      offer.offerType === 'bundle' && offer.bundleMonths > 0
        ? offer.bundleMonths
        : Math.max(0, offer.minMonths || 0);

    if (offer.applicablePeriods && offer.applicablePeriods.length > 0) {
      const usable = offer.applicablePeriods.slice(
        0,
        requiredMonths > 0 ? requiredMonths : offer.applicablePeriods.length
      );
      setSelectedPeriods(Array.from(new Set(usable)).sort());
      return;
    }

    if (requiredMonths > 0) {
      const unpaid = unpaidInvoices.map((inv) => inv.billingPeriod);
      const nextSet = new Set(unpaid.slice(0, requiredMonths));
      let cursor =
        invoices.length > 0
          ? nextPeriod(
              invoices
                .map((i) => i.billingPeriod)
                .sort()[invoices.length - 1]
            )
          : currentPeriod;
      if (cursor < currentPeriod) cursor = currentPeriod;
      while (nextSet.size < requiredMonths) {
        if (!nextSet.has(cursor)) nextSet.add(cursor);
        cursor = nextPeriod(cursor);
      }
      setSelectedPeriods(Array.from(nextSet).sort());
    }
  };

  const handleCopyUpi = async () => {
    if (!settings?.upiId) return;
    try {
      await navigator.clipboard.writeText(settings.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      setCopiedUpi(false);
    }
  };

  const handleProofFileSelected = async (file: File | null) => {
    if (!file) return;
    setProofError(null);

    if (file.size > MAX_PROOF_BYTES || file.size <= 0) {
      setProofError('File must be between 1 byte and 5 MB.');
      return;
    }

    setProofUploading(true);
    try {
      const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      const declaredType = (file.type || '').trim().toLowerCase();
      const detectedType = detectProofMimeFromMagicBytes(headerBytes);
      const resolvedType = ALLOWED_PROOF_TYPES.has(declaredType)
        ? declaredType
        : !declaredType && detectedType
          ? detectedType
          : '';

      if (!resolvedType || !ALLOWED_PROOF_TYPES.has(resolvedType)) {
        setProofError('Please upload a JPG, PNG, WebP image or PDF receipt (max 5 MB).');
        return;
      }

      const magicHeaderHex = Array.from(headerBytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      const presignRes = await fetch('/api/storage/r2/presign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          schoolId,
          folder: 'payment-proofs',
          fileName: file.name,
          contentType: resolvedType,
          fileSize: file.size,
          magicHeaderHex,
        }),
      });

      const presignData = (await presignRes.json().catch(() => ({}))) as {
        error?: string;
        configured?: boolean;
        uploadUrl?: string;
        key?: string;
      };

      if (!presignRes.ok) {
        throw new Error(presignData.error || 'Could not start proof upload.');
      }

      if (presignData.configured && presignData.uploadUrl) {
        const putRes = await fetch(presignData.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': resolvedType },
          body: file,
        });
        if (!putRes.ok) {
          throw new Error(`Upload failed (HTTP ${putRes.status}). Please retry.`);
        }
      }

      setProofStorageKey(presignData.key || null);
      setProofFileName(file.name);
      if (resolvedType.startsWith('image/')) {
        if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
        setProofPreviewUrl(URL.createObjectURL(file));
      } else {
        setProofPreviewUrl(null);
      }
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'Unable to upload payment screenshot.');
      setProofStorageKey(null);
      setProofFileName(null);
    } finally {
      setProofUploading(false);
    }
  };

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    };
  }, [proofPreviewUrl]);

  const handleClearProof = () => {
    if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    setProofPreviewUrl(null);
    setProofFileName(null);
    setProofStorageKey(null);
    setProofError(null);
    if (proofInputRef.current) proofInputRef.current.value = '';
  };

  const handleSubmitPaymentProof = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (selectedPeriods.length === 0) {
      setSubmitError('Please select at least one billing month or advance period.');
      return;
    }

    const parsedRupees = Number(claimedAmountRupees);
    if (!Number.isFinite(parsedRupees) || parsedRupees <= 0) {
      setSubmitError('Please enter a valid payment amount greater than ₹0.');
      return;
    }

    const trimmedUtr = utrRef.trim();
    if (paymentMode === 'upi' && trimmedUtr.length < 6) {
      setSubmitError('Please enter the UPI Transaction / UTR Reference ID (at least 6 characters).');
      return;
    }

    const claimedAmountPaise = rupeesToPaise(parsedRupees);

    const sortedPeriods = [...selectedPeriods].sort();
    const selectedInvoiceIds = sortedPeriods
      .map((p) => invoiceByPeriod.get(p)?.id)
      .filter((id): id is string => Boolean(id));

    setSubmitting(true);
    try {
      const res = await fetch('/api/fees/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          schoolId,
          selectedPeriods: sortedPeriods,
          selectedInvoiceIds,
          offerId: selectedOfferId || undefined,
          submittedAmountPaise: claimedAmountPaise,
          paymentMode,
          referenceUtr: trimmedUtr || undefined,
          proofR2Key: proofStorageKey || undefined,
          notes: remarks.trim() || undefined,
          idempotencyKey,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        submission?: { id?: string };
        id?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || `Submission failed (HTTP ${res.status}).`);
      }

      setSubmitSuccess({
        submissionId: payload.submission?.id || payload.id,
        amountPaise: claimedAmountPaise,
        periods: [...selectedPeriods].sort(),
      });

      // Reset form with a fresh idempotency key for any future submission
      setUtrRef('');
      setRemarks('');
      setAmountEditedByUser(false);
      handleClearProof();
      setIdempotencyKey(makeIdempotencyKey(student.id));

      await fetchOverview(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit payment proof.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResubmitFromRejected = (sub: FeePaymentSubmission) => {
    setSubmitSuccess(null);
    setSubmitError(null);
    setAmountEditedByUser(true);
    setSelectedPeriods(
      Array.isArray(sub.selectedPeriods) && sub.selectedPeriods.length > 0
        ? [...sub.selectedPeriods].sort()
        : []
    );
    setSelectedOfferId(sub.offerId || '');
    const paise = sub.submittedAmountPaise || 0;
    setClaimedAmountRupees(paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));
    setPaymentMode(
      sub.paymentMode === 'bank_transfer' || sub.paymentMode === 'cheque' || sub.paymentMode === 'cash'
        ? sub.paymentMode
        : 'upi'
    );
    setUtrRef('');
    setRemarks(sub.notes || '');
    setIdempotencyKey(makeIdempotencyKey(student.id));
    document.getElementById('fee-payment-proof-form')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleOpenReceipt = async (receiptId: string, fallbackReceipt?: FeeReceipt) => {
    setReceiptError(null);
    setReceiptLoadingId(receiptId);
    try {
      const res = await fetch(
        `/api/fees/receipts/${encodeURIComponent(receiptId)}?schoolId=${encodeURIComponent(schoolId)}`,
        {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        }
      );
      if (!res.ok) {
        if (fallbackReceipt) {
          setActiveReceipt(fallbackReceipt);
          return;
        }
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || 'Could not load receipt.');
      }
      const data = (await res.json()) as { receipt?: FeeReceipt };
      if (data.receipt) {
        setActiveReceipt(data.receipt);
      } else if (fallbackReceipt) {
        setActiveReceipt(fallbackReceipt);
      }
    } catch (err) {
      if (fallbackReceipt) {
        setActiveReceipt(fallbackReceipt);
      } else {
        setReceiptError(err instanceof Error ? err.message : 'Unable to open receipt.');
      }
    } finally {
      setReceiptLoadingId(null);
    }
  };

  const receiptBySubmissionId = useMemo(() => {
    const map = new Map<string, FeeReceipt>();
    for (const r of receipts) {
      if (r.submissionId) map.set(r.submissionId, r);
    }
    return map;
  }, [receipts]);

  const fallbackTotalPaidRupees = useMemo(
    () => fallbackBills.filter((b) => b.status === 'paid').reduce((sum, b) => sum + (b.total || 0), 0),
    [fallbackBills]
  );

  const computedSummary: StudentSummaryCompat = summary ?? {
    totalGeneratedPaise: 0,
    totalVerifiedPaise: rupeesToPaise(Math.max(0, fallbackTotalPaidRupees)),
    outstandingPaise: rupeesToPaise(Math.max(0, student.feeDue || 0)),
    pendingVerificationPaise: 0,
    advanceBalancePaise: 0,
  };

  const admissionInfo = useMemo(() => {
    const studentCompat = student as StudentRecord & StudentAdmissionMeta;
    const rawType = (
      overviewStudent?.admissionType ??
      enrollmentMeta?.admissionType ??
      studentCompat.admissionType ??
      ''
    )
      .toString()
      .trim()
      .toLowerCase();
    const admissionTypeLabel =
      rawType === 'old' ? 'Old Student' : rawType === 'new' ? 'New Student' : null;

    const joiningDate =
      overviewStudent?.joiningDate ??
      enrollmentMeta?.joiningDate ??
      studentCompat.joiningDate ??
      enrollmentMeta?.enrollmentDate ??
      null;

    const pendingFromMonth =
      overviewStudent?.pendingFromMonth ??
      enrollmentMeta?.pendingFromMonth ??
      studentCompat.pendingFromMonth ??
      null;

    const rawOpeningBalance =
      computedSummary.openingBalancePaise ??
      enrollmentMeta?.openingBalancePaise ??
      overviewStudent?.openingBalancePaise ??
      studentCompat.openingBalancePaise ??
      null;
    const openingBalancePaise =
      typeof rawOpeningBalance === 'number' && Number.isFinite(rawOpeningBalance)
        ? Math.max(0, Math.round(rawOpeningBalance))
        : 0;

    const rawLumpSumDue = computedSummary.lumpSumDuePaise;
    const lumpSumDuePaise =
      typeof rawLumpSumDue === 'number' && Number.isFinite(rawLumpSumDue)
        ? Math.max(0, Math.round(rawLumpSumDue))
        : openingBalancePaise;

    const rawMonthlyDue = computedSummary.monthlyDuePaise;
    const monthlyDuePaise =
      typeof rawMonthlyDue === 'number' && Number.isFinite(rawMonthlyDue)
        ? Math.max(0, Math.round(rawMonthlyDue))
        : null;

    const hasAny =
      Boolean(admissionTypeLabel) ||
      Boolean(joiningDate) ||
      Boolean(pendingFromMonth) ||
      openingBalancePaise > 0 ||
      lumpSumDuePaise > 0 ||
      monthlyDuePaise !== null;

    return {
      hasAny,
      admissionTypeLabel,
      rawType,
      joiningDate,
      pendingFromMonth,
      openingBalancePaise,
      lumpSumDuePaise,
      monthlyDuePaise,
    };
  }, [student, overviewStudent, enrollmentMeta, computedSummary]);

  const advanceCreditCount = useMemo(
    () => ledger.filter((e) => e.entryType === 'advance_credit').length,
    [ledger]
  );

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#0F2942]" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-[#0F2942]">Loading fee ledger &amp; payment options…</p>
        <p className="mt-1 text-xs text-slate-500">Fetching live dues, eligible offers, and verification status.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#0F2942]">Fee Dashboard &amp; QR Payment</h2>
          <p className="text-xs text-slate-500">
            All online payments require school admin verification before dues are marked paid.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void fetchOverview(true)}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* Offline / Fallback notice */}
      {apiUnavailable && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">Live fee payment portal is currently offline.</p>
            <p className="mt-0.5 text-amber-800">
              {loadError ? `${loadError} ` : ''}Showing your read-only billing receipts below.
            </p>
          </div>
        </div>
      )}

      {/* 1. KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-amber-800">Outstanding Balance</p>
            <Wallet className="h-4 w-4 text-amber-700" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-amber-900 sm:text-2xl">
            {formatPaiseInr(computedSummary.outstandingPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800/80">
            {unpaidInvoices.length > 0
              ? `${unpaidInvoices.length} unpaid/partial month(s)`
              : 'All generated dues cleared'}
          </p>
        </div>

        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-emerald-800">Total Paid</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-emerald-900 sm:text-2xl">
            {formatPaiseInr(computedSummary.totalVerifiedPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-800/80">
            {receipts.length > 0 ? `${receipts.length} verified receipt(s)` : 'Verified payments only'}
          </p>
        </div>

        <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-sky-800">Pending Verification</p>
            <Clock className="h-4 w-4 text-sky-700" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-sky-900 sm:text-2xl">
            {formatPaiseInr(computedSummary.pendingVerificationPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-sky-800/80">Awaiting admin review</p>
        </div>

        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-indigo-800">Advance Balance</p>
            <Sparkles className="h-4 w-4 text-indigo-700" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-indigo-900 sm:text-2xl">
            {formatPaiseInr(computedSummary.advanceBalancePaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-indigo-800/80">
            {advanceCreditCount > 0 ? `${advanceCreditCount} advance credit(s)` : 'Prepaid fee credit'}
          </p>
        </div>
      </div>

      {/* Admission & Fee Plan Details (safe optional fields for legacy students) */}
      {admissionInfo.hasAny && (
        <section
          aria-label="Admission and fee structure details"
          className="rounded-lg border border-slate-200 bg-white p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#0F2942]">
              <UserCheck className="h-3.5 w-3.5 text-[#0F2942]" aria-hidden="true" />
              Admission &amp; Fee Structure
            </h3>
            {admissionInfo.admissionTypeLabel && (
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  admissionInfo.rawType === 'old'
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {admissionInfo.admissionTypeLabel}
              </span>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            {admissionInfo.admissionTypeLabel && (
              <div>
                <p className="text-[11px] text-slate-500">Admission Type</p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  {admissionInfo.admissionTypeLabel}
                </p>
              </div>
            )}
            {admissionInfo.joiningDate && (
              <div>
                <p className="flex items-center gap-1 text-[11px] text-slate-500">
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  Joining Date
                </p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900">
                  {formatDateLabel(admissionInfo.joiningDate)}
                </p>
              </div>
            )}
            {admissionInfo.pendingFromMonth && (
              <div>
                <p className="text-[11px] text-slate-500">Pending From Month</p>
                <p className="mt-0.5 font-semibold text-amber-800">
                  {formatPeriodLabel(admissionInfo.pendingFromMonth)}
                </p>
              </div>
            )}
            {(monthlyFeePaise > 0 || admissionInfo.monthlyDuePaise !== null) && (
              <div>
                <p className="text-[11px] text-slate-500">Monthly Fee</p>
                <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F2942]">
                  {monthlyFeePaise > 0
                    ? `${formatPaiseInr(monthlyFeePaise)}/mo`
                    : formatPaiseInr(admissionInfo.monthlyDuePaise || 0)}
                </p>
                {admissionInfo.monthlyDuePaise !== null && monthlyFeePaise > 0 && (
                  <p className="text-[10px] text-slate-500">
                    Due: {formatPaiseInr(admissionInfo.monthlyDuePaise)}
                  </p>
                )}
              </div>
            )}
            {(admissionInfo.openingBalancePaise > 0 || admissionInfo.lumpSumDuePaise > 0) && (
              <div>
                <p className="text-[11px] text-slate-500">Lump-Sum / Opening Balance</p>
                <p className="mt-0.5 font-mono font-semibold tabular-nums text-amber-900">
                  {formatPaiseInr(
                    admissionInfo.openingBalancePaise > 0
                      ? admissionInfo.openingBalancePaise
                      : admissionInfo.lumpSumDuePaise
                  )}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Confirmation banner after submission */}
      {submitSuccess && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-sky-300 bg-sky-50 px-4 py-3.5 text-xs text-sky-950"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                Payment submitted for verification ({formatPaiseInr(submitSuccess.amountPaise)})
              </p>
              <p className="text-sky-900">
                Your submission for{' '}
                <strong>{submitSuccess.periods.map(formatPeriodLabel).join(', ')}</strong> is now{' '}
                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-sky-800 border border-sky-200">
                  Under Verification
                </span>
                . <strong>Dues are NOT cleared yet</strong> — your receipt will be issued after the school admin verifies your payment.
              </p>
              {submitSuccess.submissionId && (
                <p className="font-mono text-[10px] text-sky-700">
                  Submission Ref: {submitSuccess.submissionId}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fallback read-only bills view when live fee API is unavailable */}
      {apiUnavailable ? (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
            <Receipt className="h-4 w-4" aria-hidden="true" />
            Fee Bills &amp; Receipts ({fallbackBills.length})
          </h3>
          <div className="mt-4 divide-y divide-slate-100 text-xs">
            {fallbackBills.length === 0 ? (
              <p className="py-4 text-slate-500">No billing receipts recorded yet.</p>
            ) : (
              fallbackBills.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-mono font-semibold text-slate-900">{b.billNumber}</p>
                    <p className="text-slate-500">
                      {b.dateKey} · {b.paymentMode.toUpperCase()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-semibold text-[#0F2942]">
                      ₹{b.total.toLocaleString('en-IN')}
                    </p>
                    <span
                      className={`mt-0.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                        b.status === 'paid'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <>
          {/* 2. Active Eligible Offers & Bundle Plans */}
          {offers.length > 0 && (
            <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                  <Tag className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  Active Offers &amp; Bundle Plans ({offers.length})
                </h3>
                {selectedOfferId && (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountEditedByUser(false);
                      setSelectedOfferId('');
                    }}
                    className="text-xs font-medium text-rose-700 hover:underline underline-offset-4 cursor-pointer"
                  >
                    Remove applied offer
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {offers.map((offer) => {
                  const isApplied = selectedOfferId === offer.id;
                  const savingsHint = computeOfferSavingsHint(offer, monthlyFeePaise);
                  return (
                    <div
                      key={offer.id}
                      className={`flex flex-col justify-between rounded-lg border p-3.5 transition-colors ${
                        isApplied
                          ? 'border-[#0F2942] bg-[#0F2942]/[0.03] ring-1 ring-[#0F2942]/20'
                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-900">
                            {offer.offerType}
                          </span>
                          {savingsHint && (
                            <span className="inline-flex rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              {savingsHint}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#0F2942]">{offer.title}</p>
                        {offer.description && (
                          <p className="text-xs text-slate-600 line-clamp-2">{offer.description}</p>
                        )}
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-1 text-[11px] text-slate-500">
                          <span>Code: <strong className="font-mono text-slate-700">{offer.code}</strong></span>
                          {offer.expiryDate && <span>Valid till {offer.expiryDate}</span>}
                          {offer.offerType === 'bundle' && offer.bundleMonths > 0 && (
                            <span>{offer.bundleMonths} months</span>
                          )}
                          {offer.applicablePeriods && offer.applicablePeriods.length > 0 && (
                            <span>
                              Months: {offer.applicablePeriods.map(formatPeriodLabel).join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplyOffer(offer)}
                        className={`mt-3 w-full rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          isApplied
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#0F2942] text-white hover:bg-[#1A3D5C]'
                        }`}
                      >
                        {isApplied
                          ? 'Applied to Quote'
                          : offer.offerType === 'bundle'
                            ? 'Apply Bundle'
                            : 'Apply Offer'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Monthly Dues & Advance Payment Selector + Quote Breakdown */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F2942]">
                    Select Months to Pay
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pick unpaid monthly dues and/or add future months for advance payment.
                  </p>
                </div>
                {selectedPeriods.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountEditedByUser(false);
                      setSelectedPeriods([]);
                    }}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-4 cursor-pointer"
                  >
                    Clear selection
                  </button>
                )}
              </div>

              {/* Unpaid / Partial Invoices */}
              {unpaidInvoices.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Pending &amp; Partial Monthly Dues
                  </p>
                  {unpaidInvoices.map((inv) => {
                    const remaining = Math.max(0, inv.amountDuePaise - inv.amountPaidPaise);
                    const checked = selectedPeriods.includes(inv.billingPeriod);
                    return (
                      <label
                        key={inv.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#0F2942] bg-[#0F2942]/[0.03]'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePeriod(inv.billingPeriod)}
                            className="h-4 w-4 rounded border-slate-300 text-[#0F2942] focus:ring-[#0F2942]"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900">
                                {formatPeriodLabel(inv.billingPeriod)}
                              </span>
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                  inv.status === 'partial'
                                    ? 'border-sky-200 bg-sky-50 text-sky-700'
                                    : 'border-amber-200 bg-amber-50 text-amber-700'
                                }`}
                              >
                                {inv.status}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Due: {inv.dueDate}
                              {inv.amountPaidPaise > 0 && ` · Paid: ${formatPaiseInr(inv.amountPaidPaise)}`}
                              {inv.lateFeePaise > 0 && ` · Late fee: ${formatPaiseInr(inv.lateFeePaise)}`}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[#0F2942]">
                          {formatPaiseInr(remaining)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
                  No pending monthly dues right now. You can pay upcoming months in advance below.
                </div>
              )}

              {/* Quick-add Advance Months */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Pay in Advance (Future Months)
                </p>
                <div className="flex flex-wrap gap-2">
                  {[1, 3, 6, 12].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => handleQuickAddAdvanceMonths(count)}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                    >
                      + {count} {count === 1 ? 'Month' : 'Months'}
                    </button>
                  ))}
                </div>

                {advancePeriodsSelected.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {advancePeriodsSelected.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-900"
                      >
                        {formatPeriodLabel(p)}
                        <span className="text-[9px] uppercase text-indigo-600">(Adv)</span>
                        <button
                          type="button"
                          onClick={() => togglePeriod(p)}
                          aria-label={`Remove ${formatPeriodLabel(p)}`}
                          className="ml-0.5 text-indigo-600 hover:text-indigo-900 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Transparent Server Quote Breakdown */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#0F2942]">Payment Quote Breakdown</p>
                  {quoteLoading && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Calculating…
                    </span>
                  )}
                </div>

                {selectedPeriods.length === 0 ? (
                  <p className="text-xs text-slate-500">Select one or more months to see your exact payable amount.</p>
                ) : quoteError ? (
                  <p className="text-xs text-rose-700">{quoteError}</p>
                ) : quote ? (
                  <div className="space-y-1.5 text-xs">
                    {quote.lineItems.map((item) => (
                      <div key={item.period} className="flex items-center justify-between text-slate-600">
                        <span>{item.label}</span>
                        <span className="font-mono tabular-nums">{formatPaiseInr(item.amountPaise)}</span>
                      </div>
                    ))}
                    <div className="border-t border-slate-200 pt-2 flex items-center justify-between text-slate-700">
                      <span>Original Amount</span>
                      <span className="font-mono font-medium tabular-nums">{formatPaiseInr(quote.basePaise)}</span>
                    </div>
                    <div className="flex items-center justify-between text-emerald-700">
                      <span>
                        Discount
                        {quote.appliedOffer ? ` (${quote.appliedOffer.code})` : ''}
                      </span>
                      <span className="font-mono font-medium tabular-nums">
                        {quote.discountPaise > 0 ? `-${formatPaiseInr(quote.discountPaise)}` : formatPaiseInr(0)}
                      </span>
                    </div>
                    {quote.rejectionReason && (
                      <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                        Offer not applied: {quote.rejectionReason}
                      </p>
                    )}
                    <div className="border-t border-slate-300 pt-2 flex items-center justify-between text-sm font-semibold text-[#0F2942]">
                      <span>Final Payable Amount</span>
                      <span className="font-mono text-base tabular-nums">{formatPaiseInr(quote.payablePaise)}</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>

            {/* 4. School Payment QR Code & UPI Payment Flow */}
            <section
              id="fee-payment-proof-form"
              className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#0F2942]">Pay via School QR / UPI</h3>
              </div>

              {/* QR & Payee Details */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                {resolvedQrUrl ? (
                  <div className="flex flex-col items-center">
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white p-2 shadow-xs">
                      <SafeImage
                        src={resolvedQrUrl}
                        alt={`${schoolName} UPI Payment QR Code`}
                        className="h-44 w-44 object-contain"
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500">Scan with GPay, PhonePe, Paytm, or BHIM</p>
                  </div>
                ) : (
                  <div className="rounded-md border border-dashed border-slate-300 bg-white px-4 py-5 text-center text-slate-500">
                    School QR code has not been uploaded yet. Use the UPI ID or contact the accounts office.
                  </div>
                )}

                {settings?.upiId && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">UPI ID</p>
                      <p className="truncate font-mono text-xs font-semibold text-[#0F2942]">
                        {settings.upiId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyUpi()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedUpi ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                )}

                {(settings?.upiPayeeName || settings?.bankAccountName) && (
                  <p className="text-slate-600">
                    Payee: <strong className="text-slate-900">{settings.upiPayeeName || settings.bankAccountName}</strong>
                  </p>
                )}

                {settings?.paymentInstructions && (
                  <p className="rounded-md bg-amber-50/80 border border-amber-200/80 px-2.5 py-2 text-[11px] text-amber-900 whitespace-pre-line">
                    {settings.paymentInstructions}
                  </p>
                )}
              </div>

              {/* Payment Proof Form */}
              <form onSubmit={(e) => void handleSubmitPaymentProof(e)} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="fee-payment-mode" className="block font-medium text-slate-700">
                      Payment Mode
                    </label>
                    <select
                      id="fee-payment-mode"
                      value={paymentMode}
                      onChange={(e) =>
                        setPaymentMode(e.target.value as 'upi' | 'bank_transfer' | 'cheque' | 'cash')
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    >
                      <option value="upi">UPI / QR</option>
                      <option value="bank_transfer">Bank Transfer / NEFT</option>
                      <option value="cheque">Cheque</option>
                      <option value="cash">Cash Deposit</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="fee-payment-date" className="block font-medium text-slate-700">
                      Payment Date
                    </label>
                    <PremiumDateInput
                      id="fee-payment-date"
                      required
                      max={todayIst}
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="fee-claimed-amount" className="block font-medium text-slate-700">
                    Amount Paid (₹) *
                  </label>
                  <PremiumNumberInput
                    id="fee-claimed-amount"
                    min="1"
                    step="0.01"
                    required
                    value={claimedAmountRupees}
                    onChange={(e) => {
                      setAmountEditedByUser(true);
                      setClaimedAmountRupees(e.target.value);
                    }}
                    placeholder="e.g., 2000"
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                  />
                </div>

                <div>
                  <label htmlFor="fee-utr-ref" className="block font-medium text-slate-700">
                    UPI Transaction / UTR Reference ID {paymentMode === 'upi' ? '*' : ''}
                  </label>
                  <input
                    id="fee-utr-ref"
                    type="text"
                    required={paymentMode === 'upi'}
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="e.g., 436512349876"
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                  />
                </div>

                {/* Screenshot Upload */}
                <div>
                  <label className="block font-medium text-slate-700">
                    Payment Screenshot / Receipt (Optional)
                  </label>
                  <input
                    ref={proofInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => void handleProofFileSelected(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                  {proofFileName ? (
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {proofPreviewUrl ? (
                          <img
                            src={proofPreviewUrl}
                            alt="Payment proof preview"
                            className="h-9 w-9 shrink-0 rounded border border-emerald-200 object-cover"
                          />
                        ) : (
                          <FileText className="h-5 w-5 shrink-0 text-emerald-700" />
                        )}
                        <span className="truncate font-medium text-emerald-900">{proofFileName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearProof}
                        className="shrink-0 rounded p-1 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        aria-label="Remove uploaded screenshot"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={proofUploading}
                      onClick={() => proofInputRef.current?.click()}
                      className="mt-1 flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-medium text-slate-700 hover:border-[#0F2942] hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                    >
                      {proofUploading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Uploading screenshot…
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4" />
                          Upload JPG, PNG, WebP or PDF (max 5 MB)
                        </>
                      )}
                    </button>
                  )}
                  {proofError && <p className="mt-1 text-[11px] text-rose-700">{proofError}</p>}
                </div>

                <div>
                  <label htmlFor="fee-remarks" className="block font-medium text-slate-700">
                    Remarks (Optional)
                  </label>
                  <input
                    id="fee-remarks"
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="e.g., Paid via father's GPay"
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                  />
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800"
                  >
                    {submitError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || proofUploading || selectedPeriods.length === 0}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-[#0F2942] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Payment Done — Submit for Verification
                    </>
                  )}
                </button>
              </form>
            </section>
          </div>

          {/* 5. Payment History, Submissions & Receipts */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Payment History, Submissions &amp; Receipts
              </h3>
              <span className="text-[11px] text-slate-500">
                {submissions.length} submission(s) · {invoices.length} invoice(s)
              </span>
            </div>

            {receiptError && (
              <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {receiptError}
              </p>
            )}

            {submissions.length === 0 && invoices.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No payment submissions or monthly invoices recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {submissions.map((sub) => {
                  const matchedReceipt = receiptBySubmissionId.get(sub.id);
                  const statusBadge =
                    sub.status === 'verified'
                      ? { label: 'Paid', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
                      : sub.status === 'rejected'
                        ? { label: 'Rejected', cls: 'border-rose-200 bg-rose-50 text-rose-700' }
                        : { label: 'Under Verification', cls: 'border-sky-200 bg-sky-50 text-sky-700' };
                  const displayAmount =
                    sub.status === 'verified' && sub.verifiedAmountPaise != null
                      ? sub.verifiedAmountPaise
                      : sub.submittedAmountPaise;
                  const periods = Array.isArray(sub.selectedPeriods) ? sub.selectedPeriods : [];
                  const hasAdvance = periods.some((p) => !invoiceByPeriod.has(p));

                  return (
                    <div key={sub.id} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
                            {statusBadge.label}
                          </span>
                          {hasAdvance && (
                            <span className="inline-flex rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                              Advance
                            </span>
                          )}
                          <span className="font-medium text-slate-900">
                            {periods.length > 0 ? periods.map(formatPeriodLabel).join(', ') : 'Fee Payment'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {formatDateTimeIst(sub.submittedAt)} · {sub.paymentMode.toUpperCase()}
                          {sub.referenceUtr ? ` · UTR: ${sub.referenceUtr}` : ''}
                        </p>
                        {sub.status === 'rejected' && sub.rejectionReason && (
                          <p className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] text-rose-800">
                            Reason: {sub.rejectionReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0 sm:justify-end">
                        <p className="font-mono text-sm font-semibold tabular-nums text-[#0F2942]">
                          {formatPaiseInr(displayAmount)}
                        </p>

                        {sub.status === 'verified' && matchedReceipt && (
                          <button
                            type="button"
                            disabled={receiptLoadingId === matchedReceipt.id}
                            onClick={() => void handleOpenReceipt(matchedReceipt.id, matchedReceipt)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                          >
                            {receiptLoadingId === matchedReceipt.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Receipt className="h-3.5 w-3.5" />
                            )}
                            Receipt
                          </button>
                        )}

                        {sub.status === 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleResubmitFromRejected(sub)}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Resubmit
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {invoices
                  .filter((inv) => inv.status !== 'void')
                  .sort((a, b) => b.billingPeriod.localeCompare(a.billingPeriod))
                  .map((inv) => {
                    const statusBadge =
                      inv.status === 'paid'
                        ? { label: 'Paid', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
                        : inv.status === 'partial'
                          ? { label: 'Partial', cls: 'border-sky-200 bg-sky-50 text-sky-700' }
                          : { label: 'Pending', cls: 'border-amber-200 bg-amber-50 text-amber-700' };
                    return (
                      <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-slate-700">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
                            {statusBadge.label}
                          </span>
                          <span className="font-medium text-slate-900">
                            Invoice · {formatPeriodLabel(inv.billingPeriod)}
                          </span>
                          <span className="text-[11px] text-slate-500">Due {inv.dueDate}</span>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="font-semibold text-[#0F2942]">{formatPaiseInr(inv.amountDuePaise)}</p>
                          {inv.amountPaidPaise > 0 && inv.amountPaidPaise < inv.amountDuePaise && (
                            <p className="text-[10px] text-emerald-700">
                              Paid {formatPaiseInr(inv.amountPaidPaise)}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Printable Receipt Modal */}
      {activeReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fee Payment Receipt"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="print:hidden flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[#0F2942]">Payment Receipt</h3>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close receipt modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div className="border-b border-dashed border-slate-300 pb-3 text-center">
                <p className="font-display text-lg font-semibold text-[#0F2942]">{schoolName}</p>
                <p className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-500">
                  Official Verified Fee Receipt
                </p>
                <p className="mt-1 font-mono text-xs font-semibold text-slate-800">
                  {activeReceipt.receiptNumber}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-y-2 gap-x-4">
                <div>
                  <p className="text-[10px] uppercase text-slate-500">Student</p>
                  <p className="font-semibold text-slate-900">{activeReceipt.studentName || student.name}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-500">Class</p>
                  <p className="font-semibold text-slate-900">{activeReceipt.className || student.className}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-500">Payment Mode</p>
                  <p className="font-medium uppercase text-slate-800">{activeReceipt.paymentMode}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-500">Issued On</p>
                  <p className="font-medium text-slate-800">{formatDateTimeIst(activeReceipt.issuedAt)}</p>
                </div>
                {activeReceipt.referenceUtr && (
                  <div className="col-span-2">
                    <p className="text-[10px] uppercase text-slate-500">UTR / Reference</p>
                    <p className="font-mono font-medium text-slate-800">{activeReceipt.referenceUtr}</p>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600">Verified Amount Paid</span>
                  <span className="font-mono font-semibold tabular-nums text-[#0F2942]">
                    {formatPaiseInr(activeReceipt.amountPaise)}
                  </span>
                </div>
                {activeReceipt.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount Applied</span>
                    <span className="font-mono tabular-nums">-{formatPaiseInr(activeReceipt.discountPaise)}</span>
                  </div>
                )}
                {activeReceipt.advanceCreditPaise > 0 && (
                  <div className="flex justify-between text-indigo-700">
                    <span>Advance Credit Added</span>
                    <span className="font-mono tabular-nums">{formatPaiseInr(activeReceipt.advanceCreditPaise)}</span>
                  </div>
                )}
              </div>

              {activeReceipt.issuedByName && (
                <p className="text-center text-[11px] text-slate-500">
                  Verified &amp; Issued by {activeReceipt.issuedByName}
                </p>
              )}
            </div>

            <div className="print:hidden flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

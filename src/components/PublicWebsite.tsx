import React, { useState } from 'react';
import { ArrowRight, Award, CheckCircle2, Crown, FileUp, Mail, MapPin, Phone, User } from 'lucide-react';
import { SafeImage } from './SafeImage';
import { PWAInstallButton } from './PWAInstallButton';
import { saveAdmissionEnquiry } from '../lib/db/provider';
import { areSectionsEnabled, formatClassLabel } from '../lib/erpHelpers';
import { uploadAssetToR2 } from '../lib/storage/r2';
import type { AdmissionRecord, DbProviderId, PublicContentItem, PublicTopper, SchoolSettings } from '../types/erp';

interface PublicWebsiteProps {
  content: PublicContentItem[];
  settings: SchoolSettings;
  activeDbProvider: DbProviderId;
  toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
  studentCount?: number;
  classCount?: number;
  pendingNotice?: {
    email: string;
    status: 'pending_review' | 'suspended';
  } | null;
  onSignOutPending?: () => void;
  onOpenPortal: () => void;
  onAdmissionCreated: (record: AdmissionRecord) => void;
}

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  content,
  settings,
  activeDbProvider,
  toppers,
  studentCount,
  classCount,
  pendingNotice,
  onSignOutPending,
  onOpenPortal,
  onAdmissionCreated,
}) => {
  const visible = content.filter((c) => c.visible).sort((a, b) => a.sortOrder - b.sortOrder);
  const hero = visible.find((c) => c.section === 'banner');
  const catalog = visible.filter((c) => c.section === 'catalog');
  const gallery = visible.filter((c) => c.section === 'gallery' && c.consentVerified !== false);
  const notices = visible.filter((c) => c.section === 'notice');
  const sectionsEnabled = areSectionsEnabled(settings);
  const [selectedTopperId, setSelectedTopperId] = useState<string>('overall');

  const activeTopper: PublicTopper | null =
    settings.showTopperBanner === false
      ? null
      : selectedTopperId === 'overall'
        ? (toppers?.overall ?? toppers?.byClass?.[0] ?? null)
        : (toppers?.byClass?.find((t) => formatClassLabel(t.className, t.section, sectionsEnabled) === selectedTopperId) ?? toppers?.overall ?? null);

  const [applicantName, setApplicantName] = useState('');
  const [targetClass, setTargetClass] = useState('Grade 5');
  const [guardianName, setGuardianName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!applicantName.trim() || !guardianName.trim() || phone.trim().length < 8) {
      setFeedback({ ok: false, text: 'Please enter student name, parent name, and a valid mobile number.' });
      return;
    }

    setSubmitting(true);
    try {
      let documentKey: string | undefined;
      let documentName: string | undefined;

      if (selectedFile) {
        try {
          const upload = await uploadAssetToR2(selectedFile, 'admissions', settings.schoolId);
          documentKey = upload.key;
          documentName = selectedFile.name;
        } catch (uploadErr) {
          const uploadMsg = uploadErr instanceof Error ? uploadErr.message : '';
          if (/401|authentication required|unauthoriz|sign in/i.test(uploadMsg)) {
            setFeedback({
              ok: false,
              text: 'Please sign in to upload a document, or remove the attached file to submit your admission enquiry without an attachment.',
            });
            return;
          }
          throw uploadErr;
        }
      }

      const saved = await saveAdmissionEnquiry(activeDbProvider, {
        applicantName,
        targetClass,
        guardianName,
        phone,
        email,
        notes,
        documentKey,
        documentName,
      });

      onAdmissionCreated({
        id: saved.id,
        schoolId: settings.schoolId,
        applicantName: applicantName.trim(),
        targetClass,
        guardianName: guardianName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        notes: notes.trim(),
        documentKey,
        documentName,
        status: 'pending',
        createdAt: new Date().toISOString().slice(0, 10),
      });

      setApplicantName('');
      setGuardianName('');
      setPhone('');
      setEmail('');
      setNotes('');
      setSelectedFile(null);
      setFeedback({
        ok: true,
        text: `Enquiry received (${saved.id}) and saved via ${saved.storedIn}. Our admissions desk will call you within one working day.`,
      });
    } catch (error) {
      setFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Unable to submit enquiry right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="flex items-center gap-2.5 font-display text-xl font-semibold tracking-tight text-[#0F2942] whitespace-nowrap shrink-0"
          >
            {settings.schoolLogoUrl && (
              <img
                src={settings.schoolLogoUrl}
                alt={`${settings.schoolName} logo`}
                className="h-8 w-8 rounded object-cover border border-slate-200 shrink-0"
              />
            )}
            <span>{settings.schoolName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#catalog" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Catalog
            </a>
            <a href="#gallery" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Gallery
            </a>
            <a href="#notices" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Notices
            </a>
            <a href="#admissions" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Admissions
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenPortal}
              className="rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1A3D5C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Portal
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {pendingNotice && (
          <div className="mx-auto max-w-[1200px] px-6 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs text-amber-950">
              <div>
                <p className="font-semibold">
                  {pendingNotice.status === 'suspended'
                    ? 'Account Access Suspended'
                    : 'Signed In — Waiting for Role Assignment'}
                </p>
                <p className="mt-0.5 text-amber-900">
                  {pendingNotice.status === 'suspended' ? (
                    <>Your account ({pendingNotice.email}) is currently suspended. Please contact the school Owner/Admin.</>
                  ) : (
                    <>
                      Welcome, <strong>{pendingNotice.email}</strong>. The school Owner/Admin has been notified and will assign your role
                      (<strong>Owner</strong>, <strong>Executive</strong>, <strong>Staff</strong>, <strong>Teacher</strong>, or <strong>Parent</strong>).
                      You can browse the school home page in the meantime.
                    </>
                  )}
                </p>
              </div>
              {onSignOutPending && (
                <button
                  type="button"
                  onClick={onSignOutPending}
                  className="rounded-md border border-amber-400 bg-white px-3 py-1.5 font-medium text-amber-950 hover:bg-amber-100 cursor-pointer shrink-0"
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>
        )}
        {/* Topper Showcase Banner */}
        {activeTopper && settings.showTopperBanner !== false && (
          <section className="mx-auto max-w-[1200px] px-6 pt-6">
            <div className="overflow-hidden rounded-xl border border-[#0F2942]/15 bg-gradient-to-r from-[#0F2942] via-[#163A5B] to-[#0F2942] text-white shadow-sm">
              <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="h-[96px] w-[72px] shrink-0 overflow-hidden rounded-lg border-2 border-amber-300/80 bg-slate-800 shadow">
                    {activeTopper.photoUrl ? (
                      <img
                        src={activeTopper.photoUrl}
                        alt={activeTopper.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center text-amber-200/80">
                        <User className="h-7 w-7" />
                        <span className="mt-0.5 text-[9px] uppercase tracking-wider">3:4</span>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                      {activeTopper.scope === 'overall' ? (
                        <Crown className="h-3.5 w-3.5" />
                      ) : (
                        <Award className="h-3.5 w-3.5" />
                      )}
                      {activeTopper.scope === 'overall'
                        ? `Overall School Topper · ${settings.academicSession || '2026–27'}`
                        : `Class Topper · ${formatClassLabel(activeTopper.className, activeTopper.section, sectionsEnabled)}`}
                    </div>
                    <h2 className="mt-1.5 truncate font-display text-2xl font-semibold tracking-tight text-white">
                      {activeTopper.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-200">
                      {formatClassLabel(activeTopper.className, activeTopper.section, sectionsEnabled)}
                      {activeTopper.achievement ? ` · ${activeTopper.achievement}` : ''}
                      {!activeTopper.consentVerified && ' · Name masked pending parental consent'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end shrink-0">
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-3xl font-bold tabular-nums text-amber-300">
                      {activeTopper.percentage.toFixed(1)}%
                    </span>
                    <span className="rounded-md bg-white/15 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      Grade {activeTopper.grade}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Total {activeTopper.totalScore} / {activeTopper.totalMax}
                  </p>
                </div>
              </div>

              {(toppers?.overall || (toppers?.byClass && toppers.byClass.length > 0)) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-black/15 px-5 py-2.5">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-slate-300 mr-1">
                    Honour Roll:
                  </span>
                  {toppers?.overall && (
                    <button
                      type="button"
                      onClick={() => setSelectedTopperId('overall')}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        selectedTopperId === 'overall'
                          ? 'bg-amber-300 text-[#0F2942]'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      School Topper ({toppers.overall.percentage.toFixed(1)}%)
                    </button>
                  )}
                  {(toppers?.byClass ?? []).map((ct) => {
                    const key = formatClassLabel(ct.className, ct.section, sectionsEnabled);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedTopperId(key)}
                        className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          selectedTopperId === key
                            ? 'bg-amber-300 text-[#0F2942]'
                            : 'bg-white/10 text-white hover:bg-white/20'
                        }`}
                      >
                        {key} · {ct.percentage.toFixed(1)}%
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Hero Split */}
        <section className="mx-auto max-w-[1200px] px-6 pt-10 pb-10">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-between py-2 lg:col-span-5">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {settings.heroBadgeText || hero?.category || `Admissions ${settings.academicSession || '2027–28'}`}
                </p>
                <h1
                  className="mt-4 font-display font-semibold tracking-tight text-[#0F2942] leading-[1.1]"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.25rem)', textWrap: 'balance' }}
                >
                  {hero?.title || 'Grounded academics, daily clarity for every family.'}
                </h1>
                <p className="mt-5 text-[15px] leading-relaxed text-slate-600 max-w-[52ch]">
                  {settings.schoolTagline ||
                    hero?.subtitle ||
                    `${settings.schoolName} unites classroom learning, NFC card attendance, transparent fee billing, and parent updates in one campus system.`}
                </p>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-5">
                <a
                  href="#admissions"
                  className="inline-flex items-center gap-2 rounded-md bg-[#0F2942] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3D5C] whitespace-nowrap shrink-0"
                >
                  Apply for Admission
                  <ArrowRight className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={onOpenPortal}
                  className="text-sm font-medium text-[#0F2942] underline underline-offset-4 hover:text-[#1A3D5C] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Student, Teacher & Admin ERP
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 min-h-[300px] lg:min-h-[420px]">
              <SafeImage
                src={hero?.mediaUrl}
                alt={`${settings.schoolName} campus architecture`}
                className="h-full w-full object-cover"
                fallbackLabel={`${settings.schoolName} Main Campus`}
              />
            </div>
          </div>

          {/* 4-column Institutional Strip below hero split */}
          <div className="mt-10 grid grid-cols-2 border-y border-slate-200 bg-white lg:grid-cols-4">
            <div className="border-r border-b border-slate-200 p-5 lg:border-b-0">
              <p className="text-xs text-slate-500">Enrolled Students</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                {typeof studentCount === 'number' && studentCount > 0 ? studentCount.toLocaleString('en-IN') : '—'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {typeof classCount === 'number' && classCount > 0
                  ? `${classCount} active ${sectionsEnabled ? 'class section(s)' : 'class(es)'}`
                  : 'Grades 1 through 10'}
              </p>
            </div>
            <div className="border-b border-slate-200 p-5 lg:border-r lg:border-b-0">
              <p className="text-xs text-slate-500">Attendance System</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">13.56 MHz</p>
              <p className="mt-1 text-xs text-slate-500">NTAG213 tap confirmation &lt; 2s</p>
            </div>
            <div className="border-r border-slate-200 p-5">
              <p className="text-xs text-slate-500">Library Collection</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                {settings.libraryCountDisplay || '6,400+'}
              </p>
              <p className="mt-1 text-xs text-slate-500">Cataloged print titles</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Academic Session</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#0F2942]">
                {settings.academicSession || '2026–27'}
              </p>
              <p className="mt-1 text-xs text-slate-500">NFC, Marks & Parent Portal</p>
            </div>
          </div>
        </section>

        {/* Catalog: Classes, Courses & Facilities */}
        <section id="catalog" className="mx-auto max-w-[1200px] px-6 py-14">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-[#0F2942]">
                Academic Catalog & Facilities
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Updated directly from the Success Sarthi Admin CMS with no developer deployment needed.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPortal}
              className="text-sm font-medium text-[#0F2942] underline underline-offset-4 hover:text-[#1A3D5C] self-start sm:self-auto whitespace-nowrap cursor-pointer"
            >
              Manage content in ERP
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {catalog.map((item, idx) => (
              <article
                key={item.id}
                className={`flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white ${
                  idx === 0 ? 'lg:col-span-2 lg:flex-row' : ''
                }`}
              >
                <div className={`overflow-hidden bg-slate-100 ${idx === 0 ? 'lg:w-1/2 min-h-[240px]' : 'aspect-[4/3]'}`}>
                  <SafeImage src={item.mediaUrl} alt={item.title} fallbackLabel={item.title} />
                </div>
                <div className={`flex flex-1 flex-col justify-between p-6 ${idx === 0 ? 'lg:w-1/2' : ''}`}>
                  <div>
                    <p className="text-xs text-slate-500">
                      {item.category} · Updated {item.updatedAt}
                    </p>
                    <h3 className="mt-2 font-display text-xl font-semibold text-[#0F2942]">{item.title}</h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{item.subtitle}</p>
                  </div>
                  <a
                    href="#admissions"
                    className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F2942] hover:underline underline-offset-4"
                  >
                    Enquire for placement
                    <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Gallery */}
        <section id="gallery" className="border-y border-slate-200 bg-white py-14">
          <div className="mx-auto max-w-[1200px] px-6">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-3xl font-semibold tracking-tight text-[#0F2942]">
                  Campus Gallery
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Student names and photographs appear publicly only after recorded parental consent (DPDP aligned).
                </p>
              </div>
              <p className="text-xs text-slate-500">{gallery.length} approved photographs</p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {gallery.map((photo) => (
                <figure key={photo.id} className="group flex flex-col">
                  <div className="aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                    <SafeImage
                      src={photo.mediaUrl}
                      alt={photo.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  </div>
                  <figcaption className="mt-3">
                    <p className="text-xs text-slate-500">{photo.category}</p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900">{photo.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{photo.subtitle}</p>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* Notices + Admissions Split */}
        <section id="notices" className="mx-auto max-w-[1200px] px-6 py-14">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
            {/* Public Notices */}
            <div className="lg:col-span-5">
              <h2 className="font-display text-3xl font-semibold tracking-tight text-[#0F2942]">
                School Notices
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Announcements published for families, prospective parents, and staff.
              </p>

              <div className="mt-6 divide-y divide-slate-200 border-y border-slate-200 bg-white">
                {notices.map((notice) => (
                  <article key={notice.id} className="p-5">
                    <p className="text-xs text-slate-500">
                      {notice.category} · {notice.updatedAt}
                    </p>
                    <h3 className="mt-1.5 text-base font-semibold text-[#0F2942]">{notice.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{notice.subtitle}</p>
                  </article>
                ))}
              </div>

              <div className="mt-8 space-y-3 text-sm text-slate-700">
                <p className="flex items-center gap-2.5">
                  <MapPin className="h-4 w-4 text-[#0F2942] shrink-0" />
                  {settings.schoolAddress || 'Sector 14 Institutional Area, Main Campus Road'}
                </p>
                <p className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 text-[#0F2942] shrink-0" />
                  {settings.schoolPhone || '+91 98201 00440 (Mon–Sat, 8:00 AM – 3:30 PM)'}
                </p>
                <p className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-[#0F2942] shrink-0" />
                  {settings.schoolEmail || 'admissions@successsarthi.edu.in'}
                </p>
              </div>
            </div>

            {/* Online Admission Enquiry Form */}
            <div id="admissions" className="lg:col-span-7">
              <div className="rounded-lg border border-slate-200 bg-white p-7">
                <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
                  Admission Enquiry & Document Upload
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Submit an enquiry online. Supporting PDFs/images route directly to Cloudflare R2 presigned storage when configured.
                </p>

                <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Student Full Name *</label>
                    <input
                      type="text"
                      required
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      placeholder="e.g., Anvi Sharma"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Target Class *</label>
                    <select
                      value={targetClass}
                      onChange={(e) => setTargetClass(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    >
                      {['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10'].map(
                        (cls) => (
                          <option key={cls} value={cls}>
                            {cls}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Parent / Guardian Name *</label>
                    <input
                      type="text"
                      required
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      placeholder="e.g., Ramesh Sharma"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">Email Address</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="parent@example.in"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">Notes or Transport Request</label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Previous school, sibling details, or preferred campus tour day..."
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">
                      Birth Certificate / Previous Report Card (PDF, JPG, PNG — stored in Cloudflare R2)
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <label className="flex flex-1 min-w-0 cursor-pointer items-center justify-between rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600 hover:border-[#0F2942]">
                        <span className="inline-flex items-center gap-2 truncate">
                          <FileUp className="h-4 w-4 text-[#0F2942] shrink-0" />
                          {selectedFile ? selectedFile.name : 'Choose file to attach (optional)'}
                        </span>
                        <span className="text-xs font-medium text-[#0F2942] shrink-0">Browse</span>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          className="sr-only"
                          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      {selectedFile && (
                        <button
                          type="button"
                          onClick={() => setSelectedFile(null)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-3 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  {feedback && (
                    <div
                      className={`sm:col-span-2 flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${
                        feedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-rose-200 bg-rose-50 text-rose-900'
                      }`}
                    >
                      {feedback.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  <div className="sm:col-span-2 flex items-center justify-between gap-4 pt-2">
                    <span className="text-xs text-slate-500">
                      Active DB adapter: <strong className="font-mono">{activeDbProvider}</strong>
                    </span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-md bg-[#0F2942] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? 'Submitting…' : 'Submit Enquiry'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-6 py-8 sm:flex-row sm:items-center">
          <div>
            <p className="font-display text-lg font-semibold text-[#0F2942]">{settings.schoolName}</p>
            <p className="mt-1 text-xs text-slate-500">
              Multi-school ready ({settings.schoolId}) · AWS Amplify & Cloudflare R2 compatible codebase
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onOpenPortal}
              className="text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
            >
              Staff & Parent Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

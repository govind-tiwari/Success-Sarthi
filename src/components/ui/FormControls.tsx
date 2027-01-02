'use client';

import React, { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  CalendarStateContext,
  DateInput,
  DatePicker,
  DateRangePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  I18nProvider,
  Label,
  Popover,
  RangeCalendar,
  RangeCalendarStateContext,
  Text,
} from 'react-aria-components';
import { parseDate, type CalendarDate } from '@internationalized/date';
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';

export {
  isoDateSchema,
  isoMonthSchema,
  optionalNumberSchema,
  parseOptionalNumber,
  requiredNumberSchema,
  validateField,
  validateNumericDraft,
} from '../../lib/forms/formValidation';
import { parseOptionalNumber, validateNumericDraft } from '../../lib/forms/formValidation';

export const fieldClass =
  'min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-5 text-slate-900 shadow-xs outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-[#0F2942] focus:ring-4 focus:ring-[#0F2942]/10 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 aria-[invalid=true]:border-rose-500 aria-[invalid=true]:ring-rose-100';

export function FormField({
  label,
  required,
  error,
  hint,
  children,
  className = '',
  htmlFor,
}: {
  label: string;
  required?: boolean;
  error?: string | null;
  hint?: string;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  const content = (
    <>
      <span className="block text-xs font-semibold tracking-wide text-slate-700">
        {label}{' '}
        {required ? (
          <span className="text-rose-600" aria-hidden="true">
            *
          </span>
        ) : null}
      </span>
      {children}
      {error ? (
        <span role="alert" className="block text-xs font-medium text-rose-700">
          {error}
        </span>
      ) : hint ? (
        <span className="block text-xs text-slate-500">{hint}</span>
      ) : null}
    </>
  );
  return htmlFor ? (
    <label htmlFor={htmlFor} className={`block min-w-0 space-y-1.5 ${className}`}>
      {content}
    </label>
  ) : (
    <div className={`block min-w-0 space-y-1.5 ${className}`}>{content}</div>
  );
}

type ChangeLike = { target: { value: string } };
type NativeInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value'> & {
  value?: string | number | null;
  onChange?: (event: ChangeLike) => void;
  error?: string | null;
};

function emit(onChange: NativeInputProps['onChange'], value: string) {
  onChange?.({ target: { value } });
}

export function todayIstIso(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function parseDateValue(value: unknown): CalendarDate | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  const candidate = /^\d{4}-\d{2}$/.test(clean) ? `${clean}-01` : clean.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return null;
  try {
    return parseDate(candidate);
  } catch {
    return null;
  }
}

export function formatDateValue(
  date: CalendarDate | null,
  mode: 'date' | 'month' | 'datetime-local' = 'date',
  timePart = '',
): string {
  if (!date) return '';
  const iso = date.toString();
  if (mode === 'month') return iso.slice(0, 7);
  if (mode === 'datetime-local') return timePart ? `${iso}T${timePart}` : '';
  return iso;
}

const calendarClass =
  'max-h-[calc(100dvh-1.5rem)] w-[min(94vw,24rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl shadow-slate-900/15 outline-none sm:p-4';
const cellClass =
  'mx-auto flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-sm text-slate-700 outline-none transition hover:bg-slate-100 data-[selected]:bg-[#0F2942] data-[selected]:font-bold data-[selected]:text-white data-[selection-start]:bg-[#0F2942] data-[selection-start]:text-white data-[selection-end]:bg-[#0F2942] data-[selection-end]:text-white data-[disabled]:cursor-not-allowed data-[disabled]:text-slate-300 data-[outside-month]:text-slate-300 data-[focus-visible]:ring-2 data-[focus-visible]:ring-amber-400 data-[today]:ring-1 data-[today]:ring-[#c9973e]';
const navButtonClass =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#0F2942] outline-none transition hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-not-allowed disabled:opacity-40';
const pickerSelectClass =
  'min-h-11 min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-[#0F2942] outline-none focus:border-[#0F2942] focus:ring-4 focus:ring-[#0F2942]/10';

function CalendarChrome({ range = false }: { range?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const singleState = useContext(CalendarStateContext);
  const rangeState = useContext(RangeCalendarStateContext);
  const state = range ? rangeState : singleState;
  const focusedDate = state?.focusedDate ?? parseDate(todayIstIso());
  const currentYear = Number(todayIstIso().slice(0, 4));
  const years = Array.from({ length: 121 }, (_, index) => currentYear - 80 + index);
  if (!years.includes(focusedDate.year)) years.push(focusedDate.year);
  years.sort((a, b) => a - b);
  const monthNames = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(new Date(2024, index, 1)),
  );

  const moveFocus = (next: CalendarDate) => {
    state?.setFocusedDate(next);
  };

  const content = (
    <>
      <header className="mb-2 flex items-center gap-1.5">
        <Button slot="previous" aria-label="Previous month" className={navButtonClass}>
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_5.75rem] gap-1.5">
          <label className="sr-only" htmlFor={`${uid}-month`}>
            Month
          </label>
          <select
            id={`${uid}-month`}
            aria-label="Month"
            value={focusedDate.month}
            onChange={(event) => moveFocus(focusedDate.set({ month: Number(event.target.value) }))}
            className={pickerSelectClass}
          >
            {monthNames.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor={`${uid}-year`}>
            Year
          </label>
          <select
            id={`${uid}-year`}
            aria-label="Year"
            value={focusedDate.year}
            onChange={(event) => moveFocus(focusedDate.set({ year: Number(event.target.value) }))}
            className={pickerSelectClass}
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
        <Button slot="next" aria-label="Next month" className={navButtonClass}>
          <ChevronRight className="h-5 w-5" />
        </Button>
      </header>
      <Heading className="sr-only" />
      <CalendarGrid className="w-full table-fixed border-collapse">
        <CalendarGridHeader>
          {(day) => (
            <CalendarHeaderCell className="pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {day}
            </CalendarHeaderCell>
          )}
        </CalendarGridHeader>
        <CalendarGridBody>
          {(date) => <CalendarCell date={date} className={cellClass} />}
        </CalendarGridBody>
      </CalendarGrid>
    </>
  );
  return range ? <RangeCalendar className="w-full">{content}</RangeCalendar> : <Calendar className="w-full">{content}</Calendar>;
}

const MONTH_SHORT_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function friendlyMonthLabel(value: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value.trim());
  return match ? `${MONTH_SHORT_NAMES[Number(match[2]) - 1]} ${match[1]}` : value;
}
function renderDateSegment(segment: { type: string; text: string; value?: number; isPlaceholder?: boolean }, monthMode = false) {
  let text = segment.text;
  if (!segment.isPlaceholder && segment.type === 'month' && segment.value) {
    text = monthMode ? MONTH_SHORT_NAMES[segment.value - 1] : String(segment.value).padStart(2, '0');
  } else if (!segment.isPlaceholder && segment.type === 'day' && segment.value) {
    text = String(segment.value).padStart(2, '0');
  } else if (segment.isPlaceholder && monthMode && segment.type === 'month') {
    text = 'Mon';
  } else if (segment.isPlaceholder && segment.type === 'day') {
    text = 'DD';
  } else if (segment.isPlaceholder && segment.type === 'month') {
    text = 'MM';
  } else if (segment.isPlaceholder && segment.type === 'year') {
    text = 'YYYY';
  }
  return text;
}

export function PremiumDateInput(props: NativeInputProps & { mode?: 'date' | 'month' | 'datetime-local' }) {
  const {
    value,
    onChange,
    className = '',
    required,
    disabled,
    min,
    max,
    error,
    mode = 'date',
    'aria-label': ariaLabel,
    placeholder,
    name,
    id,
    onBlur,
    ...rest
  } = props;
  const stringValue = value == null ? '' : String(value);
  const externalDate = parseDateValue(stringValue);
  const [pendingDate, setPendingDate] = useState<CalendarDate | null>(null);
  const [pendingTime, setPendingTime] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const parsed = pendingDate ?? externalDate;
  const minDate = parseDateValue(min);
  const parsedMaxDate = parseDateValue(max);
  const maxDate = mode === 'month' && typeof max === 'string' && /^\d{4}-\d{2}$/.test(max.trim()) && parsedMaxDate
    ? parsedMaxDate.add({ months: 1 }).subtract({ days: 1 })
    : parsedMaxDate;
  const monthYearSelectId = `${useId().replace(/:/g, '')}-picker-year`;
  const [monthViewYear, setMonthViewYear] = useState((parsed ?? parseDate(todayIstIso())).year);
  useEffect(() => {
    if (isOpen && mode === 'month') setMonthViewYear((parsed ?? parseDate(todayIstIso())).year);
    // parsed identity changes on each render for some callers; opening is the sync point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode]);
  const existingTime = mode === 'datetime-local' && /T\d{2}:\d{2}/.test(stringValue) ? stringValue.slice(11, 16) : '';
  const timePart = pendingTime || existingTime;
  const label = ariaLabel || placeholder || (mode === 'month' ? 'Month' : 'Date');
  const localError =
    error ||
    (stringValue && !externalDate
      ? mode === 'month' ? 'Choose a valid month' : 'Choose a valid date'
      : null) ||
    (touched && required && !stringValue
      ? mode === 'datetime-local' && parsed
        ? 'Choose a time as well'
        : 'This field is required'
      : null);

  const commit = (date: CalendarDate | null, time = timePart) => {
    if (!date) {
      setPendingDate(null);
      setPendingTime('');
      emit(onChange, '');
      return;
    }
    if (mode === 'datetime-local' && !time) {
      setPendingDate(date);
      return;
    }
    setPendingDate(null);
    setPendingTime('');
    emit(onChange, formatDateValue(date, mode, time));
  };

  return (
    <I18nProvider locale="en-IN">
      <DatePicker
        id={id}
        aria-label={label}
        value={parsed}
        minValue={minDate ?? undefined}
        maxValue={maxDate ?? undefined}
        isRequired={required}
        isDisabled={disabled}
        isInvalid={Boolean(localError)}
        granularity="day"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onBlur={(event) => {
          setTouched(true);
          onBlur?.(event as unknown as React.FocusEvent<HTMLInputElement>);
        }}
        onChange={(date) => { commit(date); if (date && mode !== 'datetime-local') setIsOpen(false); }}
        className="block w-full min-w-0"
      >
        <Group
          className={`${fieldClass} ${className} premium-date-group ${mode === 'month' ? 'premium-month-group' : ''} flex items-center gap-1 data-[focus-within]:border-[#0F2942] data-[focus-within]:ring-4 data-[focus-within]:ring-[#0F2942]/10`}
        >
          <DateInput className="premium-date-segments flex min-w-0 flex-1 items-center gap-0.5 tabular-nums">
            {(segment) => (
              <DateSegment
                segment={segment}
                data-segment-type={segment.type}
                className="premium-date-segment rounded px-0.5 outline-none data-[placeholder]:text-slate-400 data-[focused]:bg-[#0F2942] data-[focused]:text-white"
              >
                {renderDateSegment(segment, mode === 'month')}
              </DateSegment>
            )}
          </DateInput>
          {mode === 'datetime-local' && timePart ? (
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold tabular-nums text-slate-600">
              {timePart}
            </span>
          ) : null}
          {stringValue && !required ? (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => commit(null)}
              className="premium-date-icon-button flex items-center justify-center rounded-full text-slate-400 outline-none hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <X className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
          <Button
            aria-label={`Open calendar for ${label}`}
            className="premium-date-icon-button flex items-center justify-center rounded-full bg-[#0F2942]/5 text-[#0F2942] outline-none hover:bg-[#0F2942]/10 focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Button>
        </Group>
        {localError ? (
          <Text slot="errorMessage" className="mt-1.5 block text-xs font-medium text-rose-700">
            {localError}
          </Text>
        ) : null}
        <Popover placement="bottom start" offset={8} shouldFlip className={calendarClass}>
          <Dialog className="outline-none" aria-label={`${label} calendar`}>
            {mode === 'month' ? (
              <div>
                <div className="mb-3 flex items-center gap-1.5">
                  <button type="button" aria-label="Previous year" className={navButtonClass} onClick={() => setMonthViewYear((y) => y - 1)}>
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <label className="sr-only" htmlFor={monthYearSelectId}>Year</label>
                  <select
                    id={monthYearSelectId}
                    aria-label="Year"
                    value={monthViewYear}
                    onChange={(event) => setMonthViewYear(Number(event.target.value))}
                    className={`${pickerSelectClass} flex-1 text-center`}
                  >
                    {Array.from({ length: 121 }, (_, index) => Number(todayIstIso().slice(0, 4)) - 80 + index).map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                  <button type="button" aria-label="Next year" className={navButtonClass} onClick={() => setMonthViewYear((y) => y + 1)}>
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Choose month">
                  {MONTH_SHORT_NAMES.map((name, index) => {
                    const monthValue = `${monthViewYear}-${String(index + 1).padStart(2, '0')}`;
                    const disabledMonth = Boolean(
                      (typeof min === 'string' && /^\d{4}-\d{2}$/.test(min.trim()) && monthValue < min.trim()) ||
                      (typeof max === 'string' && /^\d{4}-\d{2}$/.test(max.trim()) && monthValue > max.trim()),
                    );
                    const selected = stringValue.slice(0, 7) === monthValue;
                    return (
                      <button
                        key={name}
                        type="button"
                        disabled={disabledMonth}
                        aria-pressed={selected}
                        onClick={() => { commit(parseDate(`${monthValue}-01`)); setIsOpen(false); }}
                        className={`min-h-11 rounded-lg px-3 text-sm font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-not-allowed disabled:text-slate-300 ${selected ? 'bg-[#0F2942] text-white' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'}`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <CalendarChrome />
            )}
            {mode === 'datetime-local' ? (
              <label className="mt-2 block text-xs font-semibold text-slate-600">
                Time
                <input
                  type="time"
                  value={timePart}
                  required={required}
                  onChange={(event) => {
                    const nextTime = event.target.value;
                    setPendingTime(nextTime);
                    if (parsed && nextTime) commit(parsed, nextTime);
                  }}
                  className={`${fieldClass} mt-1`}
                />
                {!timePart ? <span className="mt-1 block font-normal text-slate-500">No time is assumed. Choose the exact time.</span> : null}
              </label>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                className="min-h-11 rounded-full px-4 text-xs font-bold text-[#0F2942] outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-amber-400"
                onClick={() => {
                  const current = parseDate(todayIstIso());
                  commit(current);
                  if (mode !== 'datetime-local' || timePart) setIsOpen(false);
                }}
              >
                {mode === 'month' ? 'This month' : 'Today'}
              </button>
              {!required ? (
                <button
                  type="button"
                  className="min-h-11 rounded-full px-4 text-xs font-semibold text-slate-500 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-amber-400"
                  onClick={() => {
                    commit(null);
                    setIsOpen(false);
                  }}
                >
                  Clear
                </button>
              ) : null}
            </div>
          </Dialog>
        </Popover>
        <input {...rest} name={name} type="hidden" value={stringValue} readOnly />
      </DatePicker>
    </I18nProvider>
  );
}

export function PremiumDateRangeInput({
  label = 'Date range',
  start,
  end,
  onChange,
  required,
  disabled,
  min,
  max,
  error,
}: {
  label?: string;
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  error?: string | null;
}) {
  const startDate = parseDateValue(start);
  const endDate = parseDateValue(end);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <I18nProvider locale="en-IN">
      <DateRangePicker
        aria-label={label}
        value={startDate && endDate ? { start: startDate, end: endDate } : null}
        minValue={parseDateValue(min) ?? undefined}
        maxValue={parseDateValue(max) ?? undefined}
        isRequired={required}
        isDisabled={disabled}
        isInvalid={Boolean(error)}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onChange={(range) => onChange(range?.start.toString() ?? '', range?.end.toString() ?? '')}
        className="block w-full min-w-0"
      >
        <Label className="mb-1.5 block text-xs font-semibold text-slate-700">
          {label}
          {required ? ' *' : ''}
        </Label>
        <Group className={`${fieldClass} premium-date-group flex items-center gap-1`}>
          <DateInput slot="start" className="premium-date-segments flex min-w-0 flex-1">
            {(segment) => (
              <DateSegment
                segment={segment}
                className="premium-date-segment rounded px-0.5 outline-none data-[placeholder]:text-slate-400 data-[focused]:bg-[#0F2942] data-[focused]:text-white"
              >
                {renderDateSegment(segment)}
              </DateSegment>
            )}
          </DateInput>
          <span aria-hidden="true" className="shrink-0 text-slate-400">
            to
          </span>
          <DateInput slot="end" className="premium-date-segments flex min-w-0 flex-1">
            {(segment) => (
              <DateSegment
                segment={segment}
                className="premium-date-segment rounded px-0.5 outline-none data-[placeholder]:text-slate-400 data-[focused]:bg-[#0F2942] data-[focused]:text-white"
              >
                {renderDateSegment(segment)}
              </DateSegment>
            )}
          </DateInput>
          {(start || end) && !required ? (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => onChange('', '')}
              className="premium-date-icon-button flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
          <Button
            aria-label={`Open calendar for ${label}`}
            className="premium-date-icon-button flex items-center justify-center rounded-full bg-[#0F2942]/5 text-[#0F2942] outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Button>
        </Group>
        {error ? (
          <Text slot="errorMessage" className="mt-1.5 block text-xs font-medium text-rose-700">
            {error}
          </Text>
        ) : null}
        <Popover placement="bottom start" offset={8} shouldFlip className={calendarClass}>
          <Dialog className="outline-none" aria-label={`${label} calendar`}>
            <CalendarChrome range />
            <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                className="min-h-11 rounded-full px-4 text-xs font-bold text-[#0F2942] hover:bg-slate-100"
                onClick={() => {
                  const current = parseDate(todayIstIso()).toString();
                  onChange(current, current);
                  setIsOpen(false);
                }}
              >
                Today
              </button>
              {!required ? (
                <button
                  type="button"
                  className="min-h-11 rounded-full px-4 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                  onClick={() => {
                    onChange('', '');
                    setIsOpen(false);
                  }}
                >
                  Clear
                </button>
              ) : null}
            </div>
          </Dialog>
        </Popover>
      </DateRangePicker>
    </I18nProvider>
  );
}

export function PremiumNumberInput(props: NativeInputProps & { allowDecimal?: boolean; allowNegative?: boolean }) {
  const {
    value,
    onChange,
    className = '',
    error,
    allowDecimal = true,
    allowNegative = false,
    min,
    max,
    required,
    onBlur,
    onFocus,
    id,
    ...rest
  } = props;
  const external = value == null ? '' : String(value);
  const [draft, setDraft] = useState(external);
  const [previousExternal, setPreviousExternal] = useState(external);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const errorId = `${id ?? generatedId}-error`;

  // Sync genuine external resets, but never overwrite a draft while the user is
  // editing. This is what stops a parent's old `Number('') || 0` conversion
  // from immediately putting 0/1/10/100 back into a cleared field.
  if (external !== previousExternal) {
    setPreviousExternal(external);
    if (!focused && !(touched && required && draft === '')) setDraft(external);
  }

  const localError = touched
    ? validateNumericDraft(draft, { required, min, max, allowDecimal, allowNegative })
    : null;
  const shownError = error || localError;

  useEffect(() => {
    inputRef.current?.setCustomValidity(shownError ?? '');
  }, [shownError]);

  return (
    <>
      <input
        {...rest}
        ref={inputRef}
        id={id}
        type="text"
        inputMode={allowDecimal ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={draft}
        min={min}
        max={max}
        required={required}
        aria-invalid={Boolean(shownError)}
        aria-describedby={shownError ? errorId : rest['aria-describedby']}
        onInvalid={() => setTouched(true)}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          setTouched(true);
          const parsed = parseOptionalNumber(draft);
          if (parsed !== null && !validateNumericDraft(draft, { required, min, max, allowDecimal, allowNegative })) {
            setDraft(String(parsed));
          }
          onBlur?.(event);
        }}
        onChange={(event) => {
          const next = event.target.value.replace(/,/g, '').trimStart();
          const pattern = allowDecimal
            ? allowNegative
              ? /^-?\d*(\.\d*)?$/
              : /^\d*(\.\d*)?$/
            : allowNegative
              ? /^-?\d*$/
              : /^\d*$/;
          if (next === '' || next === '-' || pattern.test(next)) {
            setDraft(next);
            emit(onChange, next);
          }
        }}
        className={`${fieldClass} tabular-nums ${className}`}
      />
      {shownError ? (
        <span id={errorId} role="alert" className="mt-1.5 block text-xs font-medium text-rose-700">
          {shownError}
        </span>
      ) : null}
    </>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  keywords?: string;
}

export function SearchableSelect({
  label,
  value,
  options,
  onChange,
  required,
  disabled,
  error,
  placeholder = 'Select',
  multiple = false,
  values = [],
  onValuesChange,
  clearable = false,
}: {
  label: string;
  value?: string;
  options: SelectOption[];
  onChange?: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  error?: string | null;
  placeholder?: string;
  multiple?: boolean;
  values?: string[];
  onValuesChange?: (values: string[]) => void;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [touched, setTouched] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      `${option.label} ${option.group ?? ''} ${option.keywords ?? ''}`.toLowerCase().includes(needle),
    );
  }, [options, query]);
  const selectedLabel = multiple
    ? values.length
      ? `${values.length} selected`
      : placeholder
    : options.find((option) => option.value === value)?.label ?? placeholder;
  const localError =
    error || (touched && required && (multiple ? values.length === 0 : !value) ? 'This field is required' : null);

  const close = (restoreFocus = true) => {
    setOpen(false);
    setQuery('');
    setTouched(true);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    setActiveIndex(Math.max(0, filtered.findIndex((option) => !option.disabled)));
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
    };
    // filtered is intentionally read only when the popup opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const choose = (option: SelectOption) => {
    if (option.disabled) return;
    if (multiple) {
      onValuesChange?.(values.includes(option.value) ? values.filter((item) => item !== option.value) : [...values, option.value]);
    } else {
      onChange?.(option.value);
      close();
    }
  };

  const moveActive = (direction: 1 | -1) => {
    if (!filtered.length) return;
    let next = activeIndex;
    for (let attempts = 0; attempts < filtered.length; attempts += 1) {
      next = (next + direction + filtered.length) % filtered.length;
      if (!filtered[next]?.disabled) break;
    }
    setActiveIndex(next);
    document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' });
  };

  let lastGroup: string | undefined;
  return (
    <div ref={rootRef} className="relative min-w-0">
      <span id={`${id}-label`} className="mb-1.5 block text-xs font-semibold text-slate-700">
        {label}
        {required ? ' *' : ''}
      </span>
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-labelledby={`${id}-label`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={Boolean(localError)}
          onClick={() => (open ? close(false) : setOpen(true))}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
            }
          }}
          className={`${fieldClass} flex items-center justify-between gap-2 pr-11 text-left`}
        >
          <span className="min-w-0 truncate">{selectedLabel}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
        {clearable && !required && (multiple ? values.length > 0 : Boolean(value)) ? (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => (multiple ? onValuesChange?.([]) : onChange?.(''))}
            className="absolute right-9 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="absolute z-50 mt-2 max-h-[min(26rem,calc(100dvh-2rem))] w-full min-w-[min(18rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
          <label className="flex items-center gap-2 border-b border-slate-100 px-3">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  close();
                } else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveActive(1);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveActive(-1);
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  setActiveIndex(0);
                } else if (event.key === 'End') {
                  event.preventDefault();
                  setActiveIndex(Math.max(0, filtered.length - 1));
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  const option = filtered[activeIndex];
                  if (option) choose(option);
                }
              }}
              placeholder="Search…"
              aria-label={`Search ${label}`}
              aria-controls={`${id}-listbox`}
              aria-activedescendant={filtered[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>
          <div id={`${id}-listbox`} role="listbox" aria-multiselectable={multiple || undefined} className="max-h-72 overflow-y-auto p-1.5">
            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500">No matches</p>
            ) : (
              filtered.map((option, index) => {
                const selected = multiple ? values.includes(option.value) : value === option.value;
                const showGroup = option.group && option.group !== lastGroup;
                lastGroup = option.group;
                return (
                  <React.Fragment key={`${option.group ?? ''}-${option.value}`}>
                    {showGroup ? (
                      <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">{option.group}</p>
                    ) : null}
                    <button
                      id={`${id}-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={option.disabled}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(option)}
                      className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm outline-none disabled:opacity-40 ${
                        index === activeIndex ? 'bg-slate-100' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className="min-w-0 truncate">{option.label}</span>
                      {selected ? <Check className="h-4 w-4 shrink-0 text-emerald-600" /> : null}
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>
          {multiple ? (
            <div className="border-t border-slate-100 p-2">
              <button type="button" onClick={() => close()} className="min-h-11 w-full rounded-lg bg-[#0F2942] px-4 text-sm font-semibold text-white">
                Done
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {localError ? (
        <span role="alert" className="mt-1.5 block text-xs font-medium text-rose-700">
          {localError}
        </span>
      ) : null}
    </div>
  );
}

export function PremiumSelect(props: React.SelectHTMLAttributes<HTMLSelectElement> & { error?: string | null }) {
  const { className = '', error, children, ...rest } = props;
  return (
    <>
      <select {...rest} aria-invalid={Boolean(error)} className={`${fieldClass} appearance-none pr-10 ${className}`}>
        {children}
      </select>
      {error ? (
        <span role="alert" className="mt-1.5 block text-xs font-medium text-rose-700">
          {error}
        </span>
      ) : null}
    </>
  );
}


export const PHONE_COUNTRIES = [
  { code: '+91', label: 'India (+91)', nationalLength: 10 },
] as const;

export function isUnsupportedPhoneValue(value: string): boolean {
  let clean = value.trim().replace(/[\s().-]/g, '');
  if (!clean) return false;
  if (clean.startsWith('00')) clean = `+${clean.slice(2)}`;
  return clean.startsWith('+') && !clean.startsWith('+91');
}

export function splitPhoneValue(value: string): { countryCode: string; national: string; unsupported: boolean } {
  let clean = value.trim().replace(/[\s().-]/g, '');
  if (clean.startsWith('00')) clean = `+${clean.slice(2)}`;
  if (isUnsupportedPhoneValue(value)) {
    return { countryCode: '+91', national: '', unsupported: true };
  }
  if (clean.startsWith('+91')) {
    let national = clean.slice(3).replace(/[^\d]/g, '');
    // Repair duplicated prefixes such as +91 91XXXXXXXXXX or +91 0XXXXXXXXXX.
    if (national.length === 12 && national.startsWith('91')) national = national.slice(2);
    if (national.length === 11 && national.startsWith('0')) national = national.slice(1);
    return { countryCode: '+91', national: national.slice(0, 10), unsupported: false };
  }
  let digits = clean.replace(/[^\d]/g, '');
  // Pasted Indian numbers may arrive as 91XXXXXXXXXX or 0XXXXXXXXXX.
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return { countryCode: '+91', national: digits.slice(0, 10), unsupported: false };
}

export function formatPhoneValue(countryCode: string, national: string): string {
  void countryCode;
  const digits = national.replace(/[^\d]/g, '').slice(0, 10);
  if (!digits) return '';
  const grouped = digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
  return `+91 ${grouped}`;
}

export function validatePhoneValue(value: string, required = false): string | null {
  if (!value.trim()) return required ? 'Phone number is required' : null;
  if (isUnsupportedPhoneValue(value)) return 'Only Indian +91 mobile numbers are supported';
  const { national } = splitPhoneValue(value);
  if (national.length !== 10) return 'Enter a valid 10-digit Indian mobile number';
  if (!/^[6-9]/.test(national)) return 'Indian mobile numbers start with 6, 7, 8 or 9';
  return null;
}

export function PhoneInput(props: NativeInputProps & { showError?: boolean }) {
  const { value, onChange, className = '', required, disabled, error, id, name, placeholder, 'aria-label': ariaLabel, showError = true, onBlur, ...rest } = props;
  const raw = value == null ? '' : String(value);
  const parsed = splitPhoneValue(raw);
  const [touched, setTouched] = useState(false);
  const localError = error || (parsed.unsupported ? validatePhoneValue(raw, Boolean(required)) : touched ? validatePhoneValue(raw, Boolean(required)) : null);
  const cleanPlaceholder = !placeholder || placeholder.includes('+91') || placeholder.length > 16 ? '98765 43210' : placeholder;
  const displayValue = parsed.unsupported
    ? raw
    : parsed.national.length > 5
      ? `${parsed.national.slice(0, 5)} ${parsed.national.slice(5)}`
      : parsed.national;
  return (
    <span className="block min-w-0 flex-1">
      <span className={`${fieldClass} ${className} flex min-w-0 items-center gap-2 focus-within:border-[#0F2942] focus-within:ring-4 focus-within:ring-[#0F2942]/10 ${localError ? 'border-rose-500 ring-rose-100' : ''}`}>
        <span aria-hidden="true" className="shrink-0 border-r border-slate-200 pr-2 font-semibold tabular-nums text-slate-700">+91</span>
        <input
          {...rest}
          id={id}
          name={name}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          aria-label={ariaLabel || 'Indian mobile number'}
          aria-invalid={Boolean(localError)}
          required={required}
          disabled={disabled}
          value={displayValue}
          placeholder={cleanPlaceholder}
          onBlur={(event) => { setTouched(true); onBlur?.(event); }}
          onChange={(event) => {
            const nextRaw = event.target.value;
            if (isUnsupportedPhoneValue(nextRaw)) {
              // Preserve what was entered so validation can explain it; never
              // silently convert a non-Indian number into a fake +91 number.
              emit(onChange, nextRaw.trim());
              return;
            }
            const next = splitPhoneValue(nextRaw);
            emit(onChange, formatPhoneValue('+91', next.national));
          }}
          className="min-w-0 flex-1 bg-transparent tabular-nums outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:text-slate-500"
        />
      </span>
      {showError && localError ? <span role="alert" className="mt-1.5 block text-xs font-medium text-rose-700">{localError}</span> : null}
    </span>
  );
}

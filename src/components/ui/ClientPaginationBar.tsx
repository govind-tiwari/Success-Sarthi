'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface UseClientPaginationResult<T> {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  pageItems: T[];
  setPage: React.Dispatch<React.SetStateAction<number>>;
  setPageSize: (size: number) => void;
  prevPage: () => void;
  nextPage: () => void;
}

export function useClientPagination<T>(
  items: readonly T[],
  defaultPageSize = 25,
  resetKey?: string | number
): UseClientPaginationResult<T> {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(defaultPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  useEffect(() => {
    setPage((prev) => (prev > totalPages ? totalPages : prev < 1 ? 1 : prev));
  }, [totalPages]);

  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * pageSize;
  const endIndex = Math.min(totalItems, startIndex + pageSize);

  const pageItems = useMemo(
    () => items.slice(startIndex, endIndex) as T[],
    [items, startIndex, endIndex]
  );

  const setPageSize = (size: number) => {
    setPageSizeState(size);
    setPage(1);
  };

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    pageItems,
    setPage,
    setPageSize,
    prevPage: () => setPage((p) => Math.max(1, p - 1)),
    nextPage: () => setPage((p) => Math.min(totalPages, p + 1)),
  };
}

export interface ClientPaginationBarProps {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  label?: string;
  pageSizeOptions?: number[];
  onPageSizeChange: (size: number) => void;
  onPrev: () => void;
  onNext: () => void;
  className?: string;
}

export const ClientPaginationBar: React.FC<ClientPaginationBarProps> = ({
  page,
  pageSize,
  totalItems,
  totalPages,
  startIndex,
  endIndex,
  label = 'entries',
  pageSizeOptions = [10, 25, 50, 100],
  onPageSizeChange,
  onPrev,
  onNext,
  className = '',
}) => {
  if (totalItems === 0) return null;

  const displayStart = startIndex + 1;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-[11px] text-slate-600 ${className}`}
    >
      <span className="tabular-nums">
        Showing <strong className="font-medium text-slate-900">{displayStart}</strong>–
        <strong className="font-medium text-slate-900">{endIndex}</strong> of{' '}
        <strong className="font-medium text-slate-900">{totalItems}</strong> {label}
      </span>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-slate-500">
          <span>Rows</span>
          <select
            aria-label={`Rows per page for ${label}`}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <span className="tabular-nums text-slate-500">
          Page {page} / {totalPages}
        </span>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={onPrev}
            disabled={page <= 1}
            aria-label={`Previous page of ${label}`}
            className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <ChevronLeft className="h-3 w-3" aria-hidden="true" />
            Prev
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={page >= totalPages}
            aria-label={`Next page of ${label}`}
            className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            Next
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

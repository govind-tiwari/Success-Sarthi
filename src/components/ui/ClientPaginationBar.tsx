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
      className={`flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/90 bg-slate-50/80 px-4 py-3 text-xs text-slate-600 ${className}`}
    >
      <span className="tabular-nums">
        Showing <strong className="font-semibold text-slate-900">{displayStart}</strong>–
        <strong className="font-semibold text-slate-900">{endIndex}</strong> of{' '}
        <strong className="font-semibold text-slate-900">{totalItems}</strong> {label}
      </span>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="inline-flex items-center gap-1.5 text-slate-500">
          <span>Rows</span>
          <select
            aria-label={`Rows per page for ${label}`}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F2942]"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <span className="tabular-nums text-slate-500">
          Page <strong className="font-semibold text-slate-800">{page}</strong> / {totalPages}
        </span>

        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={onPrev}
            disabled={page <= 1}
            aria-label={`Previous page of ${label}`}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-[background-color,border-color,color] duration-150 hover:border-slate-300 hover:bg-slate-100 hover:text-[#0F2942] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Prev
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={page >= totalPages}
            aria-label={`Next page of ${label}`}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-[background-color,border-color,color] duration-150 hover:border-slate-300 hover:bg-slate-100 hover:text-[#0F2942] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

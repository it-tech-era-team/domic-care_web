'use client';

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PaymentFaqItem } from '@/lib/payments-faqs';

export type { PaymentFaqItem } from '@/lib/payments-faqs';
export {
  FAMILY_PAYMENT_FAQS,
  CAREGIVER_PAYMENT_FAQS,
  ADMIN_WALLET_FAQS,
} from '@/lib/payments-faqs';

interface PaymentsFaqAccordionProps {
  items: PaymentFaqItem[];
  showAudienceFilter?: boolean;
  defaultOpenFirst?: boolean;
  compact?: boolean;
}

export default function PaymentsFaqAccordion({
  items,
  showAudienceFilter = false,
  defaultOpenFirst = false,
  compact = false,
}: PaymentsFaqAccordionProps) {
  const [filter, setFilter] = useState<'all' | 'family' | 'caregiver'>('all');
  const [openId, setOpenId] = useState<string | null>(defaultOpenFirst ? items[0]?.id ?? null : null);

  const visibleItems =
    showAudienceFilter && filter !== 'all'
      ? items.filter((item) => item.audience === filter)
      : items;

  return (
    <div className="space-y-4">
      {showAudienceFilter && (
        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'all', label: `All (${items.length})` },
            { id: 'family', label: `Families (${items.filter((i) => i.audience === 'family').length})` },
            { id: 'caregiver', label: `Caregivers (${items.filter((i) => i.audience === 'caregiver').length})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setOpenId(null);
              }}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                filter === tab.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {visibleItems.map((item) => {
          const isOpen = openId === item.id;
          return (
            <div key={item.id}>
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? null : item.id)}
                className={`flex w-full items-center justify-between gap-4 text-left transition hover:bg-slate-50 cursor-pointer ${
                  compact ? 'px-4 py-3' : 'px-5 py-4'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {showAudienceFilter && (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                        item.audience === 'family'
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      {item.audience}
                    </span>
                  )}
                  <span className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-slate-900`}>
                    {item.question}
                  </span>
                </div>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                    isOpen ? 'rotate-180 text-blue-600' : ''
                  }`}
                />
              </button>
              {isOpen && (
                <div
                  className={`${
                    compact ? 'px-4 pb-3.5 text-xs' : 'px-5 pb-4 text-sm'
                  } text-slate-600 leading-relaxed bg-slate-50/50`}
                >
                  {item.answer}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

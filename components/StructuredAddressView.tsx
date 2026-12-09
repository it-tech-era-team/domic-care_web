'use client';

import React from 'react';
import { MapPin } from 'lucide-react';
import { parseStructuredAddress } from '@/lib/address';

interface StructuredAddressViewProps {
  address?: string | null;
  city?: string | null;
  country?: string | null;
  variant?: 'compact' | 'detailed';
  className?: string;
}

export default function StructuredAddressView({
  address,
  city,
  country,
  variant = 'compact',
  className = '',
}: StructuredAddressViewProps) {
  const parsed = parseStructuredAddress(address);

  const items: Array<{ label: string; value: string }> = [];
  const streetCombined = [parsed.street, parsed.streetNumber ? `No. ${parsed.streetNumber}` : '']
    .filter(Boolean)
    .join(', ');

  if (streetCombined) items.push({ label: 'Street / No.', value: streetCombined });
  if (parsed.building) items.push({ label: 'Building', value: parsed.building });
  if (parsed.floor || parsed.apartment) {
    const unit = [
      parsed.floor ? `Floor ${parsed.floor}` : '',
      parsed.apartment ? `Apt ${parsed.apartment}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    items.push({ label: 'Floor / Apt', value: unit });
  }
  if (parsed.area) items.push({ label: 'Area', value: parsed.area });
  const resolvedCity = parsed.city || (city || '').trim();
  if (resolvedCity) items.push({ label: 'City', value: resolvedCity });
  if (parsed.region) items.push({ label: 'Region', value: parsed.region });
  const resolvedCountry = parsed.country || (country || '').trim();
  if (resolvedCountry) items.push({ label: 'Country', value: resolvedCountry });

  if (items.length === 0) {
    if (!address) return <span className={`text-xs text-slate-400 ${className}`}>Location not specified</span>;
    return (
      <span className={`inline-flex items-start gap-1.5 text-xs text-slate-600 ${className}`}>
        <MapPin className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
        <span>{address}</span>
      </span>
    );
  }

  if (variant === 'detailed') {
    return (
      <div className={`grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 ${className}`}>
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
              {item.label}
            </span>
            <span className="block text-xs font-bold text-slate-800 break-words">
              {item.value}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <MapPin className="h-3.5 w-3.5 text-blue-600 shrink-0" />
      {items.map((item) => (
        <span
          key={item.label}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
        >
          <span className="font-bold text-slate-500">{item.label}:</span>
          <span className="font-semibold text-slate-800">{item.value}</span>
        </span>
      ))}
    </div>
  );
}

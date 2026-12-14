'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, Phone } from 'lucide-react';
import { COUNTRY_CALLING_CODES, CountryCallingCode, normalizePhoneE164 } from '@/lib/validation';

interface InternationalPhoneInputProps {
  id?: string;
  value: string; // E.164 or raw phone string
  onChange: (e164OrRaw: string) => void;
  defaultCountryCode?: string; // ISO-2 e.g. 'BG'
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

export default function InternationalPhoneInput({
  id,
  value,
  onChange,
  defaultCountryCode = 'BG',
  required = false,
  disabled = false,
  placeholder = '88 123 4567',
  className = '',
}: InternationalPhoneInputProps) {
  const initialCountry = useMemo(() => {
    if (value?.startsWith('+')) {
      const sorted = [...COUNTRY_CALLING_CODES].sort((a, b) => b.dialCode.length - a.dialCode.length);
      const matched = sorted.find((c) => value.startsWith(c.dialCode));
      if (matched) return matched;
    }
    return (
      COUNTRY_CALLING_CODES.find((c) => c.code === defaultCountryCode) ||
      COUNTRY_CALLING_CODES[0]
    );
  }, [defaultCountryCode]);

  const [selectedCountry, setSelectedCountry] = useState<CountryCallingCode>(initialCountry);
  const [localNumber, setLocalNumber] = useState<string>(() => {
    if (value?.startsWith(initialCountry.dialCode)) {
      return value.slice(initialCountry.dialCode.length);
    }
    return value?.replace(/^\+/, '') || '';
  });
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>(value || '');

  useEffect(() => {
    const incoming = (value || '').trim();
    if (incoming === lastEmittedRef.current) return;
    lastEmittedRef.current = incoming;
    if (!incoming) {
      setLocalNumber('');
      return;
    }
    if (incoming.startsWith('+')) {
      const sorted = [...COUNTRY_CALLING_CODES].sort((a, b) => b.dialCode.length - a.dialCode.length);
      const matched = sorted.find((c) => incoming.startsWith(c.dialCode));
      if (matched) {
        setSelectedCountry(matched);
        setLocalNumber(incoming.slice(matched.dialCode.length));
        return;
      }
    }
    setLocalNumber(incoming.replace(/^\+/, ''));
  }, [value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return COUNTRY_CALLING_CODES;
    return COUNTRY_CALLING_CODES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [search]);

  const emitNormalized = (country: CountryCallingCode, local: string) => {
    if (!local.trim()) {
      lastEmittedRef.current = '';
      onChange('');
      return;
    }
    const res = normalizePhoneE164(local, country.dialCode);
    lastEmittedRef.current = res.e164;
    onChange(res.e164);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex items-stretch rounded-2xl border border-slate-200 bg-slate-50 focus-within:border-blue-600 focus-within:bg-white transition-all">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDropdownOpen((o) => !o)}
          className="flex items-center gap-1.5 px-3 py-2.5 border-r border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-100 rounded-l-2xl cursor-pointer shrink-0"
          aria-label="Select country calling code"
        >
          <span className="text-base leading-none">{selectedCountry.flag}</span>
          <span>{selectedCountry.dialCode}</span>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        </button>

        <div className="relative flex-1 flex items-center">
          <Phone className="ml-3 h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            id={id}
            type="tel"
            required={required}
            disabled={disabled}
            autoComplete="tel-national"
            value={localNumber}
            onChange={(e) => {
              const next = e.target.value;
              setLocalNumber(next);
              emitNormalized(selectedCountry, next);
            }}
            placeholder={placeholder}
            className="w-full bg-transparent px-2.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none"
          />
        </div>
      </div>

      {dropdownOpen && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 flex items-center gap-2 bg-slate-50">
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search country or dial code..."
              autoFocus
              className="w-full bg-transparent text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none"
            />
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
            {filteredCountries.length === 0 ? (
              <p className="p-3 text-center text-xs text-slate-400">No matching country</p>
            ) : (
              filteredCountries.map((c) => (
                <button
                  key={`${c.code}-${c.dialCode}`}
                  type="button"
                  onClick={() => {
                    setSelectedCountry(c);
                    setDropdownOpen(false);
                    setSearch('');
                    emitNormalized(c, localNumber);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 text-xs hover:bg-blue-50 cursor-pointer ${
                    c.code === selectedCountry.code ? 'bg-blue-50/70 font-extrabold text-blue-700' : 'text-slate-700 font-semibold'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="text-base">{c.flag}</span>
                    <span>{c.name}</span>
                  </span>
                  <span className="text-slate-500 font-mono">{c.dialCode}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import React from 'react';
import { Check, Circle } from 'lucide-react';
import { validatePasswordStrength } from '@/lib/validation';

export default function PasswordStrengthRules({ password }: { password: string }) {
  const { rules } = validatePasswordStrength(password);
  const items = [
    { ok: rules.minLength, label: '8+ chars' },
    { ok: rules.hasUpper, label: 'Uppercase (A-Z)' },
    { ok: rules.hasLower, label: 'Lowercase (a-z)' },
    { ok: rules.hasNumber, label: 'Number (0-9)' },
    { ok: rules.hasSpecial, label: 'Special (!@#$)' },
  ];

  return (
    <div className="flex flex-wrap gap-1.5 pt-1.5">
      {items.map((item) => (
        <span
          key={item.label}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border transition-colors ${
            item.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-slate-200 bg-slate-50 text-slate-500'
          }`}
        >
          {item.ok ? <Check className="h-3 w-3 text-emerald-600" /> : <Circle className="h-2.5 w-2.5 text-slate-400" />}
          {item.label}
        </span>
      ))}
    </div>
  );
}

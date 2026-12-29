'use client';

import React from 'react';
import { HeartHandshake, ShieldAlert, Phone, ClipboardList } from 'lucide-react';
import { CareRecipientSnapshot } from '@/lib/care-recipient';

const MOBILITY_LABELS: Record<string, string> = {
  independent: 'Independent',
  assisted: 'Assisted Walking',
  wheelchair: 'Wheelchair',
  bedridden: 'Bedridden',
};

export default function CareRecipientSummaryCard({
  recipient,
}: {
  recipient?: CareRecipientSnapshot | null;
}) {
  if (!recipient || !recipient.fullName) return null;

  return (
    <div className="w-full rounded-2xl border border-blue-100 bg-blue-50/60 p-3.5 space-y-2 text-xs break-words">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="inline-flex items-start gap-1.5 font-extrabold text-blue-900 min-w-0">
          <HeartHandshake className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
          <span className="break-words">Care Recipient: {recipient.fullName}</span>
        </div>
        <span className="rounded-full bg-white border border-blue-200 px-2.5 py-0.5 text-[10.5px] font-bold text-blue-700 whitespace-normal break-words">
          {recipient.relationship}
          {recipient.age !== null && recipient.age !== undefined ? ` • ${recipient.age} yrs` : ''} •{' '}
          {MOBILITY_LABELS[recipient.mobilityLevel] || recipient.mobilityLevel}
        </span>
      </div>

      {recipient.allergies && (
        <div className="flex items-start gap-1.5 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700 whitespace-normal break-words">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span className="break-words">Allergies: {recipient.allergies}</span>
        </div>
      )}

      {recipient.medicalNotes && (
        <p className="text-[11.5px] text-slate-700 whitespace-normal break-words leading-relaxed">
          <strong className="text-slate-900">Medical:</strong> {recipient.medicalNotes}
        </p>
      )}

      {recipient.carePlan && (
        <p className="text-[11.5px] text-slate-700 flex items-start gap-1.5 whitespace-normal break-words leading-relaxed">
          <ClipboardList className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
          <span className="break-words">
            <strong className="text-slate-900">Care Plan:</strong> {recipient.carePlan}
          </span>
        </p>
      )}

      {(recipient.emergencyContactName || recipient.emergencyContactPhone) && (
        <p className="text-[11.5px] font-semibold text-slate-700 flex items-start gap-1.5 whitespace-normal break-words">
          <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
          <span className="break-words">
            Emergency:{' '}
            {[recipient.emergencyContactName, recipient.emergencyContactPhone].filter(Boolean).join(' • ')}
          </span>
        </p>
      )}
    </div>
  );
}

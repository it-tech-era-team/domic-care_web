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
    <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 space-y-1.5 max-w-xl text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1.5 font-extrabold text-blue-900">
          <HeartHandshake className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          <span>Care Recipient: {recipient.fullName}</span>
        </div>
        <span className="rounded-full bg-white border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-700">
          {recipient.relationship}
          {recipient.age !== null && recipient.age !== undefined ? ` • ${recipient.age} yrs` : ''} •{' '}
          {MOBILITY_LABELS[recipient.mobilityLevel] || recipient.mobilityLevel}
        </span>
      </div>

      {recipient.allergies && (
        <div className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-700">
          <ShieldAlert className="h-3 w-3 shrink-0" />
          <span>Allergies: {recipient.allergies}</span>
        </div>
      )}

      {recipient.medicalNotes && (
        <p className="text-[11px] text-slate-700">
          <strong className="text-slate-900">Medical:</strong> {recipient.medicalNotes}
        </p>
      )}

      {recipient.carePlan && (
        <p className="text-[11px] text-slate-700 flex items-start gap-1">
          <ClipboardList className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
          <span>
            <strong className="text-slate-900">Care Plan:</strong> {recipient.carePlan}
          </span>
        </p>
      )}

      {(recipient.emergencyContactName || recipient.emergencyContactPhone) && (
        <p className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
          <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
          <span>
            Emergency:{' '}
            {[recipient.emergencyContactName, recipient.emergencyContactPhone].filter(Boolean).join(' • ')}
          </span>
        </p>
      )}
    </div>
  );
}

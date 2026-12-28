'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { HeartHandshake, Plus, Pencil, Trash2, Loader2, X, ShieldAlert, Phone, Star } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';

export interface CareRecipientItem {
  id: string;
  fullName: string;
  relationship: string;
  age: number | null;
  mobilityLevel: 'independent' | 'assisted' | 'wheelchair' | 'bedridden';
  medicalNotes: string;
  allergies: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  carePlan: string;
  isDefault: boolean;
}

const MOBILITY_LABELS: Record<CareRecipientItem['mobilityLevel'], string> = {
  independent: 'Independent',
  assisted: 'Assisted Walking',
  wheelchair: 'Wheelchair',
  bedridden: 'Bedridden',
};

const EMPTY_FORM = {
  fullName: '',
  relationship: 'Mother',
  age: '',
  mobilityLevel: 'independent' as CareRecipientItem['mobilityLevel'],
  medicalNotes: '',
  allergies: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  carePlan: '',
  isDefault: false,
};

export default function CareRecipientsCard() {
  const [recipients, setRecipients] = useState<CareRecipientItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const loadRecipients = useCallback(async () => {
    try {
      const res = await fetch('/api/care-recipients', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setRecipients(json.recipients || []);
      }
    } catch {
      // Ignore transient load error
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecipients();
  }, [loadRecipients]);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, isDefault: recipients.length === 0 });
    setError('');
    setIsModalOpen(true);
  };

  const openEdit = (item: CareRecipientItem) => {
    setEditingId(item.id);
    setForm({
      fullName: item.fullName,
      relationship: item.relationship,
      age: item.age !== null ? String(item.age) : '',
      mobilityLevel: item.mobilityLevel,
      medicalNotes: item.medicalNotes,
      allergies: item.allergies,
      emergencyContactName: item.emergencyContactName,
      emergencyContactPhone: item.emergencyContactPhone,
      carePlan: item.carePlan,
      isDefault: item.isDefault,
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || isSaving) return;
    setIsSaving(true);
    setError('');

    try {
      const url = editingId ? `/api/care-recipients/${editingId}` : '/api/care-recipients';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          relationship: form.relationship.trim() || 'Family Member',
          age: form.age.trim() ? Number(form.age) : null,
          mobilityLevel: form.mobilityLevel,
          medicalNotes: form.medicalNotes.trim(),
          allergies: form.allergies.trim(),
          emergencyContactName: form.emergencyContactName.trim(),
          emergencyContactPhone: form.emergencyContactPhone.trim(),
          carePlan: form.carePlan.trim(),
          isDefault: form.isDefault,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        setError(json?.error?.message || json?.error || 'Could not save care recipient.');
        return;
      }
      setIsModalOpen(false);
      await loadRecipients();
    } catch {
      setError('Network error while saving care recipient.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/care-recipients/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setRecipients((prev) => prev.filter((r) => r.id !== id));
      }
    } catch {}
  };

  return (
    <>
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
              <HeartHandshake className="h-4.5 w-4.5 text-blue-600" />
              Care Recipient Profiles
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Save details about the person receiving care (age, mobility, allergies, emergency contact, care plan) to attach in 1 click when booking.
            </p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Recipient
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-4">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Loading care recipients...</span>
          </div>
        ) : recipients.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center space-y-2">
            <p className="text-xs font-bold text-slate-700">No care recipient profiles saved yet</p>
            <p className="text-[11px] text-slate-500">
              Add your loved one&apos;s health notes, mobility level, and emergency contact so caregivers arrive fully prepared.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {recipients.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-slate-900">{item.fullName}</span>
                      {item.isDefault && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold text-blue-700">
                          <Star className="h-2.5 w-2.5 fill-blue-600" />
                          Default
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                      {item.relationship}
                      {item.age !== null ? ` • ${item.age} yrs` : ''} • {MOBILITY_LABELS[item.mobilityLevel]}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-blue-600 cursor-pointer"
                      title="Edit recipient"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-rose-600 cursor-pointer"
                      title="Remove recipient"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {item.allergies && (
                  <div className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2 py-1 text-[11px] font-bold text-rose-700">
                    <ShieldAlert className="h-3 w-3 shrink-0" />
                    <span>Allergies: {item.allergies}</span>
                  </div>
                )}

                {item.medicalNotes && (
                  <p className="text-[11px] text-slate-600 line-clamp-2">
                    <span className="font-bold text-slate-800">Medical:</span> {item.medicalNotes}
                  </p>
                )}

                {item.carePlan && (
                  <p className="text-[11px] text-slate-600 line-clamp-2">
                    <span className="font-bold text-slate-800">Care Plan:</span> {item.carePlan}
                  </p>
                )}

                {(item.emergencyContactName || item.emergencyContactPhone) && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 pt-1 border-t border-slate-200/70">
                    <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
                    <span>
                      Emergency: {[item.emergencyContactName, item.emergencyContactPhone].filter(Boolean).join(' • ')}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {isModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-black text-slate-900">
                  {editingId ? 'Edit Care Recipient' : 'Add Care Recipient'}
                </h3>
                <button
                  type="button"
                  onClick={() => !isSaving && setIsModalOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      placeholder="e.g. Elena Georgieva"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Relationship</label>
                    <input
                      type="text"
                      value={form.relationship}
                      onChange={(e) => setForm({ ...form, relationship: e.target.value })}
                      placeholder="e.g. Mother, Father, Self"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Age (Years)</label>
                    <input
                      type="number"
                      min={0}
                      max={130}
                      value={form.age}
                      onChange={(e) => setForm({ ...form, age: e.target.value })}
                      placeholder="e.g. 78"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Mobility Level</label>
                    <select
                      value={form.mobilityLevel}
                      onChange={(e) =>
                        setForm({ ...form, mobilityLevel: e.target.value as CareRecipientItem['mobilityLevel'] })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    >
                      <option value="independent">Independent</option>
                      <option value="assisted">Assisted Walking</option>
                      <option value="wheelchair">Wheelchair</option>
                      <option value="bedridden">Bedridden</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Allergies</label>
                  <input
                    type="text"
                    value={form.allergies}
                    onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                    placeholder="e.g. Penicillin, Peanuts, None"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Medical Conditions / Notes</label>
                  <textarea
                    rows={2}
                    value={form.medicalNotes}
                    onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })}
                    placeholder="e.g. Mild hypertension, morning blood-pressure medication"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Emergency Contact Name</label>
                    <input
                      type="text"
                      value={form.emergencyContactName}
                      onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                      placeholder="e.g. Dr. Petrov / Son"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Emergency Phone</label>
                    <input
                      type="tel"
                      value={form.emergencyContactPhone}
                      onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                      placeholder="e.g. +359 88 123 4567"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Care Plan / Daily Routine</label>
                  <textarea
                    rows={2}
                    value={form.carePlan}
                    onChange={(e) => setForm({ ...form, carePlan: e.target.value })}
                    placeholder="e.g. 20-minute walk, meal prep, medication reminder at 13:00"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={form.isDefault}
                    onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
                    className="h-4 w-4 accent-blue-600 rounded"
                  />
                  <span>Set as default care recipient for new bookings</span>
                </label>

                {error && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 font-bold text-rose-700">
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsModalOpen(false)}
                    className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 font-extrabold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{editingId ? 'Save Changes' : 'Save Recipient'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}

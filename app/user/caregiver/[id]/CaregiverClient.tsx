'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useCareConnect, CaregiverProfile } from '@/context/useCareConnect';
import { calculatePricing, formatCurrency, formatRate } from '@/lib/currency';
import { formatStructuredAddress } from '@/lib/address';
import AddressAutocompleteInput from '@/components/AddressAutocompleteInput';
import StructuredAddressView from '@/components/StructuredAddressView';
import {
  Star, ShieldCheck, Heart, ArrowLeft, Mail,
  Calendar, Clock, FileText, CheckCircle2, MapPin,
  CreditCard, Loader2
} from 'lucide-react';

interface ClientProps {
  id: string;
}

export default function CaregiverClient({ id }: ClientProps) {
  const router = useRouter();
  const { caregivers, requestBooking, createConversation, bookings, realtimeVersion } = useCareConnect();

  // Active / latest booking for this caregiver
  const latestBooking = (bookings || [])
    .filter((b) => b.caregiverId === id)
    .sort((a, b) => new Date(b.createdAt || b.startDate).getTime() - new Date(a.createdAt || a.startDate).getTime())[0];

  const isPending = latestBooking?.status === 'pending';
  const isAccepted = (latestBooking?.status === 'accepted' || latestBooking?.status === 'awaiting_payment') && latestBooking?.paymentStatus !== 'paid';
  const isPaid = latestBooking && (latestBooking.paymentStatus === 'paid' || ['confirmed', 'in_progress', 'active'].includes(latestBooking.status));

  // Local state for fetched caregiver details
  const [caregiver, setCaregiver] = useState<CaregiverProfile | null>(() => {
    return caregivers.find((cg) => cg.id === id) || null;
  });
  const [caregiverReviews, setCaregiverReviews] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  // Tab State
  const [activeTab, setActiveTab] = useState<'about' | 'availability' | 'reviews'>('about');

  // Booking Form State
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedService, setSelectedService] = useState('');
  const [fromTime, setFromTime] = useState("");
  const [toTime, setToTime] = useState("");
  const [timeError, setTimeError] = useState("");
  const [location, setLocation] = useState("");
  const [area, setArea] = useState("");
  const [streetNumber, setStreetNumber] = useState("");
  const [building, setBuilding] = useState("");
  const [floor, setFloor] = useState("");
  const [apartment, setApartment] = useState("");

  // Care Recipient Profile selection / inline creation
  const [savedRecipients, setSavedRecipients] = useState<any[]>([]);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>("");
  const [showInlineRecipient, setShowInlineRecipient] = useState(false);
  const [saveInlineRecipient, setSaveInlineRecipient] = useState(true);
  const [recipientForm, setRecipientForm] = useState({
    fullName: '',
    relationship: 'Mother',
    age: '',
    mobilityLevel: 'independent',
    allergies: '',
    medicalNotes: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    carePlan: '',
  });

  useEffect(() => {
    fetch('/api/care-recipients', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const list = json?.recipients || [];
        setSavedRecipients(list);
        if (list.length > 0) {
          const def = list.find((r: any) => r.isDefault) || list[0];
          setSelectedRecipientId(def.id);
        }
      })
      .catch(() => {});
  }, []);

  const todayLocal = useMemo(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];
  }, []);

  // Dynamic duration & estimated total cost calculation
  const pricingEstimate = useMemo(() => {
    const rate = caregiver?.hourlyRate || 25;
    if (!startDate || !endDate || !fromTime || !toTime) return null;
    const startDt = new Date(`${startDate}T${fromTime}:00`);
    const endDt = new Date(`${endDate}T${toTime}:00`);
    if (isNaN(startDt.getTime()) || isNaN(endDt.getTime())) return null;
    const diffMinutes = (endDt.getTime() - startDt.getTime()) / (1000 * 60);
    if (diffMinutes <= 0) return null;
    const hours = Math.max(0.5, diffMinutes / 60);
    return calculatePricing(hours, rate);
  }, [startDate, endDate, fromTime, toTime, caregiver?.hourlyRate]);
  const [bookingNotes, setBookingNotes] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);

  // Fetch details from backend
  useEffect(() => {
    let active = true;
    async function fetchDetails() {
      try {
        const res = await fetch(`/api/caregivers/${id}`);
        if (!res.ok) {
          throw new Error("Failed to fetch caregiver details");
        }
        const data = await res.json();
        if (active) {
          if (data.caregiver) {
            setCaregiver(data.caregiver);
            setCaregiverReviews(data.reviews || []);
          } else {
            setHasError(true);
          }
          setIsLoading(false);
        }
      } catch (err) {
        console.error(err);
        if (active) {
          setHasError(true);
          setIsLoading(false);
        }
      }
    }

    fetchDetails();
    return () => {
      active = false;
    };
  }, [id, realtimeVersion]);

  const handleMessageCaregiver = async () => {
    if (!caregiver) return;
    const convId = await createConversation(caregiver.id);
    if (convId) {
      router.push('/user/messages');
    }
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate || !selectedService || !fromTime || !toTime || !caregiver) return;

    const now = new Date();
    const startDt = new Date(`${startDate}T${fromTime}:00`);
    const endDt = new Date(`${endDate}T${toTime}:00`);

    if (isNaN(startDt.getTime()) || isNaN(endDt.getTime())) {
      setTimeError("Please select valid start and end dates & times.");
      return;
    }

    if (startDt <= now) {
      setTimeError("Start date & time must be in the future.");
      return;
    }

    if (endDt <= startDt) {
      setTimeError("End date & time must be after start date & time.");
      return;
    }

    setTimeError("");

    const formattedLocation = formatStructuredAddress({
      baseAddress: location,
      area,
      streetNumber,
      building,
      floor,
      apartment,
    });

    let careRecipientPayload: { careRecipientId?: string; careRecipient?: any; saveCareRecipient?: boolean } | undefined;
    if (showInlineRecipient && recipientForm.fullName.trim().length >= 2) {
      careRecipientPayload = {
        careRecipient: {
          fullName: recipientForm.fullName.trim(),
          relationship: recipientForm.relationship.trim() || 'Family Member',
          age: recipientForm.age.trim() ? Number(recipientForm.age) : null,
          mobilityLevel: recipientForm.mobilityLevel,
          allergies: recipientForm.allergies.trim(),
          medicalNotes: recipientForm.medicalNotes.trim(),
          emergencyContactName: recipientForm.emergencyContactName.trim(),
          emergencyContactPhone: recipientForm.emergencyContactPhone.trim(),
          carePlan: recipientForm.carePlan.trim(),
        },
        saveCareRecipient: saveInlineRecipient,
      };
    } else if (selectedRecipientId) {
      careRecipientPayload = { careRecipientId: selectedRecipientId };
    }

    setIsBookingSubmitting(true);
    const ok = await requestBooking(
      caregiver.id,
      selectedService,
      startDate,
      `${fromTime} - ${toTime}`,
      formattedLocation,
      bookingNotes,
      endDate,
      careRecipientPayload
    );

    setIsBookingSubmitting(false);
    if (ok) {
      setIsSuccess(true);
      setTimeout(() => {
        router.push('/user/bookings');
      }, 1500);
    }
  };

  if (isLoading && !caregiver) {
    return (
      <div className="flex flex-col h-[50vh] items-center justify-center space-y-4">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
        <p className="text-sm font-semibold text-slate-500">Retrieving caregiver profile...</p>
      </div>
    );
  }

  if (hasError || !caregiver) {
    return (
      <div className="text-center py-12 space-y-4 max-w-md mx-auto">
        <h2 className="text-xl font-extrabold text-slate-800">Caregiver Profile Not Found</h2>
        <p className="text-xs text-slate-500">The profile you are trying to view is unavailable or pending approval.</p>
        <Link href="/user/search-caregivers" className="inline-block rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white">
          Back to Search
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl w-full mx-auto animate-fade-in text-slate-900">

      {/* Back Button */}
      <Link
        href="/user/search-caregivers"
        className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-blue-600 border border-slate-200 bg-white rounded-2xl px-4 py-2.5 shadow-xs transition-all"
      >
        <ArrowLeft className="h-4 w-4 text-blue-600" />
        <span>Back to caregiver search</span>
      </Link>

      {/* Header Profile Summary */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs flex flex-col md:flex-row md:items-start justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <img
            src={caregiver.avatarUrl}
            alt={caregiver.fullName}
            className="h-24 w-24 rounded-2xl object-cover border-2 border-slate-200 shadow-md bg-slate-100"
          />
          <div className="text-center sm:text-left space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <h1 className="font-heading font-black text-xl sm:text-2xl text-slate-900 leading-tight">
                {caregiver.fullName}
              </h1>
              {caregiver.approvalStatus === 'approved' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-0.5 text-[10px] font-extrabold text-emerald-700 mx-auto sm:mx-0 uppercase tracking-wider">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Verified Caregiver</span>
                </span>
              )}
            </div>

            <StructuredAddressView
              address={caregiver.address}
              city={caregiver.city}
              variant="compact"
              className="justify-center sm:justify-start"
            />

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 text-xs font-medium text-slate-600">
              <div className="flex items-center gap-1 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200 text-amber-800">
                <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                <span className="font-bold text-amber-900">
                  {caregiver.rating ? Number(caregiver.rating).toFixed(1) : "0.0"}
                </span>
                <span className="text-slate-500">({caregiver.reviewsCount || 0} reviews)</span>
              </div>
              <div className="text-slate-300">•</div>
              <div>
                Hourly rate: <strong className="text-blue-600 font-extrabold">{formatRate(caregiver.hourlyRate)}</strong>
              </div>
              <div className="text-slate-300">•</div>
              <div>
                Exp: <strong className="text-slate-900 font-bold">{caregiver.experienceYears} Years</strong>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Main Details and Booking Booking */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 items-start">

        {/* Left Side: Detail Tabs */}
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-6 min-h-[400px]">
          {/* Tabs header */}
          <div className="flex border-b border-slate-200 overflow-x-auto scrollbar-hide">
            {(['about', 'availability', 'reviews'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`
                  pb-3 px-4 text-xs font-bold capitalize transition-all border-b-2 -mb-[2px] cursor-pointer
                  ${activeTab === tab
                    ? 'border-blue-600 text-blue-600 font-extrabold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'}
                `}
              >
                {tab === 'about' ? 'Bio & Services' : tab}
              </button>
            ))}
          </div>

          {/* About Tab */}
          {activeTab === 'about' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h3 className="font-heading font-black text-sm text-slate-900">Professional Bio</h3>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  {caregiver.bio || 'No bio details provided.'}
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="font-heading font-black text-sm text-slate-900">Provided Services</h3>
                <div className="flex flex-wrap gap-2">
                  {caregiver.services.length === 0 ? (
                    <span className="text-xs text-slate-400">No services specified yet.</span>
                  ) : (
                    caregiver.services.map((s: string) => (
                      <span key={s} className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-1.5 text-xs font-bold text-blue-700">
                        {s}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <span className="block text-slate-500 font-bold uppercase tracking-wider text-[10px]">Job Title / Role</span>
                  <span className="block font-semibold text-slate-900 mt-0.5">{caregiver.jobTitle || 'Caregiver'}</span>
                </div>
                <div>
                  <span className="block text-slate-500 font-bold uppercase tracking-wider text-[10px]">Preferred Working Hours</span>
                  <span className="block font-semibold text-slate-900 mt-0.5">{caregiver.preferredWorkingHours || 'Flexible'}</span>
                </div>
                {caregiver.serviceLocation && (
                  <div className="col-span-2">
                    <span className="block text-slate-500 font-bold uppercase tracking-wider text-[10px]">Service Coverage Area</span>
                    <span className="block font-semibold text-slate-900 mt-0.5">{caregiver.serviceLocation}</span>
                  </div>
                )}
                {caregiver.languagesSpoken && caregiver.languagesSpoken.length > 0 && (
                  <div className="col-span-2">
                    <span className="block text-slate-500 font-bold uppercase tracking-wider text-[10px] mb-1">Languages Spoken</span>
                    <div className="flex flex-wrap gap-1.5">
                      {caregiver.languagesSpoken.map((lang: string) => (
                        <span key={lang} className="rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                          {lang}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <span className="block text-slate-500 font-bold uppercase tracking-wider text-[10px]">Gender</span>
                  <span className="block font-semibold text-slate-900 mt-0.5">{caregiver.gender}</span>
                </div>
                <div>
                  <span className="block text-slate-500 font-bold uppercase tracking-wider text-[10px]">Date of Birth</span>
                  <span className="block font-semibold text-slate-900 mt-0.5">{caregiver.dob}</span>
                </div>
              </div>
            </div>
          )}

          {/* Availability Schedule */}
          {activeTab === 'availability' && (
            <div className="space-y-4">
              <h3 className="font-heading font-black text-sm text-slate-900">Standard Weekly Schedule</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Standard days and hours when caregiver is available for scheduling bookings.
              </p>
              <div className="divide-y divide-slate-100">
                {Object.entries(caregiver.availability).map(([day, slotAny]) => {
                  const slot = slotAny as { start: string; end: string; isAvailable: boolean };
                  return (
                    <div key={day} className="py-2.5 flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-900">{day}</span>
                      {slot.isAvailable ? (
                        <span className="font-bold text-blue-600">{slot.start} - {slot.end}</span>
                      ) : (
                        <span className="text-slate-400 italic">Not Available</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reviews Tab */}
          {activeTab === 'reviews' && (
            <div className="space-y-4">
              <h3 className="font-heading font-black text-sm text-slate-900">Client Feedback ({caregiverReviews.length})</h3>

              {caregiverReviews.length === 0 ? (
                <p className="text-xs text-slate-500 italic py-4">No reviews recorded yet for this caregiver.</p>
              ) : (
                <div className="space-y-4 divide-y divide-slate-200">
                  {caregiverReviews.map((rev) => (
                    <div key={rev.id} className="pt-4 first:pt-0 space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-bold text-slate-900">{rev.userFullName}</span>
                        <span className="text-slate-500">{rev.date}</span>
                      </div>
                      <div className="flex items-center gap-1 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 w-fit">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                        <span className="text-[10px] font-bold text-amber-800">{rev.rating} / 5</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed italic font-medium">
                        &ldquo;{rev.comment}&rdquo;
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Right Side: Booking request card */}
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h3 className="font-heading font-black text-lg text-slate-900 border-b border-slate-200 pb-3">
            Schedule Care Request
          </h3>

          {isSuccess ? (
            <div className="py-8 text-center space-y-3 animate-fade-in">
              <div className="mx-auto h-14 w-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200 shadow-xs">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h4 className="font-black text-slate-900 text-base">Request Submitted!</h4>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Your scheduling request has been forwarded to {caregiver.fullName.split(' ')[0]}. Redirecting to your bookings...
              </p>
              <Link
                href="/user/bookings"
                className="inline-block rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-xs"
              >
                View in My Bookings
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Non-blocking Status Notice if an active booking exists */}
              {isAccepted && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl flex items-center justify-between text-xs animate-fade-in">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-blue-600 shrink-0" />
                    <span className="text-blue-900 font-medium">
                      You have an accepted session awaiting payment. You can pay anytime on <Link href="/user/bookings" className="font-bold underline text-blue-700">Bookings</Link>, or request a new appointment below.
                    </span>
                  </div>
                </div>
              )}

              {isPaid && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs animate-fade-in">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span className="text-emerald-900 font-medium">
                      Active care session booked with {caregiver.fullName.split(' ')[0]}. Schedule an additional appointment below:
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleBookingSubmit} className="space-y-4">

              {/* Select Service */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Select Service</label>
                <select
                  required
                  value={selectedService}
                  onChange={(e) => setSelectedService(e.target.value)}
                  className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                >
                  <option value="" className="bg-white text-slate-900">-- Choose Care Service --</option>
                  {caregiver.services.map((s: string) => <option key={s} value={s} className="bg-white text-slate-900">{s}</option>)}
                </select>
              </div>

              {/* Start Date & Start Time */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">Start Date</label>
                    <input
                      type="date"
                      required
                      min={todayLocal}
                      value={startDate}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        setStartDate(nextStart);
                        if (!endDate || endDate < nextStart) {
                          setEndDate(nextStart);
                        }
                        setTimeError("");
                      }}
                      className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">Start Time</label>
                    <input
                      type="time"
                      required
                      value={fromTime}
                      onChange={(e) => {
                        setFromTime(e.target.value);
                        setTimeError("");
                      }}
                      className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* End Date & End Time */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">End Date</label>
                    <input
                      type="date"
                      required
                      min={startDate || todayLocal}
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        setTimeError("");
                      }}
                      className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">End Time</label>
                    <input
                      type="time"
                      required
                      value={toTime}
                      onChange={(e) => {
                        setToTime(e.target.value);
                        setTimeError("");
                      }}
                      className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {timeError && (
                  <p className="text-xs text-rose-600 font-bold mt-1">
                    {timeError}
                  </p>
                )}
              </div>

              {/* Location */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Service Location *</label>
                <AddressAutocompleteInput
                  value={location}
                  onChange={setLocation}
                  onSelectSuggestion={(item) => {
                    if (item.area) setArea(item.area);
                    else if (item.city) setArea(item.city);
                    if (item.houseNumber) setStreetNumber(item.houseNumber);
                    else if (item.street) setStreetNumber(item.street);
                    if (item.building) setBuilding(item.building);
                  }}
                  required
                  placeholder="Search street, city, or address worldwide..."
                  inputClassName="w-full rounded-2xl border border-slate-300 bg-slate-50 pl-10 pr-10 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Area / Neighborhood *</label>
                  <input
                    type="text"
                    name="addr_area"
                    autoComplete="one-time-code"
                    required
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Gulshan, Shamsabad"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Street / House No. *</label>
                    <input
                      type="text"
                      name="addr_street_no"
                      autoComplete="one-time-code"
                      required
                      value={streetNumber}
                      onChange={(e) => setStreetNumber(e.target.value)}
                      placeholder="e.g. No. 19"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Building / Block *</label>
                    <input
                      type="text"
                      name="addr_building"
                      autoComplete="one-time-code"
                      required
                      value={building}
                      onChange={(e) => setBuilding(e.target.value)}
                      placeholder="e.g. Sarwar Plaza"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Floor *</label>
                    <input
                      type="text"
                      name="addr_floor"
                      autoComplete="one-time-code"
                      required
                      value={floor}
                      onChange={(e) => setFloor(e.target.value)}
                      placeholder="e.g. 3"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Apt / Unit No. *</label>
                    <input
                      type="text"
                      name="addr_apt"
                      autoComplete="one-time-code"
                      required
                      value={apartment}
                      onChange={(e) => setApartment(e.target.value)}
                      placeholder="e.g. Apt 1"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Who Needs Care? (Care Recipient Selector / Inline Form) */}
              <div className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50/40 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Who Needs Care?
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowInlineRecipient((v) => !v);
                      if (!showInlineRecipient) setSelectedRecipientId('');
                    }}
                    className="text-[11px] font-extrabold text-blue-600 hover:underline cursor-pointer"
                  >
                    {showInlineRecipient ? 'Choose Saved Profile' : '+ Add New Recipient'}
                  </button>
                </div>

                {!showInlineRecipient ? (
                  savedRecipients.length > 0 ? (
                    <select
                      value={selectedRecipientId}
                      onChange={(e) => setSelectedRecipientId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">No recipient profile attached (optional)</option>
                      {savedRecipients.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fullName} ({r.relationship}
                          {r.age !== null && r.age !== undefined ? `, ${r.age} yrs` : ''} • {r.mobilityLevel})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      No saved care recipient yet. Click <strong>+ Add New Recipient</strong> to include age, mobility, allergies &amp; care plan.
                    </p>
                  )
                ) : (
                  <div className="space-y-2.5 pt-1 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Recipient Full Name *"
                        value={recipientForm.fullName}
                        onChange={(e) => setRecipientForm({ ...recipientForm, fullName: e.target.value })}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Relationship (e.g. Mother)"
                        value={recipientForm.relationship}
                        onChange={(e) => setRecipientForm({ ...recipientForm, relationship: e.target.value })}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={0}
                        max={130}
                        placeholder="Age (yrs)"
                        value={recipientForm.age}
                        onChange={(e) => setRecipientForm({ ...recipientForm, age: e.target.value })}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <select
                        value={recipientForm.mobilityLevel}
                        onChange={(e) => setRecipientForm({ ...recipientForm, mobilityLevel: e.target.value })}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="independent">Independent</option>
                        <option value="assisted">Assisted Walking</option>
                        <option value="wheelchair">Wheelchair</option>
                        <option value="bedridden">Bedridden</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      placeholder="Allergies (e.g. Penicillin, Peanuts)"
                      value={recipientForm.allergies}
                      onChange={(e) => setRecipientForm({ ...recipientForm, allergies: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Medical notes / conditions"
                      value={recipientForm.medicalNotes}
                      onChange={(e) => setRecipientForm({ ...recipientForm, medicalNotes: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Emergency contact name"
                        value={recipientForm.emergencyContactName}
                        onChange={(e) => setRecipientForm({ ...recipientForm, emergencyContactName: e.target.value })}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="tel"
                        placeholder="Emergency phone"
                        value={recipientForm.emergencyContactPhone}
                        onChange={(e) => setRecipientForm({ ...recipientForm, emergencyContactPhone: e.target.value })}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Care plan / daily instructions"
                      value={recipientForm.carePlan}
                      onChange={(e) => setRecipientForm({ ...recipientForm, carePlan: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveInlineRecipient}
                        onChange={(e) => setSaveInlineRecipient(e.target.checked)}
                        className="h-3.5 w-3.5 accent-blue-600 rounded"
                      />
                      <span>Save this recipient to my profile for future bookings</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Client Health Notes (Optional)</label>
                <textarea
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="e.g. Needs post-stroke physical exercises support and reminders for medication schedule."
                  rows={3}
                  className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Dynamic Cost Summary Banner */}
              <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50/70 border border-blue-200 p-4 space-y-2 text-xs">
                {pricingEstimate ? (
                  <>
                    <div className="flex justify-between items-center text-slate-600 font-semibold">
                      <span>Care Service ({pricingEstimate.hours.toFixed(1)} hrs @ {formatRate(pricingEstimate.hourlyRate)})</span>
                      <span className="text-slate-900 font-bold">{formatCurrency(pricingEstimate.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-600 font-semibold">
                      <span>Platform Fee</span>
                      <span className="text-emerald-600 font-bold">€0.00 (Included)</span>
                    </div>
                    <div className="border-t border-blue-200/80 pt-2 flex justify-between items-center">
                      <span className="text-blue-900 font-black uppercase text-[10px] tracking-wider">Total Estimated Cost</span>
                      <span className="text-blue-700 text-base font-black">{formatCurrency(pricingEstimate.totalAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between items-center">
                    <div>
                      <span className="block text-blue-700 font-extrabold uppercase text-[9px]">Hourly Rate</span>
                      <span className="text-slate-900 font-black">{formatRate(caregiver.hourlyRate)}</span>
                    </div>
                    <div className="text-right">
                      <span className="block text-blue-700 font-extrabold uppercase text-[9px]">Estimated Total</span>
                      <span className="text-slate-500 font-bold">Select time interval</span>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isBookingSubmitting}
                className="w-full flex items-center justify-center gap-2 rounded-2xl nav-pill-active py-3.5 text-xs font-black text-white uppercase tracking-wider shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
              >
                {isBookingSubmitting && <Loader2 className="h-4 w-4 animate-spin text-white" />}
                <span>{isBookingSubmitting ? "Submitting Care Request..." : "Submit Care Request"}</span>
              </button>
            </form>
          </div>
        )}
        </div>

      </div>

    </div>
  );
}


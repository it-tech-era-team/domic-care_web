'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useCareConnect } from '@/context/useCareConnect';
import MediaPicker from '@/components/MediaPicker';
import CaregiverBankDetailsForm from '@/components/CaregiverBankDetailsForm';
import LanguageSettingsCard, { getActiveLanguage } from '@/components/LanguageSettingsCard';
import DeleteAccountCard from '@/components/DeleteAccountCard';
import InternationalPhoneInput from '@/components/InternationalPhoneInput';
import PasswordStrengthRules from '@/components/PasswordStrengthRules';
import {
  CAREGIVER_JOB_TITLE_PRESETS,
  CAREGIVER_LANGUAGE_OPTIONS,
  PREFERRED_HOURS_OPTIONS,
  isValidE164,
  validatePasswordStrength,
  validateVerificationDocuments,
} from '@/lib/validation';
import AddressAutocompleteInput from '@/components/AddressAutocompleteInput';
import { formatStructuredAddress, parseStructuredAddress } from '@/lib/address';
import { uploadMediaToStorage } from '@/lib/storage';
import {
  User, Mail, Phone, MapPin, Lock, Eye, EyeOff, ShieldCheck, AlertCircle,
  CheckCircle2, Clipboard, Stethoscope, Clock,
  ArrowRight, ArrowLeft, Plus, Trash, Building2, Navigation, Upload, FileText, ExternalLink
} from 'lucide-react';

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

const DEFAULT_AVAILABILITY: Record<string, { start: string; end: string; isAvailable: boolean }> = {
  Monday: { start: '09:00', end: '17:00', isAvailable: true },
  Tuesday: { start: '09:00', end: '17:00', isAvailable: true },
  Wednesday: { start: '09:00', end: '17:00', isAvailable: true },
  Thursday: { start: '09:00', end: '17:00', isAvailable: true },
  Friday: { start: '09:00', end: '17:00', isAvailable: true },
  Saturday: { start: '10:00', end: '14:00', isAvailable: false },
  Sunday: { start: '10:00', end: '14:00', isAvailable: false },
};

function normalizeAvailability(raw: any): Record<string, { start: string; end: string; isAvailable: boolean }> {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length === 0) {
    return { ...DEFAULT_AVAILABILITY };
  }
  const result: Record<string, { start: string; end: string; isAvailable: boolean }> = { ...DEFAULT_AVAILABILITY };
  for (const day of DAYS_OF_WEEK) {
    if (raw[day]) {
      result[day] = {
        start: raw[day].start || DEFAULT_AVAILABILITY[day].start,
        end: raw[day].end || DEFAULT_AVAILABILITY[day].end,
        isAvailable: raw[day].isAvailable !== undefined ? Boolean(raw[day].isAvailable) : false,
      };
    }
  }
  return result;
}

export default function CaregiverProfilePage() {
  const router = useRouter();
  const { currentUser, caregivers, submitCaregiverApplication, updateCaregiverProfile, updateUserProfile, services, showToast } = useCareConnect();

  // Find existing caregiver details if any
  const existingProfile = useMemo(() => {
    return caregivers.find(cg => cg.id === currentUser?.id);
  }, [caregivers, currentUser]);

  // Main View Tab: 'account' vs 'professional' vs 'payouts'
  const [activeMainTab, setActiveMainTab] = useState<'account' | 'professional' | 'payouts'>('account');

  // --- Account & Security Settings State ---
  const [accountFullName, setAccountFullName] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPhone, setAccountPhone] = useState('');
  const [accountAvatarUrl, setAccountAvatarUrl] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountConfirmPassword, setAccountConfirmPassword] = useState('');
  const [showAccountPassword, setShowAccountPassword] = useState(false);
  const [showAccountConfirmPassword, setShowAccountConfirmPassword] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [isAccountSaved, setIsAccountSaved] = useState(false);
  const [isAccountSubmitting, setIsAccountSubmitting] = useState(false);

  // Sync Account state with currentUser when it loads/changes
  useEffect(() => {
    if (currentUser) {
      setAccountFullName(currentUser.fullName || '');
      setAccountEmail(currentUser.email || '');
      setAccountPhone(currentUser.phone || '');
      setAccountAvatarUrl(currentUser.avatarUrl || '');
    }
  }, [currentUser]);

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || isAccountSubmitting) return;

    setAccountError('');

    if (!accountAvatarUrl || !accountAvatarUrl.trim()) {
      setAccountError('Caregiver profile avatar photo is strictly required. Please upload a profile picture.');
      return;
    }

    if (!accountFullName.trim() || !accountPhone.trim()) {
      setAccountError('Full Name and Phone Number are strictly required.');
      return;
    }

    if (!isValidE164(accountPhone)) {
      setAccountError('Please enter a valid international mobile phone number.');
      return;
    }

    if (accountPassword || accountConfirmPassword) {
      if (accountPassword !== accountConfirmPassword) {
        setAccountError('New password and confirm password do not match.');
        return;
      }
      const pwCheck = validatePasswordStrength(accountPassword);
      if (!pwCheck.valid) {
        setAccountError(
          pwCheck.error ||
            'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.'
        );
        return;
      }
    }

    setIsAccountSubmitting(true);

    const payload: any = {
      fullName: accountFullName.trim(),
      email: accountEmail.trim(),
      phone: accountPhone.trim(),
      avatarUrl: accountAvatarUrl,
    };

    if (accountPassword && accountPassword.trim().length > 0) {
      payload.password = accountPassword;
    }

    const success = await updateUserProfile(payload);

    // Also sync all caregiver profile info (preserving approval_status — no re-verification triggered)
    const fullBio = qualifications.trim()
      ? `${bio.trim()}\n\nQualifications & Certifications:\n${qualifications.trim()}`
      : bio.trim();

    const formattedAddress = formatStructuredAddress({
      baseAddress: address,
      area,
      streetNumber,
      building,
      floor,
      apartment,
    });

    await updateCaregiverProfile({
      fullName: accountFullName.trim(),
      avatarUrl: accountAvatarUrl,
      bio: fullBio,
      experienceYears: Number(experienceYears),
      hourlyRate: Number(hourlyRate),
      gender,
      dob,
      address: formattedAddress,
      city,
      latitude: latitude ?? 0,
      longitude: longitude ?? 0,
      services: selectedServices,
      availability,
    });

    setIsAccountSubmitting(false);

    if (success) {
      setIsAccountSaved(true);
      setAccountPassword('');
      setAccountConfirmPassword('');
      setTimeout(() => setIsAccountSaved(false), 3000);
    }
  };

  // --- Verification 3-Step Wizard State ---
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [uploadingDocType, setUploadingDocType] = useState<string | null>(null);
  const [profError, setProfError] = useState('');
  const [isProfSaved, setIsProfSaved] = useState(false);
  const [isProfSubmitting, setIsProfSubmitting] = useState(false);

  // Step 1: Personal Details
  const [bio, setBio] = useState(existingProfile?.bio || '');
  const [jobTitle, setJobTitle] = useState(existingProfile?.jobTitle || 'Caregiver');
  const [languagesSpoken, setLanguagesSpoken] = useState<string[]>(
    existingProfile?.languagesSpoken && existingProfile.languagesSpoken.length > 0
      ? existingProfile.languagesSpoken
      : ['English']
  );
  const [serviceLocation, setServiceLocation] = useState(existingProfile?.serviceLocation || '');
  const [preferredWorkingHours, setPreferredWorkingHours] = useState(
    existingProfile?.preferredWorkingHours || 'Flexible / On-Demand'
  );
  const [gender, setGender] = useState(existingProfile?.gender || 'Female');
  const [dob, setDob] = useState(existingProfile?.dob || '1990-01-01');
  const initialParsedAddr = parseStructuredAddress(existingProfile?.address || '');
  const [address, setAddress] = useState(initialParsedAddr.baseAddress);
  const [area, setArea] = useState(initialParsedAddr.area || '');
  const [streetNumber, setStreetNumber] = useState(initialParsedAddr.streetNumber || '');
  const [building, setBuilding] = useState(initialParsedAddr.building || '');
  const [floor, setFloor] = useState(initialParsedAddr.floor || '');
  const [apartment, setApartment] = useState(initialParsedAddr.apartment || '');
  const [city, setCity] = useState(existingProfile?.city || '');
  const [latitude, setLatitude] = useState<number | null>(existingProfile?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(existingProfile?.longitude ?? null);
  const [isLocating, setIsLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [isProfileInfoSaving, setIsProfileInfoSaving] = useState(false);
  const [isProfileInfoSaved, setIsProfileInfoSaved] = useState(false);

  const handleUseCurrentLocation = () => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setLocationStatus('Geolocation is not supported by your browser.');
      return;
    }

    setIsLocating(true);
    setLocationStatus(null);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude: lat, longitude: lon } = position.coords;
          setLatitude(lat);
          setLongitude(lon);
          const lang = getActiveLanguage();
          const res = await fetch(`/api/location/reverse?lat=${lat}&lon=${lon}&lang=${lang}`);
          if (res.ok) {
            const json = await res.json();
            if (json.data) {
              if (json.data.street) setAddress(json.data.street);
              else if (json.data.displayName) setAddress(json.data.displayName);
              if (json.data.area) setArea(json.data.area);
              if (json.data.houseNumber) setStreetNumber(json.data.houseNumber);
              else if (json.data.street) setStreetNumber(json.data.street);
              if (json.data.building) setBuilding(json.data.building);
              if (json.data.city) setCity(json.data.city);
              setLocationStatus('Location detected successfully!');
              setTimeout(() => setLocationStatus(null), 3000);
            }
          } else {
            setLocationStatus('Could not determine address from location.');
          }
        } catch {
          setLocationStatus('Failed to reverse geocode coordinates.');
        } finally {
          setIsLocating(false);
        }
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationStatus('Location permission denied. Enter manually.');
        } else {
          setLocationStatus('Location service unavailable.');
        }
        setTimeout(() => setLocationStatus(null), 4000);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Step 2: Experience & Qualifications
  const [experienceYears, setExperienceYears] = useState(existingProfile?.experienceYears || 2);
  const [qualifications, setQualifications] = useState('');

  // Step 3: Services & Rate
  const [hourlyRate, setHourlyRate] = useState(existingProfile?.hourlyRate || 25);
  const [selectedServices, setSelectedServices] = useState<string[]>(existingProfile?.services || []);

  const servicesList = services.map(s => s.name);

  const handleServiceToggle = (service: string) => {
    setSelectedServices(prev =>
      prev.includes(service)
        ? prev.filter(s => s !== service)
        : [...prev, service]
    );
  };

  // Step 4: Availability
  const [availability, setAvailability] = useState<Record<string, { start: string; end: string; isAvailable: boolean }>>(
    () => normalizeAvailability(existingProfile?.availability)
  );

  const handleAvailabilityToggle = (day: string) => {
    setAvailability(prev => {
      const current = prev[day] || DEFAULT_AVAILABILITY[day];
      return {
        ...prev,
        [day]: {
          ...current,
          isAvailable: !current.isAvailable
        }
      };
    });
  };

  const handleTimeChange = (day: string, type: 'start' | 'end', val: string) => {
    setAvailability(prev => {
      const current = prev[day] || DEFAULT_AVAILABILITY[day];
      return {
        ...prev,
        [day]: {
          ...current,
          [type]: val
        }
      };
    });
  };

  // Step 5: Verification Documents
  const [documents, setDocuments] = useState<{ id: string; type: string; fileUrl: string; status: 'pending' | 'approved' | 'rejected' }[]>(
    existingProfile?.documents || []
  );

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await fetch('/api/caregivers/profile');
        if (res.ok) {
          const data = await res.json();
          if (data.profile) {
            const p = data.profile;
            let rawBio = p.bio || '';
            let rawQuals = '';
            if (rawBio.includes('\n\nQualifications & Certifications:\n')) {
              const parts = rawBio.split('\n\nQualifications & Certifications:\n');
              rawBio = parts[0];
              rawQuals = parts[1] || '';
            }
            setBio(rawBio);
            setQualifications(rawQuals);
            setGender(p.gender || 'Female');
            setDob(p.dob || '1990-01-01');
            const parsedAddr = parseStructuredAddress(p.address || '');
            setAddress(parsedAddr.baseAddress);
            setArea(parsedAddr.area || '');
            setStreetNumber(parsedAddr.streetNumber || '');
            setBuilding(parsedAddr.building || '');
            setFloor(parsedAddr.floor || '');
            setApartment(parsedAddr.apartment || '');
            setCity(p.city || '');
            if (typeof p.latitude === 'number' && typeof p.longitude === 'number') {
              setLatitude(p.latitude);
              setLongitude(p.longitude);
            }
            setExperienceYears(p.experienceYears || 2);
            setHourlyRate(p.hourlyRate && p.hourlyRate > 0 ? p.hourlyRate : 25);
            if (p.services && p.services.length > 0) setSelectedServices(p.services);
            setJobTitle(p.jobTitle || 'Caregiver');
            if (Array.isArray(p.languagesSpoken)) setLanguagesSpoken(p.languagesSpoken);
            setServiceLocation(p.serviceLocation || '');
            setPreferredWorkingHours(p.preferredWorkingHours || '');
            if (p.availability) setAvailability(normalizeAvailability(p.availability));
            setDocuments(p.documents || []);
          }
        }
      } catch (err) {
        console.error('Error fetching caregiver profile:', err);
      }
    };
    fetchProfile();
  }, []);

  useEffect(() => {
    if (existingProfile?.documents && existingProfile.documents.length > 0 && documents.length === 0) {
      setDocuments(existingProfile.documents);
    }
  }, [existingProfile]);
  
  const [newDocType, setNewDocType] = useState('Nursing License');
  const [newDocUrl, setNewDocUrl] = useState('');

  const handleAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocUrl.trim()) return;

    const newDoc = {
      id: `doc-${Math.random().toString(36).substr(2, 9)}`,
      type: newDocType,
      fileUrl: newDocUrl.trim(),
      status: 'pending' as const,
    };

    setDocuments(prev => [...prev, newDoc]);
    setNewDocUrl('');
  };

  const handleRemoveDocument = (docId: string) => {
    setDocuments(prev => prev.filter(d => d.id !== docId));
  };

  const validateCurrentStep = (targetStep: number): string | null => {
    if (targetStep === 1) {
      if (isNaN(Number(hourlyRate)) || Number(hourlyRate) <= 0) {
        return 'Please enter a valid hourly rate greater than €0.';
      }
      if (selectedServices.length === 0) {
        return 'Please select at least one care service.';
      }
      return null;
    }
    if (targetStep === 2) {
      const hasAnyAvailability = Object.values(availability).some(day => day.isAvailable);
      if (!hasAnyAvailability) {
        return 'Please configure your weekly availability (at least 1 active day required).';
      }
      return null;
    }
    if (targetStep === 3) {
      const docCheck = validateVerificationDocuments(documents);
      if (!docCheck.valid) {
        return (
          docCheck.error ||
          'Both a Government ID Card AND at least one Supporting Document are required before submitting.'
        );
      }
      return null;
    }
    return null;
  };

  const handleNextStep = () => {
    const error = validateCurrentStep(step);
    if (error) {
      setProfError(error);
      return;
    }
    setProfError('');
    setStep((s) => Math.min(3, s + 1) as any);
  };

  const handlePrevStep = () => {
    setProfError('');
    setStep((s) => Math.max(1, s - 1) as any);
  };

  const handleJumpToStep = (targetStep: number) => {
    if (targetStep < step) {
      setProfError('');
      setStep(targetStep as any);
    } else if (targetStep > step) {
      for (let i = step; i < targetStep; i++) {
        const error = validateCurrentStep(i);
        if (error) {
          setProfError(error);
          setStep(i as any);
          return;
        }
      }
      setProfError('');
      setStep(targetStep as any);
    }
  };

  const handleProfFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || isProfSubmitting) return;

    setProfError('');

    if (!bio.trim() || bio.trim().length < 30) {
      setProfError('Please complete your Biography (at least 30 characters) in Profile & Account Settings first.');
      return;
    }
    if (!address.trim() || !city.trim()) {
      setProfError('Please complete your Residential Address & City in Profile & Account Settings first.');
      return;
    }

    const err1 = validateCurrentStep(1);
    if (err1) {
      setProfError(err1);
      setStep(1);
      return;
    }
    const err2 = validateCurrentStep(2);
    if (err2) {
      setProfError(err2);
      setStep(2);
      return;
    }
    const err3 = validateCurrentStep(3);
    if (err3) {
      setProfError(err3);
      setStep(3);
      return;
    }

    setIsProfSubmitting(true);

    let finalDocs = [...documents];
    if (newDocUrl.trim()) {
      finalDocs.push({
        id: `doc-${Math.random().toString(36).substr(2, 9)}`,
        type: newDocType,
        fileUrl: newDocUrl.trim(),
        status: 'pending' as const,
      });
      setDocuments(finalDocs);
      setNewDocUrl('');
    }

    const fullBio = qualifications.trim()
      ? `${bio.trim()}\n\nQualifications & Certifications:\n${qualifications.trim()}`
      : bio.trim();

    const formattedAddress = formatStructuredAddress({
      baseAddress: address,
      area,
      streetNumber,
      building,
      floor,
      apartment,
    });

    const updatedData = {
      fullName: currentUser.fullName,
      avatarUrl: currentUser.avatarUrl,
      bio: fullBio,
      experienceYears: Number(experienceYears),
      hourlyRate: Number(hourlyRate),
      gender,
      dob,
      address: formattedAddress,
      city,
      latitude: latitude ?? 0,
      longitude: longitude ?? 0,
      services: selectedServices,
      availability,
      documents: finalDocs,
    };

    try {
      const success = await submitCaregiverApplication(updatedData);
      if (success) {
        setIsProfSaved(true);
        setTimeout(() => {
          setIsProfSaved(false);
          router.push('/caregiver/dashboard');
        }, 1800);
      } else {
        setProfError('Application submission failed. Please ensure your bio (30+ chars), ID Card, and at least one Supporting Document are uploaded, then try again.');
      }
    } catch (err: any) {
      setProfError(err?.message || 'Unable to submit application right now. Please check your connection and try again.');
    } finally {
      setIsProfSubmitting(false);
    }
  };

  // Direct Profile Info Save (NO admin re-approval triggered; preserves approval_status)
  const handleProfileInfoSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || isProfileInfoSaving) return;
    setAccountError('');

    if (!bio.trim() || bio.trim().length < 30) {
      setAccountError('Professional bio must be at least 30 characters.');
      return;
    }
    if (!address.trim() || !city.trim()) {
      setAccountError('Residential address and city are required.');
      return;
    }

    setIsProfileInfoSaving(true);
    const fullBio = qualifications.trim()
      ? `${bio.trim()}\n\nQualifications & Certifications:\n${qualifications.trim()}`
      : bio.trim();

    const formattedAddress = formatStructuredAddress({
      baseAddress: address,
      area,
      streetNumber,
      building,
      floor,
      apartment,
    });

    try {
      await updateCaregiverProfile({
        bio: fullBio,
        jobTitle: jobTitle.trim() || 'Caregiver',
        languagesSpoken,
        serviceLocation: serviceLocation.trim(),
        preferredWorkingHours: preferredWorkingHours.trim(),
        experienceYears: Number(experienceYears),
        hourlyRate: Number(hourlyRate),
        gender,
        dob,
        address: formattedAddress,
        city,
        latitude: latitude ?? 0,
        longitude: longitude ?? 0,
        services: selectedServices,
        availability,
      });
      setIsProfileInfoSaved(true);
      setTimeout(() => setIsProfileInfoSaved(false), 3000);
    } catch (err: any) {
      setAccountError(err?.message || 'Network error while saving profile details. Please try again.');
    } finally {
      setIsProfileInfoSaving(false);
    }
  };

  const DOC_SLOTS = [
    { type: 'CNIC / Identity Card', label: 'CNIC / Identity Card', required: true, category: 'id' as const, hint: 'Government-issued national ID card (Mandatory)' },
    { type: 'Nursing License', label: 'Nursing License', required: false, category: 'supporting' as const, hint: 'Supporting credential: Registered nursing or medical license' },
    { type: 'Care Certificate', label: 'Care Certificate', required: false, category: 'supporting' as const, hint: 'Supporting credential: Elderly care, CPR, or first-aid certification' },
    { type: 'Degree / Diploma', label: 'Degree / Diploma', required: false, category: 'supporting' as const, hint: 'Supporting credential: Healthcare degree or training diploma' },
  ];

  const handleSetDocSlot = (docType: string, fileUrl: string) => {
    setDocuments((prev) => {
      const filtered = prev.filter((d) => d.type !== docType);
      if (!fileUrl.trim()) return filtered;
      return [
        ...filtered,
        {
          id: `doc-${Math.random().toString(36).substr(2, 9)}`,
          type: docType,
          fileUrl: fileUrl.trim(),
          status: 'pending' as const,
        },
      ];
    });
  };

  const handleDirectDocUpload = async (docType: string, file: File) => {
    setUploadingDocType(docType);
    setProfError('');
    try {
      const uploadedUrl = await uploadMediaToStorage(file, 'caregiver-documents', 'document');
      handleSetDocSlot(docType, uploadedUrl);
    } catch (err: any) {
      setProfError(err?.message || `Failed to upload ${docType}. Please try again.`);
    } finally {
      setUploadingDocType(null);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 max-w-3xl w-full mx-auto animate-fade-in text-slate-900 pb-12">
      
      {/* Title */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
          Caregiver Settings & Profile
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
          Manage your account credentials, avatar picture, password, or professional caregiver application.
        </p>
      </div>

      {/* Main Mode Tabs: Account Settings vs Professional Application */}
      <div className="bg-slate-200/80 p-1.5 rounded-2xl flex flex-col sm:flex-row gap-1.5 sm:gap-2 font-bold text-xs shadow-xs">
        <button
          type="button"
          onClick={() => setActiveMainTab('account')}
          className={`flex-1 py-3 px-4 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeMainTab === 'account'
              ? 'bg-white text-blue-700 font-extrabold shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <User className="h-4 w-4 text-blue-600" />
          <span>Profile & Account Settings</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveMainTab('professional')}
          className={`flex-1 py-3 px-4 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeMainTab === 'professional'
              ? 'bg-white text-blue-700 font-extrabold shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="h-4 w-4 text-blue-600" />
          <span>Verification & Credentials</span>
        </button>
      </div>

      {/* TAB 1: Account & Security Settings */}
      {activeMainTab === 'account' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6 text-slate-900 animate-fade-in">
          
          {isAccountSaved && (
            <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 p-4 text-xs font-bold text-emerald-700 border border-emerald-200 animate-fade-in">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>Account profile details and login password updated successfully!</span>
            </div>
          )}

          {accountError && (
            <div className="flex items-center gap-2 rounded-2xl bg-rose-50 p-4 text-xs font-bold text-rose-700 border border-rose-200 animate-fade-in">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
              <span>{accountError}</span>
            </div>
          )}

          <form onSubmit={handleAccountSubmit} className="space-y-8">
            
            {/* Avatar Header */}
            <div className="border-b border-slate-100 pb-6">
              <MediaPicker
                value={accountAvatarUrl}
                onChange={setAccountAvatarUrl}
                type="avatar"
                label="Profile Picture"
                required={true}
              />
            </div>

            {/* Section 1: Profile Information (Editable directly without triggering re-approval) */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-blue-600" />
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-900">Profile Information</h2>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase ${
                  existingProfile?.approvalStatus === 'approved'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}>
                  Status: {existingProfile?.approvalStatus || 'pending'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Full Name */}
                <div className="space-y-1.5">
                  <label htmlFor="accountName" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Full Name <span className="text-red-500 font-black">*</span>
                  </label>
                  <div className="relative">
                    <User className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-blue-600" />
                    <input
                      type="text"
                      id="accountName"
                      required
                      value={accountFullName}
                      onChange={(e) => setAccountFullName(e.target.value)}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-3.5 py-3 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none transition-all"
                    />
                  </div>
                </div>

                {/* Email */}
                <div className="space-y-1.5">
                  <label htmlFor="accountEmail" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Email Address <span className="text-[10px] text-slate-400 font-medium normal-case tracking-normal ml-1">(Cannot be changed)</span>
                  </label>
                  <div className="relative">
                    <Mail className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-slate-400" />
                    <input
                      type="email"
                      id="accountEmail"
                      disabled
                      readOnly
                      value={accountEmail}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-100 pl-10 pr-3.5 py-3 text-xs sm:text-sm font-semibold text-slate-500 placeholder-slate-400 cursor-not-allowed select-none focus:outline-none transition-all"
                    />
                  </div>
                </div>

                {/* Phone */}
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="accountPhone" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Phone Number <span className="text-red-500 font-black">*</span>
                  </label>
                  <InternationalPhoneInput
                    id="accountPhone"
                    required
                    value={accountPhone}
                    onChange={(val) => {
                      setAccountPhone(val);
                      if (accountError) setAccountError('');
                    }}
                  />
                </div>

              </div>

              {/* Caregiver Profile Info fields inside Profile Information */}
              <div className="space-y-4 pt-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Biography / Care Intro *</label>
                  <textarea
                    required
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Describe your caregiving background, languages spoken, and care philosophy (min 30 characters)..."
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Gender *</label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    >
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Date of Birth *</label>
                    <input
                      type="date"
                      required
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Hourly Rate (€ EUR) *</label>
                    <input
                      type="number"
                      min="5"
                      max="200"
                      required
                      value={hourlyRate}
                      onChange={(e) => setHourlyRate(Number(e.target.value))}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Experience (Years) *</label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      required
                      value={experienceYears}
                      onChange={(e) => setExperienceYears(Number(e.target.value))}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">City *</label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Qualifications & Certifications Summary</label>
                  <textarea
                    rows={2}
                    value={qualifications}
                    onChange={(e) => setQualifications(e.target.value)}
                    placeholder="e.g. CPR Certified, Licensed Practical Nurse (LPN), Alzheimer Care Specialization"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Phase 2: Job Title / Role, Service Location & Preferred Working Hours */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Job Title / Role *</label>
                    <input
                      type="text"
                      list="caregiver-job-title-presets"
                      required
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="e.g. Caregiver, Nursing Assistant, Elderly Care"
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                    <datalist id="caregiver-job-title-presets">
                      {CAREGIVER_JOB_TITLE_PRESETS.map((preset) => (
                        <option key={preset} value={preset} />
                      ))}
                    </datalist>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Preferred Working Hours</label>
                    <select
                      value={preferredWorkingHours}
                      onChange={(e) => setPreferredWorkingHours(e.target.value)}
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    >
                      {PREFERRED_HOURS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Service Location / Coverage Area</label>
                  <input
                    type="text"
                    value={serviceLocation}
                    onChange={(e) => setServiceLocation(e.target.value)}
                    placeholder="e.g. Sofia Center, Lozenets & surrounding 15 km"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Languages Spoken</label>
                  <div className="flex flex-wrap gap-2">
                    {CAREGIVER_LANGUAGE_OPTIONS.map((lang) => {
                      const active = languagesSpoken.includes(lang);
                      return (
                        <button
                          key={lang}
                          type="button"
                          onClick={() =>
                            setLanguagesSpoken((prev) =>
                              prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]
                            )
                          }
                          className={`rounded-xl px-3 py-1.5 text-xs font-bold border transition-all cursor-pointer ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}{lang}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Residential Address *</label>
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={isLocating}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      <Navigation className="h-3 w-3" />
                      <span>{isLocating ? 'Detecting...' : 'Use my current location'}</span>
                    </button>
                  </div>
                  <AddressAutocompleteInput
                    value={address}
                    onChange={(val) => {
                      setAddress(val);
                      setLatitude(null);
                      setLongitude(null);
                    }}
                    onSelectSuggestion={(item) => {
                      if (item.city) setCity(item.city);
                      if (item.area) setArea(item.area);
                      else if (item.city) setArea(item.city);
                      if (item.houseNumber) setStreetNumber(item.houseNumber);
                      else if (item.street) setStreetNumber(item.street);
                      if (item.building) setBuilding(item.building);
                      if (typeof item.latitude === 'number') setLatitude(item.latitude);
                      if (typeof item.longitude === 'number') setLongitude(item.longitude);
                    }}
                    required
                    placeholder="Search street, city, or address worldwide..."
                    showIcon={false}
                    inputClassName="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  {locationStatus && (
                    <p className="text-[11px] font-semibold text-blue-600">{locationStatus}</p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Area / Neighborhood</label>
                      <input
                        type="text"
                        name="addr_area"
                        autoComplete="one-time-code"
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder="e.g. Gulshan, Shamsabad, Downtown"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Street / House No.</label>
                      <input
                        type="text"
                        name="addr_street_no"
                        autoComplete="one-time-code"
                        value={streetNumber}
                        onChange={(e) => setStreetNumber(e.target.value)}
                        placeholder="e.g. Street 5, House 19"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Building / Block</label>
                      <input
                        type="text"
                        name="addr_building"
                        autoComplete="one-time-code"
                        value={building}
                        onChange={(e) => setBuilding(e.target.value)}
                        placeholder="e.g. Sarwar Plaza"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Floor</label>
                      <input
                        type="text"
                        name="addr_floor"
                        autoComplete="one-time-code"
                        value={floor}
                        onChange={(e) => setFloor(e.target.value)}
                        placeholder="e.g. 3"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Apt / Unit No.</label>
                      <input
                        type="text"
                        name="addr_apt"
                        autoComplete="one-time-code"
                        value={apartment}
                        onChange={(e) => setApartment(e.target.value)}
                        placeholder="e.g. Apt 12"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Care Services</label>
                  <div className="flex flex-wrap gap-2">
                    {servicesList.map((service) => {
                      const isChecked = selectedServices.includes(service);
                      return (
                        <button
                          key={service}
                          type="button"
                          onClick={() => handleServiceToggle(service)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition-all ${
                            isChecked ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {isChecked ? '✓ ' : ''}{service}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Security & Password Update */}
            <div className="space-y-4 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-900">Account Security & Password Update</h2>
                </div>
                <span className="text-[10px] text-slate-400 font-semibold">Optional</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* New Password */}
                <div className="space-y-1.5">
                  <label htmlFor="accountNewPass" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-blue-600" />
                    <input
                      type={showAccountPassword ? 'text' : 'password'}
                      id="accountNewPass"
                      value={accountPassword}
                      onChange={(e) => setAccountPassword(e.target.value)}
                      placeholder="Leave blank to keep unchanged"
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-3 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccountPassword(!showAccountPassword)}
                      className="absolute top-3.5 right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showAccountPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Confirm New Password */}
                <div className="space-y-1.5">
                  <label htmlFor="accountConfirmPass" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-blue-600" />
                    <input
                      type={showAccountConfirmPassword ? 'text' : 'password'}
                      id="accountConfirmPass"
                      value={accountConfirmPassword}
                      onChange={(e) => setAccountConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-3 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccountConfirmPassword(!showAccountConfirmPassword)}
                      className="absolute top-3.5 right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                      title={showAccountConfirmPassword ? "Hide password" : "Show password"}
                    >
                      {showAccountConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

              </div>
              {accountPassword.length > 0 && <PasswordStrengthRules password={accountPassword} />}
              <p className="text-[11px] text-slate-400 font-medium italic">
                Leave password fields empty if you only wish to update profile name, photo, or phone.
              </p>
            </div>

            <button
              type="submit"
              disabled={isAccountSubmitting}
              className="w-full sm:w-auto px-8 rounded-2xl nav-pill-active py-3.5 text-xs font-black text-white uppercase tracking-wider shadow-md shadow-blue-500/20 transition-all cursor-pointer block hover:scale-[1.02] active:scale-95 disabled:opacity-60"
            >
              {isAccountSubmitting ? 'Saving Updates...' : 'Save Account Settings'}
            </button>
          </form>

          {/* Language & Regional Preferences */}
          <div className="pt-4 border-t border-slate-100">
            <LanguageSettingsCard />
          </div>

          {/* Danger Zone — Delete Account */}
          <div className="pt-4 border-t border-slate-100">
            <DeleteAccountCard />
          </div>

        </div>
      )}

      {/* TAB 2: Professional Profile & Application Builder */}
      {activeMainTab === 'professional' && (
        <div className="space-y-6 animate-fade-in">
          
          {/* Top Banner Status */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex justify-between items-center text-[10px] sm:text-xs font-bold text-slate-600">
            <div className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${
                existingProfile?.approvalStatus === 'approved' ? 'bg-emerald-500 animate-pulse' :
                existingProfile?.approvalStatus === 'rejected' ? 'bg-rose-500' : 'bg-amber-400'
              }`} />
              <span className="capitalize text-slate-900">Verification Status: {existingProfile?.approvalStatus || 'Pending'}</span>
            </div>
            <span className="text-blue-600 font-extrabold uppercase tracking-wider text-[11px]">CNIC Audit & Background Verified</span>
          </div>

          {/* 3-Step Verification Progress Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex justify-between items-center text-[10px] sm:text-xs font-bold text-slate-600">
            {[
              { num: 1, name: 'Services & Rate', icon: Stethoscope },
              { num: 2, name: 'Availability', icon: Clock },
              { num: 3, name: 'Documents', icon: ShieldCheck },
            ].map((s) => {
              const Icon = s.icon;
              const isActive = step === s.num;
              const isDone = step > s.num;

              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => handleJumpToStep(s.num)}
                  className="flex items-center gap-1.5 sm:gap-2 cursor-pointer group focus:outline-none"
                  title={`Jump to step ${s.num}: ${s.name}`}
                >
                  <div className={`
                    h-7 w-7 rounded-full flex items-center justify-center font-black text-xs transition-all
                    ${isActive && 'nav-pill-active text-white shadow-md shadow-blue-500/20 scale-105'}
                    ${isDone && 'bg-emerald-500 text-white shadow-xs group-hover:scale-105'}
                    ${!isActive && !isDone && 'bg-slate-100 text-slate-500 border border-slate-200 group-hover:border-slate-400'}
                  `}>
                    {isDone ? '✓' : s.num}
                  </div>
                  <span className={`hidden sm:inline font-bold ${isActive ? 'text-blue-600 font-black' : isDone ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {s.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Saving Alert */}
          {isProfSaved && (
            <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 p-4 border border-emerald-200 text-xs font-bold text-emerald-800 animate-fade-in shadow-xs">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>Caregiver profile saved! Application submitted for administrator audit...</span>
            </div>
          )}

          {/* Validation Error Alert */}
          {profError && (
            <div className="flex items-center gap-2 rounded-2xl bg-rose-50 p-4 border border-rose-200 text-xs font-bold text-rose-700 animate-fade-in shadow-xs">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
              <span>{profError}</span>
            </div>
          )}

          {/* Form Content card */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6 min-h-[350px]">
            
            {/* Step 1: Services & Hourly Rate */}
            {step === 1 && (
              <div className="space-y-4">
                <h3 className="font-heading font-black text-base text-slate-900 border-b border-slate-200 pb-2.5">
                  Step 1: Services Offered & Hourly Rate
                </h3>

                <div className="space-y-1.5">
                  <label htmlFor="rate" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Hourly Rate (€ EUR) <span className="text-red-500 font-black">*</span>
                  </label>
                  <input
                    type="number"
                    id="rate"
                    required
                    min="5"
                    max="200"
                    value={hourlyRate}
                    onChange={(e) => setHourlyRate(Number(e.target.value))}
                    className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-3.5 py-3 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none transition-all"
                  />
                  <p className="text-[11px] text-slate-400 font-medium">Standard baseline rate per hour in EUR (€).</p>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Select Care Services <span className="text-red-500 font-black">*</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {servicesList.map((service) => {
                      const isChecked = selectedServices.includes(service);

                      return (
                        <button
                          key={service}
                          type="button"
                          onClick={() => handleServiceToggle(service)}
                          className={`
                            rounded-2xl border p-4 text-left text-xs font-bold transition-all flex items-center justify-between cursor-pointer shadow-xs
                            ${isChecked
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}
                          `}
                        >
                          <span>{service}</span>
                          <span className={`
                            h-5 w-5 rounded-lg border flex items-center justify-center text-[10px] font-black
                            ${isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white text-slate-400'}
                          `}>
                            {isChecked ? '✓' : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Availability Toggles */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="border-b border-slate-200 pb-2.5 flex items-center justify-between">
                  <h3 className="font-heading font-black text-base text-slate-900">
                    Step 2: Weekly Working Availability <span className="text-red-500 font-black">*</span>
                  </h3>
                  <span className="text-[11px] font-bold text-slate-400">At least 1 active day required</span>
                </div>

                <div className="space-y-3">
                  {DAYS_OF_WEEK.map((day) => {
                    const slot = availability[day] || DEFAULT_AVAILABILITY[day];
                    return (
                      <div key={day} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50 shadow-xs">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleAvailabilityToggle(day)}
                            className={`
                              rounded-xl px-3 py-1 text-[10px] font-black uppercase cursor-pointer transition-all shadow-xs
                              ${slot.isAvailable ? 'nav-pill-active text-white' : 'bg-slate-200 text-slate-600 border border-slate-300'}
                            `}
                          >
                            {slot.isAvailable ? 'Available' : 'Unavailable'}
                          </button>
                          <span className="font-extrabold text-slate-900 text-xs">{day}</span>
                        </div>

                        {slot.isAvailable && (
                          <div className="flex items-center gap-2 text-xs">
                            <input
                              type="time"
                              value={slot.start}
                              onChange={(e) => handleTimeChange(day, 'start', e.target.value)}
                              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-slate-900 font-semibold focus:outline-none"
                            />
                            <span className="text-slate-400 font-bold">-</span>
                            <input
                              type="time"
                              value={slot.end}
                              onChange={(e) => handleTimeChange(day, 'end', e.target.value)}
                              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-slate-900 font-semibold focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 3: Verification Documents (Strict AND: ID Card + >= 1 Supporting Document) */}
            {step === 3 && (() => {
              const docCheck = validateVerificationDocuments(documents);
              return (
              <div className="space-y-5">
                <div className="border-b border-slate-200 pb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-heading font-black text-base text-slate-900">
                    Step 3: Verification Credentials
                  </h3>
                  <span className="text-[11px] font-bold text-blue-600">Required: ID Card AND at least 1 Supporting Document</span>
                </div>

                {/* Live 2-Requirement Readiness Banner */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold ${
                    docCheck.hasIdDocument
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}>
                    {docCheck.hasIdDocument ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
                    )}
                    <span>1. Government ID Card (Required)</span>
                  </div>
                  <div className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold ${
                    docCheck.hasSupportingDocument
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}>
                    {docCheck.hasSupportingDocument ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
                    )}
                    <span>2. At least 1 Supporting Document (Required)</span>
                  </div>
                </div>

                <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl bg-white overflow-hidden shadow-2xs">
                  {DOC_SLOTS.map((slot) => {
                    const existingDoc = documents.find(
                      (d) =>
                        d.type.toLowerCase() === slot.type.toLowerCase() ||
                        (slot.type.includes('CNIC') && (d.type.toLowerCase().includes('cnic') || d.type.toLowerCase().includes('identity')))
                    );
                    const isUploadingThis = uploadingDocType === slot.type;
                    const inputId = `doc-upload-${slot.type.replace(/[^a-zA-Z0-9]/g, '-')}`;

                    return (
                      <div key={slot.type} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
                            existingDoc?.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                              : existingDoc
                              ? 'bg-amber-50 text-amber-600 border-amber-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}>
                            <FileText className="h-4.5 w-4.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs sm:text-sm font-black text-slate-900">{slot.label}</span>
                              {slot.required ? (
                                <span className="text-[10px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">Required</span>
                              ) : (
                                <span className="text-[10px] font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">Supporting (1+ Required)</span>
                              )}
                              {existingDoc && (
                                <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                                  existingDoc.status === 'approved'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : existingDoc.status === 'rejected'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}>
                                  {existingDoc.status}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 font-medium mt-0.5">{slot.hint}</p>
                            {existingDoc?.fileUrl && (
                              <a
                                href={existingDoc.fileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline mt-1"
                              >
                                <span>View uploaded file</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          <input
                            id={inputId}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleDirectDocUpload(slot.type, file);
                              e.target.value = '';
                            }}
                          />
                          <label
                            htmlFor={inputId}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer transition-all shadow-2xs ${
                              existingDoc
                                ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                                : 'nav-pill-active text-white hover:shadow-md'
                            } ${isUploadingThis ? 'opacity-60 pointer-events-none' : ''}`}
                          >
                            {isUploadingThis ? (
                              <>
                                <div className="h-3.5 w-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                <span>Uploading...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="h-3.5 w-3.5" />
                                <span>{existingDoc ? 'Replace' : 'Upload'}</span>
                              </>
                            )}
                          </label>
                          {existingDoc && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDocument(existingDoc.id)}
                              className="p-2 text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl border border-rose-200/70 cursor-pointer transition-colors"
                              title="Remove document"
                            >
                              <Trash className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })()}

            {/* Stepper Control Buttons */}
            <div className="flex justify-between items-center border-t border-slate-200 pt-6">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={handlePrevStep}
                  className="rounded-2xl border border-slate-200 bg-slate-100 hover:bg-slate-200 px-5 py-3 text-xs font-bold text-slate-700 shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <ArrowLeft className="h-4 w-4 text-blue-600" />
                  <span>Back</span>
                </button>
              ) : (
                <div />
              )}

              {step < 3 ? (
                <button
                  onClick={handleNextStep}
                  className="rounded-2xl nav-pill-active px-6 py-3 text-xs font-black text-white shadow-md shadow-blue-500/20 inline-flex items-center gap-2 cursor-pointer ml-auto uppercase tracking-wider active:scale-95 transition-all"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  onClick={handleProfFormSubmit}
                  disabled={isProfSubmitting}
                  className={`
                    rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 px-6 py-3 text-xs font-black text-white shadow-md shadow-blue-500/20 inline-flex items-center gap-2 cursor-pointer ml-auto uppercase tracking-wider active:scale-95 transition-all
                    ${isProfSubmitting ? 'opacity-70 cursor-not-allowed' : ''}
                  `}
                >
                  <span>{isProfSubmitting ? 'Saving Application...' : 'Submit Application'}</span>
                  {isProfSubmitting ? (
                    <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>

          </div>
        </div>
      )}

    </div>
  );
}

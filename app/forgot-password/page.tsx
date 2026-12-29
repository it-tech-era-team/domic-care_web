'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import PasswordStrengthRules from '@/components/PasswordStrengthRules';
import { validatePasswordStrength } from '@/lib/validation';
import {
  KeyRound, Mail, ArrowRight, Loader2, Zap, Clock,
  MapPin, PhoneCall, ShieldAlert, CheckCircle2, ArrowLeft,
  ShieldCheck, Lock, Eye, EyeOff, RefreshCw
} from 'lucide-react';

type ResetStep = 'email' | 'otp' | 'password';

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // 2-Minute Resend Countdown Timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const interval = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldown]);

  const requestOtp = async (isResend: boolean) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;
    if (isResend && cooldown > 0) return;

    setError('');
    setInfoMessage('');
    if (isResend) setIsResending(true);
    else setIsSubmitting(true);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const retrySec = json?.error?.details?.retryAfterSeconds;
        if (res.status === 429 && typeof retrySec === 'number' && retrySec > 0) {
          setCooldown(retrySec);
          setStep('otp');
        }
        throw new Error(json.error?.message || json.error || 'Failed to send verification code.');
      }

      const nextCooldown = Number(json?.data?.resendAfterSeconds || 120);
      setCooldown(nextCooldown);
      setOtp('');
      setStep('otp');
      setInfoMessage(
        isResend
          ? 'A new 6-digit verification code has been sent to your email.'
          : 'We sent a 6-digit verification code to your email. Please enter it below.'
      );
    } catch (err: any) {
      setError(err.message || 'Unable to process your request. Please try again.');
    } finally {
      setIsSubmitting(false);
      setIsResending(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    await requestOtp(false);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otp.replace(/\D/g, '').trim();
    if (cleanOtp.length !== 6 || isSubmitting) {
      setError('Please enter the 6-digit verification code from your email.');
      return;
    }

    setError('');
    setInfoMessage('');
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/auth/verify-reset-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: cleanOtp,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        throw new Error(json?.error?.message || json?.error || 'Invalid or expired verification code.');
      }

      const token = json?.data?.resetToken;
      if (!token) {
        throw new Error('Verification succeeded but reset session token is missing.');
      }

      setResetToken(token);
      setStep('password');
      setInfoMessage('Code verified! Choose a strong new password for your account.');
    } catch (err: any) {
      setError(err.message || 'Unable to verify code. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      setError(
        pwCheck.error ||
          'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setError('');
    setInfoMessage('');
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken,
          password: newPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        throw new Error(json?.error?.message || json?.error || 'Could not reset password.');
      }

      router.replace('/login?reset=success');
    } catch (err: any) {
      setError(err.message || 'Password reset failed. Please try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen relative overflow-hidden bg-slate-950 font-sans w-full overflow-x-hidden">
      <Navbar />

      <main className="flex-1 relative flex items-center justify-center p-4 sm:p-6 lg:p-12">
        {/* Background Image Layer with Dark Royal Blue Gradient */}
        <div className="absolute inset-0 z-0">
          <img
            src="/hero/admin-hero.jpg"
            alt="Care Background"
            className="w-full h-full object-cover filter brightness-[0.4]"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=1600&auto=format&fit=crop&q=80';
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-blue-950/95 via-blue-900/90 to-indigo-950/95 backdrop-blur-[2px]" />
        </div>

        <div className="mx-auto max-w-7xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center relative z-10 py-6">
          {/* Left Column: Hero Banner */}
          <div className="lg:col-span-7 space-y-6 text-white text-left pr-0 lg:pr-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 border border-amber-400/40 px-4 py-1.5 text-xs font-extrabold text-amber-300 shadow-sm backdrop-blur-md">
              <Zap className="h-3.5 w-3.5 text-amber-400 fill-amber-400" />
              <span>Immediate 24/7 Response</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-white leading-[1.1]">
                Need Immediate Care?
              </h1>
              <p className="text-sm sm:text-base text-blue-100/90 max-w-lg leading-relaxed font-medium">
                We're here for you. Get compassionate, certified professional care right at home, whenever you need it most.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
              <div className="p-4 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md space-y-1.5 shadow-lg">
                <div className="h-9 w-9 rounded-xl bg-blue-500/30 border border-blue-400/40 flex items-center justify-center text-blue-300">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-blue-200 uppercase tracking-wider">Caregiver Availability</span>
                  <span className="block text-xs font-black text-white">24/7 Immediate Dispatch</span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md space-y-1.5 shadow-lg">
                <div className="h-9 w-9 rounded-xl bg-blue-500/30 border border-blue-400/40 flex items-center justify-center text-blue-300">
                  <Zap className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-blue-200 uppercase tracking-wider">Average Response Time</span>
                  <span className="block text-xs font-black text-white">Within 30 Minutes</span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md space-y-1.5 shadow-lg">
                <div className="h-9 w-9 rounded-xl bg-blue-500/30 border border-blue-400/40 flex items-center justify-center text-blue-300">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-blue-200 uppercase tracking-wider">Nearby Caregivers</span>
                  <span className="block text-xs font-black text-white">Verified & Local To You</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-4 border-t border-white/15">
              <a
                href="tel:+359892760944"
                className="inline-flex items-center gap-3.5 bg-blue-600/50 hover:bg-blue-600/70 border border-blue-400/30 rounded-2xl px-5 py-3 backdrop-blur-md text-white shadow-xl transition-all"
              >
                <div className="h-10 w-10 rounded-xl bg-blue-500 flex items-center justify-center shadow-md shrink-0">
                  <PhoneCall className="h-5 w-5 text-white" />
                </div>
                <div>
                  <span className="block text-sm font-black text-white tracking-wide">+359 89 276 0944</span>
                  <span className="block text-[10px] text-blue-200 font-semibold">Call Now for Immediate Assistance</span>
                </div>
              </a>

              <div className="hidden sm:flex items-center gap-3">
                <div className="relative h-20 w-20 rounded-full bg-gradient-to-tr from-blue-600 to-sky-400 border-2 border-white/40 flex flex-col items-center justify-center text-center shadow-2xl animate-pulse">
                  <span className="text-xl font-black text-white leading-none">30</span>
                  <span className="text-[8px] font-black uppercase text-blue-100 tracking-wider">Min Arrival</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: 3-Step OTP Reset Card */}
          <div className="lg:col-span-5 w-full flex justify-center lg:justify-end">
            <div className="w-full max-w-md bg-white rounded-3xl p-8 sm:p-10 shadow-2xl border border-slate-100 animate-fade-in text-slate-900">
              <div className="space-y-6">
                {/* Step Indicator */}
                <div className="flex items-center justify-center gap-2">
                  {(['email', 'otp', 'password'] as ResetStep[]).map((s, idx) => {
                    const stepIndex = step === 'email' ? 0 : step === 'otp' ? 1 : 2;
                    const active = idx <= stepIndex;
                    return (
                      <div key={s} className="flex items-center gap-2">
                        <div
                          className={`h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-black transition-colors ${
                            active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {idx + 1}
                        </div>
                        {idx < 2 && (
                          <div className={`h-0.5 w-8 rounded-full ${idx < stepIndex ? 'bg-blue-600' : 'bg-slate-200'}`} />
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="text-center space-y-2">
                  <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 shadow-2xs mb-1">
                    {step === 'otp' ? (
                      <ShieldCheck className="h-6 w-6" />
                    ) : step === 'password' ? (
                      <Lock className="h-6 w-6" />
                    ) : (
                      <KeyRound className="h-6 w-6" />
                    )}
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                    {step === 'email'
                      ? 'Reset Password'
                      : step === 'otp'
                      ? 'Enter Verification Code'
                      : 'Create New Password'}
                  </h2>
                  <p className="text-xs text-slate-500 font-medium leading-relaxed">
                    {step === 'email'
                      ? 'Enter your account email and we will send you a 6-digit verification code.'
                      : step === 'otp'
                      ? `Enter the 6-digit code sent to ${email.trim().toLowerCase()}.`
                      : 'Choose a strong new password for your DomicCare account.'}
                  </p>
                </div>

                {infoMessage && (
                  <div className="flex items-start gap-2.5 rounded-2xl bg-emerald-50 p-3.5 text-xs font-bold text-emerald-800 border border-emerald-200 animate-fade-in">
                    <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{infoMessage}</span>
                  </div>
                )}

                {error && (
                  <div className="flex items-center gap-2 rounded-2xl bg-rose-50 p-3.5 text-xs font-bold text-rose-600 border border-rose-200 animate-fade-in">
                    <ShieldAlert className="h-4.5 w-4.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* STEP 1: Email */}
                {step === 'email' && (
                  <form onSubmit={handleSendOtp} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="email" className="block text-xs font-bold text-slate-700">
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-slate-400" />
                        <input
                          type="email"
                          id="email"
                          required
                          disabled={isSubmitting}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 pl-11 pr-4 py-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-600/10 transition-all disabled:opacity-60"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3.5 text-sm font-bold text-white hover:bg-blue-700 shadow-lg shadow-blue-500/25 transition-all cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                          <span>Sending OTP...</span>
                        </>
                      ) : (
                        <>
                          <span>Send Verification Code</span>
                          <ArrowRight className="h-4.5 w-4.5" />
                        </>
                      )}
                    </button>
                  </form>
                )}

                {/* STEP 2: 6-Digit OTP + 2-Minute Timer */}
                {step === 'otp' && (
                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="otp" className="block text-xs font-bold text-slate-700 text-center">
                        6-Digit Verification Code
                      </label>
                      <input
                        id="otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        disabled={isSubmitting}
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3.5 text-center font-mono text-2xl font-black tracking-[0.5em] text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-600/10 transition-all"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || otp.length !== 6}
                      className="w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3.5 text-sm font-bold text-white hover:bg-blue-700 shadow-lg shadow-blue-500/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                          <span>Verifying...</span>
                        </>
                      ) : (
                        <>
                          <span>Verify Code</span>
                          <ArrowRight className="h-4.5 w-4.5" />
                        </>
                      )}
                    </button>

                    {/* 2-Minute Countdown & Resend OTP */}
                    <div className="flex flex-col items-center gap-2 pt-1">
                      {cooldown > 0 ? (
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-bold text-slate-600">
                          <Clock className="h-3.5 w-3.5 text-blue-600" />
                          <span>Resend OTP in {formatCountdown(cooldown)}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isResending}
                          onClick={() => requestOtp(true)}
                          className="inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-600 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {isResending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          <span>{isResending ? 'Sending new code...' : 'Resend / Regenerate OTP'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setStep('email');
                          setError('');
                          setInfoMessage('');
                        }}
                        className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        Change email address
                      </button>
                    </div>
                  </form>
                )}

                {/* STEP 3: New Password */}
                {step === 'password' && (
                  <form onSubmit={handleResetPassword} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="newPass" className="block text-xs font-bold text-slate-700">
                        New Password
                      </label>
                      <div className="relative">
                        <Lock className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-slate-400" />
                        <input
                          id="newPass"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          disabled={isSubmitting}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Strong password (8+ chars)"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 pl-11 pr-11 py-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-600/10 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute top-3.5 right-3.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                        </button>
                      </div>
                      <PasswordStrengthRules password={newPassword} />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="confirmPass" className="block text-xs font-bold text-slate-700">
                        Confirm New Password
                      </label>
                      <div className="relative">
                        <Lock className="absolute top-3.5 left-3.5 h-4.5 w-4.5 text-slate-400" />
                        <input
                          id="confirmPass"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          disabled={isSubmitting}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 pl-11 pr-4 py-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-600/10 transition-all"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3.5 text-sm font-bold text-white hover:bg-blue-700 shadow-lg shadow-blue-500/25 transition-all cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                          <span>Updating Password...</span>
                        </>
                      ) : (
                        <>
                          <span>Update Password</span>
                          <ArrowRight className="h-4.5 w-4.5" />
                        </>
                      )}
                    </button>
                  </form>
                )}

                <div className="text-center pt-2 border-t border-slate-100">
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600 transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to Sign In</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

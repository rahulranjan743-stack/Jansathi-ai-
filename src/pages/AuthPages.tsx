import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ConfirmationResult, isSignInWithEmailLink } from 'firebase/auth';
import {
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  Mail,
  Smartphone,
  RefreshCw,
  KeyRound,
  AlertCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { auth } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { EDUCATION_LEVELS, INCOME_RANGES, INDIAN_STATES, OCCUPATIONS } from '../data/constants';
import { JanSathiLogo } from '../components/JanSathiLogo';

const GoogleMark: React.FC = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4 shrink-0">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

const AuthBrandPanel: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div className="bg-[#15345B] text-white p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden w-full">
    <svg
      aria-hidden="true"
      viewBox="0 0 400 320"
      fill="none"
      className="pointer-events-none absolute -bottom-10 -right-10 w-80 h-64 opacity-20"
    >
      <path d="M20 260C110 100 290 100 380 260" stroke="#2CB6A7" strokeWidth="2.5" />
      <circle cx="200" cy="140" r="5" fill="#F29D38" />
    </svg>

    <div className="relative">
      <JanSathiLogo variant="full" theme="dark" size="lg" />
      <p className="mt-4 text-xs font-semibold tracking-wide text-[#F29D38] uppercase">
        Every Opportunity. Every Citizen. One Platform.
      </p>
      <h2 className="mt-4 font-display text-2xl font-bold leading-snug text-white">
        {title}
      </h2>
      <p className="mt-2 text-sm text-[#E7EEF7]/85 leading-relaxed">
        {subtitle}
      </p>
    </div>

    <ul className="relative mt-8 space-y-3 text-xs text-[#E7EEF7]">
      <li className="flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-[#2CB6A7] shrink-0 mt-0.5" />
        <span>Firebase-secured citizen accounts synced across devices.</span>
      </li>
      <li className="flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-[#2CB6A7] shrink-0 mt-0.5" />
        <span>Email verification & SMS OTP protection without storing sensitive IDs.</span>
      </li>
      <li className="flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-[#2CB6A7] shrink-0 mt-0.5" />
        <span>Track application timelines, deadlines, and household benefits in EN, HI & KN.</span>
      </li>
    </ul>
  </div>
);

const ProviderSetupHint: React.FC<{ provider?: 'email' | 'phone' | 'google' }> = ({ provider }) => {
  if (!provider) return null;
  const label = provider === 'phone' ? 'Phone (SMS OTP)' : 'Email/Password';
  const consoleUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
  return (
    <div className="mt-3 p-3 rounded-[10px] bg-[#D99527]/10 border border-[#D99527]/40 text-xs text-[#243449] dark:text-[#F1F5F9]">
      <p className="font-semibold text-[#D99527] flex items-center gap-1.5">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" /> Firebase Console Provider Setup Required
      </p>
      <p className="mt-1 text-[#66758A] dark:text-[#AAB8C8]">
        Enable <span className="font-semibold">{label}</span> in Firebase Console →{' '}
        <span className="font-mono">Authentication → Sign-in method</span> to activate this login flow.
      </p>
      <a
        href={consoleUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1.5 inline-flex items-center gap-1 font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline"
      >
        Open Firebase Sign-in Providers ({firebaseConfig.projectId}) →
      </a>
    </div>
  );
};

export const LoginPage: React.FC = () => {
  const {
    login,
    loginWithGoogle,
    loginWithDemo,
    sendPhoneOtp,
    verifyPhoneOtp,
    sendEmailOtpLink,
    completeEmailOtpLink,
    resendEmailVerification,
    refreshEmailVerification,
    firebaseUser,
  } = useApp();
  const navigate = useNavigate();

  const [authTab, setAuthTab] = useState<'password' | 'otp'>('password');
  const [otpChannel, setOtpChannel] = useState<'phone' | 'emailLink'>('phone');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpConfirm, setOtpConfirm] = useState<ConfirmationResult | null>(null);

  const [emailLinkAddress, setEmailLinkAddress] = useState('');
  const [emailLinkSent, setEmailLinkSent] = useState(false);

  const [needsVerifyBanner, setNeedsVerifyBanner] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [providerHint, setProviderHint] = useState<'email' | 'phone' | 'google' | undefined>(undefined);

  // Handle returning passwordless email sign-in links automatically
  useEffect(() => {
    if (isSignInWithEmailLink(auth, window.location.href)) {
      setAuthTab('otp');
      setOtpChannel('emailLink');
      setSubmitting(true);
      void completeEmailOtpLink().then((res) => {
        setSubmitting(false);
        if (res.ok) {
          navigate('/dashboard');
        } else if (res.error) {
          setError(res.error);
        }
      });
    }
  }, []);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setProviderHint(undefined);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    const res = await login(email, password);
    setSubmitting(false);

    if (!res.ok) {
      setError(res.error || 'Unable to sign in.');
      setProviderHint(res.needsProviderEnable);
      return;
    }

    if (res.needsEmailVerification) {
      setNeedsVerifyBanner(true);
      setInfo('Signed in, but your email is not verified yet. Please verify your email to enable cloud sync.');
      return;
    }

    navigate('/dashboard');
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    setProviderHint(undefined);
    setSubmitting(true);
    const res = await loginWithGoogle();
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Google sign-in failed.');
      setProviderHint(res.needsProviderEnable);
      return;
    }
    navigate('/dashboard');
  };

  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setProviderHint(undefined);

    const digits = phoneInput.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Please enter a valid 10-digit mobile number (or include country code like +91).');
      return;
    }

    setSubmitting(true);
    const res = await sendPhoneOtp(phoneInput, 'recaptcha-login-container');
    setSubmitting(false);
    if (!res.ok || !res.confirmationResult) {
      setError(res.error || 'Failed to send SMS OTP.');
      setProviderHint(res.needsProviderEnable);
      return;
    }

    setOtpConfirm(res.confirmationResult);
    setInfo('6-digit OTP sent via Firebase SMS verification. Enter the code below.');
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpConfirm) return;
    setError('');
    setInfo('');

    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('Please enter the 6-digit OTP code.');
      return;
    }

    setSubmitting(true);
    const res = await verifyPhoneOtp(otpConfirm, otpCode);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Invalid OTP code.');
      return;
    }
    navigate('/dashboard');
  };

  const handleSendEmailOtpLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setProviderHint(undefined);

    if (!emailLinkAddress.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLinkAddress.trim())) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    const res = await sendEmailOtpLink(emailLinkAddress);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Could not send sign-in verification link.');
      setProviderHint(res.needsProviderEnable);
      return;
    }
    setEmailLinkSent(true);
    setInfo(`Verification sign-in link sent to ${emailLinkAddress.trim()}. Open the link on this device to sign in.`);
  };

  const handleCheckEmailVerified = async () => {
    setError('');
    setSubmitting(true);
    const res = await refreshEmailVerification();
    setSubmitting(false);
    if (res.verified) {
      navigate('/dashboard');
    } else {
      setError(res.error || 'Email is still pending verification. Click the verification link in your inbox, then check again.');
    }
  };

  const handleResendVerification = async () => {
    setError('');
    setSubmitting(true);
    const res = await resendEmailVerification();
    setSubmitting(false);
    if (res.ok) {
      setInfo('A fresh verification email has been sent to your inbox.');
    } else {
      setError(res.error || 'Could not resend verification email.');
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      <div className="js-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-md">
        <div className="lg:col-span-5 flex">
          <AuthBrandPanel
            title="Welcome back to your Citizen Opportunity Hub"
            subtitle="Sign in with email, SMS OTP, or Google to view matched government schemes, saved recruitments, and application follow-ups."
          />
        </div>

        <section className="lg:col-span-7 p-6 sm:p-10 bg-white dark:bg-[#19283B]">
          <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Sign in to JanSathi AI
          </h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Access your personalized scheme recommendations, saved jobs, and application tracker.
          </p>

          {/* Auth Mode Tabs */}
          <div className="mt-5 grid grid-cols-2 gap-2 p-1 rounded-[12px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F]">
            <button
              type="button"
              onClick={() => {
                setAuthTab('password');
                setError('');
                setInfo('');
              }}
              className={`py-2 px-3 rounded-[9px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                authTab === 'password'
                  ? 'bg-[#15345B] text-white shadow-sm'
                  : 'text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-white'
              }`}
            >
              <Mail className="w-3.5 h-3.5" /> Email & Password
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('otp');
                setError('');
                setInfo('');
              }}
              className={`py-2 px-3 rounded-[9px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                authTab === 'otp'
                  ? 'bg-[#15345B] text-white shadow-sm'
                  : 'text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" /> OTP Verification
            </button>
          </div>

          {error && (
            <div role="alert" className="mt-4 p-3 rounded-[10px] bg-[#D94B4B]/10 border border-[#D94B4B]/40 text-xs font-medium text-[#D94B4B] dark:text-[#F87171]">
              {error}
            </div>
          )}

          {info && (
            <div role="status" className="mt-4 p-3 rounded-[10px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#168C83]/35 text-xs font-medium text-[#168C83] dark:text-[#2CB6A7]">
              {info}
            </div>
          )}

          <ProviderSetupHint provider={providerHint} />

          {needsVerifyBanner && firebaseUser && !firebaseUser.emailVerified && (
            <div className="mt-4 p-4 rounded-[12px] bg-[#E7EEF7] dark:bg-[#1E324B] border border-[#356AC3]/30 space-y-3">
              <p className="text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9]">
                Verify email address ({firebaseUser.email})
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCheckEmailVerified}
                  className="px-3.5 py-2 rounded-[9px] bg-[#168C83] hover:bg-[#12776f] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> I&apos;ve Verified — Continue
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleResendVerification}
                  className="px-3.5 py-2 rounded-[9px] border border-[#15345B]/25 dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:bg-white/60 dark:hover:bg-[#19283B] cursor-pointer disabled:opacity-60"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="px-3 py-2 text-xs font-medium text-[#66758A] dark:text-[#AAB8C8] hover:underline cursor-pointer"
                >
                  Open Dashboard anyway
                </button>
              </div>
            </div>
          )}

          {authTab === 'password' ? (
            <form onSubmit={handlePasswordSubmit} noValidate className="mt-5 space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="citizen@example.com"
                  className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="text-xs font-semibold text-[#243449] dark:text-[#AAB8C8]">
                    Password
                  </label>
                  <Link to="/forgot-password" className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#66758A] hover:text-[#15345B] dark:hover:text-white cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('phone');
                    setError('');
                    setInfo('');
                  }}
                  className={`px-3 py-1.5 rounded-[8px] font-semibold border cursor-pointer ${
                    otpChannel === 'phone'
                      ? 'border-[#168C83] bg-[#E8F5F2] dark:bg-[#132F35] text-[#168C83] dark:text-[#2CB6A7]'
                      : 'border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8]'
                  }`}
                >
                  Mobile SMS OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('emailLink');
                    setError('');
                    setInfo('');
                  }}
                  className={`px-3 py-1.5 rounded-[8px] font-semibold border cursor-pointer ${
                    otpChannel === 'emailLink'
                      ? 'border-[#168C83] bg-[#E8F5F2] dark:bg-[#132F35] text-[#168C83] dark:text-[#2CB6A7]'
                      : 'border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8]'
                  }`}
                >
                  Email Verification Link
                </button>
              </div>

              {otpChannel === 'phone' ? (
                !otpConfirm ? (
                  <form onSubmit={handleSendPhoneOtp} className="space-y-3">
                    <div>
                      <label htmlFor="login-phone" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                        Mobile Number
                      </label>
                      <input
                        id="login-phone"
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="+91 9876543210"
                        className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                      />
                      <p className="mt-1 text-[11px] text-[#66758A] dark:text-[#94A3B8]">
                        10-digit Indian numbers automatically default to +91.
                      </p>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 px-4 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold cursor-pointer disabled:opacity-60"
                    >
                      {submitting ? 'Sending OTP...' : 'Send 6-Digit SMS OTP'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyPhoneOtp} className="space-y-3">
                    <div>
                      <label htmlFor="login-otp-code" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                        Enter 6-Digit OTP
                      </label>
                      <input
                        id="login-otp-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm font-mono tracking-widest text-[#243449] dark:text-[#F1F5F9]"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="flex-1 py-2.5 px-4 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                      >
                        {submitting ? 'Verifying...' : 'Verify OTP & Sign In'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpConfirm(null);
                          setOtpCode('');
                          setInfo('');
                        }}
                        className="px-3.5 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] cursor-pointer"
                      >
                        Change Number
                      </button>
                    </div>
                  </form>
                )
              ) : (
                <form onSubmit={handleSendEmailOtpLink} className="space-y-3">
                  <div>
                    <label htmlFor="login-email-link" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                      Email Address for Passwordless Link
                    </label>
                    <input
                      id="login-email-link"
                      type="email"
                      value={emailLinkAddress}
                      onChange={(e) => setEmailLinkAddress(e.target.value)}
                      placeholder="citizen@example.com"
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold cursor-pointer disabled:opacity-60"
                  >
                    {submitting
                      ? 'Sending Verification Link...'
                      : emailLinkSent
                        ? 'Resend Sign-In Link'
                        : 'Send Instant Sign-In Link'}
                  </button>
                </form>
              )}
              <div id="recaptcha-login-container" />
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-4 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
            >
              <GoogleMark />
              <span>Continue with Google</span>
            </button>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  loginWithDemo('citizen');
                  navigate('/dashboard');
                }}
                className="py-2 px-3 rounded-[10px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#168C83]/30 text-[11px] font-semibold text-[#168C83] dark:text-[#2CB6A7] cursor-pointer"
              >
                Demo Citizen Preview
              </button>
              <button
                type="button"
                onClick={() => {
                  loginWithDemo('admin');
                  navigate('/admin');
                }}
                className="py-2 px-3 rounded-[10px] bg-[#E7EEF7] dark:bg-[#1E324B] border border-[#356AC3]/25 text-[11px] font-semibold text-[#15345B] dark:text-[#F1F5F9] cursor-pointer"
              >
                Demo Admin Preview
              </button>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-[#66758A] dark:text-[#AAB8C8]">
            New to JanSathi AI?{' '}
            <Link to="/register" className="font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
              Create Citizen Account
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
};

export const RegisterPage: React.FC = () => {
  const {
    register,
    loginWithGoogle,
    resendEmailVerification,
    refreshEmailVerification,
    linkPhoneOtp,
    confirmLinkPhoneOtp,
    firebaseUser,
  } = useApp();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [state, setState] = useState('Karnataka');
  const [district, setDistrict] = useState('');
  const [age, setAge] = useState('22');
  const [educationQualification, setEducationQualification] = useState<string>(EDUCATION_LEVELS[4]);
  const [occupation, setOccupation] = useState<string>(OCCUPATIONS[0]);
  const [annualIncomeRange, setAnnualIncomeRange] = useState<string>(INCOME_RANGES[1].label);
  const [showPass, setShowPass] = useState(false);

  const [step, setStep] = useState<'form' | 'verify'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [providerHint, setProviderHint] = useState<'email' | 'phone' | 'google' | undefined>(undefined);

  // Optional SMS OTP linking on verification step
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpConfirm, setOtpConfirm] = useState<ConfirmationResult | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setProviderHint(undefined);

    if (fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!district.trim()) {
      setError('Please enter your District.');
      return;
    }
    const parsedAge = Number(age);
    if (!parsedAge || parsedAge < 13 || parsedAge > 105) {
      setError('Please enter a valid age between 13 and 105.');
      return;
    }

    setSubmitting(true);
    const res = await register({
      fullName,
      email,
      password,
      state,
      district,
      age: parsedAge,
      educationQualification,
      occupation,
      annualIncomeRange,
      interests: ['Healthcare', 'Education', 'Employment'],
    });
    setSubmitting(false);

    if (!res.ok) {
      setError(res.error || 'Could not create account.');
      setProviderHint(res.needsProviderEnable);
      return;
    }

    setStep('verify');
    setInfo(
      res.verificationEmailSent
        ? `Account created! We sent a verification email to ${email.trim()}.`
        : 'Account created! Please verify your email or mobile OTP to sync your citizen profile.',
    );
  };

  const handleGoogleSignUp = async () => {
    setError('');
    setProviderHint(undefined);
    setSubmitting(true);
    const res = await loginWithGoogle();
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Google sign-up failed.');
      setProviderHint(res.needsProviderEnable);
      return;
    }
    navigate('/dashboard');
  };

  const handleCheckVerified = async () => {
    setError('');
    setSubmitting(true);
    const res = await refreshEmailVerification();
    setSubmitting(false);
    if (res.verified) {
      navigate('/dashboard');
    } else {
      setError(res.error || 'Verification not detected yet. Open the link in your inbox and click again.');
    }
  };

  const handleResendEmail = async () => {
    setError('');
    setSubmitting(true);
    const res = await resendEmailVerification();
    setSubmitting(false);
    if (res.ok) {
      setInfo(`Verification email re-sent to ${firebaseUser?.email || email.trim()}.`);
    } else {
      setError(res.error || 'Could not resend verification email.');
    }
  };

  const handleSendPhoneVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setProviderHint(undefined);

    if (phoneInput.replace(/\D/g, '').length < 10) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }

    setSubmitting(true);
    const res = await linkPhoneOtp(phoneInput, 'recaptcha-register-container');
    setSubmitting(false);
    if (!res.ok || !res.confirmationResult) {
      setError(res.error || 'Unable to send OTP.');
      setProviderHint(res.needsProviderEnable);
      return;
    }
    setOtpConfirm(res.confirmationResult);
    setInfo('6-digit SMS OTP sent. Enter the code below to verify your citizen account.');
  };

  const handleConfirmPhoneVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpConfirm) return;
    setError('');

    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('Please enter the 6-digit OTP.');
      return;
    }

    setSubmitting(true);
    const res = await confirmLinkPhoneOtp(otpConfirm, otpCode);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'OTP verification failed.');
      return;
    }
    navigate('/dashboard');
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="js-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-md">
        <div className="lg:col-span-4 flex">
          <AuthBrandPanel
            title="Discover Every Scheme & Recruitment You Qualify For"
            subtitle="Create your Firebase-secured citizen profile to unlock personalized eligibility scoring and cross-device application tracking."
          />
        </div>

        <section className="lg:col-span-8 p-6 sm:p-8 bg-white dark:bg-[#19283B]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                {step === 'verify' ? 'Verify Your Citizen Account' : 'Create Your Citizen Account'}
              </h1>
              <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                {step === 'verify'
                  ? 'Complete email verification or mobile OTP verification to sync your profile across devices.'
                  : 'Get tailored government scheme alerts and track applications in one place.'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#21865B] dark:text-[#34D399] font-semibold shrink-0">
              <ShieldCheck className="w-4 h-4" /> No Aadhaar / Bank needed
            </span>
          </div>

          {error && (
            <div role="alert" className="mt-4 p-3 rounded-[10px] bg-[#D94B4B]/10 border border-[#D94B4B]/40 text-xs font-medium text-[#D94B4B] dark:text-[#F87171]">
              {error}
            </div>
          )}

          {info && (
            <div role="status" className="mt-4 p-3 rounded-[10px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#168C83]/35 text-xs font-medium text-[#168C83] dark:text-[#2CB6A7]">
              {info}
            </div>
          )}

          <ProviderSetupHint provider={providerHint} />

          {step === 'verify' ? (
            <div className="mt-6 space-y-6">
              <div className="p-5 rounded-[12px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] space-y-3">
                <h2 className="text-sm font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#F29D38]" /> Option 1: Email Verification
                </h2>
                <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
                  Check <span className="font-semibold text-[#243449] dark:text-[#F1F5F9]">{firebaseUser?.email || email}</span> and click the verification link sent by Firebase.
                </p>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleCheckVerified}
                    className="px-4 py-2 rounded-[10px] bg-[#168C83] hover:bg-[#12776f] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> I&apos;ve Verified — Open Dashboard
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleResendEmail}
                    className="px-4 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:bg-white dark:hover:bg-[#19283B] cursor-pointer disabled:opacity-60"
                  >
                    Resend Email
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-[12px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] space-y-3">
                <h2 className="text-sm font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#168C83] dark:text-[#2CB6A7]" /> Option 2: Instant 6-Digit SMS OTP Verification
                </h2>
                {!otpConfirm ? (
                  <form onSubmit={handleSendPhoneVerifyOtp} className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+91 9876543210"
                      className="flex-1 px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 rounded-[10px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {submitting ? 'Sending...' : 'Send SMS OTP'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmPhoneVerifyOtp} className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit OTP"
                      className="flex-1 px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-sm font-mono tracking-widest text-[#243449] dark:text-[#F1F5F9]"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 rounded-[10px] bg-[#168C83] hover:bg-[#12776f] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {submitting ? 'Verifying...' : 'Verify OTP & Continue'}
                    </button>
                  </form>
                )}
                <div id="recaptcha-register-container" />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-white cursor-pointer"
                >
                  Skip verification for now &amp; open Dashboard →
                </button>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Full Name *
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Priya Sharma"
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Email Address *
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="priya@example.com"
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-pass" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Password *
                    </label>
                    <div className="relative">
                      <input
                        id="reg-pass"
                        type={showPass ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min. 6 characters"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((s) => !s)}
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#66758A] cursor-pointer"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-confirm" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Confirm Password *
                    </label>
                    <input
                      id="reg-confirm"
                      type={showPass ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-state" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      State *
                    </label>
                    <select
                      id="reg-state"
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="reg-district" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      District *
                    </label>
                    <input
                      id="reg-district"
                      type="text"
                      required
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      placeholder="e.g., Bengaluru Urban"
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-age" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Age *
                    </label>
                    <input
                      id="reg-age"
                      type="number"
                      min={13}
                      max={105}
                      required
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-edu" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Education Qualification *
                    </label>
                    <select
                      id="reg-edu"
                      value={educationQualification}
                      onChange={(e) => setEducationQualification(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    >
                      {EDUCATION_LEVELS.map((ed) => (
                        <option key={ed} value={ed}>
                          {ed}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="reg-occ" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Occupation *
                    </label>
                    <select
                      id="reg-occ"
                      value={occupation}
                      onChange={(e) => setOccupation(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    >
                      {OCCUPATIONS.map((occ) => (
                        <option key={occ} value={occ}>
                          {occ}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="reg-inc" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Annual Family Income
                    </label>
                    <select
                      id="reg-inc"
                      value={annualIncomeRange}
                      onChange={(e) => setAnnualIncomeRange(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    >
                      {INCOME_RANGES.map((r) => (
                        <option key={r.label} value={r.label}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Creating Account...' : 'Create Account & Send Verification'}{' '}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-4">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleSignUp}
                  className="w-full py-2.5 px-4 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
                >
                  <GoogleMark />
                  <span>Sign up with Google</span>
                </button>
              </div>
            </>
          )}

          <p className="mt-6 text-center text-xs text-[#66758A] dark:text-[#AAB8C8]">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
              Sign In
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { sendPasswordReset, verifyResetCode, confirmResetPassword } = useApp();
  const location = useLocation();

  const params = new URLSearchParams(location.search);
  const oobCode = params.get('oobCode');
  const mode = params.get('mode');

  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetDone, setResetDone] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [providerHint, setProviderHint] = useState<'email' | 'phone' | 'google' | undefined>(undefined);

  useEffect(() => {
    if (oobCode && (!mode || mode === 'resetPassword')) {
      setSubmitting(true);
      void verifyResetCode(oobCode).then((res) => {
        setSubmitting(false);
        if (res.ok && res.email) {
          setVerifiedEmail(res.email);
        } else {
          setError(res.error || 'Reset code is invalid or expired.');
        }
      });
    }
  }, [oobCode, mode]);

  const handleSendResetEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setProviderHint(undefined);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    const res = await sendPasswordReset(email);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Could not send reset link.');
      setProviderHint(res.needsProviderEnable);
      return;
    }
    setSent(true);
  };

  const handleConfirmNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oobCode) return;
    setError('');

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const res = await confirmResetPassword(oobCode, newPassword);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Unable to update password.');
      return;
    }
    setResetDone(true);
  };

  return (
    <main className="max-w-md mx-auto px-4 py-12">
      <section className="js-card p-6 sm:p-8">
        <div className="mb-4">
          <JanSathiLogo variant="full" theme="light" size="sm" />
        </div>
        <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
          {verifiedEmail ? 'Create New Password' : 'Reset Password'}
        </h1>
        <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
          {verifiedEmail
            ? `Choose a new password for ${verifiedEmail}.`
            : 'Enter your registered email to receive a Firebase password recovery link.'}
        </p>

        {error && (
          <div role="alert" className="mt-4 p-3 rounded-[10px] bg-[#D94B4B]/10 border border-[#D94B4B]/40 text-xs font-medium text-[#D94B4B] dark:text-[#F87171]">
            {error}
          </div>
        )}

        <ProviderSetupHint provider={providerHint} />

        {resetDone ? (
          <div className="mt-5 p-4 rounded-[11px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#21865B]/30 text-sm text-[#21865B] dark:text-[#34D399] space-y-2">
            <p className="font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> Password updated successfully!
            </p>
            <Link to="/login" className="inline-block underline font-bold text-xs">
              Sign in with your new password →
            </Link>
          </div>
        ) : verifiedEmail && oobCode ? (
          <form onSubmit={handleConfirmNewPassword} className="mt-5 space-y-4">
            <div>
              <label htmlFor="new-pass" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                New Password
              </label>
              <input
                id="new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 6 characters"
                className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
            <div>
              <label htmlFor="confirm-new-pass" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                Confirm New Password
              </label>
              <input
                id="confirm-new-pass"
                type="password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              {submitting ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        ) : sent ? (
          <div className="mt-5 p-4 rounded-[11px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#21865B]/30 text-sm text-[#21865B] dark:text-[#34D399] space-y-3">
            <p>
              Password reset link sent to <span className="font-semibold">{email}</span>. Check your inbox and spam folder.
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                disabled={submitting}
                onClick={handleSendResetEmail}
                className="font-bold underline cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Resending...' : 'Resend Reset Email'}
              </button>
              <Link to="/login" className="underline font-bold">
                Return to Sign In
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendResetEmail} noValidate className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                Email Address
              </label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="citizen@example.com"
                className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Sending Reset Link...' : 'Send Reset Link'}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-xs text-[#66758A] dark:text-[#AAB8C8]">
          <Link to="/login" className="font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
            Back to Sign In
          </Link>
        </p>
      </section>
    </main>
  );
};

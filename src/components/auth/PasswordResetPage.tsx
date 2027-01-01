import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, Store } from 'lucide-react';
import { requestPasswordReset, resetPassword } from '../../lib/passwordReset';

interface PasswordResetPageProps {
  initialEmail: string;
  onBack: (email: string) => void;
}

export function PasswordResetPage({ initialEmail, onBack }: PasswordResetPageProps) {
  const [email, setEmail] = useState(initialEmail.trim().toLowerCase());
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timeout = window.setTimeout(() => setResendSeconds(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timeout);
  }, [resendSeconds]);

  const sendCode = async () => {
    setBusy(true);
    setError('');
    try {
      const nextChallengeId = await requestPasswordReset(email);
      setEmail(email.trim().toLowerCase());
      setChallengeId(nextChallengeId);
      setCode('');
      setResendSeconds(60);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send a reset code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!challengeId) {
      await sendCode();
      return;
    }
    setError('');
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the six-digit code from your email.');
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError('Use a password between 8 and 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await resetPassword(email, challengeId, code, password);
      setCode('');
      setPassword('');
      setConfirmPassword('');
      setChallengeId('');
      setComplete(true);
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Could not reset your password. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-stone-50 via-amber-50 to-orange-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md animate-fade-in">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4 shadow-lg" style={{ background: 'linear-gradient(135deg, var(--brand-wine), var(--brand-wine-dark))' }}>
            <Store className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Reset your password</h1>
          <p className="text-gray-600">For admins, managers, and the platform owner</p>
        </div>
        <div className="card p-8 shadow-lg border-0">
          {complete ? (
            <>
              <p role="status" className="rounded-xl bg-emerald-50 px-3 py-3 text-sm text-emerald-800">Your password has been reset. Sign in with your new password and complete email verification.</p>
              <button type="button" onClick={() => onBack(email)} className="btn btn-primary mt-5 h-11 w-full font-semibold">Back to sign in</button>
            </>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-5">
                <fieldset disabled={busy} className="space-y-5">
                  <div>
                    <label htmlFor="reset-email" className="mb-2 block text-sm font-semibold text-gray-700">Account email</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <input id="reset-email" type="email" autoComplete="username" maxLength={254} required readOnly={Boolean(challengeId)} value={email} onChange={event => setEmail(event.target.value)} className={`input h-11 pl-10 ${challengeId ? 'bg-gray-100' : ''}`} placeholder="Enter your account email" />
                    </div>
                  </div>
                  {challengeId ? (
                    <>
                      <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">If this email belongs to an eligible account, a six-digit code will arrive shortly. Enter the latest code below. It expires in 10 minutes. Check your spam folder too.</p>
                      <div>
                        <label htmlFor="reset-code" className="mb-2 block text-sm font-semibold text-gray-700">Email verification code</label>
                        <input id="reset-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="input h-11 text-center tracking-[0.5em]" placeholder="Six-digit code" />
                      </div>
                      <div>
                        <label htmlFor="reset-password" className="mb-2 block text-sm font-semibold text-gray-700">New password</label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                          <input id="reset-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} className="input h-11 pl-10 pr-12" placeholder="At least 8 characters" />
                          <button type="button" onClick={() => setShowPassword(value => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600" aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}>
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="reset-password-confirm" className="mb-2 block text-sm font-semibold text-gray-700">Confirm new password</label>
                        <input id="reset-password-confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="input h-11" />
                      </div>
                    </>
                  ) : <p className="text-sm text-gray-600">Enter your registered email to receive a six-digit password reset code.</p>}
                </fieldset>
                {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
                <button type="submit" disabled={busy || (Boolean(challengeId) && code.length !== 6)} className="btn btn-primary h-11 w-full font-semibold shadow-md disabled:cursor-not-allowed disabled:opacity-50">
                  {busy ? 'Please wait…' : challengeId ? 'Verify code and reset password' : 'Send reset code'}
                </button>
              </form>
              {challengeId && (
                <div className="mt-4 flex justify-between gap-3 text-sm">
                  <button type="button" disabled={busy} onClick={() => { setChallengeId(''); setCode(''); setPassword(''); setConfirmPassword(''); setError(''); }} className="font-semibold text-gray-600 hover:text-gray-900 disabled:opacity-50">Change email</button>
                  <button type="button" disabled={busy || resendSeconds > 0} onClick={() => void sendCode()} className="font-semibold text-amber-800 hover:text-amber-900 disabled:opacity-50">{resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend code'}</button>
                </div>
              )}
              <button type="button" disabled={busy} onClick={() => onBack(email)} className="mt-6 flex items-center gap-2 text-sm font-semibold text-gray-600 hover:text-gray-900 disabled:opacity-50">
                <ArrowLeft className="h-4 w-4" /> Back to sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { ArrowUpRight, Eye, EyeOff, Lock, Mail, MessageCircle, Phone, Store, Users, Wine } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

type LoginMode = 'cashier' | 'admin';

const ONBOARDING_WHATSAPP_URL = `https://wa.me/254725510204?text=${encodeURIComponent(
  'Hello, I am interested in onboarding my business to Liquor Store POS. Please share the next steps.'
)}`;

export function LoginPage() {
  const { signIn, signInWithPin, requestPlatformOwnerOtp, requestPlatformOwnerPasswordReset, verifyPlatformOwnerOtp, loading } = useAuth();
  const [mode, setMode] = useState<LoginMode>('cashier');
  const [ownerOtpMode, setOwnerOtpMode] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [passwordResetSending, setPasswordResetSending] = useState(false);
  const [passwordResetRequested, setPasswordResetRequested] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailOtp, setEmailOtp] = useState('');

  const requestOtp = async () => {
    setOtpSending(true);
    try {
      await requestPlatformOwnerOtp(email);
      setOtpSent(true);
    } catch {
      // AuthContext shows a user-friendly error message.
    } finally {
      setOtpSending(false);
    }
  };

  const requestPasswordReset = async () => {
    setPasswordResetSending(true);
    try {
      await requestPlatformOwnerPasswordReset(email);
      setPasswordResetRequested(true);
    } catch {
      // AuthContext shows a user-friendly error message.
    } finally {
      setPasswordResetSending(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      if (mode === 'cashier') await signInWithPin(phone, pin);
      else if (ownerOtpMode) {
        if (!otpSent) await requestOtp();
        else await verifyPlatformOwnerOtp(email, emailOtp);
      } else await signIn(email.trim(), password);
    } catch {
      // AuthContext shows a user-friendly error message.
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-stone-50 via-amber-50 to-orange-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md animate-fade-in">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4 shadow-lg" style={{ background: 'linear-gradient(135deg, var(--brand-wine), var(--brand-wine-dark))' }}>
            <Wine className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Liquor Store POS</h1>
          <p className="text-gray-600">{mode === 'cashier' ? 'Cashier sign-in' : 'Administrator sign-in'}</p>
        </div>

        <div className="card p-8 shadow-lg border-0">
          <div className="mb-6 grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1">
            <button type="button" onClick={() => setMode('cashier')} aria-pressed={mode === 'cashier'} className={`rounded-lg px-3 py-2 text-sm font-semibold ${mode === 'cashier' ? 'bg-white text-amber-900 shadow-sm' : 'text-gray-600'}`}>
              Cashier PIN
            </button>
            <button type="button" onClick={() => setMode('admin')} aria-pressed={mode === 'admin'} className={`rounded-lg px-3 py-2 text-sm font-semibold ${mode === 'admin' ? 'bg-white text-amber-900 shadow-sm' : 'text-gray-600'}`}>
              Admin / manager
            </button>
          </div>

          {mode === 'admin' && (
            <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1">
              <button type="button" onClick={() => { setOwnerOtpMode(false); setOtpSent(false); setEmailOtp(''); }} aria-pressed={!ownerOtpMode} className={`rounded-lg px-3 py-2 text-sm font-semibold ${!ownerOtpMode ? 'bg-white text-amber-900 shadow-sm' : 'text-gray-600'}`}>
                Email &amp; password
              </button>
              <button type="button" onClick={() => { setOwnerOtpMode(true); setOtpSent(false); setEmailOtp(''); }} aria-pressed={ownerOtpMode} className={`rounded-lg px-3 py-2 text-sm font-semibold ${ownerOtpMode ? 'bg-white text-amber-900 shadow-sm' : 'text-gray-600'}`}>
                Platform owner code
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {mode === 'cashier' ? (
              <>
                <div>
                  <label htmlFor="cashier-phone" className="mb-2 block text-sm font-semibold text-gray-700">Phone number</label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input id="cashier-phone" type="tel" autoComplete="tel" required value={phone} onChange={event => setPhone(event.target.value)} className="input h-11 pl-10" placeholder="0712 345 678" />
                  </div>
                </div>
                <div>
                  <label htmlFor="cashier-login-pin" className="mb-2 block text-sm font-semibold text-gray-700">Six-digit PIN</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input id="cashier-login-pin" type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="input h-11 pl-10 text-center tracking-[0.5em]" />
                  </div>
                </div>
                <p className="text-xs text-gray-500">Your administrator creates your cashier account and PIN.</p>
              </>
            ) : (
              <>
                <div>
                  <label htmlFor="admin-email" className="mb-2 block text-sm font-semibold text-gray-700">Account email</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input id="admin-email" type="email" autoComplete="username" required value={email} onChange={event => { setEmail(event.target.value); setPasswordResetRequested(false); }} className="input h-11 pl-10" placeholder="Enter your email" />
                  </div>
                </div>
                {ownerOtpMode ? (
                  <>
                    {otpSent && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">If this is an active platform owner account, a sign-in code will arrive shortly.</p>}
                    {otpSent ? (
                      <div>
                        <label htmlFor="owner-email-otp" className="mb-2 block text-sm font-semibold text-gray-700">Email sign-in code</label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                          <input id="owner-email-otp" type="text" inputMode="numeric" autoComplete="one-time-code" required value={emailOtp} onChange={event => setEmailOtp(event.target.value.replace(/\s/g, '').slice(0, 12))} className="input h-11 pl-10 text-center tracking-[0.35em]" placeholder="Enter code" />
                        </div>
                      </div>
                    ) : <p className="text-xs leading-5 text-gray-500">We’ll email a one-time code to active platform owner accounts.</p>}
                  </>
                ) : (
                  <div>
                    <label htmlFor="admin-password" className="mb-2 block text-sm font-semibold text-gray-700">Account password</label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <input id="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} className="input h-11 pl-10 pr-12" placeholder="Enter your password" />
                      <button type="button" onClick={() => setShowPassword(value => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            <button type="submit" disabled={loading || otpSending || (mode === 'cashier' && pin.length !== 6)} className="btn btn-primary h-11 w-full font-semibold shadow-md disabled:cursor-not-allowed disabled:opacity-50">
              {loading || otpSending ? (otpSent ? 'Verifying…' : 'Sending code…') : mode === 'cashier' ? 'Sign in with PIN' : ownerOtpMode ? otpSent ? 'Verify code and sign in' : 'Email me a sign-in code' : 'Sign in'}
            </button>
          </form>

          {mode === 'admin' && !ownerOtpMode && (
            <div className="mt-3 text-right">
              <button type="button" onClick={() => void requestPasswordReset()} disabled={passwordResetSending || !email.trim()} className="text-sm font-semibold text-amber-800 hover:text-amber-900 disabled:cursor-not-allowed disabled:opacity-50">
                {passwordResetSending ? 'Sending reset email…' : 'Forgot password?'}
              </button>
              {passwordResetRequested && <p role="status" className="mt-2 text-left text-xs leading-5 text-gray-500">If this is the root platform owner account, a password reset email will arrive shortly.</p>}
            </div>
          )}

          {mode === 'admin' && ownerOtpMode && otpSent && (
            <div className="mt-3 flex justify-between text-sm">
              <button type="button" onClick={() => { setOtpSent(false); setEmailOtp(''); }} className="font-semibold text-gray-600 hover:text-gray-900">Change email</button>
              <button type="button" onClick={() => void requestOtp()} disabled={otpSending} className="font-semibold text-amber-800 hover:text-amber-900 disabled:opacity-50">Resend code</button>
            </div>
          )}

          <section className="relative mt-7 overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-white via-amber-50 to-orange-50 p-5 shadow-sm sm:p-6" aria-labelledby="business-onboarding-title">
            <div aria-hidden="true" className="absolute -right-9 -top-10 h-28 w-28 rounded-full bg-amber-100/70" />
            <div className="relative">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-800 shadow-sm ring-1 ring-amber-100">
                  <Store className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-800">For business owners</p>
                  <h2 id="business-onboarding-title" className="mt-0.5 text-base font-bold text-gray-950">Bring your store online</h2>
                </div>
              </div>
              <p className="mt-3 text-left text-sm leading-5 text-gray-600">Request a business account. Our team will guide you through setup on WhatsApp.</p>
              <a
                href={ONBOARDING_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn group mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm transition hover:bg-emerald-800 hover:shadow-md focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Request business onboarding</span>
                <ArrowUpRight className="h-4 w-4 opacity-80 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </a>
              <div className="mt-3 flex items-start gap-2 border-t border-amber-200/80 pt-3 text-left text-xs leading-4 text-gray-500">
                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-800" />
                <span>Your manager can create staff accounts after setup.</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

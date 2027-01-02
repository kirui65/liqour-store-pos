import { useEffect, useState } from 'react';
import { Icon } from '@iconify/react/offline';
import arrowRight from '@iconify-icons/ph/arrow-right';
import arrowUpRight from '@iconify-icons/ph/arrow-up-right';
import eye from '@iconify-icons/ph/eye';
import eyeSlash from '@iconify-icons/ph/eye-slash';
import lockSimple from '@iconify-icons/ph/lock-simple';
import envelopeSimple from '@iconify-icons/ph/envelope-simple';
import phoneIcon from '@iconify-icons/ph/phone';
import storefront from '@iconify-icons/ph/storefront-duotone';
import shieldCheck from '@iconify-icons/ph/shield-check';
import check from '@iconify-icons/ph/check';
import sparkle from '@iconify-icons/ph/sparkle';
import receipt from '@iconify-icons/ph/receipt-duotone';
import packageIcon from '@iconify-icons/ph/package-duotone';
import chartBar from '@iconify-icons/ph/chart-bar-duotone';
import starFill from '@iconify-icons/ph/star-fill';
import { WhatsAppIcon } from '../icons/WhatsAppIcon';
import { useAuth } from '../../context/AuthContext';
import { PasswordResetPage } from './PasswordResetPage';
import './login.css';

type LoginMode = 'cashier' | 'admin';

const ONBOARDING_WHATSAPP_URL = `https://wa.me/254725510204?text=${encodeURIComponent(
  'Hello, I am interested in onboarding my business to Jay POS Ltd. Please share the next steps.'
)}`;

export function LoginPage({ onBack }: { onBack?: () => void }) {
  const {
    signIn,
    signInWithPin,
    loginOtpRequired,
    loginOtpEmail,
    requestLoginOtp,
    verifyLoginOtp,
    cancelPendingLogin,
    loading,
  } = useAuth();
  const [mode, setMode] = useState<LoginMode>('cashier');
  const [otpSending, setOtpSending] = useState(false);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailOtp, setEmailOtp] = useState('');

  useEffect(() => {
    const themeColor = document.querySelector('meta[name="theme-color"]');
    const previousColor = themeColor?.getAttribute('content');
    themeColor?.setAttribute('content', '#fdf9f3');
    return () => {
      if (previousColor !== null && previousColor !== undefined) {
        themeColor?.setAttribute('content', previousColor);
      }
    };
  }, []);

  const resendOtp = async () => {
    setOtpSending(true);
    try {
      await requestLoginOtp();
    } catch {
      // AuthContext shows a user-friendly error message.
    } finally {
      setOtpSending(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setOtpSending(true);
    try {
      if (mode === 'cashier') await signInWithPin(phone, pin);
      else if (loginOtpRequired) await verifyLoginOtp(emailOtp);
      else await signIn(email.trim(), password);
    } catch {
      // AuthContext shows a user-friendly error message.
    } finally {
      setOtpSending(false);
    }
  };

  const handleDifferentAccount = async () => {
    await cancelPendingLogin();
    setEmailOtp('');
    setPassword('');
  };

  if (passwordResetOpen) {
    return <PasswordResetPage initialEmail={email} onBack={resetEmail => { setEmail(resetEmail); setPassword(''); setShowPassword(false); setPasswordResetOpen(false); }} />;
  }

  const busy = loading || otpSending;

  return (
    <div className="login-page">
      <div className="login-grain" aria-hidden="true" />
      <div className="login-orb login-orb-coral" aria-hidden="true" />
      <div className="login-orb login-orb-teal" aria-hidden="true" />
      <header className="login-header login-container">
        <a href="/" className="login-brand" aria-label="Jay POS Ltd home">
          <span className="login-brand-mark"><Icon icon={storefront} aria-hidden="true" /></span>
          <span>jay<span className="login-brand-pos">pos</span><span className="login-brand-dot">.</span><small>by Jay POS Ltd</small></span>
        </a>
        {onBack && <button type="button" onClick={onBack} className="login-back">← Back to home</button>}
      </header>

      <main className="login-main login-container">
        <section className="login-intro" aria-labelledby="login-intro-title">
          <span className="login-eyebrow"><span /> A little simpler. A lot more you.</span>
          <h2 id="login-intro-title">Good days start<br />with a <span className="login-underlined">little ease.
            <svg viewBox="0 0 360 24" fill="none" aria-hidden="true"><path d="M5 14C80 1 225 2 354 10M35 21C126 11 241 11 321 17" stroke="currentColor" strokeWidth="5" strokeLinecap="round" /></svg>
          </span></h2>
          <p className="login-intro-copy">Your counter, your team, your next big thing. Bring it all together in one happy place.</p>
          <div className="login-benefits">
            <span><Icon icon={check} aria-hidden="true" /> Easy at the counter</span>
            <span><Icon icon={check} aria-hidden="true" /> Clear behind the scenes</span>
          </div>
          <div className="login-steps" aria-label="Your day with Jay POS">
            <div><span className="login-step-icon login-step-coral"><Icon icon={receipt} aria-hidden="true" /></span><h3>Ring it up.</h3><p>Make every sale<br />feel simple.</p></div>
            <div><span className="login-step-icon login-step-teal"><Icon icon={packageIcon} aria-hidden="true" /></span><h3>Stay in sync.</h3><p>A little clarity<br />for your stock.</p></div>
            <div><span className="login-step-icon login-step-gold"><Icon icon={chartBar} aria-hidden="true" /></span><h3>See it clearly.</h3><p>Your business,<br />at a glance.</p></div>
          </div>
          <div className="login-community">
            <div className="login-avatars" aria-hidden="true"><span>R</span><span>B</span><span>C</span><span>V</span></div>
            <div><span className="login-stars" aria-hidden="true">{[0, 1, 2, 3, 4].map(star => <Icon key={star} icon={starFill} />)}</span><p>Here’s to five-star business days.<br /><strong>Made for your kind of everyday.</strong></p></div>
          </div>
          <span className="login-doodle" aria-hidden="true"><Icon icon={sparkle} /></span>
        </section>

        <div className="login-form-column">
          <section className="login-card" aria-labelledby="login-title">
            <div className="login-card-heading">
              <span className="login-welcome-icon"><Icon icon={storefront} aria-hidden="true" /><span aria-hidden="true">✦</span></span>
              <span className="login-welcome-label">YOUR EVERYDAY, SIMPLIFIED</span>
              <h1 id="login-title">Welcome back<span>.</span></h1>
              <p>{loginOtpRequired && mode === 'admin' ? 'One little check, then you’re in.' : 'A fresh day. Let’s make it a good one.'}</p>
            </div>
            <div className="login-modes" role="group" aria-label="Sign-in method">
              <button type="button" disabled={busy} onClick={() => { if (loginOtpRequired) void handleDifferentAccount(); setMode('cashier'); }} aria-pressed={mode === 'cashier'}>
                Cashier PIN
              </button>
              <button type="button" disabled={busy} onClick={() => setMode('admin')} aria-pressed={mode === 'admin'}>
                Admin / manager
              </button>
            </div>

            <form onSubmit={handleSubmit} className="login-form" aria-busy={busy}>
              {mode === 'cashier' ? (
                <>
                  <div>
                    <label htmlFor="cashier-phone">Phone number</label>
                    <div className="login-input-wrap">
                      <Icon icon={phoneIcon} aria-hidden="true" />
                      <input id="cashier-phone" type="tel" inputMode="tel" autoComplete="tel" required disabled={busy} value={phone} onChange={event => setPhone(event.target.value)} placeholder="0712 345 678" enterKeyHint="next" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="cashier-login-pin">Six-digit PIN</label>
                    <div className="login-input-wrap">
                      <Icon icon={lockSimple} aria-hidden="true" />
                      <input id="cashier-login-pin" type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="login-code-input" aria-describedby="cashier-pin-help" placeholder="••••••" enterKeyHint="go" />
                    </div>
                  </div>
                  <p id="cashier-pin-help" className="login-field-help">Your administrator creates your cashier account and PIN.</p>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor="admin-email">Account email</label>
                    <div className="login-input-wrap">
                      <Icon icon={envelopeSimple} aria-hidden="true" />
                      <input id="admin-email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={busy} readOnly={loginOtpRequired} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@yourbusiness.com" enterKeyHint="next" />
                    </div>
                  </div>
                  {loginOtpRequired ? (
                    <>
                      <p role="status" className="login-notice" id="login-otp-help">A one-time code was sent to {loginOtpEmail}. Enter it to finish signing in.</p>
                      <div>
                        <label htmlFor="admin-email-otp">Email verification code</label>
                        <div className="login-input-wrap">
                          <Icon icon={lockSimple} aria-hidden="true" />
                          <input id="admin-email-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} value={emailOtp} onChange={event => setEmailOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} className="login-code-input" aria-describedby="login-otp-help" placeholder="Six-digit code" enterKeyHint="go" />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div>
                      <label htmlFor="admin-password">Account password</label>
                      <div className="login-input-wrap">
                        <Icon icon={lockSimple} aria-hidden="true" />
                        <input id="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required disabled={busy} value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter your password" enterKeyHint="go" />
                        <button type="button" disabled={busy} onClick={() => setShowPassword(value => !value)} className="login-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
                          <Icon icon={showPassword ? eyeSlash : eye} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              <button type="submit" disabled={busy || (mode === 'cashier' && pin.length !== 6) || (mode === 'admin' && loginOtpRequired && emailOtp.length !== 6)} className="login-submit">
                <span>{busy ? 'Please wait…' : mode === 'cashier' ? 'Sign in with PIN' : loginOtpRequired ? 'Verify code and sign in' : 'Continue with password'}</span>
                <Icon icon={arrowRight} aria-hidden="true" />
              </button>
            </form>

            {mode === 'admin' && !loginOtpRequired && (
              <div className="login-account-actions login-forgot">
                <button type="button" onClick={() => { setPassword(''); setPasswordResetOpen(true); }} disabled={busy}>
                  Forgot password?
                </button>
              </div>
            )}

            {mode === 'admin' && loginOtpRequired && (
              <div className="login-account-actions">
                <button type="button" disabled={busy} onClick={() => void handleDifferentAccount()}>Use a different account</button>
                <button type="button" onClick={() => void resendOtp()} disabled={busy}>Resend code</button>
              </div>
            )}

            <p className="login-security-note"><Icon icon={shieldCheck} aria-hidden="true" /> Your business is in good hands.</p>
          </section>
          <section className="login-onboarding" aria-labelledby="business-onboarding-title">
            <div className="login-cta-blob" aria-hidden="true" />
            <span className="login-onboarding-icon"><Icon icon={sparkle} aria-hidden="true" /></span>
            <div>
              <h2 id="business-onboarding-title">New here? Let’s grow together.</h2>
              <p>Our team will help your business feel right at home.</p>
              <a
                href={ONBOARDING_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Request business onboarding on WhatsApp"
                className="login-onboarding-link"
              >
                <WhatsAppIcon className="login-whatsapp-icon" />
                <span>Request business onboarding</span>
                <Icon icon={arrowUpRight} aria-hidden="true" />
              </a>
            </div>
          </section>
        </div>
      </main>
      <footer className="login-footer login-container">
        <p>Small shops. Big possibilities.</p>
        <div className="login-marquee" aria-label="For retail shops, butcheries, liquor stores, bars, cosmetics shops, and veterinary shops">
          <div className="login-marquee-track" aria-hidden="true">
            {[0, 1].map(copy => <div className="login-marquee-group" key={copy}>{['Retail shops', 'Butcheries', 'Liquor stores', 'Bars', 'Cosmetics', 'Veterinary shops'].map(business => <span key={business}><Icon icon={storefront} />{business}</span>)}</div>)}
          </div>
        </div>
        <div className="login-footer-bottom"><span>© {new Date().getFullYear()} Jay POS Ltd</span><span>Made for the way you do business <span aria-hidden="true">✳</span></span></div>
      </footer>
    </div>
  );
}

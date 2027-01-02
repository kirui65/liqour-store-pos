import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Lock, Store } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppProvider, useApp } from './context/SupabaseAppContext';
import { LoginPage } from './components/auth/LoginPage';
import { Header } from './components/layout/Header';
import { supabase } from './lib/supabase';
import { watchIdleSession } from './lib/idleSession';
import { LandingPage } from './components/landing/LandingPage';
import { resolveEntryLocation, scrollToLandingSection } from './lib/navigation';
const POSTerminal = lazy(() => import('./components/pos/POSTerminal').then(module => ({ default: module.POSTerminal })));
const TransactionsManager = lazy(() => import('./components/transactions/TransactionsManager').then(module => ({ default: module.TransactionsManager })));
const InventoryManager = lazy(() => import('./components/inventory/InventoryManager').then(module => ({ default: module.InventoryManager })));
const CustomerManager = lazy(() => import('./components/customers/CustomerManager').then(module => ({ default: module.CustomerManager })));
const ReportsManager = lazy(() => import('./components/reports/ReportsManager').then(module => ({ default: module.ReportsManager })));
const ProfitLossManager = lazy(() => import('./components/reports/ProfitLossManager').then(module => ({ default: module.ProfitLossManager })));
const StockIncidentManager = lazy(() => import('./components/inventory/StockIncidentManager').then(module => ({ default: module.StockIncidentManager })));
const BusinessDocumentsManager = lazy(() => import('./components/transactions/BusinessDocumentsManager').then(module => ({ default: module.BusinessDocumentsManager })));
const Settings = lazy(() => import('./components/settings/Settings').then(module => ({ default: module.Settings })));
const DiscountManager = lazy(() => import('./components/discounts/DiscountManager').then(module => ({ default: module.DiscountManager })));
const UserManager = lazy(() => import('./components/users/UserManager').then(module => ({ default: module.UserManager })));
const CashierShiftManager = lazy(() => import('./components/shifts/CashierShiftManager').then(module => ({ default: module.CashierShiftManager })));
const PurchasingManager = lazy(() => import('./components/purchasing/PurchasingManager').then(module => ({ default: module.PurchasingManager })));
const SpotcheckManager = lazy(() => import('./components/spotchecks/SpotcheckManager').then(module => ({ default: module.SpotcheckManager })));
const SalesHistoryManager = lazy(() => import('./components/transactions/SalesHistoryManager').then(module => ({ default: module.SalesHistoryManager })));
const BusinessOnboardingManager = lazy(() => import('./components/businesses/BusinessOnboardingManager').then(module => ({ default: module.BusinessOnboardingManager })));

const SESSION_LOCK_STORAGE_KEY = 'liquor-pos:session-locked-user';

function canAccessView(role: string | undefined, view: string, isPlatformOwner = false) {
  if (isPlatformOwner) return view === 'businesses';
  if (view === 'businesses') return false;
  if (view === 'pos' || view === 'shifts' || view === 'spotchecks' || view === 'settings') return true;
  if (view === 'history') return role === 'admin' || role === 'cashier';
  if (view === 'users') return role === 'admin' || role === 'manager';
  if (view === 'stock-incidents') return role === 'admin' || role === 'manager' || role === 'cashier';
  if (view === 'profit-loss' || view === 'documents') return role === 'admin' || role === 'manager';
  if (['purchasing', 'transactions', 'inventory', 'customers', 'reports', 'discounts'].includes(view)) {
    return role === 'admin' || role === 'manager';
  }
  return false;
}

function AppContent() {
  const { user, profile, loading } = useAuth();
  const { state, refreshData } = useApp();
  const [currentView, setCurrentView] = useState('pos');
  const [showLogin, setShowLogin] = useState(() => resolveEntryLocation(window.location).showLogin);
  const [passwordSetupRequired, setPasswordSetupRequired] = useState(() => new URLSearchParams(window.location.search).get('password_setup') === '1');
  const userId = user?.id;
  const [lockedUserId, setLockedUserId] = useState<string | null>(() => sessionStorage.getItem(SESSION_LOCK_STORAGE_KEY));
  const sessionLocked = Boolean(userId && lockedUserId === userId);
  const userRole = state.currentUser?.role;
  const unlockSession = () => {
    sessionStorage.removeItem(SESSION_LOCK_STORAGE_KEY);
    setLockedUserId(null);
  };

  const activeView = canAccessView(userRole, currentView, profile?.isPlatformOwner) ? currentView : 'pos';
  const identityTransitioning = loading || state.loading || Boolean(user && (
    profile?.id !== user.id || state.currentUser?.id !== user.id
  ));

  useEffect(() => {
    if (!canAccessView(userRole, currentView, profile?.isPlatformOwner)) setCurrentView('pos');
  }, [currentView, userRole, profile?.isPlatformOwner]);

  useEffect(() => { void refreshData(); }, [activeView, refreshData]);

  useEffect(() => {
    if (loading) return;
    let scrollFrame = 0;
    const syncEntryPage = () => {
      const entry = resolveEntryLocation(window.location);
      const cleanUrl = new URL(window.location.href);
      cleanUrl.pathname = entry.pathname;
      cleanUrl.hash = '';
      if (cleanUrl.href !== window.location.href) window.history.replaceState(window.history.state, '', cleanUrl);
      setShowLogin(entry.showLogin);
      if (entry.section) {
        window.cancelAnimationFrame(scrollFrame);
        const section = entry.section;
        scrollFrame = window.requestAnimationFrame(() => scrollToLandingSection(section));
      }
    };
    syncEntryPage();
    window.addEventListener('popstate', syncEntryPage);
    window.addEventListener('hashchange', syncEntryPage);
    return () => {
      window.cancelAnimationFrame(scrollFrame);
      window.removeEventListener('popstate', syncEntryPage);
      window.removeEventListener('hashchange', syncEntryPage);
    };
  }, [loading]);

  useEffect(() => {
    if (loading) return;
    if (!userId || (lockedUserId && lockedUserId !== userId)) {
      sessionStorage.removeItem(SESSION_LOCK_STORAGE_KEY);
      setLockedUserId(null);
    }
  }, [userId, loading, lockedUserId]);

  useEffect(() => {
    if (!userId || loading || sessionLocked) return;
    return watchIdleSession(() => {
      sessionStorage.setItem(SESSION_LOCK_STORAGE_KEY, userId);
      setLockedUserId(userId);
    });
  }, [userId, loading, sessionLocked]);

  if (passwordSetupRequired) return <PasswordSetupScreen onComplete={() => setPasswordSetupRequired(false)} />;

  // The first login has no authenticated UI to preserve behind a transition overlay.
  if (!user && loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600"></div>
      </div>
    );
  }

  // Show login page if no user is authenticated
  if (!user) {
    return showLogin ? <LoginPage onBack={() => { window.location.assign('/'); }} /> : <LandingPage />;
  }

  if (sessionLocked && profile?.isPlatformOwner) {
    return <SessionLockScreen onUnlock={unlockSession} />;
  }

  if (profile?.isPlatformOwner) {
    return (
      <main className="min-h-screen bg-gray-50">
        <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><div className="h-12 w-12 animate-spin rounded-full border-b-2 border-amber-600" /></div>}>
          <BusinessOnboardingManager />
        </Suspense>
      </main>
    );
  }

  if (!state.currentUser && identityTransitioning) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600"></div>
      </div>
    );
  }
  if (!state.currentUser) return <LoginPage />;

  if (sessionLocked) {
    return <SessionLockScreen onUnlock={unlockSession} />;
  }

  const renderCurrentView = () => {
    switch (activeView) {
      case 'pos':
        return <POSTerminal onOpenShift={() => setCurrentView('shifts')} />;
      case 'shifts':
        return <CashierShiftManager />;
      case 'spotchecks':
        return <SpotcheckManager onViewChange={setCurrentView} />;
      case 'history':
        return <SalesHistoryManager />;
      case 'purchasing':
        return <PurchasingManager />;
      case 'transactions':
        return <TransactionsManager />;
      case 'inventory':
        return <InventoryManager />;
      case 'customers':
        return <CustomerManager />;
      case 'reports':
        return <ReportsManager />;
      case 'profit-loss':
        return <ProfitLossManager />;
      case 'stock-incidents':
        return <StockIncidentManager />;
      case 'documents':
        return <BusinessDocumentsManager />;
      case 'discounts':
        return <DiscountManager />;
      case 'users':
        return <UserManager />;
      case 'businesses':
        return <BusinessOnboardingManager />;
      case 'settings':
        return <Settings />;
      default:
        return <POSTerminal onOpenShift={() => setCurrentView('shifts')} />;
    }
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-gray-50">
      <Header currentView={activeView} onViewChange={setCurrentView} />
      {state.error && (
        <div role="alert" className="flex shrink-0 items-center justify-between gap-3 bg-rose-50 px-4 py-2 text-sm text-rose-800">
          <span>{state.error}</span>
          <button type="button" onClick={() => void refreshData()} className="font-semibold underline">Retry refresh</button>
        </div>
      )}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <Suspense fallback={<div className="flex h-full items-center justify-center"><div className="h-12 w-12 animate-spin rounded-full border-b-2 border-amber-600" /></div>}>
          {renderCurrentView()}
        </Suspense>
      </main>
      {identityTransitioning && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-white/75 backdrop-blur-sm" aria-live="polite" aria-label="Switching cashier">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600"></div>
        </div>
      )}
    </div>
  );
}

function PasswordSetupScreen({ onComplete }: { onComplete: () => void }) {
  const { user, loading } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const { error: passwordError } = await supabase.auth.updateUser({ password });
      if (passwordError) throw passwordError;
      window.history.replaceState({}, document.title, window.location.pathname);
      onComplete();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not update your password. Request a new reset link and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen bg-gray-50 flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600" /></div>;
  }
  if (!user) return <LoginPage />;

  return (
    <div className="min-h-screen bg-gradient-to-br from-stone-50 via-amber-50 to-orange-50 flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-3xl bg-white p-7 shadow-xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-900 text-white"><Lock className="h-6 w-6" /></div>
          <h1 className="text-2xl font-bold text-gray-950">Set a new password</h1>
          <p className="mt-2 text-sm text-gray-600">Choose a password with at least 8 characters for your platform owner account.</p>
        </div>
        <label htmlFor="password-setup-new" className="mb-2 block text-sm font-semibold text-gray-700">New password</label>
        <input id="password-setup-new" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} className="input mb-4 h-11 w-full" />
        <label htmlFor="password-setup-confirm" className="mb-2 block text-sm font-semibold text-gray-700">Confirm new password</label>
        <input id="password-setup-confirm" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="input h-11 w-full" />
        {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{error}</p>}
        <button type="submit" disabled={saving} className="btn btn-primary mt-5 h-11 w-full font-semibold disabled:opacity-60">{saving ? 'Saving password…' : 'Save password'}</button>
        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-gray-400"><Store className="h-4 w-4" /> Jay POS Ltd</div>
      </form>
    </div>
  );
}

function SessionLockScreen({ onUnlock }: { onUnlock: () => void }) {
  const {
    user,
    profile,
    signIn,
    signInWithPin,
    loginOtpRequired,
    loginOtpEmail,
    requestLoginOtp,
    verifyLoginOtp,
    signOut,
  } = useAuth();
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(profile?.phone || user?.phone || '');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isCashier = profile?.role === 'cashier';

  useEffect(() => {
    if (profile?.phone) setPhone(profile.phone);
  }, [profile?.phone]);

  const handleUnlock = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (isCashier) await signInWithPin(phone, pin);
      else if (loginOtpRequired) {
        await verifyLoginOtp(emailOtp);
        setEmailOtp('');
        setPassword('');
        onUnlock();
        return;
      } else {
        await signIn(email.trim(), password);
        setPassword('');
        return;
      }
      setPin('');
      onUnlock();
    } catch {
      setError(isCashier
        ? 'Sign-in failed. Check the cashier phone number and PIN, then try again.'
        : loginOtpRequired ? 'That code could not unlock the account. Check it and try again.'
          : 'Sign-in failed. Check your account email and password, then try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    setError('');
    try {
      await signOut();
      onUnlock();
    } catch {
      setError('Could not sign out. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-950/80 p-4 backdrop-blur-sm">
      <form onSubmit={handleUnlock} className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-900"><Lock className="h-6 w-6" /></div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-800">{isCashier ? 'Cashier session locked' : 'Account session locked'}</p>
            <h1 className="text-xl font-bold text-gray-950">Sign in to continue</h1>
          </div>
        </div>
        <p className="mb-5 text-sm text-gray-600">{profile?.isPlatformOwner ? 'Your account is locked. Sign in to continue.' : 'Your open orders are saved. Sign in to resume working.'}</p>
        {isCashier ? (
          <>
            <label htmlFor="lock-cashier-phone" className="mb-1.5 block text-sm font-medium text-gray-700">Cashier phone number</label>
            <input id="lock-cashier-phone" type="tel" autoComplete="tel" required value={phone} onChange={event => setPhone(event.target.value)} className="input mb-4 w-full" />
            <label htmlFor="lock-pin" className="mb-1.5 block text-sm font-medium text-gray-700">Six-digit cashier PIN</label>
            <input id="lock-pin" type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="input w-full text-center text-xl tracking-[0.5em]" />
          </>
        ) : (
          <>
          <label htmlFor="lock-owner-email" className="mb-1.5 block text-sm font-medium text-gray-700">Account email</label>
            <input id="lock-owner-email" type="email" autoComplete="username" required readOnly={loginOtpRequired} value={email} onChange={event => setEmail(event.target.value)} className={`input mb-4 w-full ${loginOtpRequired ? 'bg-gray-100' : ''}`} />
            {loginOtpRequired ? (
              <>
                <p role="status" className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">We sent a sign-in code to {loginOtpEmail}.</p>
                <label htmlFor="lock-owner-otp" className="mb-1.5 block text-sm font-medium text-gray-700">Email verification code</label>
                <input id="lock-owner-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={emailOtp} onChange={event => setEmailOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} className="input w-full text-center tracking-[0.5em]" />
              </>
            ) : (
              <>
                <label htmlFor="lock-password" className="mb-1.5 block text-sm font-medium text-gray-700">Account password</label>
                <input id="lock-password" type="password" autoComplete="current-password" required minLength={6} value={password} onChange={event => setPassword(event.target.value)} className="input w-full" />
              </>
            )}
          </>
        )}
        {error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{error}</p>}
        <button type="submit" disabled={busy || (!isCashier && loginOtpRequired && emailOtp.length !== 6)} className="btn btn-primary mt-5 w-full disabled:opacity-60">
          {busy ? 'Please wait…' : isCashier ? 'Unlock POS' : loginOtpRequired ? 'Verify code and unlock' : 'Continue with password'}
        </button>
        {!isCashier && loginOtpRequired && <button type="button" onClick={() => { setBusy(true); void requestLoginOtp().catch(() => undefined).finally(() => setBusy(false)); }} disabled={busy} className="mt-3 w-full rounded-xl px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60">Resend code</button>}
        <button type="button" onClick={() => void handleSwitchAccount()} disabled={busy} className="mt-3 w-full rounded-xl px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-60">
          Sign out and switch account
        </button>
        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-gray-400"><Store className="h-4 w-4" /> Jay POS Ltd</div>
      </form>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </AuthProvider>
  );
}

export default App;

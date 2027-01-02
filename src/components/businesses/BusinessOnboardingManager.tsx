import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AlertCircle, Banknote, Building2, KeyRound, LogOut, Mail, Plus, Power, ShieldCheck, Smartphone, Store, UserRound, UserRoundPlus, Users, X } from 'lucide-react';
import { ManualPaymentDialog } from './ManualPaymentDialog';
import { DemoControls } from './DemoControls';
import { MANUAL_PAYMENT_METHODS } from '../../../supabase/functions/_shared/businessBilling';
import type { ManualPaymentMethod } from '../../../supabase/functions/_shared/businessBilling';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/SupabaseAppContext';
import type { User } from '../../types';
import { supabase } from '../../lib/supabase';
import { usersService } from '../../lib/services';
import { swalConfig } from '../../lib/sweetAlert';
import { UserModal } from '../users/UserModal';
import { LipwaConnectionDialog } from './LipwaConnectionDialog';
import { BUSINESS_PROFILES, getBusinessProfile, isBusinessType } from '../../lib/businessTypes';
import type { BusinessType } from '../../lib/businessTypes';

type BusinessStatus = 'active' | 'suspended';
type StaffRole = 'manager' | 'admin' | 'cashier';
type BillingFeeType = 'onboarding' | 'monthly';
const ROOT_OWNER_EMAIL = 'pkor2003@gmail.com';
const ONBOARDING_FEE_KES = 2500;
const MONTHLY_FEE_KES = 1700;

interface BusinessRow {
  is_demo: boolean;
  business_type?: string;
  id: string;
  name: string;
  status: BusinessStatus;
  created_at: string;
  billing_exempt: boolean;
  onboarding_fee_paid_at: string | null;
  onboarding_fee_waived_at: string | null;
  subscription_expires_at: string | null;
  manager?: { name: string; email: string; phone?: string };
}

interface BillingPaymentRow {
  id: string;
  business_id: string;
  fee_type: BillingFeeType;
  amount_kes: number;
  mpesa_receipt: string | null;
  payment_method: ManualPaymentMethod;
  payment_reference: string | null;
  paid_at: string;
  note: string | null;
}

interface OnboardingForm {
  businessType: BusinessType;
  businessName: string;
  managerName: string;
  username: string;
  email: string;
  password: string;
}

interface StaffForm {
  name: string;
  username: string;
  email: string;
  password: string;
  role: StaffRole;
  phone: string;
  pin: string;
}

const emptyForm: OnboardingForm = {
  businessType: 'retail',
  businessName: '',
  managerName: '',
  username: '',
  email: '',
  password: '',
};

const emptyStaffForm: StaffForm = {
  name: '',
  username: '',
  email: '',
  password: '',
  role: 'manager',
  phone: '',
  pin: '',
};

async function getFunctionErrorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body = await context.clone().json() as { error?: unknown };
        if (typeof body.error === 'string') return body.error;
      } catch {
        // Use the SDK message when the function response is not JSON.
      }
    }
  }
  return error instanceof Error ? error.message : 'The request failed.';
}

function hasPaidOnboardingFee(business: BusinessRow) {
  return business.billing_exempt || Boolean(business.onboarding_fee_paid_at || business.onboarding_fee_waived_at);
}

function hasCurrentSubscription(business: BusinessRow) {
  return business.billing_exempt || Boolean(
    business.subscription_expires_at && new Date(business.subscription_expires_at).getTime() > Date.now()
  );
}

function hasBillingAccess(business: BusinessRow) {
  return hasPaidOnboardingFee(business) && hasCurrentSubscription(business);
}

function formatKes(amount: number) {
  return `KSh ${new Intl.NumberFormat('en-KE').format(amount)}`;
}

export function BusinessOnboardingManager() {
  const { profile, signOut, updateProfile } = useAuth();
  const isRootOwner = profile?.isPlatformOwner === true && profile.email.toLowerCase() === ROOT_OWNER_EMAIL;
  const { dispatch } = useApp();
  const [businesses, setBusinesses] = useState<BusinessRow[]>([]);
  const [staffAccounts, setStaffAccounts] = useState<User[]>([]);
  const [editingStaff, setEditingStaff] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [staffSaving, setStaffSaving] = useState(false);
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [statusBusinessId, setStatusBusinessId] = useState<string | null>(null);
  const [paymentBusiness, setPaymentBusiness] = useState<BusinessRow | null>(null);
  const [manualPaymentBusiness, setManualPaymentBusiness] = useState<BusinessRow | null>(null);
  const [paymentType, setPaymentType] = useState<BillingFeeType>('onboarding');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [paymentAttemptId, setPaymentAttemptId] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'pending' | 'succeeded' | 'failed'>('idle');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [lipwaConnectionTarget, setLipwaConnectionTarget] = useState<{
    scope: 'platform' | 'business';
    businessId?: string;
    businessName?: string;
  } | null>(null);
  const [billingPayments, setBillingPayments] = useState<BillingPaymentRow[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [targetBusiness, setTargetBusiness] = useState<{ id: string; name: string } | null>(null);
  const [staffBusiness, setStaffBusiness] = useState<BusinessRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [staffForm, setStaffForm] = useState(emptyStaffForm);
  const [accountName, setAccountName] = useState('');
  const [accountUsername, setAccountUsername] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountPasswordConfirm, setAccountPasswordConfirm] = useState('');
  const [accountError, setAccountError] = useState('');
  const [accountNotice, setAccountNotice] = useState('');

  const loadBusinesses = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [businessResult, staffResult, paymentResult] = await Promise.all([
        supabase.from('businesses').select('*').order('name'),
        usersService.getAll(),
        supabase.from('business_billing_payments').select('id, business_id, fee_type, amount_kes, mpesa_receipt, payment_method, payment_reference, paid_at, note').order('paid_at', { ascending: false }),
      ]);
      if (businessResult.error) throw businessResult.error;
      if (paymentResult.error) throw paymentResult.error;
      const managerByBusiness = new Map<string, { name: string; email: string; phone?: string }>();
      for (const staff of staffResult) {
        if (staff.role === 'manager' && staff.active && staff.businessId && !managerByBusiness.has(staff.businessId)) {
          managerByBusiness.set(staff.businessId, { name: staff.name, email: staff.email, phone: staff.phone });
        }
      }
      setStaffAccounts(staffResult);
      setBillingPayments(paymentResult.data as BillingPaymentRow[]);
      dispatch({ type: 'SET_USERS', payload: staffResult });
      setBusinesses(businessResult.data.map(row => ({
        ...row,
        status: row.status as BusinessStatus,
        manager: managerByBusiness.get(row.id),
      })));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load businesses.');
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => { void loadBusinesses(); }, [loadBusinesses]);

  useEffect(() => {
    if (!paymentAttemptId || paymentStatus !== 'pending' || !paymentBusiness) return;
    let stopped = false;
    let timer: number | undefined;
    const checkPayment = async () => {
      try {
        const { data, error: invokeError } = await supabase.functions.invoke<{
          status: 'pending' | 'succeeded' | 'failed';
          mpesa_receipt?: string | null;
          error?: string;
        }>('check-lipwa-payment', { body: { attempt_id: paymentAttemptId } });
        if (invokeError) throw invokeError;
        if (data?.error) throw new Error(data.error);
        if (stopped) return;
        if (data?.status === 'succeeded') {
          setPaymentStatus('succeeded');
          setSuccess(`${formatKes(paymentType === 'onboarding' ? ONBOARDING_FEE_KES : MONTHLY_FEE_KES)} ${paymentType} payment confirmed for ${paymentBusiness.name}.`);
          setPaymentBusiness(null);
          void loadBusinesses();
        } else if (data?.status === 'failed') {
          setPaymentStatus('failed');
          setPaymentMessage('Lipwa reported that the payment did not complete. You can send a new prompt.');
        } else {
          timer = window.setTimeout(checkPayment, 3500);
        }
      } catch (checkError) {
        if (!stopped) {
          setPaymentMessage(checkError instanceof Error ? checkError.message : 'Could not check payment status.');
          timer = window.setTimeout(checkPayment, 5000);
        }
      }
    };
    timer = window.setTimeout(checkPayment, 2500);
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [paymentAttemptId, paymentStatus, paymentBusiness, paymentType, loadBusinesses]);

  const openAccountSettings = () => {
    setAccountName(profile?.name || '');
    setAccountUsername(profile?.username || '');
    setAccountEmail(profile?.email || '');
    setAccountPassword('');
    setAccountPasswordConfirm('');
    setAccountError('');
    setAccountNotice('');
    setAccountOpen(true);
  };

  const handleAccountSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile?.isPlatformOwner) return;
    const name = accountName.trim();
    const username = accountUsername.trim();
    const email = isRootOwner ? ROOT_OWNER_EMAIL : accountEmail.trim().toLowerCase();
    if (!name || !username || !email) {
      setAccountError('Enter your name, username, and email address.');
      return;
    }
    if (accountPassword && accountPassword.length < 8) {
      setAccountError('Use a password with at least 8 characters.');
      return;
    }
    if (accountPassword && accountPassword !== accountPasswordConfirm) {
      setAccountError('The new passwords do not match.');
      return;
    }

    setAccountSaving(true);
    setAccountError('');
    setAccountNotice('');
    let emailConfirmationPending = false;
    try {
      await updateProfile({ name, username });
      if (email !== profile.email.toLowerCase()) {
        const { error: emailError } = await supabase.auth.updateUser({ email });
        if (emailError) throw emailError;
        emailConfirmationPending = true;
      }
      if (accountPassword) {
        const { error: passwordError } = await supabase.auth.updateUser({ password: accountPassword });
        if (passwordError) throw passwordError;
      }
      setAccountPassword('');
      setAccountPasswordConfirm('');
      setAccountNotice(emailConfirmationPending
        ? 'Account details saved. Check your inbox to confirm the new email address.'
        : 'Account details saved.');
    } catch (accountUpdateError) {
      setAccountError(await getFunctionErrorMessage(accountUpdateError));
    } finally {
      setAccountSaving(false);
    }
  };

  const openNewBusiness = () => {
    setTargetBusiness(null);
    setStaffBusiness(null);
    setForm(emptyForm);
    setError('');
    setSuccess('');
  };

  const openManagerSetup = (business: BusinessRow) => {
    setStaffBusiness(null);
    setTargetBusiness({ id: business.id, name: business.name });
    setForm(emptyForm);
    setError('');
    setSuccess('');
  };

  const openStaffSetup = (business: BusinessRow) => {
    setTargetBusiness(null);
    setStaffBusiness(business);
    setStaffForm(emptyStaffForm);
    setError('');
    setSuccess('');
  };

  const handleOnboardingSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{
        business_id: string;
        manager: { name: string; email: string };
      }>('create-business', {
        body: {
          ...(targetBusiness ? { business_id: targetBusiness.id } : { business_name: form.businessName.trim() }),
          business_type: form.businessType,
          manager_name: form.managerName.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          password: form.password,
        },
      });
      if (invokeError) throw invokeError;
      if (!data?.manager) throw new Error('The onboarding service returned no manager account.');
      const name = targetBusiness?.name || form.businessName.trim();
      setSuccess(`${name} has been created. Collect the ${formatKes(ONBOARDING_FEE_KES)} onboarding fee and first ${formatKes(MONTHLY_FEE_KES)} month through Lipwa, or use Record payment received for a payment already made. The manager can sign in once billing is active.`);
      setTargetBusiness(null);
      setForm(emptyForm);
      await loadBusinesses();
    } catch (submitError) {
      setError(await getFunctionErrorMessage(submitError));
    } finally {
      setSaving(false);
    }
  };

  const handleStaffSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!staffBusiness) return;
    setStaffSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{ user: { name: string } }>('create-user', {
        body: {
          business_id: staffBusiness.id,
          name: staffForm.name.trim(),
          role: staffForm.role,
          active: true,
          ...(staffForm.role === 'cashier'
            ? { phone: staffForm.phone.trim(), pin: staffForm.pin }
            : {
              username: staffForm.username.trim(),
              email: staffForm.email.trim(),
              password: staffForm.password,
            }),
        },
      });
      if (invokeError) throw invokeError;
      if (!data?.user) throw new Error('The account service returned no user.');
      setSuccess(`${staffForm.role === 'manager' ? 'Manager' : staffForm.role === 'admin' ? 'Admin' : 'Cashier'} account created for ${staffBusiness.name}.`);
      setStaffBusiness(null);
      setStaffForm(emptyStaffForm);
    } catch (submitError) {
      setError(await getFunctionErrorMessage(submitError));
    } finally {
      setStaffSaving(false);
    }
  };

  const toggleBusinessStatus = async (business: BusinessRow) => {
    if (business.status !== 'active' && !hasBillingAccess(business)) {
      setError('Record the onboarding fee and a current monthly payment before resuming this business.');
      return;
    }
    const nextStatus: BusinessStatus = business.status === 'active' ? 'suspended' : 'active';
    const action = nextStatus === 'suspended' ? 'Stop POS' : 'Resume POS';
    const confirmation = await swalConfig.confirm(
      `${action} for ${business.name}?`,
      nextStatus === 'suspended'
        ? 'Staff in this business will lose access to POS and business operations until it is resumed.'
        : 'Staff in this business will be able to sign in and use POS again.',
      action,
    );
    if (!confirmation.isConfirmed) return;

    setStatusBusinessId(business.id);
    setError('');
    setSuccess('');
    try {
      const { error: invokeError } = await supabase.functions.invoke('set-business-status', {
        body: { business_id: business.id, status: nextStatus },
      });
      if (invokeError) throw invokeError;
      setSuccess(`${business.name} POS is ${nextStatus === 'active' ? 'running' : 'stopped'}.`);
      await loadBusinesses();
    } catch (statusError) {
      setError(await getFunctionErrorMessage(statusError));
    } finally {
      setStatusBusinessId(null);
    }
  };

  const openPaymentDialog = (business: BusinessRow) => {
    const setupSettled = hasPaidOnboardingFee(business);
    setPaymentBusiness(business);
    setPaymentType(setupSettled ? 'monthly' : 'onboarding');
    setPaymentPhone(business.manager?.phone || '');
    setPaymentAttemptId(null);
    setPaymentStatus('idle');
    setPaymentMessage('');
    setError('');
  };

  const handlePaymentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!paymentBusiness) return;
    setPaymentSaving(true);
    setError('');
    setSuccess('');
    try {
      if (paymentStatus === 'pending' && paymentAttemptId) {
        const { data, error: invokeError } = await supabase.functions.invoke<{ status: string; error?: string }>(
          'check-lipwa-payment',
          { body: { attempt_id: paymentAttemptId } },
        );
        if (invokeError) throw invokeError;
        if (data?.error) throw new Error(data.error);
        if (data?.status === 'succeeded') {
          setPaymentStatus('succeeded');
          setSuccess(`${formatKes(paymentType === 'onboarding' ? ONBOARDING_FEE_KES : MONTHLY_FEE_KES)} ${paymentType} payment confirmed for ${paymentBusiness.name}.`);
          setPaymentBusiness(null);
          void loadBusinesses();
        } else if (data?.status === 'failed') {
          setPaymentStatus('failed');
          setPaymentMessage('Lipwa reported that the payment did not complete. You can send a new prompt.');
        } else {
          setPaymentStatus('pending');
        }
        return;
      }

      const { data, error: invokeError } = await supabase.functions.invoke<{
        started: boolean;
        attempt_id: string;
        amount_kes: number;
        message?: string;
        error?: string;
      }>('start-lipwa-payment', {
        body: {
          payment_kind: 'billing',
          business_id: paymentBusiness.id,
          fee_type: paymentType,
          phone_number: paymentPhone.trim(),
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!data?.started || !data.attempt_id) throw new Error('Lipwa did not start the payment request.');
      setPaymentAttemptId(data.attempt_id);
      setPaymentStatus('pending');
      setPaymentMessage(data.message || 'M-Pesa prompt sent. Approve it on the phone to continue.');
    } catch (paymentError) {
      setError(await getFunctionErrorMessage(paymentError));
    } finally {
      setPaymentSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950 p-6 text-white shadow-xl sm:flex-row sm:items-center sm:justify-between lg:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15"><Building2 className="h-6 w-6 text-amber-300" /></div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">Platform owner</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Business control center</h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-300">Onboard businesses, manage staff accounts, and stop or resume a business POS. Platform owners do not create sales or orders.</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 self-start sm:self-auto">
            <button onClick={openAccountSettings} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-semibold text-white transition hover:bg-white/10"><UserRound className="h-4 w-4" /> Account settings</button>
            <button onClick={() => void signOut().catch(error => console.error('Error signing out:', error))} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-semibold text-white transition hover:bg-white/10"><LogOut className="h-4 w-4" /> Sign out</button>
          </div>
        </header>

        {error && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}
        {success && <div role="status" className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /><span>{success}</span></div>}

        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-amber-950">Business pricing</p>
              <p className="mt-1 text-sm leading-6 text-amber-900">One-time onboarding: <strong>{formatKes(ONBOARDING_FEE_KES)}</strong>. Monthly subscription: <strong>{formatKes(MONTHLY_FEE_KES)}</strong>. New businesses need both fees ({formatKes(ONBOARDING_FEE_KES + MONTHLY_FEE_KES)}) before POS access. Collect through Lipwa or record an already received cash, bank, direct M-Pesa, or other payment.</p>
            </div>
            <button onClick={() => setLipwaConnectionTarget({ scope: 'platform' })} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-950 hover:bg-amber-100"><KeyRound className="h-4 w-4" /> Platform Lipwa setup</button>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
          <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 p-5 sm:p-6">
              <div>
                <h2 className="text-lg font-bold text-slate-950">Businesses</h2>
                <p className="mt-1 text-sm text-slate-500">{businesses.length} onboarded</p>
              </div>
              <button onClick={openNewBusiness} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-700 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800"><Plus className="h-4 w-4" /> New business</button>
            </div>
            {loading ? (
              <div className="flex min-h-56 items-center justify-center"><div className="h-9 w-9 animate-spin rounded-full border-4 border-amber-600 border-t-transparent" /></div>
            ) : businesses.length === 0 ? (
              <div className="px-6 py-14 text-center"><Store className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 font-semibold text-slate-800">No businesses yet</p><p className="mt-1 text-sm text-slate-500">Create the first business to begin onboarding.</p></div>
            ) : (
              <div className="divide-y divide-slate-100">
                {businesses.map(business => {
                  const setupPaid = hasPaidOnboardingFee(business);
                  const subscriptionCurrent = hasCurrentSubscription(business);
                  const accessReady = hasBillingAccess(business);
                  const billingLabel = !setupPaid
                    ? 'Onboarding fee due'
                    : !subscriptionCurrent
                      ? 'Monthly payment due'
                      : business.status === 'suspended'
                        ? 'POS stopped'
                        : business.billing_exempt
                          ? 'POS running · grandfathered'
                          : 'POS running';
                  return (
                  <div key={business.id} className="space-y-4 p-5 sm:px-6">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-800"><Store className="h-5 w-5" /></div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-semibold text-slate-950">{business.name}</p>
                            <span className="text-xs font-medium text-slate-500">{getBusinessProfile(business.business_type).label}</span>
                            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${accessReady ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                              {billingLabel}
                            </span>
                          </div>
                          {business.manager ? (
                            <p className="mt-1 truncate text-sm text-slate-500">Manager: {business.manager.name} · {business.manager.email}</p>
                          ) : (
                            <p className="mt-1 text-sm text-amber-800">Manager setup needed</p>
                          )}
                          {!business.billing_exempt && business.subscription_expires_at && (
                            <p className="mt-1 text-xs text-slate-500">Paid through {new Date(business.subscription_expires_at).toLocaleDateString()}</p>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => void toggleBusinessStatus(business)}
                        disabled={statusBusinessId === business.id || (business.status !== 'active' && !accessReady)}
                        className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition disabled:opacity-60 ${business.status === 'active' ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100' : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'}`}
                      >
                        <Power className="h-4 w-4" />
                        {statusBusinessId === business.id ? 'Updating…' : business.status === 'active' ? 'Stop POS' : 'Resume POS'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-[3.25rem]">
                      <DemoControls kind="business" id={business.id} name={business.name} isDemo={business.is_demo === true} onChanged={loadBusinesses} />
                      <button onClick={() => openPaymentDialog(business)} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-amber-800"><Smartphone className="h-4 w-4" /> Collect with Lipwa</button>
                      <button onClick={() => { setError(''); setManualPaymentBusiness(business); }} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"><Banknote className="h-4 w-4" /> Record payment received</button>
                      <button onClick={() => setLipwaConnectionTarget({ scope: 'business', businessId: business.id, businessName: business.name })} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><KeyRound className="h-4 w-4" /> Lipwa POS setup</button>
                      {!business.manager && business.status === 'active' && (
                        <button onClick={() => openManagerSetup(business)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><UserRoundPlus className="h-4 w-4" /> Assign first manager</button>
                      )}
                      <button onClick={() => openStaffSetup(business)} disabled={!accessReady || business.status !== 'active'} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"><Users className="h-4 w-4" /> Create staff account</button>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-bold text-slate-950">{targetBusiness ? `Set up ${targetBusiness.name}` : 'Onboard a business'}</h2>
            <p className="mt-1 text-sm text-slate-500">Each new business starts with a manager. You can create additional managers, admins, and cashiers from its business card.</p>
            <form onSubmit={handleOnboardingSubmit} className="mt-5 space-y-4">
              {!targetBusiness && (
                <label className="block text-sm font-medium text-slate-700">Business name
                  <input required value={form.businessName} onChange={event => setForm(current => ({ ...current, businessName: event.target.value }))} className="input mt-1.5 w-full" placeholder="e.g. Riverside Shop" />
                </label>
              )}
              {!targetBusiness && (
                <label className="block text-sm font-medium text-slate-700">Business type
                  <select required value={form.businessType} onChange={event => {
                    const businessType = event.target.value;
                    if (isBusinessType(businessType)) setForm(current => ({ ...current, businessType }));
                  }} className="select mt-1.5 w-full">
                    {Object.entries(BUSINESS_PROFILES).map(([value, businessProfile]) => (
                      <option key={value} value={value}>{businessProfile.label}</option>
                    ))}
                  </select>
                  <span className="mt-1.5 block text-xs font-normal text-slate-500">{getBusinessProfile(form.businessType).description}</span>
                </label>
              )}
              <label className="block text-sm font-medium text-slate-700">Manager full name
                <input required value={form.managerName} onChange={event => setForm(current => ({ ...current, managerName: event.target.value }))} className="input mt-1.5 w-full" autoComplete="name" />
              </label>
              <label className="block text-sm font-medium text-slate-700">Manager username
                <input required value={form.username} onChange={event => setForm(current => ({ ...current, username: event.target.value }))} className="input mt-1.5 w-full" autoComplete="username" />
                <span className="mt-1 block text-xs font-normal text-slate-500">Use a unique username across all businesses, such as your shop name followed by _manager.</span>
              </label>
              <label className="block text-sm font-medium text-slate-700">Manager email
                <input required type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} className="input mt-1.5 w-full" autoComplete="email" />
              </label>
              <label className="block text-sm font-medium text-slate-700">Temporary password
                <input required type="password" minLength={8} value={form.password} onChange={event => setForm(current => ({ ...current, password: event.target.value }))} className="input mt-1.5 w-full" autoComplete="new-password" />
              </label>
              {!targetBusiness && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-950"><strong>Fees before POS access:</strong> {formatKes(ONBOARDING_FEE_KES)} onboarding + {formatKes(MONTHLY_FEE_KES)} first month = {formatKes(ONBOARDING_FEE_KES + MONTHLY_FEE_KES)}.</div>}
              <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">Share the temporary password directly with the manager. They can change it after signing in.</p>
              <button type="submit" disabled={saving || loading} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60">
                {saving ? 'Creating account…' : targetBusiness ? 'Create manager account' : 'Create business and manager'}
              </button>
              {targetBusiness && <button type="button" onClick={openNewBusiness} className="w-full rounded-xl px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-800">Cancel setup</button>}
            </form>
          </aside>
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-5 sm:p-6">
            <h2 className="text-lg font-bold text-slate-950">All staff accounts</h2>
            <p className="mt-1 text-sm text-slate-500">{staffAccounts.filter(account => !account.isPlatformOwner).length} accounts across all businesses. Edit access, or mark test accounts as demos before deleting them. Accounts with business history stay protected.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Account</th>
                  <th className="px-5 py-3">Business</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {staffAccounts.filter(account => !account.isPlatformOwner).length === 0 ? (
                  <tr><td colSpan={5} className="px-5 py-12 text-center text-slate-500">No business staff accounts yet.</td></tr>
                ) : staffAccounts.filter(account => !account.isPlatformOwner).map(account => (
                  <tr key={account.id}>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900">{account.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{account.email || account.phone || `@${account.username}`}</p>
                    </td>
                    <td className="px-5 py-4 text-slate-600">{account.businessName || 'Business not assigned'}</td>
                    <td className="px-5 py-4 capitalize text-slate-700">{account.role === 'manager' ? 'Business manager' : account.role === 'admin' ? 'Business admin' : 'Cashier'}</td>
                    <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${account.active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{account.active ? 'Active' : 'Inactive'}</span></td>
                    <td className="px-5 py-4 text-right">
                      <button onClick={() => setEditingStaff(account)} className="rounded-lg px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50">Edit account</button>
                      <DemoControls kind="account" id={account.id} name={account.name} isDemo={account.isDemo === true} onChanged={loadBusinesses} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {paymentBusiness && (
          <div className="fixed inset-0 z-[96] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !paymentSaving && paymentStatus !== 'pending') setPaymentBusiness(null); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="billing-dialog-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-700">Business billing</p>
                  <h2 id="billing-dialog-title" className="mt-1 text-xl font-bold text-slate-950">Collect with Lipwa</h2>
                  <p className="mt-1 text-sm text-slate-500">{paymentBusiness.name}</p>
                </div>
                <button type="button" onClick={() => setPaymentBusiness(null)} disabled={paymentSaving || paymentStatus === 'pending'} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
              </div>
              <form onSubmit={handlePaymentSubmit} className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">Payment type
                  <select value={paymentType} onChange={event => setPaymentType(event.target.value as BillingFeeType)} disabled={paymentStatus === 'pending'} className="input mt-1.5 w-full">
                    <option value="onboarding" disabled={hasPaidOnboardingFee(paymentBusiness)}>One-time onboarding · {formatKes(ONBOARDING_FEE_KES)}</option>
                    <option value="monthly" disabled={!hasPaidOnboardingFee(paymentBusiness)}>Monthly subscription · {formatKes(MONTHLY_FEE_KES)}</option>
                  </select>
                </label>
                <div className="rounded-xl bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Amount to record</p>
                  <p className="mt-1 text-xl font-bold text-slate-950">{formatKes(paymentType === 'onboarding' ? ONBOARDING_FEE_KES : MONTHLY_FEE_KES)}</p>
                </div>
                <label className="block text-sm font-medium text-slate-700">Payer M-Pesa phone number
                  <input required inputMode="tel" autoComplete="tel" value={paymentPhone} onChange={event => setPaymentPhone(event.target.value)} className="input mt-1.5 w-full" placeholder="07XX XXX XXX" disabled={paymentStatus === 'pending'} />
                </label>
                {paymentStatus === 'pending' && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">{paymentMessage || 'Waiting for Lipwa to confirm payment. Approve the M-Pesa prompt on the phone.'}</p>}
                {paymentStatus === 'failed' && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{paymentMessage}</p>}
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">Lipwa sends an STK prompt and billing is recorded only after the server confirms a successful payment. A monthly payment extends access by one month.</p>
                <div className="flex gap-3 pt-1">
                  <button type="button" onClick={() => setPaymentBusiness(null)} disabled={paymentSaving || paymentStatus === 'pending'} className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                  <button type="submit" disabled={paymentSaving || (paymentStatus === 'pending' && !paymentAttemptId) || (paymentStatus === 'succeeded')} className="min-h-11 flex-1 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60">{paymentSaving ? 'Starting…' : paymentStatus === 'pending' ? 'Check payment' : paymentStatus === 'failed' ? 'Send new prompt' : 'Send STK prompt'}</button>
                </div>
              </form>
              <div className="mt-6 border-t border-slate-100 pt-5">
                <h3 className="text-sm font-bold text-slate-900">Payment history</h3>
                <div className="mt-2 space-y-2">
                  {billingPayments.filter(payment => payment.business_id === paymentBusiness.id).length === 0 ? (
                    <p className="text-sm text-slate-500">No payments recorded.</p>
                  ) : billingPayments.filter(payment => payment.business_id === paymentBusiness.id).slice(0, 6).map(payment => (
                    <div key={payment.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm">
                      <div><p className="font-semibold text-slate-800">{payment.fee_type === 'onboarding' ? 'Onboarding' : 'Monthly subscription'} · {formatKes(payment.amount_kes)}</p><p className="text-xs text-slate-500">{MANUAL_PAYMENT_METHODS[payment.payment_method]} · {payment.payment_reference || payment.mpesa_receipt || 'Cash received'} · {new Date(payment.paid_at).toLocaleDateString()}</p>{payment.note && <p className="mt-1 break-words text-xs text-slate-500">{payment.note}</p>}</div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {manualPaymentBusiness && (
          <ManualPaymentDialog business={manualPaymentBusiness} onboardingPaid={hasPaidOnboardingFee(manualPaymentBusiness)} onClose={() => setManualPaymentBusiness(null)} onRecorded={amount => {
            setSuccess(`${formatKes(amount)} payment recorded for ${manualPaymentBusiness.name}.`);
            setManualPaymentBusiness(null);
            void loadBusinesses();
          }} />
        )}

        {lipwaConnectionTarget && (
          <LipwaConnectionDialog
            scope={lipwaConnectionTarget.scope}
            businessId={lipwaConnectionTarget.businessId}
            businessName={lipwaConnectionTarget.businessName}
            onClose={() => setLipwaConnectionTarget(null)}
            onSaved={() => { setSuccess('Lipwa connection saved.'); setError(''); }}
          />
        )}

        {accountOpen && (
          <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setAccountOpen(false); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="account-dialog-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-700">Platform owner</p>
                  <h2 id="account-dialog-title" className="mt-1 text-xl font-bold text-slate-950">Account settings</h2>
                  <p className="mt-1 text-sm text-slate-500">Edit your profile and sign-in details.</p>
                </div>
                <button type="button" onClick={() => setAccountOpen(false)} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
              </div>
              <form onSubmit={handleAccountSubmit} className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">Full name
                  <input required value={accountName} onChange={event => setAccountName(event.target.value)} className="input mt-1.5 w-full" autoComplete="name" />
                </label>
                <label className="block text-sm font-medium text-slate-700">Username
                  <input required value={accountUsername} onChange={event => setAccountUsername(event.target.value)} className="input mt-1.5 w-full" autoComplete="username" />
                </label>
                <label className="block text-sm font-medium text-slate-700">Email address
                  <span className="relative mt-1.5 block"><Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input required type="email" value={accountEmail} onChange={event => setAccountEmail(event.target.value)} className="input w-full pl-10 disabled:bg-slate-100 disabled:text-slate-500" autoComplete="email" disabled={isRootOwner} /></span>
                </label>
                <div className="border-t border-slate-100 pt-4">
                  <label className="block text-sm font-medium text-slate-700">New password <span className="font-normal text-slate-400">(optional)</span>
                    <span className="relative mt-1.5 block"><KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="password" minLength={8} value={accountPassword} onChange={event => setAccountPassword(event.target.value)} className="input w-full pl-10" autoComplete="new-password" /></span>
                  </label>
                  {accountPassword && <label className="mt-4 block text-sm font-medium text-slate-700">Confirm new password
                    <input required type="password" minLength={8} value={accountPasswordConfirm} onChange={event => setAccountPasswordConfirm(event.target.value)} className="input mt-1.5 w-full" autoComplete="new-password" />
                  </label>}
                </div>
                {accountError && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{accountError}</p>}
                {accountNotice && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">{accountNotice}</p>}
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setAccountOpen(false)} className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Close</button>
                  <button type="submit" disabled={accountSaving} className="min-h-11 flex-1 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60">{accountSaving ? 'Saving…' : 'Save changes'}</button>
                </div>
              </form>
            </section>
          </div>
        )}

        {staffBusiness && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setStaffBusiness(null); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="staff-dialog-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-700">{staffBusiness.name}</p>
                  <h2 id="staff-dialog-title" className="mt-1 text-xl font-bold text-slate-950">Create staff account</h2>
                </div>
                <button type="button" onClick={() => setStaffBusiness(null)} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
              </div>
              <form onSubmit={handleStaffSubmit} className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">Business role
                  <select value={staffForm.role} onChange={event => setStaffForm(current => ({ ...current, role: event.target.value as StaffRole }))} className="input mt-1.5 w-full">
                    <option value="manager">Manager</option>
                    <option value="admin">Admin</option>
                    <option value="cashier">Cashier</option>
                  </select>
                </label>
                <label className="block text-sm font-medium text-slate-700">Full name
                  <input required value={staffForm.name} onChange={event => setStaffForm(current => ({ ...current, name: event.target.value }))} className="input mt-1.5 w-full" autoComplete="name" />
                </label>
                {staffForm.role === 'cashier' ? (
                  <>
                    <label className="block text-sm font-medium text-slate-700">Phone number
                      <input required type="tel" value={staffForm.phone} onChange={event => setStaffForm(current => ({ ...current, phone: event.target.value }))} className="input mt-1.5 w-full" autoComplete="tel" placeholder="0712 345 678" />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">Six-digit cashier PIN
                      <input required type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={staffForm.pin} onChange={event => setStaffForm(current => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="input mt-1.5 w-full" autoComplete="new-password" />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="block text-sm font-medium text-slate-700">Username
                      <input required value={staffForm.username} onChange={event => setStaffForm(current => ({ ...current, username: event.target.value }))} className="input mt-1.5 w-full" autoComplete="username" />
                      <span className="mt-1 block text-xs font-normal text-slate-500">Usernames must be unique across all businesses.</span>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">Email
                      <input required type="email" value={staffForm.email} onChange={event => setStaffForm(current => ({ ...current, email: event.target.value }))} className="input mt-1.5 w-full" autoComplete="email" />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">Temporary password
                      <input required type="password" minLength={8} value={staffForm.password} onChange={event => setStaffForm(current => ({ ...current, password: event.target.value }))} className="input mt-1.5 w-full" autoComplete="new-password" />
                    </label>
                  </>
                )}
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setStaffBusiness(null)} className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                  <button type="submit" disabled={staffSaving} className="min-h-11 flex-1 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60">{staffSaving ? 'Creating…' : 'Create account'}</button>
                </div>
              </form>
            </section>
          </div>
        )}

        <UserModal
          isOpen={Boolean(editingStaff)}
          onClose={() => setEditingStaff(null)}
          onSaved={() => {
            setEditingStaff(null);
            setSuccess('Staff account updated.');
            void loadBusinesses();
          }}
          user={editingStaff}
          callerRole="platform_owner"
        />
      </div>
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AlertCircle, Building2, KeyRound, LogOut, Mail, Plus, Power, ShieldCheck, Store, UserRound, UserRoundPlus, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/SupabaseAppContext';
import type { User } from '../../types';
import { supabase } from '../../lib/supabase';
import { usersService } from '../../lib/services';
import { swalConfig } from '../../lib/sweetAlert';
import { UserModal } from '../users/UserModal';

type BusinessStatus = 'active' | 'suspended';
type StaffRole = 'manager' | 'admin' | 'cashier';
const ROOT_OWNER_EMAIL = 'pkor2003@gmail.com';

interface BusinessRow {
  id: string;
  name: string;
  status: BusinessStatus;
  created_at: string;
  manager?: { name: string; email: string };
}

interface OnboardingForm {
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

export function BusinessOnboardingManager() {
  const { profile, signOut, updateProfile } = useAuth();
  const canManageOwnerAccounts = profile?.isPlatformOwner === true && profile.email.toLowerCase() === ROOT_OWNER_EMAIL;
  const { dispatch } = useApp();
  const [businesses, setBusinesses] = useState<BusinessRow[]>([]);
  const [staffAccounts, setStaffAccounts] = useState<User[]>([]);
  const [editingStaff, setEditingStaff] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [staffSaving, setStaffSaving] = useState(false);
  const [ownerSaving, setOwnerSaving] = useState(false);
  const [ownerLinkSendingId, setOwnerLinkSendingId] = useState<string | null>(null);
  const [ownerRevokingId, setOwnerRevokingId] = useState<string | null>(null);
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [statusBusinessId, setStatusBusinessId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [targetBusiness, setTargetBusiness] = useState<{ id: string; name: string } | null>(null);
  const [staffBusiness, setStaffBusiness] = useState<BusinessRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [staffForm, setStaffForm] = useState(emptyStaffForm);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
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
      const [businessResult, staffResult] = await Promise.all([
        supabase.from('businesses').select('id, name, status, created_at').order('name'),
        usersService.getAll(),
      ]);
      if (businessResult.error) throw businessResult.error;
      const managerByBusiness = new Map<string, { name: string; email: string }>();
      for (const staff of staffResult) {
        if (staff.role === 'manager' && staff.active && staff.businessId && !managerByBusiness.has(staff.businessId)) {
          managerByBusiness.set(staff.businessId, { name: staff.name, email: staff.email });
        }
      }
      setStaffAccounts(staffResult);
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
    const email = canManageOwnerAccounts ? ROOT_OWNER_EMAIL : accountEmail.trim().toLowerCase();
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
          manager_name: form.managerName.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          password: form.password,
        },
      });
      if (invokeError) throw invokeError;
      if (!data?.manager) throw new Error('The onboarding service returned no manager account.');
      const name = targetBusiness?.name || form.businessName.trim();
      setSuccess(`${name} is ready. ${data.manager.name} can sign in with ${data.manager.email}. Share the temporary password with them directly.`);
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

  const handleOwnerInviteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManageOwnerAccounts) return;
    setOwnerSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{
        owner: { name: string; email: string };
      }>('create-platform-owner', {
        body: { name: ownerName.trim(), email: ownerEmail.trim() },
      });
      if (invokeError) throw invokeError;
      if (!data?.owner) throw new Error('The invitation service returned no owner account.');
      setSuccess(`Invitation sent to ${data.owner.name} (${data.owner.email}). They can set a password from the invitation email.`);
      setOwnerName('');
      setOwnerEmail('');
      await loadBusinesses();
    } catch (inviteError) {
      setError(await getFunctionErrorMessage(inviteError));
    } finally {
      setOwnerSaving(false);
    }
  };

  const sendOwnerPasswordReset = async (owner: User) => {
    if (!canManageOwnerAccounts) return;
    setOwnerLinkSendingId(owner.id);
    setError('');
    setSuccess('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{ sent: boolean; email: string }>(
        'create-platform-owner',
        { body: { action: 'send_password_reset', user_id: owner.id } },
      );
      if (invokeError) throw invokeError;
      if (!data?.sent) throw new Error('The email service did not confirm the password setup message.');
      setSuccess(`Password reset email sent to ${data.email}.`);
    } catch (sendError) {
      setError(await getFunctionErrorMessage(sendError));
    } finally {
      setOwnerLinkSendingId(null);
    }
  };

  const revokePlatformOwner = async (owner: User) => {
    if (!canManageOwnerAccounts || owner.email.toLowerCase() === ROOT_OWNER_EMAIL) return;
    const confirmation = await swalConfig.confirm(
      `Revoke ${owner.name}'s platform owner access?`,
      `${owner.email} will lose access immediately. The account will remain listed as inactive.`,
      'Revoke access',
    );
    if (!confirmation.isConfirmed) return;

    setOwnerRevokingId(owner.id);
    setError('');
    setSuccess('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{ revoked: boolean; email: string }>(
        'create-platform-owner',
        { body: { action: 'revoke_owner', user_id: owner.id } },
      );
      if (invokeError) throw invokeError;
      if (!data?.revoked) throw new Error('The owner account service did not confirm revocation.');
      setSuccess(`${data.email} no longer has platform owner access.`);
      await loadBusinesses();
    } catch (revokeError) {
      setError(await getFunctionErrorMessage(revokeError));
    } finally {
      setOwnerRevokingId(null);
    }
  };

  const toggleBusinessStatus = async (business: BusinessRow) => {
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

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950 p-6 text-white shadow-xl sm:flex-row sm:items-center sm:justify-between lg:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15"><Building2 className="h-6 w-6 text-amber-300" /></div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">Platform owner</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Business control center</h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-300">Onboard businesses, create their staff accounts, and stop or resume a business POS. Platform owners do not create sales or orders.</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 self-start sm:self-auto">
            <button onClick={openAccountSettings} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-semibold text-white transition hover:bg-white/10"><UserRound className="h-4 w-4" /> Account settings</button>
            <button onClick={() => void signOut().catch(error => console.error('Error signing out:', error))} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-semibold text-white transition hover:bg-white/10"><LogOut className="h-4 w-4" /> Sign out</button>
          </div>
        </header>

        {error && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}
        {success && <div role="status" className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /><span>{success}</span></div>}

        <section className={`grid gap-6 ${canManageOwnerAccounts ? 'lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]' : ''}`}>
          <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 p-5 sm:p-6">
              <h2 className="text-lg font-bold text-slate-950">Platform owner accounts</h2>
              <p className="mt-1 text-sm text-slate-500">{staffAccounts.filter(account => account.isPlatformOwner && account.active).length} active accounts with platform-wide access.</p>
            </div>
            {loading ? (
              <div className="flex min-h-32 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-amber-600 border-t-transparent" /></div>
            ) : staffAccounts.filter(account => account.isPlatformOwner).length === 0 ? (
              <p className="px-6 py-8 text-sm text-slate-500">No platform owner accounts were found.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {staffAccounts.filter(account => account.isPlatformOwner).map(owner => (
                  <li key={owner.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{owner.name}</p>
                      <p className="truncate text-sm text-slate-500">{owner.email}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${owner.active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{owner.active ? 'Active' : 'Inactive'}</span>
                      {canManageOwnerAccounts && <>
                        <button type="button" onClick={() => void sendOwnerPasswordReset(owner)} disabled={!owner.active || ownerLinkSendingId === owner.id || ownerRevokingId === owner.id} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
                          <Mail className="h-3.5 w-3.5" /> {ownerLinkSendingId === owner.id ? 'Sending…' : 'Reset password'}
                        </button>
                        {owner.email.toLowerCase() !== ROOT_OWNER_EMAIL && <button type="button" onClick={() => void revokePlatformOwner(owner)} disabled={!owner.active || ownerRevokingId === owner.id || ownerLinkSendingId === owner.id} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-800 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50">
                          <Power className="h-3.5 w-3.5" /> {ownerRevokingId === owner.id ? 'Revoking…' : 'Revoke access'}
                        </button>}
                      </>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {canManageOwnerAccounts && <form onSubmit={handleOwnerInviteSubmit} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-bold text-slate-950">Invite a platform owner</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">They’ll receive a secure invitation email and choose a password before signing in.</p>
            <div className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">Full name
                <input required value={ownerName} onChange={event => setOwnerName(event.target.value)} className="input mt-1.5 w-full" autoComplete="name" />
              </label>
              <label className="block text-sm font-medium text-slate-700">Email address
                <span className="relative mt-1.5 block"><Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input required type="email" value={ownerEmail} onChange={event => setOwnerEmail(event.target.value)} className="input w-full pl-10" autoComplete="email" /></span>
              </label>
              <button type="submit" disabled={ownerSaving || loading} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60">
                <UserRoundPlus className="h-4 w-4" /> {ownerSaving ? 'Sending invitation…' : 'Send owner invitation'}
              </button>
            </div>
          </form>}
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
                {businesses.map(business => (
                  <div key={business.id} className="space-y-4 p-5 sm:px-6">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-800"><Store className="h-5 w-5" /></div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-semibold text-slate-950">{business.name}</p>
                            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${business.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                              {business.status === 'active' ? 'POS running' : 'POS stopped'}
                            </span>
                          </div>
                          {business.manager ? (
                            <p className="mt-1 truncate text-sm text-slate-500">Manager: {business.manager.name} · {business.manager.email}</p>
                          ) : (
                            <p className="mt-1 text-sm text-amber-800">Manager setup needed</p>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => void toggleBusinessStatus(business)}
                        disabled={statusBusinessId === business.id}
                        className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition disabled:opacity-60 ${business.status === 'active' ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100' : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'}`}
                      >
                        <Power className="h-4 w-4" />
                        {statusBusinessId === business.id ? 'Updating…' : business.status === 'active' ? 'Stop POS' : 'Resume POS'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-[3.25rem]">
                      {!business.manager && business.status === 'active' && (
                        <button onClick={() => openManagerSetup(business)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><UserRoundPlus className="h-4 w-4" /> Assign first manager</button>
                      )}
                      <button onClick={() => openStaffSetup(business)} disabled={business.status !== 'active'} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"><Users className="h-4 w-4" /> Create staff account</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <aside className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-bold text-slate-950">{targetBusiness ? `Set up ${targetBusiness.name}` : 'Onboard a business'}</h2>
            <p className="mt-1 text-sm text-slate-500">Each new business starts with a manager. You can create additional managers, admins, and cashiers from its business card.</p>
            <form onSubmit={handleOnboardingSubmit} className="mt-5 space-y-4">
              {!targetBusiness && (
                <label className="block text-sm font-medium text-slate-700">Business name
                  <input required value={form.businessName} onChange={event => setForm(current => ({ ...current, businessName: event.target.value }))} className="input mt-1.5 w-full" placeholder="e.g. Riverside Liquor" />
                </label>
              )}
              <label className="block text-sm font-medium text-slate-700">Manager full name
                <input required value={form.managerName} onChange={event => setForm(current => ({ ...current, managerName: event.target.value }))} className="input mt-1.5 w-full" autoComplete="name" />
              </label>
              <label className="block text-sm font-medium text-slate-700">Manager username
                <input required value={form.username} onChange={event => setForm(current => ({ ...current, username: event.target.value }))} className="input mt-1.5 w-full" autoComplete="username" />
              </label>
              <label className="block text-sm font-medium text-slate-700">Manager email
                <input required type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} className="input mt-1.5 w-full" autoComplete="email" />
              </label>
              <label className="block text-sm font-medium text-slate-700">Temporary password
                <input required type="password" minLength={8} value={form.password} onChange={event => setForm(current => ({ ...current, password: event.target.value }))} className="input mt-1.5 w-full" autoComplete="new-password" />
              </label>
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
            <p className="mt-1 text-sm text-slate-500">{staffAccounts.filter(account => !account.isPlatformOwner).length} accounts across all businesses. Edit a staff profile, role, or access status.</p>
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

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
                  <span className="relative mt-1.5 block"><Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input required type="email" value={accountEmail} onChange={event => setAccountEmail(event.target.value)} className="input w-full pl-10 disabled:bg-slate-100 disabled:text-slate-500" autoComplete="email" disabled={canManageOwnerAccounts} /></span>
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

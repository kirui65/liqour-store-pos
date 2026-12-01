import { FormEvent, useEffect, useState } from 'react';
import { KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface LipwaConnectionDialogProps {
  scope: 'platform' | 'business';
  businessId?: string;
  businessName?: string;
  onClose: () => void;
  onSaved?: () => void;
}

export function LipwaConnectionDialog({ scope, businessId, businessName, onClose, onSaved }: LipwaConnectionDialogProps) {
  const [apiKey, setApiKey] = useState('');
  const [channelId, setChannelId] = useState('');
  const [keySuffix, setKeySuffix] = useState('');
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const { data, error: invokeError } = await supabase.functions.invoke<{
          configured: boolean;
          channel_id?: string;
          api_key_suffix?: string;
          error?: string;
        }>('manage-lipwa-connection', {
          body: { action: 'get', scope, ...(scope === 'business' ? { business_id: businessId } : {}) },
        });
        if (invokeError) throw invokeError;
        if (data?.error) throw new Error(data.error);
        if (!alive) return;
        setConfigured(Boolean(data?.configured));
        setChannelId(data?.channel_id || '');
        setKeySuffix(data?.api_key_suffix || '');
      } catch (loadError) {
        if (alive) setError(loadError instanceof Error ? loadError.message : 'Could not load Lipwa settings.');
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    return () => { alive = false; };
  }, [scope, businessId]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{
        saved?: boolean;
        api_key_suffix?: string;
        error?: string;
      }>('manage-lipwa-connection', {
        body: {
          action: 'save',
          scope,
          ...(scope === 'business' ? { business_id: businessId } : {}),
          api_key: apiKey,
          channel_id: channelId.trim(),
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!data?.saved) throw new Error('Lipwa settings were not saved.');
      setConfigured(true);
      setKeySuffix(data.api_key_suffix || '');
      setApiKey('');
      setSuccess('Lipwa connection saved. The API key is encrypted and won’t be shown again.');
      onSaved?.();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save Lipwa settings.');
    } finally {
      setSaving(false);
    }
  };

  const title = scope === 'platform' ? 'Platform Lipwa account' : `${businessName || 'Business'} Lipwa account`;
  const subtitle = scope === 'platform'
    ? 'Used to collect onboarding and monthly subscription fees into your platform channel.'
    : 'Used for this business’s POS M-Pesa payments. Customers pay into this business’s Lipwa channel.';

  return (
    <div className="fixed inset-0 z-[98] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="lipwa-dialog-title" className="w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-700">Lipwa payment connection</p>
            <h2 id="lipwa-dialog-title" className="mt-1 text-xl font-bold text-slate-950">{title}</h2>
            <p className="mt-1 text-sm leading-5 text-slate-500">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading saved connection…</div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {configured && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"><ShieldCheck className="h-4 w-4 shrink-0" />Connected · key ending in {keySuffix || '••••'}</div>}
            <label className="block text-sm font-medium text-slate-700">Lipwa secret API key
              <span className="relative mt-1.5 block"><KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input required type="password" autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value)} className="input w-full pl-10" placeholder={configured ? 'Enter key to rotate connection' : 'Paste secret API key'} /></span>
            </label>
            <label className="block text-sm font-medium text-slate-700">Lipwa Channel ID
              <input required value={channelId} onChange={event => setChannelId(event.target.value.toUpperCase())} className="input mt-1.5 w-full" placeholder="CH_XXXXXXXX" autoComplete="off" />
            </label>
            <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">The secret key is encrypted before storage and only used by the server to send STK prompts. It is never returned to this page or exposed in browser code.</p>
            {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{error}</p>}
            {success && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">{success}</p>}
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose} disabled={saving} className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Close</button>
              <button type="submit" disabled={saving || loading || apiKey.length < 12 || !channelId.trim()} className="min-h-11 flex-1 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60">{saving ? 'Saving…' : configured ? 'Update connection' : 'Save connection'}</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

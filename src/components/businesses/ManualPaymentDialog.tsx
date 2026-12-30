import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Banknote, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { BILLING_FEES, MANUAL_PAYMENT_METHODS } from '../../../supabase/functions/_shared/businessBilling';
import type { ManualFeeType, ManualPaymentMethod } from '../../../supabase/functions/_shared/businessBilling';

interface ManualPaymentDialogProps {
  business: { id: string; name: string };
  onboardingPaid: boolean;
  onClose: () => void;
  onRecorded: (amount: number) => void;
}

export function ManualPaymentDialog({ business, onboardingPaid, onClose, onRecorded }: ManualPaymentDialogProps) {
  const { profile } = useAuth();
  const [feeType, setFeeType] = useState<ManualFeeType>(onboardingPaid ? 'monthly' : 'onboarding_and_monthly');
  const [method, setMethod] = useState<ManualPaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const inFlight = useRef(false);
  const amount = BILLING_FEES[feeType];

  if (!profile?.isPlatformOwner) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!confirmed || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setSubmitted(true);
    setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{ recorded?: boolean; error?: string }>('record-business-payment', {
        body: { business_id: business.id, fee_type: feeType, payment_method: method, payment_reference: reference.trim(), note: note.trim(), request_id: requestId.current },
      });
      if (invokeError) {
        let message = 'Could not confirm the payment record. Retry to check the same payment safely.';
        if (invokeError.context instanceof Response) {
          const body = await invokeError.context.clone().json().catch(() => null);
          if (typeof body?.error === 'string') message = body.error;
        }
        throw new Error(message);
      }
      if (data?.error || !data?.recorded) throw new Error(data?.error || 'The payment was not confirmed. Retry with the same details.');
      onRecorded(amount);
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : 'Could not record the payment. Retry with the same details.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[96] flex items-center justify-center bg-slate-950/50 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="manual-payment-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-wider text-amber-700">Business billing</p><h2 id="manual-payment-title" className="mt-1 text-xl font-bold text-slate-950">Record payment received</h2><p className="mt-1 break-words text-sm text-slate-500">{business.name}</p></div>
          <button type="button" disabled={saving} onClick={onClose} aria-label="Close payment dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={saving || submitted} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">Payment covers
              <select value={feeType} onChange={event => setFeeType(event.target.value as ManualFeeType)} className="select mt-1.5 w-full">
                {!onboardingPaid && <option value="onboarding_and_monthly">Onboarding + first month · KSh 4,200</option>}
                {!onboardingPaid && <option value="onboarding">Onboarding only · KSh 2,500</option>}
                {onboardingPaid && <option value="monthly">Monthly subscription · KSh 1,700</option>}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">Payment method
              <select value={method} onChange={event => setMethod(event.target.value as ManualPaymentMethod)} className="select mt-1.5 w-full">
                {Object.entries(MANUAL_PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">{method === 'mpesa' ? 'M-Pesa receipt code' : 'Receipt / payment reference'}{method === 'cash' ? ' (optional)' : ' *'}
              <input value={reference} onChange={event => setReference(event.target.value)} required={method !== 'cash'} maxLength={method === 'mpesa' ? 20 : 100} className="input mt-1.5 w-full" autoComplete="off" />
            </label>
            <label className="block text-sm font-medium text-slate-700">Payment note{method === 'other' ? ' *' : ' (optional)'}
              <textarea value={note} onChange={event => setNote(event.target.value)} required={method === 'other'} maxLength={500} rows={2} className="textarea mt-1.5 w-full" placeholder={method === 'other' ? 'Describe how payment was received' : 'Optional details for the billing record'} />
            </label>
          </fieldset>
          <div className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Amount received</p><p className="mt-1 text-xl font-bold text-slate-950">KSh {amount.toLocaleString('en-KE')}</p><p className="mt-1 text-xs leading-5 text-slate-500">{feeType === 'onboarding' ? 'A monthly payment is also required before POS access starts.' : 'Includes one month of POS access. A suspended POS must still be resumed separately.'}</p></div>
          <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={saving || submitted} required className="mt-1 h-4 w-4 shrink-0" />
            <span>I confirm this payment has already been received for {business.name}.</span>
          </label>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          <p className="text-xs leading-5 text-slate-500">This records a payment already received and saves who recorded it. It does not send an STK prompt. Retry keeps the same payment request to prevent duplicate entries.</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button type="button" disabled={saving} onClick={onClose} className="btn btn-secondary min-h-11 flex-1">Cancel</button>
            <button type="submit" disabled={saving || !confirmed} className="btn btn-primary min-h-11 flex-1 disabled:opacity-60"><Banknote className="h-4 w-4 shrink-0" />{saving ? 'Recording…' : submitted ? 'Retry same payment' : 'Confirm payment'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

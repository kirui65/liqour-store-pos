import { useState } from 'react';
import type { FormEvent } from 'react';
import { Lock, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface CashierPinModalProps {
  onClose: () => void;
  onSuccess: (cashierId: string) => void;
  title?: string;
  description?: string;
  buttonLabel?: string;
}

export function CashierPinModal({ onClose, onSuccess, title = 'Switch cashier', description = 'Enter your phone number and six-digit PIN.', buttonLabel = 'Switch cashier' }: CashierPinModalProps) {
  const { signInWithPin } = useAuth();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const cashierId = await signInWithPin(phone, pin);
      onSuccess(cashierId);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not verify this cashier.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/60 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-amber-100 p-2.5 text-amber-900"><Lock className="h-5 w-5" /></div>
            <div>
              <h2 className="text-lg font-bold text-gray-950">{title}</h2>
              <p className="text-sm text-gray-500">{description}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close cashier switch dialog"><X className="h-5 w-5" /></button>
        </div>
        <label htmlFor="switch-cashier-phone" className="mb-1.5 block text-sm font-medium text-gray-700">Cashier phone number</label>
        <input id="switch-cashier-phone" type="tel" autoComplete="tel" required autoFocus value={phone} onChange={event => setPhone(event.target.value)} className="input mb-4 w-full" placeholder="e.g. 0712 345 678" />
        <label htmlFor="switch-cashier-pin" className="mb-1.5 block text-sm font-medium text-gray-700">Six-digit PIN</label>
        <input id="switch-cashier-pin" type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="input w-full text-center text-xl tracking-[0.5em]" />
        {error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{error}</p>}
        <button type="submit" disabled={busy || pin.length !== 6} className="btn btn-primary mt-5 w-full disabled:cursor-not-allowed disabled:opacity-60">
          {busy ? 'Verifying…' : buttonLabel}
        </button>
        <p className="mt-4 text-xs leading-5 text-gray-500">If you have not set a PIN yet, sign in with your account password and create one in Settings.</p>
      </form>
    </div>
  );
}

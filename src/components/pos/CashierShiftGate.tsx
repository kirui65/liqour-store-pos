import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Clock3, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { cashierShiftsService } from '../../lib/services';

export function CashierShiftGate({ children, onOpenShift }: { children: ReactNode; onOpenShift: () => void }) {
  const { user, profile } = useAuth();
  const userId = user?.id;
  const requiresShift = profile?.role === 'cashier';
  const [checkedUserId, setCheckedUserId] = useState<string | null>(null);
  const [hasShift, setHasShift] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const retryCheck = useCallback(() => setRetry(value => value + 1), []);

  useEffect(() => {
    if (!requiresShift || !userId || profile?.id !== userId) return;
    let stopped = false;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const shift = await cashierShiftsService.getActive(userId);
        if (!stopped) {
          setHasShift(Boolean(shift));
          setError('');
          setCheckedUserId(userId);
        }
      } catch {
        if (!stopped) {
          setCheckedUserId(currentChecked => {
            if (currentChecked === userId) return currentChecked;
            setHasShift(false);
            setError('Could not verify your shift. Check your connection and retry.');
            return userId;
          });
        }
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 15000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [requiresShift, userId, profile?.id, retry]);

  // Preserve the mounted POS/checkout while a PIN check refreshes the profile
  // or verifies a newly switched cashier's shift, so open carts and pending items
  // are never lost. Only block with the shift prompt once a closed shift is confirmed.
  if (!requiresShift || (checkedUserId === userId && hasShift)) return children;
  const checking = checkedUserId !== userId;
  const gateCard = (
    <div className="flex h-full items-center justify-center p-4">
      <section className="card w-full max-w-md space-y-4 p-6" aria-live="polite">
        <Clock3 className="h-8 w-8 text-amber-700" />
        <h2 className="text-xl font-bold text-gray-900">{checking ? 'Checking your shift…' : 'Open a shift before selling'}</h2>
        <p className="text-sm text-gray-600">{error || (checking
          ? 'Verifying that your cashier shift is open.'
          : 'Start your cashier shift and enter the opening cash float. Then return to POS to add products and take payment.')}</p>
        {!checking && (
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={onOpenShift} className="btn btn-primary btn-md">Open shift</button>
            <button type="button" onClick={retryCheck} className="btn btn-secondary btn-md"><RefreshCw className="mr-2 h-4 w-4" />Check again</button>
          </div>
        )}
      </section>
    </div>
  );

  if (checking && checkedUserId !== null) {
    return (
      <div className="relative h-full">
        {children}
        <div className="absolute inset-0 z-[70] bg-white/80 backdrop-blur-sm">
          {gateCard}
        </div>
      </div>
    );
  }

  return gateCard;
}

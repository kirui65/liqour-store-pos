import { useState } from 'react';
import { scaleConnection, scaleReadingForSale } from '../../lib/scaleConnection';
import { useScale } from '../../lib/useScale';

export function ScaleWeightCapture({ unit, onCapture }: { unit: string; onCapture: (weight: number, net: boolean, kilograms: number) => void }) {
  const snapshot = useScale();
  const [confirmedValidity, setConfirmedValidity] = useState<number | null>(null);
  const reading = scaleReadingForSale(snapshot, unit, snapshot.validityId === confirmedValidity, Date.now(), scaleConnection.getSettings().timeoutSeconds);
  const capture = () => {
    const current = scaleConnection.getSnapshot();
    const next = scaleReadingForSale(current, unit, current.validityId === confirmedValidity, Date.now(), scaleConnection.getSettings().timeoutSeconds);
    if (next && current.reading) onCapture(next.weight, next.net, current.reading.kilograms);
  };
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-3" aria-label="Live scale weight">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold text-amber-900">Live scale reading</p><p className="mt-1 text-xl font-bold text-gray-950">{snapshot.reading ? `${snapshot.reading.kilograms.toFixed(3)} kg` : '—'}</p></div><button type="button" disabled={!reading} onClick={capture} className="btn btn-primary px-3 py-2 text-sm disabled:opacity-50">Use scale weight</button></div>
      {snapshot.connected && !snapshot.approvedForSales && <p role="alert" className="mt-2 text-xs font-semibold text-red-700">Diagnostics only. A manager must record the counter installation checks before scale sales are enabled.</p>}
      <p role="status" className="mt-2 text-xs text-gray-700">{!snapshot.connected ? 'Scale disconnected. Connect it from the butchery counter, or enter weight manually.' : snapshot.status === 'stable' ? snapshot.reading?.net ? 'Net weight: packaging is already deducted.' : 'Gross weight: enter packaging tare below if needed.' : snapshot.status === 'unstable' ? 'Weight is moving. Wait for a stable reading.' : snapshot.status === 'unconfirmed' ? 'The scale does not report stability. Check its display before confirming.' : snapshot.message || 'Waiting for a valid weight.'}</p>
      {snapshot.status === 'unconfirmed' && <label className="mt-2 flex items-start gap-2 text-xs text-gray-700"><input type="checkbox" checked={snapshot.validityId === confirmedValidity} onChange={event => setConfirmedValidity(event.target.checked ? snapshot.validityId : null)} className="mt-0.5" />I checked the scale display and this weight is stable.</label>}
    </section>
  );
}

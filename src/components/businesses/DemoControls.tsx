import { useState } from 'react';
import { FlaskConical, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { manageDemoEntity } from '../../lib/demoManagement';
import type { DemoEntityKind } from '../../lib/demoManagement';
import { swalConfig } from '../../lib/sweetAlert';

interface DemoControlsProps {
  kind: DemoEntityKind;
  id: string;
  name: string;
  isDemo: boolean;
  onChanged: () => Promise<void>;
}

export function DemoControls({ kind, id, name, isDemo, onChanged }: DemoControlsProps) {
  const [busy, setBusy] = useState(false);

  const changeDemoStatus = async () => {
    setBusy(true);
    try {
      const confirmation = await swalConfig.confirm(
        isDemo ? 'Return this to live status?' : `Mark this ${kind} as a demo?`,
        isDemo ? `${name} will be protected from demo deletion again.` : `${name} will be labelled as test data and become eligible for permanent deletion. This does not change billing or access.`,
        isDemo ? 'Mark as live' : 'Mark as demo',
      );
      if (!confirmation.isConfirmed) return;
      await manageDemoEntity(kind, id, isDemo ? 'mark_live' : 'mark_demo');
      await onChanged();
      void swalConfig.success(isDemo ? 'Marked as live.' : 'Marked as demo. Review carefully before deleting.');
    } catch (error) {
      void swalConfig.error(error instanceof Error ? error.message : 'Could not change demo status.');
    } finally {
      setBusy(false);
    }
  };

  const deleteDemo = async () => {
    if (!isDemo) return;
    setBusy(true);
    try {
      const confirmation = await Swal.fire({
        title: `Permanently delete demo ${kind}?`,
        text: kind === 'business'
          ? `This permanently removes ${name}, ALL its staff sign-ins, sales, inventory, billing records, and other business data. This cannot be undone.`
          : `This permanently removes the ${name} sign-in and profile. Accounts with business history must be deactivated instead, or removed with their entire demo business.`,
        icon: 'warning',
        input: 'text',
        inputLabel: `Type the exact name: ${name}`,
        inputAttributes: { autocomplete: 'off', 'aria-label': 'Exact name to confirm deletion' },
        inputValidator: value => value === name ? undefined : 'The name must match exactly.',
        showCancelButton: true,
        confirmButtonText: 'Permanently delete',
        confirmButtonColor: '#be123c',
        focusConfirm: false,
      });
      if (!confirmation.isConfirmed) return;
      await manageDemoEntity(kind, id, 'delete', confirmation.value as string);
      await onChanged();
      void swalConfig.success(`Demo ${kind} deleted.`);
    } catch (error) {
      void swalConfig.error(error instanceof Error ? error.message : 'Could not delete this demo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-2 text-xs">
      <span className={`rounded-full px-2.5 py-1 font-semibold ${isDemo ? 'bg-violet-100 text-violet-800' : 'bg-slate-100 text-slate-600'}`}>{isDemo ? 'Demo' : 'Live'}</span>
      <button type="button" disabled={busy} onClick={() => void changeDemoStatus()} aria-label={`${isDemo ? 'Mark as live' : 'Mark as demo'}: ${name}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-violet-200 px-3 py-2 font-semibold text-violet-800 hover:bg-violet-50 disabled:opacity-50"><FlaskConical className="h-3.5 w-3.5" />{busy ? 'Working…' : isDemo ? 'Mark as live' : 'Mark as demo'}</button>
      {isDemo && <button type="button" disabled={busy} onClick={() => void deleteDemo()} aria-label={`Delete demo ${kind}: ${name}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />Delete demo</button>}
    </div>
  );
}

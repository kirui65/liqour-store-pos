import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoControls } from './DemoControls';

const fixture = vi.hoisted(() => ({ confirm: vi.fn(), fire: vi.fn(), manage: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(), useState: () => [false, vi.fn()] }));
vi.mock('../../lib/demoManagement', () => ({ manageDemoEntity: fixture.manage }));
vi.mock('../../lib/sweetAlert', () => ({ swalConfig: { confirm: fixture.confirm, success: fixture.success, error: fixture.error } }));
vi.mock('sweetalert2', () => ({ default: { fire: fixture.fire } }));

function controls(isDemo: boolean) {
  const onChanged = vi.fn().mockResolvedValue(undefined);
  const element = DemoControls({ kind: 'business', id: 'shop', name: 'Demo Shop', isDemo, onChanged });
  return { onChanged, children: element.props.children };
}

describe('demo controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.confirm.mockResolvedValue({ isConfirmed: true });
    fixture.fire.mockResolvedValue({ isConfirmed: true, value: 'Demo Shop' });
    fixture.manage.mockResolvedValue(undefined);
  });

  it('does not show deletion for live data', () => {
    const { children } = controls(false);
    expect(children[2]).toBe(false);
  });

  it('requires confirmation before marking live data as a demo', async () => {
    const { children, onChanged } = controls(false);
    await children[1].props.onClick();
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(fixture.confirm).toHaveBeenCalledOnce();
    expect(fixture.manage).toHaveBeenCalledWith('business', 'shop', 'mark_demo');
  });

  it('does nothing when marking is cancelled', async () => {
    fixture.confirm.mockResolvedValue({ isConfirmed: false });
    await controls(false).children[1].props.onClick();
    await vi.waitFor(() => expect(fixture.confirm).toHaveBeenCalledOnce());
    expect(fixture.manage).not.toHaveBeenCalled();
  });

  it('validates an exact name and sends the typed confirmation for deletion', async () => {
    const { children, onChanged } = controls(true);
    await children[2].props.onClick();
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    const dialog = fixture.fire.mock.calls[0][0];
    expect(dialog.inputValidator('wrong')).toBeTruthy();
    expect(dialog.inputValidator('Demo Shop')).toBeUndefined();
    expect(fixture.manage).toHaveBeenCalledWith('business', 'shop', 'delete', 'Demo Shop');
  });

  it('does not delete when the typed-name dialog is cancelled', async () => {
    fixture.fire.mockResolvedValue({ isConfirmed: false });
    await controls(true).children[2].props.onClick();
    await vi.waitFor(() => expect(fixture.fire).toHaveBeenCalledOnce());
    expect(fixture.manage).not.toHaveBeenCalled();
  });

  it('shows server errors without refreshing or reporting success', async () => {
    fixture.manage.mockRejectedValue(new Error('Business history is protected.'));
    const { children, onChanged } = controls(true);
    await children[2].props.onClick();
    await vi.waitFor(() => expect(fixture.error).toHaveBeenCalledWith('Business history is protected.'));
    expect(onChanged).not.toHaveBeenCalled();
    expect(fixture.success).not.toHaveBeenCalled();
  });
});

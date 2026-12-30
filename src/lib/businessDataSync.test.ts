import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startBusinessDataSync } from './businessDataSync';

const service = vi.hoisted(() => ({ products: vi.fn(), customers: vi.fn(), sales: vi.fn() }));
vi.mock('./services', () => ({
  productsService: { getAll: service.products }, customersService: { getAll: service.customers }, salesService: { getAll: service.sales },
}));

describe('sales and stock synchronization across devices', () => {
  let events: EventTarget;
  let documentEvents: EventTarget & { visibilityState: string };
  const running: ReturnType<typeof startBusinessDataSync>[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    events = new EventTarget();
    documentEvents = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('window', {
      setInterval, clearInterval,
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    });
    vi.stubGlobal('document', documentEvents);
    service.products.mockResolvedValue([{ id: 'product', stock: 49 }]);
    service.customers.mockResolvedValue([]);
    service.sales.mockResolvedValue([{ id: 'sale', cashierId: 'cashier' }]);
  });
  afterEach(() => { running.splice(0).forEach(sync => sync.stop()); vi.useRealTimers(); vi.unstubAllGlobals(); });
  function start() {
    const onData = vi.fn(); const onError = vi.fn();
    const sync = startBusinessDataSync(onData, onError); running.push(sync);
    return { ...sync, onData, onError };
  }

  it('refreshes committed sales and stock every 15 seconds without changing carts', async () => {
    const sync = start();
    await vi.advanceTimersByTimeAsync(15000);
    expect(sync.onData).toHaveBeenCalledWith({ products: [{ id: 'product', stock: 49 }], customers: [], sales: [{ id: 'sale', cashierId: 'cashier' }] });
    expect(sync.onData.mock.calls[0][0]).not.toHaveProperty('cart');
  });

  it.each(['focus', 'online'])('refreshes when a device regains %s', async event => {
    const sync = start();
    events.dispatchEvent(new Event(event));
    await sync.refresh();
    expect(sync.onData).toHaveBeenCalledOnce();
  });

  it('pauses hidden screens and catches up when they become visible', async () => {
    const sync = start();
    documentEvents.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(30000);
    expect(service.sales).not.toHaveBeenCalled();
    documentEvents.visibilityState = 'visible';
    documentEvents.dispatchEvent(new Event('visibilitychange'));
    await sync.refresh();
    expect(sync.onData).toHaveBeenCalledOnce();
  });

  it('keeps the last snapshot and reports failures, then recovers on refresh', async () => {
    const sync = start();
    service.sales.mockRejectedValueOnce(new Error('Offline'));
    await sync.refresh();
    expect(sync.onData).not.toHaveBeenCalled();
    expect(sync.onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Offline' }));
    await sync.refresh();
    expect(sync.onData).toHaveBeenCalledOnce();
  });

  it('ignores in-flight responses and removes listeners after account or business changes', async () => {
    let resolveSales!: (value: unknown[]) => void;
    service.sales.mockReturnValue(new Promise(resolve => { resolveSales = resolve; }));
    const sync = start();
    const pending = sync.refresh();
    expect(sync.refresh()).toBe(pending);
    sync.stop();
    resolveSales([{ id: 'previous-account-sale' }]);
    await pending;
    events.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(30000);
    expect(sync.onData).not.toHaveBeenCalled();
    expect(service.sales).toHaveBeenCalledOnce();
  });
});

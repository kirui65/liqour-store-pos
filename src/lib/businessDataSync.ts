import { customersService, productsService, salesService } from './services';
import type { Customer, Product, Sale } from '../types';

interface BusinessSnapshot { products: Product[]; customers: Customer[]; sales: Sale[] }

// Polling also works when Postgres Changes is not enabled on the hosted project.
// Refresh only committed business data; never replace a device's open cart.
export function startBusinessDataSync(onData: (snapshot: BusinessSnapshot) => void, onError: (error: unknown) => void) {
  let stopped = false;
  let pending: Promise<void> | null = null;
  const refresh = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (pending) return pending;
    pending = Promise.all([productsService.getAll(), customersService.getAll(), salesService.getAll()])
      .then(([products, customers, sales]) => {
        if (!stopped) onData({ products, customers, sales });
      })
      .catch(error => {
        if (!stopped) onError(error);
      })
      .finally(() => { pending = null; });
    return pending;
  };
  const refreshVisible = () => {
    if (document.visibilityState !== 'hidden') void refresh();
  };
  const timer = window.setInterval(refreshVisible, 15000);
  window.addEventListener('focus', refreshVisible);
  window.addEventListener('online', refreshVisible);
  document.addEventListener('visibilitychange', refreshVisible);
  return {
    refresh,
    stop: () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshVisible);
      window.removeEventListener('online', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    },
  };
}

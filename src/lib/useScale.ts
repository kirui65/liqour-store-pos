import { useSyncExternalStore } from 'react';
import { scaleConnection } from './scaleConnection';

export function useScale() {
  return useSyncExternalStore(scaleConnection.subscribe, scaleConnection.getSnapshot, scaleConnection.getSnapshot);
}

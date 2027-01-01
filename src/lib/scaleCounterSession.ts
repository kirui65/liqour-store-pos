import { scaleConnection } from './scaleConnection';
import { scaleProfilesService } from './scaleProfiles';
import type { ScaleCounter } from './scaleProfiles';

export class ScaleCounterSession {
  private account = '';
  private generation = 0;
  private release: (() => Promise<void>) | null = null;
  private releasing: Promise<void> = Promise.resolve();

  constructor(private connection = scaleConnection, private profiles: Pick<typeof scaleProfilesService, 'lease'> = scaleProfilesService) {}

  setAccount(userId: string, businessId: string) {
    const account = userId && businessId ? `${businessId}:${userId}` : '';
    if (this.account !== account) { this.account = account; this.connection.clearDeviceSelection(); void this.stop(); }
  }

  stop = async () => {
    this.generation += 1;
    const release = this.release;
    this.release = null;
    this.releasing = Promise.all([this.releasing, release?.()]).then(() => undefined);
    await Promise.all([this.connection.disconnect(), this.releasing]);
  };

  async start(counter: ScaleCounter, userId: string, remembered = false, bridgeToken = '') {
    if (this.account !== `${counter.businessId}:${userId}` || !userId || !counter.enabled) throw new Error('An active account and enabled counter are required.');
    const stopping = this.stop();
    const generation = this.generation;
    const account = this.account;
    await stopping;
    if (generation !== this.generation) return;
    const token = crypto.randomUUID();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    let stopped = false;
    let started = false;
    const current = () => !stopped && generation === this.generation && account === this.account;
    const release = () => {
      stopped = true; clearTimeout(timer); unsubscribe?.();
      return this.profiles.lease(counter, token, true).catch(() => undefined);
    };
    this.release = release;
    const renew = async () => {
      const requestedAt = Date.now();
      const requestedMonotonic = performance.now();
      await this.profiles.lease(counter, token);
      if (!current()) { void this.profiles.lease(counter, token, true).catch(() => undefined); return; }
      if (Date.now() - requestedAt >= 30000 || performance.now() - requestedMonotonic >= 30000) throw new Error('Counter authorisation timed out. Reconnect.');
      if (started || this.connection.getSnapshot().status === 'connecting') this.connection.renewAuthorization(Boolean(counter.verifiedAt), requestedAt + 30000, requestedMonotonic + 30000);
      timer = setTimeout(() => {
        void renew().catch(() => { if (current()) void this.stop(); });
      }, 10000);
      return { approvedForSales: Boolean(counter.verifiedAt), expiresAt: requestedAt + 30000, deadline: requestedMonotonic + 30000, businessId: counter.businessId, counterId: counter.id, bridgeToken };
    };
    try {
      const access = await renew();
      if (!current() || !access) return;
      await this.connection.connect(counter.settings, remembered, access);
      if (!current()) return;
      started = true;
      if (!this.connection.getSnapshot().connected && counter.settings.transport !== 'ethernet') { await this.stop(); return; }
      unsubscribe = this.connection.subscribe(() => {
        const snapshot = this.connection.getSnapshot();
        if (!snapshot.connected && current() && (counter.settings.transport !== 'ethernet' || Date.now() >= snapshot.authorizationExpiresAt || performance.now() >= snapshot.authorizationDeadline)) void this.stop();
      });
    } catch (error) {
      if (current()) { await this.stop(); throw error; }
    }
  }
}

export const scaleCounterSession = new ScaleCounterSession();

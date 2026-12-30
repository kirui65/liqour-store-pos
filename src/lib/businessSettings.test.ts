import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENCY, getBusinessProfile, isBusinessType } from './businessTypes';
import { settingsService } from './services';

const database = vi.hoisted(() => ({
  from: vi.fn(),
  update: vi.fn(),
  business: { business_type: 'butchery' } as Record<string, unknown>,
  error: null as Error | null,
}));
vi.mock('./supabase', () => ({ supabase: { from: database.from } }));

describe('business settings', () => {
  beforeEach(() => {
    database.business = { business_type: 'butchery' };
    database.error = null;
    database.update.mockClear();
    database.from.mockImplementation((table: string) => {
      const query = {
        select: vi.fn(() => query), limit: vi.fn(() => query), eq: vi.fn(() => query),
        update: database.update.mockImplementation(() => query),
        single: vi.fn(async () => ({
          data: table === 'businesses' ? database.business : {
            id: 'settings-id', business_id: 'business-id', currency: 'USD', store_name: 'Custom Shop', tax_rate: 16,
          },
          error: table === 'businesses' ? database.error : null,
        })),
      };
      return query;
    });
  });

  it('loads the saved business profile and displays existing foreign currency settings as KSh', async () => {
    const settings = await settingsService.get();
    expect(settings.businessType).toBe('butchery');
    expect(settings.currency).toBe(CURRENCY);
    expect(settings.storeName).toBe('Custom Shop');
    expect(settings.taxRate).toBe(16);
  });

  it('always saves KSh even when a stale client submits a foreign currency', async () => {
    const settings = await settingsService.update({ currency: 'USD', storeName: 'Custom Shop' });
    expect(database.update).toHaveBeenCalledWith(expect.objectContaining({ currency: 'KSh', store_name: 'Custom Shop' }));
    expect(settings.currency).toBe('KSh');
    expect(settings.businessType).toBe('butchery');
  });

  it('defaults to retail when no business type is configured', async () => {
    database.business = {};
    expect((await settingsService.get()).businessType).toBe('retail');
  });

  it('reports a failed profile lookup instead of loading another interface', async () => {
    database.error = new Error('Profile unavailable');
    await expect(settingsService.get()).rejects.toThrow('Profile unavailable');
  });

  it.each(['unknown', '__proto__', 'constructor', '', null, undefined])('rejects invalid business type %s', value => {
    expect(isBusinessType(value)).toBe(false);
    expect(getBusinessProfile(value)).toBe(getBusinessProfile('retail'));
  });
});

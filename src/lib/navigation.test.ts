import { describe, expect, it } from 'vitest';
import { landingSections, resolveEntryLocation } from './navigation';

describe('public entry navigation', () => {
  it.each(['/login', '/login/', '/login///'])('recognizes and canonicalizes %s', pathname => {
    expect(resolveEntryLocation({ pathname, hash: '' })).toEqual({ pathname: '/login', showLogin: true, section: null });
  });

  it('opens the home page without a fragment', () => {
    expect(resolveEntryLocation({ pathname: '/', hash: '' })).toEqual({ pathname: '/', showLogin: false, section: null });
  });

  it('keeps old sign-in bookmarks working at the clean sign-in path', () => {
    expect(resolveEntryLocation({ pathname: '/', hash: '#login' })).toEqual({ pathname: '/login', showLogin: true, section: null });
  });

  it.each(landingSections)('migrates the old %s section link to the home page', section => {
    expect(resolveEntryLocation({ pathname: '/login', hash: '#' + section })).toEqual({ pathname: '/', showLogin: false, section });
  });

  it('ignores unknown fragments without navigating away from the current path', () => {
    expect(resolveEntryLocation({ pathname: '/login', hash: '#unknown' })).toEqual({ pathname: '/login', showLogin: true, section: null });
  });
});

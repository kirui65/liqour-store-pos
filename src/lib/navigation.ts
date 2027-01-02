export const landingSections = ['home', 'landing-content', 'features', 'businesses', 'team', 'get-started'] as const;
export type LandingSection = typeof landingSections[number];

function isLandingSection(value: string): value is LandingSection {
  return landingSections.some(section => section === value);
}

export function resolveEntryLocation(location: Pick<Location, 'pathname' | 'hash'>) {
  const fragment = location.hash.slice(1);
  const section = isLandingSection(fragment) ? fragment : null;
  const pathname = fragment === 'login' ? '/login'
    : section ? '/'
      : location.pathname.replace(/\/+$/, '') || '/';

  return { pathname, showLogin: pathname === '/login', section };
}

export function scrollToLandingSection(section: LandingSection) {
  const target = document.getElementById(section);
  if (!target) return;
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  target.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'start',
  });
}

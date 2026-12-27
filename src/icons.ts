// Line icons on a 24 unit square, drawn in the colour of the text beside them.
const quad = (c = '') => `<path d="M7 7l3.6 3.6M17 7l-3.6 3.6M7 17l3.6-3.6M17 17l-3.6-3.6"/><circle cx="5.4" cy="5.4" r="3.4"/><circle cx="18.6" cy="5.4" r="3.4"/><circle cx="5.4" cy="18.6" r="3.4"/><circle cx="18.6" cy="18.6" r="3.4"/>${c}`;
const P = {
  freestyle: quad('<rect x="9.8" y="8.6" width="4.4" height="6.8" rx="1.2" fill="currentColor"/>'),
  strike: quad('<path d="M12 3.2l2.4 5.2v8h-4.8v-8z" fill="currentColor"/>'),
  dropper: '<path d="M12 12L7.8 4.8M12 12l4.2-7.2M12 12l4.2 7.2M12 12l-4.2 7.2M12 12h8.4M12 12H3.6"/><circle cx="7.6" cy="4.4" r="2.9"/><circle cx="16.4" cy="4.4" r="2.9"/><circle cx="7.6" cy="19.6" r="2.9"/><circle cx="16.4" cy="19.6" r="2.9"/><circle cx="3.9" cy="12" r="2.9"/><circle cx="20.1" cy="12" r="2.9"/><rect x="9" y="9" width="6" height="6" rx="1.2" fill="currentColor"/>',
  tusker: '<path d="M12 12L7.8 4.8M12 12l4.2-7.2M12 12l4.2 7.2M12 12l-4.2 7.2"/><circle cx="7.6" cy="4.4" r="2.9"/><circle cx="16.4" cy="4.4" r="2.9"/><circle cx="7.6" cy="19.6" r="2.9"/><circle cx="16.4" cy="19.6" r="2.9"/><path d="M12 1.6l1.4 5.4v3.6H23v3h-9.6l-.6 6h-1.6l-.6-6H1v-3h9.6V7z" fill="currentColor" stroke="none"/>',
  reaper: '<path d="M12 1.8c.9 0 1.3 1.2 1.3 2.6v5.2l9.7 1.6v1.6l-9.7-.4v6l2.9 2.6v1.2L12 21l-4.2 1.2V21l2.9-2.6v-6L1 12.8v-1.6l9.7-1.6V4.4c0-1.4.4-2.6 1.3-2.6z" fill="currentColor" stroke="none"/>',
  day: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
  sunset: '<path d="M7.2 16a4.8 4.8 0 0 1 9.6 0M2.5 16h2M19.5 16h2M12 6v2.6M5 9l1.8 1.8M19 9l-1.8 1.8M4 20h16"/>',
  overcast: '<path d="M7 18.5a4.2 4.2 0 0 1-.3-8.4 5.6 5.6 0 0 1 10.7 1.3A3.6 3.6 0 0 1 17 18.5z"/>',
  night: '<path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z"/>',
  done: '<path d="M5.5 12.8l4.2 4.2 8.8-9.6" stroke-width="2.6"/>',
  clock: '<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V9.5M9.8 2.8h4.4M12 3v3.5" stroke-width="2"/>',
  shield: '<path d="M12 3.2l7 2.6v5.4c0 4.6-2.9 7.9-7 9.6-4.1-1.7-7-5-7-9.6V5.8z" stroke-width="2"/>',
  house: '<path d="M4 11.5L12 4.5l8 7M6.5 10v9.5h11V10M10.2 19.5v-5h3.6v5" stroke-width="2"/>',
  drone: quad(),
  star: '<path d="M12 3.6l2.5 5.5 6 .7-4.4 4.1 1.2 5.9L12 16.9l-5.3 2.9 1.2-5.9L3.5 9.8l6-.7z" fill="currentColor"/>',
  next: '<path d="M5 12h13M12.5 6l6 6-6 6" stroke-width="2.2"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/>',
  gap: '<path d="M4 20V5h16v15M8.5 20v-9.5h7V20"/>',
};
export type IconName = keyof typeof P;
export const hasIcon = (n: string): n is IconName => n in P;
export function icon(n: IconName, cls = ''): HTMLElement { const s = document.createElement('span'); s.className = `ico ${cls}`; s.setAttribute('aria-hidden', 'true'); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`; return s; }

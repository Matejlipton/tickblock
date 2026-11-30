// Footer menu: the ≡ button in the bottom-left unfolds SOUND / X: / EXPORT /
// IMPORT / DATA upward. UI only — the items' clicks are wired in main.js like before.
// Choosing an item closes the menu, except the toggles marked data-stay (SOUND, X:),
// which change in place so you can see the new state. Esc, a click elsewhere or ≡ again closes it.
import { $ } from './dom.js';

const btn = $('menuBtn');
const menu = $('menu');

export const isMenuOpen = () => menu.classList.contains('open');

function openMenu() {
  const r = btn.getBoundingClientRect();
  menu.style.left = `${r.left}px`;
  menu.style.bottom = `${innerHeight - r.top + 6}px`;
  menu.classList.add('open');
  btn.classList.add('open');
  btn.setAttribute('aria-expanded', 'true');
}

export function closeMenu() {
  if (!isMenuOpen()) return;
  menu.classList.remove('open');
  btn.classList.remove('open');
  btn.setAttribute('aria-expanded', 'false');
}

btn.addEventListener('click', () => (isMenuOpen() ? closeMenu() : openMenu()));
menu.addEventListener('click', (e) => {
  const item = e.target instanceof Element ? e.target.closest('button') : null;
  if (item && !item.hasAttribute('data-stay')) closeMenu();
});
document.addEventListener('pointerdown', (e) => {
  if (!isMenuOpen() || !(e.target instanceof Node)) return;
  if (!menu.contains(e.target) && !btn.contains(e.target)) closeMenu();
});
addEventListener('resize', closeMenu);

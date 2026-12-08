// Right-click a group tab: a small menu under it with RENAME / UNGROUP, in the footer
// menu's style (`.menu`). UI only: the caller passes what each item does. Esc, a click
// elsewhere, a resize or picking an item closes it.

const menu = document.createElement('div');
menu.className = 'menu group-menu';
menu.setAttribute('role', 'menu');
menu.setAttribute('aria-label', 'Group');
menu.innerHTML = '<button role="menuitem" data-act="rename" style="--i: 0"><span class="sq white"></span>RENAME</button>'
  + '<button role="menuitem" data-act="ungroup" style="--i: 1"><span class="sq orange"></span>UNGROUP</button>';
document.body.appendChild(menu);

/** @type {null | { rename: () => void, ungroup: () => void }} */
let handlers = null;

export const isGroupMenuOpen = () => menu.classList.contains('open');

/** @param {HTMLElement} anchor the group tab @param {{ rename: () => void, ungroup: () => void }} on */
export function openGroupMenu(anchor, on) {
  handlers = on;
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(r.left, innerWidth - 138))}px`;
  menu.style.top = `${r.bottom + 6}px`;
  menu.classList.add('open');
  /** @type {HTMLElement} */ (menu.firstElementChild).focus({ preventScroll: true });
}

export function closeGroupMenu() {
  if (!isGroupMenuOpen()) return;
  menu.classList.remove('open');
  handlers = null;
}

menu.addEventListener('click', (e) => {
  const item = e.target instanceof Element ? e.target.closest('button') : null;
  if (!item || !handlers) return;
  const on = handlers;
  closeGroupMenu();
  if (item.dataset.act === 'rename') on.rename();
  else if (item.dataset.act === 'ungroup') on.ungroup();
});
document.addEventListener('pointerdown', (e) => {
  if (isGroupMenuOpen() && e.target instanceof Node && !menu.contains(e.target)) closeGroupMenu();
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isGroupMenuOpen()) { e.preventDefault(); e.stopImmediatePropagation(); closeGroupMenu(); }
}, true);
addEventListener('resize', closeGroupMenu);

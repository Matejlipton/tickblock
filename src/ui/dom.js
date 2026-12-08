// DOM lookups shared by the UI modules.

/** @param {string} id */
export const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

export const el = {
  card: $('todayCard'), date: $('dateLabel'), bandRight: $('bandRight'),
  count: $('count'), chip: $('goalChip'), unitLabel: $('unitLabel'), blocks: $('blocks'),
  add: $('addBtn'), addLabel: $('addLabel'), undo: /** @type {HTMLButtonElement} */ ($('undoBtn')), edit: $('editBtn'),
  streak: $('streak'), streakStat: $('streakStat'), streakSub: $('streakSub'),
  best: $('best'), week: $('week'), total: $('total'),
  bestLbl: $('bestLbl'), weekLbl: $('weekLbl'), totalLbl: $('totalLbl'),
  bestSub: $('bestSub'), weekSub: $('weekSub'), totalSub: $('totalSub'),
  heat: $('heatmap'), avg: $('avg'),
  goalVal: $('goalVal'), soundBtn: $('soundBtn'), soundLbl: $('soundLbl'), pin: $('pinBtn'),
  closeActLbl: $('closeActLbl'), fold: $('foldBtn'),
  pop: $('popover'), popDate: $('popDate'), popGoal: $('popGoal'), popCount: $('popCount'),
  flash: $('flash'), hint: $('hint'),
};

// render() runs after every click, so it writes only what changed: setting the same text or
// attribute again still counts as a DOM change, and the engine re-lays out and repaints for it
// (WebView2 then keeps that memory around; measured 2026-12-08).

/** Set an element's text only if it differs. @param {Node} node @param {string} text */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** Set an attribute only if it differs. @param {Element} node @param {string} name @param {string} value */
export function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

/** Set an inline style property (also `--custom` ones) only if it differs. @param {HTMLElement} node @param {string} prop @param {string} value */
export function setStyle(node, prop, value) {
  if (node.style.getPropertyValue(prop) !== value) node.style.setProperty(prop, value);
}

/** Show / hide only if it changes. @param {HTMLElement} node @param {boolean} hidden */
export function setHidden(node, hidden) {
  if (node.hidden !== hidden) node.hidden = hidden;
}

/** Enable / disable a button only if it changes. @param {HTMLButtonElement} node @param {boolean} disabled */
export function setDisabled(node, disabled) {
  if (node.disabled !== disabled) node.disabled = disabled;
}

/** Restart a CSS animation class on an element. @param {Element} node @param {string} cls */
export function retrigger(node, cls) {
  node.classList.remove(cls);
  void (/** @type {HTMLElement} */ (node)).offsetWidth;
  node.classList.add(cls);
}

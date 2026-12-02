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
  closeActLbl: $('closeActLbl'), fold: $('foldBtn'), miniBtn: $('miniBtn'), miniLbl: $('miniLbl'),
  pop: $('popover'), popDate: $('popDate'), popGoal: $('popGoal'), popCount: $('popCount'),
  flash: $('flash'), hint: $('hint'),
};

/** Restart a CSS animation class on an element. @param {Element} node @param {string} cls */
export function retrigger(node, cls) {
  node.classList.remove(cls);
  void (/** @type {HTMLElement} */ (node)).offsetWidth;
  node.classList.add(cls);
}

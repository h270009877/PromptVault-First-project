/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/**
 * Prompt 拆解台 · 界面控制层
 * 纯原生 ES Module：无框架、无构建步骤；核心逻辑在 ./core/ 下独立可测。
 */

import { countChars, colorToHex, uid } from "./core/text.js";
import {
  TEMPLATE_ORDER,
  TEMPLATES,
  SAMPLES,
  getTemplate,
  getSlot,
  getSlotOrderForModules,
  ADDON_CAPABLE,
} from "./core/templates.js";
import {
  parsePrompt,
  detectTemplates,
  extractTrailingParams,
} from "./core/parser.js";
import {
  compilePrompt,
  getSubject,
  getGroupsForSubject,
  getParamFragment,
  resolveJoinStyle,
} from "./core/compiler.js";
import {
  freezeBaseline,
  restoreBaseline,
  cloneDoc,
} from "./core/snapshot.js";
import {
  getVisibleFragments,
  getParamFragments,
  updateFieldValue,
  deleteField,
  reorderFields,
  addField,
  addChild,
  deleteChild,
  reorderChild,
  editChildAttr,
  setPlatform,
  toggleParam,
  setJoinStyle,
  setNegativeText,
  accentFor,
  PARAM_META,
} from "./core/model.js";
import { isValidBackup, isValidDocument } from "./core/validate.js";
import { initModalGuard, stopModalGuardShake } from "./modal-guard.js";

/* ========================================================================== */
/*  常量与运行时状态                                                           */
/* ========================================================================== */

const DRAFT_KEY = "prompt-splitter.draft.v1";
const BACKUP_KEY = "prompt-splitter.backups.v1";
const MAX_BACKUPS = 20;
const MAX_HISTORY = 80;

const PLATFORMS = [
  { id: "midjourney", label: "Midjourney" },
  { id: "sd", label: "Stable Diffusion / ComfyUI" },
  { id: "generic", label: "即梦 / 通用平台" },
];

const splitModeHints = {
  rules: "规则归类：先按标点切开，再把同类短语归组；只决定切分边界，不改写原稿里的文字。",
  delimiters: "仅按分隔符：每个逗号、分号、句号之间就是一个片段，不做模板归类和子级推断。",
};

const platformsNote = {
  midjourney: "切换平台只换写法；--ar / --style / --v 等参数只在 Midjourney 下追加，负向词自动转为 --no。",
  sd: "切换平台只换写法；SD / ComfyUI 不认 Midjourney 风格参数，负向词请粘贴到独立的负向文本框。",
  generic: "切换平台只换写法；没有统一负向语法的平台，负向词只单独展示，不塞进正向提示词。",
};

const state = {
  originalText: "",
  doc: null,
  splitMode: "rules",
  pendingNegative: "",
  backups: [],
  ui: {
    sampleMenuOpen: false,
    addFragmentMenuOpen: false,
    addonMenuOpen: false,
    childMenuFor: null,
    ruleOpen: false,
    copied: false,
  },
};

let undoStack = [];
let redoStack = [];
let compiled = null;
let editKey = null;
let saveTimer = null;
let toastTimer = null;
let copiedTimer = null;
let modalKeyHandler = null;
let modalLastFocus = null;
let modalFocusTimer = null;
let dragState = null;
let storageAvailable = true;
let isComposing = false;

const els = {};

function cacheElements() {
  const ids = [
    "sourceText", "sourceCharCount", "protectHint", "sampleBtn", "sampleMenu", "clearBtn",
    "sourceDirtyHint", "negativeBox", "negativeInput", "negativeBadge", "negativeHint",
    "splitModeControl", "splitModeHint", "parseBtn", "parseBtnText",
    "templateBar", "fragmentsList", "paramsList", "addFragmentWrap", "addFragmentBtn",
    "addFragmentMenu", "countPill", "resultBody", "copyBtn", "copyBtnText", "copyHint",
    "saveStatus", "saveStatusText", "historyBtn", "backupCount", "undoBtn", "redoBtn",
    "restoreBtn", "toast", "modalBackdrop", "modalTitle", "modalCloseBtn", "modalBody",
    "modalActions",
  ];
  for (const id of ids) els[id] = document.getElementById(id);
}

/* ========================================================================== */
/*  DOM 小工具、图标、Toast、Modal                                              */
/* ========================================================================== */

function h(tag, props = null, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      // 图标以真实节点传入；不再接受 HTML 字符串，避免 innerHTML 注入面。
      if (value instanceof Node) { el.appendChild(value); continue; }
      if (key === "class") el.className = value;
      else if (key === "text") el.textContent = value;
      else if (key === "dataset") Object.assign(el.dataset, value);
      else if (key === "style" && typeof value === "object") Object.assign(el.style, value);
      else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === "value") el.value = value;
      else if (key === "checked") el.checked = Boolean(value);
      else if (key === "disabled") el.disabled = Boolean(value);
      else if (key === "selected") el.selected = Boolean(value);
      else if (key === "open") el.open = Boolean(value);
      else if (key === "draggable") el.draggable = Boolean(value);
      else el.setAttribute(key, value === true ? "" : String(value));
    }
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el, children) {
  // v0.2.24：递归处理嵌套数组，不再每次 flat(Infinity) 复制出一份扁平数组
  for (const child of children) {
    if (Array.isArray(child)) { appendChildren(el, child); continue; }
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

function icon(name, cls = "icon") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

function clearNode(node) {
  if (node) node.replaceChildren();
}

function truncateText(text, max = 42) {
  const chars = [...String(text || "")];
  if (chars.length <= max) return chars.join("");
  return chars.slice(0, max).join("") + "…";
}

function formatTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function templateName(id) {
  return getTemplate(id).name;
}

function addonLabel(id) {
  return id === "landscape" ? "风景元素" : id === "person" ? "人物细节" : templateName(id);
}

function currentChildren(doc) {
  const out = [];
  for (const frag of doc?.fragments || []) {
    if (frag.type === "subject") out.push(...(frag.children || []));
  }
  return out;
}

function activeModules(doc) {
  return [doc.templateId, ...(doc.addons || [])].filter((id) => id === "person" || id === "landscape");
}

function getActiveSlotOrder(doc) {
  return getSlotOrderForModules(activeModules(doc));
}

function isSourceDirty() {
  return Boolean(state.doc) && state.originalText !== state.doc.originalText;
}

/* ------------------------------ Toast ------------------------------ */

function showToast(message, tone = "success", duration = 2400) {
  const toast = els.toast;
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle("is-warn", tone === "warn");
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), duration);
}

/* ------------------------------ 弹窗 ------------------------------ */

function openModal({ title, body, actions = [], tone = "default", focusSelector = null }) {
  const backdrop = els.modalBackdrop;
  if (backdrop.hidden) modalLastFocus = document.activeElement;
  els.modalTitle.textContent = title;
  clearNode(els.modalBody);
  clearNode(els.modalActions);
  if (typeof body === "string") appendChildren(els.modalBody, [h("p", { text: body })]);
  else if (body) appendChildren(els.modalBody, [body]);

  for (const action of actions) {
    const cls = ["modal-btn"];
    if (action.primary) cls.push("modal-btn--primary");
    if (action.danger) cls.push("modal-btn--danger");
    const btn = h("button", {
      class: cls.join(" "),
      type: "button",
      onclick: () => {
        const result = action.onClick ? action.onClick() : undefined;
        if (result !== false) closeModal();
      },
    }, action.label);
    els.modalActions.appendChild(btn);
  }
  backdrop.hidden = false;
  const modal = backdrop.querySelector(".modal");
  clearTimeout(modalFocusTimer);
  modalFocusTimer = window.setTimeout(() => {
    modalFocusTimer = null;
    if (backdrop.hidden) return;
    const focusEl = focusSelector ? backdrop.querySelector(focusSelector) : null;
    (focusEl || modal).focus();
  }, 0);
  if (modalKeyHandler) document.removeEventListener("keydown", modalKeyHandler);
  modalKeyHandler = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...backdrop.querySelectorAll('button:not(:disabled), select, input, textarea, a[href], [tabindex="0"]')]
      .filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  document.addEventListener("keydown", modalKeyHandler);
}

function closeModal() {
  if (!els.modalBackdrop || els.modalBackdrop.hidden) return;
  stopModalGuardShake(els.modalBackdrop); // v0.8.5【弹窗防意外退出】：真正关闭时收掉还在进行的 5 秒抖动
  els.modalBackdrop.hidden = true;
  clearTimeout(modalFocusTimer);
  modalFocusTimer = null;
  if (modalKeyHandler) {
    document.removeEventListener("keydown", modalKeyHandler);
    modalKeyHandler = null;
  }
  if (modalLastFocus && typeof modalLastFocus.focus === "function") {
    try { modalLastFocus.focus({ preventScroll: true }); } catch { /* 忽略焦点恢复失败 */ }
  }
  modalLastFocus = null;
}

function confirmDialog({ title, body, confirmLabel = "确定", cancelLabel = "取消", tone = "default", onConfirm }) {
  const bodyNode = Array.isArray(body) ? h("div", null, ...body) : body;
  openModal({
    title,
    body: bodyNode,
    actions: [
      { label: cancelLabel },
      {
        label: confirmLabel,
        primary: tone !== "danger",
        danger: tone === "danger",
        onClick: () => { onConfirm?.(); },
      },
    ],
    focusSelector: ".modal-btn:last-child",
  });
}

/* ========================================================================== */
/*  本地草稿、历史版本、撤销栈                                                  */
/* ========================================================================== */

function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    storageAvailable = false;
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    storageAvailable = true;
    return true;
  } catch {
    storageAvailable = false;
    return false;
  }
}

function setSaveIndicator(mode, text) {
  if (!els.saveStatus) return;
  els.saveStatus.classList.toggle("is-saving", mode === "saving");
  els.saveStatus.classList.toggle("is-error", mode === "error");
  els.saveStatusText.textContent = text;
}

function saveDraftNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const payload = {
    savedAt: Date.now(),
    originalText: state.originalText,
    doc: state.doc,
    splitMode: state.splitMode,
    pendingNegative: state.pendingNegative || "",
  };
  let ok = false;
  try {
    ok = storageSet(DRAFT_KEY, JSON.stringify(payload));
  } catch {
    storageAvailable = false;
  }
  if (ok) {
    setSaveIndicator("saved", "草稿已保存");
    els.saveStatus.title = `草稿自动保存在当前浏览器 · 最近保存 ${formatTime(payload.savedAt)}`;
  } else {
    setSaveIndicator("error", "本地保存不可用");
    els.saveStatus.title = "浏览器禁用了本地存储，刷新页面后修改可能丢失；仍可正常使用和复制。";
  }
  return ok;
}

function scheduleSave() {
  if (!els.saveStatus) return;
  setSaveIndicator("saving", "保存中…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveDraftNow(); }, 240);
}

function saveBackups() {
  try {
    return storageSet(BACKUP_KEY, JSON.stringify(state.backups));
  } catch {
    storageAvailable = false;
    return false;
  }
}

function loadPersistedState() {
  const raw = storageGet(DRAFT_KEY);
  let loaded = false;
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      if (saved && typeof saved.originalText === "string") {
        state.originalText = saved.originalText;
        state.splitMode = saved.splitMode === "delimiters" ? "delimiters" : "rules";
        state.pendingNegative = typeof saved.pendingNegative === "string" ? saved.pendingNegative : "";
        // 结构损坏的草稿只丢弃 doc，保留用户输入的原稿文字，允许重新拆解。
        if (saved.doc && isValidDocument(saved.doc)) state.doc = saved.doc;
        loaded = true;
      }
    } catch {
      loaded = false;
    }
  }
  const backupRaw = storageGet(BACKUP_KEY);
  if (backupRaw) {
    try {
      const backups = JSON.parse(backupRaw);
      if (Array.isArray(backups)) {
        state.backups = backups.filter(isValidBackup).slice(0, MAX_BACKUPS);
      }
    } catch {
      state.backups = [];
    }
  }
  return loaded;
}

function createBackup(reason = "重新拆解前") {
  if (!state.doc) return null;
  const backup = {
    id: uid("b"),
    at: Date.now(),
    reason,
    originalText: state.doc.originalText || state.originalText,
    doc: cloneDoc(state.doc),
  };
  state.backups.unshift(backup);
  if (state.backups.length > MAX_BACKUPS) state.backups.length = MAX_BACKUPS;
  saveBackups();
  updateHeaderUI();
  return backup;
}

function makeSnapshot() {
  return JSON.parse(JSON.stringify({
    originalText: state.originalText,
    doc: state.doc,
    splitMode: state.splitMode,
    pendingNegative: state.pendingNegative || "",
  }));
}

function pushHistory() {
  undoStack.push(makeSnapshot());
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack = [];
  editKey = null;
  updateHeaderUI();
}

function ensureHistory(key) {
  if (editKey === key) return;
  pushHistory();
  editKey = key;
}

/**
 * 一次性操作先在草稿副本上执行，确认确实改变了内容后才压入撤销栈。
 * 这样无效拖放/重复点击不会留下“撤销了但画面没变”的空步骤。
 */
function commitDocEdit(mutator) {
  if (!state.doc) return { ok: false };
  const draft = cloneDoc(state.doc);
  let result;
  try {
    result = mutator(draft);
  } catch (error) {
    console.error("编辑片段失败", error);
    showToast("这一步没有完成，内容保持不变。请再试一次。", "warn");
    return { ok: false };
  }
  if (result === false || result === null || result === undefined) return { ok: false };
  pushHistory();
  state.doc = draft;
  editKey = null;
  return { ok: true, result };
}

function applySnapshot(snapshot) {
  const keepPendingSource = Boolean(state.doc) && state.originalText !== state.doc.originalText;
  const pendingText = state.originalText;
  const pendingMode = state.splitMode;
  state.doc = snapshot.doc ? cloneDoc(snapshot.doc) : null;
  state.pendingNegative = snapshot.pendingNegative || "";
  if (keepPendingSource) {
    state.originalText = pendingText;
    state.splitMode = pendingMode;
  } else {
    state.originalText = snapshot.originalText;
    state.splitMode = snapshot.splitMode || "rules";
  }
}

function resetTransientUi() {
  editKey = null;
  dragState = null;
  state.ui.sampleMenuOpen = false;
  state.ui.addFragmentMenuOpen = false;
  state.ui.addonMenuOpen = false;
  state.ui.childMenuFor = null;
}

function handleUndo() {
  if (!undoStack.length) {
    showToast("没有可撤销的操作", "warn");
    return;
  }
  resetTransientUi();
  redoStack.push(makeSnapshot());
  const previous = undoStack.pop();
  applySnapshot(previous);
  syncInputsFromState();
  renderAll();
  saveDraftNow();
  updateHeaderUI();
  showToast("已撤销上一步");
}

function handleRedo() {
  if (!redoStack.length) {
    showToast("没有可重做的操作", "warn");
    return;
  }
  resetTransientUi();
  undoStack.push(makeSnapshot());
  const next = redoStack.pop();
  applySnapshot(next);
  syncInputsFromState();
  renderAll();
  saveDraftNow();
  updateHeaderUI();
  showToast("已重做");
}

function updateHeaderUI() {
  if (!els.undoBtn) return;
  els.undoBtn.disabled = undoStack.length === 0;
  els.redoBtn.disabled = redoStack.length === 0;
  els.backupCount.hidden = state.backups.length === 0;
  els.backupCount.textContent = String(state.backups.length);
  els.historyBtn.title = state.backups.length
    ? `查看 ${state.backups.length} 份重新拆解前的历史版本`
    : "还没有历史版本：重新拆解前会自动留一份";
  els.undoBtn.title = undoStack.length ? `撤销上一步（Ctrl+Z）｜还可撤销 ${undoStack.length} 步` : "没有可撤销的操作";
  els.redoBtn.title = redoStack.length ? `重做（Ctrl+Y）｜还可重做 ${redoStack.length} 步` : "没有可重做的操作";
}

/* ========================================================================== */
/*  渲染：左栏元信息、模板条、片段、预览                                         */
/* ========================================================================== */

function negativeHintFor(platform) {
  if (platform === "midjourney") {
    return "Midjourney：合并时会自动在末尾追加 --no 内容，负向词不会混进正向描述。";
  }
  if (platform === "sd") {
    return "Stable Diffusion / ComfyUI：负向词不拼进正向，会在预览区单独输出，方便粘贴到独立文本框。";
  }
  if (platform === "generic") {
    return "即梦 / 通用平台通常没有标准负向语法：负向词只单独展示，不拼进正向，请按平台能力填写。";
  }
  return "Midjourney 会自动追加 --no；Stable Diffusion / ComfyUI 单独输出；即梦 / 通用平台通常不拼接。";
}

function countPillText() {
  if (!state.doc) return "等待拆解";
  const visible = getVisibleFragments(state.doc);
  const children = currentChildren(state.doc);
  const params = getParamFragments(state.doc);
  const parts = [];
  parts.push(state.doc.mode === "delimiters" ? `${visible.length} 个片段` : `${visible.length} 个字段`);
  if (children.length) parts.push(`${children.length} 个子项`);
  if (params.length) parts.push(`${params.length} 个参数`);
  return parts.join(" · ");
}

function syncInputsFromState() {
  if (els.sourceText.value !== state.originalText) els.sourceText.value = state.originalText;
  const neg = state.doc ? (state.doc.negative?.text || "") : (state.pendingNegative || "");
  if (els.negativeInput.value !== neg) els.negativeInput.value = neg;
  if (neg.trim()) els.negativeBox.open = true;
}

function updateSourceMeta() {
  if (!els.sourceText) return;
  els.sourceCharCount.textContent = `${countChars(state.originalText)} 字符`;
  for (const btn of els.splitModeControl.querySelectorAll("[data-split-mode]")) {
    const active = btn.dataset.splitMode === state.splitMode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  }
  els.splitModeHint.textContent = splitModeHints[state.splitMode];

  const dirty = isSourceDirty();
  els.sourceDirtyHint.hidden = !dirty;
  if (!state.doc) els.parseBtnText.textContent = "开始拆解";
  else if (dirty || state.splitMode !== state.doc.mode) els.parseBtnText.textContent = "按当前设置重新拆解";
  else els.parseBtnText.textContent = "重新拆解";

  const negText = state.doc ? (state.doc.negative?.text || "") : (state.pendingNegative || "");
  const hasNeg = Boolean(negText.trim());
  els.negativeBadge.hidden = !hasNeg;
  els.negativeHint.textContent = negativeHintFor(state.doc?.platform);

  els.sampleMenu.hidden = !state.ui.sampleMenuOpen;
  els.sampleBtn.setAttribute("aria-expanded", String(state.ui.sampleMenuOpen));

  els.countPill.textContent = countPillText();

  els.copyBtn.disabled = !state.doc;
  if (!state.doc) {
    els.copyBtnText.textContent = "复制完整提示词";
    els.copyHint.textContent = "先拆解，再复制";
    els.copyBtn.classList.remove("is-copied");
  } else if (!state.ui.copied) {
    els.copyBtn.classList.remove("is-copied");
    els.copyBtnText.textContent = "复制完整提示词";
    els.copyHint.textContent = "复制后直接粘贴到你的 AI 绘图平台";
  }
  updateHeaderUI();
}

function renderSampleMenu() {
  clearNode(els.sampleMenu);
  for (const sample of SAMPLES) {
    els.sampleMenu.appendChild(
      h("button", {
        class: "sample-item",
        type: "button",
        onclick: () => handleLoadSample(sample),
      }, h("span", { text: sample.name }), h("small", { text: sample.hint })),
    );
  }
}

/* ------------------------------ 模板条 ------------------------------ */

function renderTemplateBar() {
  const bar = els.templateBar;
  clearNode(bar);
  bar.className = "template-bar";
  const doc = state.doc;
  if (!doc) {
    bar.classList.add("template-bar--plain");
    bar.append(
      h("strong", { text: "画面类型" }),
      h("span", { text: "粘贴原稿并拆解后，这里会自动识别画面类型，也可以手动更换。" }),
    );
    return;
  }
  if (doc.mode === "delimiters" || doc.templateId === "delimiter") {
    bar.classList.add("template-bar--plain");
    bar.append(
      h("strong", { text: "仅按分隔符" }),
      h("span", { text: "没有做模板归类和主体子级推断；需要归类请切回「规则归类」重新拆解。" }),
    );
    return;
  }

  const tpl = getTemplate(doc.templateId);
  const detection = doc.meta?.detection;
  const isAuto = detection && detection.primary === doc.templateId;

  const main = h("div", { class: "template-main" });
  main.append(
    h("span", { class: "template-caption" }, h("span", { node: icon("image", "icon icon-sm") }), "画面类型"),
  );
  const select = h("select", { class: "template-select", "aria-label": "画面类型模板" });
  for (const id of TEMPLATE_ORDER) {
    const option = h("option", { value: id, text: TEMPLATES[id].name, selected: id === doc.templateId });
    select.appendChild(option);
  }
  select.addEventListener("change", () => handleTemplateChange(select.value));
  main.append(
    h("span", { class: "template-select-wrap" }, select, h("span", { class: "template-select-chevron", node: icon("chevron") })),
    h("span", {
      class: `template-auto${isAuto ? "" : " is-manual"}`,
      text: isAuto ? "自动识别 · 可手动更换" : "手动选择 · 可随时切回自动识别",
    }),
    h("span", { class: "template-spacer" }),
  );

  const addonsWrap = h("div", { class: "addons" });
  for (const id of doc.addons || []) {
    const addon = getTemplate(id);
    const chip = h("button", {
      class: "addon-chip",
      type: "button",
      title: `点击移除叠加的「${addon.name}」模块`,
      onclick: () => handleRemoveAddon(id),
    }, `＋ ${addonLabel(id)}`, h("span", { class: "addon-x", "aria-hidden": "true", text: "×" }));
    addonsWrap.appendChild(chip);
  }
  const allowed = ADDON_CAPABLE.filter((id) => (tpl.addonsAllowed || []).includes(id) && id !== doc.templateId);
  const available = allowed.filter((id) => !(doc.addons || []).includes(id));
  if (available.length) {
    addonsWrap.appendChild(
      h("button", {
        class: "addon-add",
        type: "button",
        "aria-expanded": String(state.ui.addonMenuOpen),
        title: "叠加另一个模块（如人物 + 风景元素）；只增加可选槽位与识别，不改写原文",
        onclick: () => {
          state.ui.addonMenuOpen = !state.ui.addonMenuOpen;
          renderTemplateBar();
        },
      }, "＋ 叠加模块"),
    );
  }
  main.append(addonsWrap);
  bar.append(main);

  if (state.ui.addonMenuOpen && available.length) {
    const menu = h("div", { class: "addon-menu" },
      h("div", { class: "addon-menu-title", text: "叠加另一个模块：只多一套可选槽位和识别，不够把握的不会硬拆。" }),
    );
    for (const id of available) {
      const addon = getTemplate(id);
      menu.appendChild(
        h("button", {
          class: "addon-option",
          type: "button",
          onclick: () => handleAddAddon(id),
        }, `＋ ${addon.name} · ${addonLabel(id)}`),
      );
    }
    bar.appendChild(menu);
  }

  // 关键词命中：优先用拆解时保存的数据；旧草稿没有 meta 时现场重算。
  let matches = detection?.matches?.[doc.templateId];
  if (!Array.isArray(matches)) {
    const base = extractTrailingParams(doc.originalText || "").base;
    matches = detectTemplates(base).matches[doc.templateId] || [];
  }
  const matchLine = h("div", { class: "template-match" });
  matchLine.append(h("span", { class: "match-label", text: "关键词命中" }));
  if (matches.length) {
    for (const m of matches.slice(0, 6)) {
      matchLine.appendChild(h("span", { class: "match-chip", text: String(m?.term ?? ""), title: `权重 ${m?.weight ?? 1}` }));
    }
    if (matches.length > 6) matchLine.appendChild(h("span", { class: "match-more", text: `+${matches.length - 6}` }));
  } else {
    matchLine.appendChild(h("span", { class: "match-more", text: isAuto ? "未命中明显类型，已按通用描述处理" : "手动指定的模板" }));
  }
  if (doc.addons?.length) {
    matchLine.appendChild(h("span", { class: "addon-menu-title", style: { margin: "0 0 0 2px" }, text: `已叠加：${doc.addons.map(addonLabel).join("、")}` }));
  }
  matchLine.appendChild(h("span", { class: "match-note", text: "模板只决定字段，不改写原文" }));
  bar.appendChild(matchLine);
}

/* ------------------------------ 添加片段菜单 ------------------------------ */

function renderAddFragmentMenu() {
  const menu = els.addFragmentMenu;
  if (!menu) return;
  els.addFragmentBtn.setAttribute("aria-expanded", String(state.ui.addFragmentMenuOpen));
  if (!state.doc || !state.ui.addFragmentMenuOpen) {
    menu.hidden = true;
    clearNode(menu);
    return;
  }
  menu.hidden = false;
  clearNode(menu);
  menu.appendChild(h("div", { class: "inline-menu-title", text: "加在现有片段后面；新片段默认空着，合并时会自动跳过空片段。" }));
  const grid = h("div", { class: "menu-grid" });
  const seen = new Set();
  const tpl = getTemplate(state.doc.templateId);
  for (const [key, label] of Object.entries(tpl.fieldLabels || {})) {
    if (key === "subject" || key === "plain" || seen.has(label)) continue;
    seen.add(label);
    grid.appendChild(h("button", {
      class: "menu-option",
      type: "button",
      onclick: () => handleAddField(key, label),
    }, `＋ ${label}`));
  }
  grid.appendChild(h("button", {
    class: "menu-option",
    type: "button",
    onclick: () => handleAddField("detail", "补充片段"),
  }, "＋ 自定义补充片段"));
  menu.appendChild(grid);
}

function autoGrow(textarea) {
  if (!textarea) return;
  textarea.style.height = "auto";
  const next = Math.max(32, Math.min(textarea.scrollHeight, 360));
  textarea.style.height = `${next}px`;
  textarea.style.overflowY = textarea.scrollHeight > 360 ? "auto" : "hidden";
}

function clearDropMarkers(keep = null) {
  document.querySelectorAll(".drop-before, .drop-after").forEach((el) => {
    if (el !== keep) el.classList.remove("drop-before", "drop-after");
  });
}

function dropPosition(event, block) {
  const row = block.querySelector(":scope > .fragment-row") || block;
  const rect = row.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}

function attachFieldHandle(handle, block, fragId) {
  handle.addEventListener("dragstart", (event) => {
    if (!state.doc) {
      event.preventDefault();
      return;
    }
    dragState = { type: "field", id: fragId };
    block.classList.add("dragging");
    try {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", fragId);
    } catch { /* 某些环境不允许写 dataTransfer，不影响内部拖拽 */ }
  });
  handle.addEventListener("dragend", () => {
    dragState = null;
    block.classList.remove("dragging");
    clearDropMarkers();
  });
  block.addEventListener("dragover", (event) => {
    if (!dragState || dragState.type !== "field" || dragState.id === fragId) return;
    event.preventDefault();
    try { event.dataTransfer.dropEffect = "move"; } catch { /* 忽略 */ }
    const pos = dropPosition(event, block);
    clearDropMarkers(block);
    block.classList.remove("drop-before", "drop-after");
    block.classList.add(pos === "before" ? "drop-before" : "drop-after");
  });
  block.addEventListener("dragleave", (event) => {
    if (!block.contains(event.relatedTarget)) block.classList.remove("drop-before", "drop-after");
  });
  block.addEventListener("drop", (event) => {
    if (!dragState || dragState.type !== "field" || dragState.id === fragId) return;
    event.preventDefault();
    const pos = dropPosition(event, block);
    const sourceId = dragState.id;
    dragState = null;
    block.classList.remove("dragging", "drop-before", "drop-after");
    clearDropMarkers();
    if (!state.doc) return;
    const committed = commitDocEdit((draft) => reorderFields(draft, sourceId, fragId, pos));
    if (!committed.ok) return;
    renderAll();
    scheduleSave();
  });
  handle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (!state.doc) return;
    const visible = getVisibleFragments(state.doc);
    const index = visible.findIndex((f) => f.id === fragId);
    if (index < 0) return;
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const target = visible[index + direction];
    if (!target) return;
    const committed = commitDocEdit((draft) =>
      reorderFields(draft, fragId, target.id, direction > 0 ? "after" : "before"));
    if (!committed.ok) return;
    renderAll();
    scheduleSave();
    const nextHandle = els.fragmentsList.querySelector(`[data-fragment-id="${fragId}"] .drag-handle`);
    nextHandle?.focus();
  });
}

function attachChildHandle(handle, row, childId) {
  handle.addEventListener("dragstart", (event) => {
    if (!state.doc) {
      event.preventDefault();
      return;
    }
    dragState = { type: "child", id: childId };
    row.classList.add("dragging");
    try {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", childId);
    } catch { /* 忽略 */ }
  });
  handle.addEventListener("dragend", () => {
    dragState = null;
    row.classList.remove("dragging");
    clearDropMarkers();
  });
  row.addEventListener("dragover", (event) => {
    if (!dragState || dragState.type !== "child" || dragState.id === childId) return;
    event.preventDefault();
    try { event.dataTransfer.dropEffect = "move"; } catch { /* 忽略 */ }
    const rect = row.getBoundingClientRect();
    const pos = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    clearDropMarkers(row);
    row.classList.remove("drop-before", "drop-after");
    row.classList.add(pos === "before" ? "drop-before" : "drop-after");
  });
  row.addEventListener("dragleave", (event) => {
    if (!row.contains(event.relatedTarget)) row.classList.remove("drop-before", "drop-after");
  });
  row.addEventListener("drop", (event) => {
    if (!dragState || dragState.type !== "child" || dragState.id === childId) return;
    event.preventDefault();
    const sourceId = dragState.id;
    const rect = row.getBoundingClientRect();
    const pos = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    dragState = null;
    row.classList.remove("dragging", "drop-before", "drop-after");
    clearDropMarkers();
    if (!state.doc) return;
    const committed = commitDocEdit((draft) => reorderChild(draft, sourceId, childId, pos));
    if (!committed.ok) return;
    renderAll();
    scheduleSave();
  });
  handle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (!state.doc) return;
    const subject = getSubject(state.doc);
    const children = subject?.children || [];
    const index = children.findIndex((c) => c.id === childId);
    if (index < 0) return;
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const target = children[index + direction];
    if (!target) return;
    const committed = commitDocEdit((draft) =>
      reorderChild(draft, childId, target.id, direction > 0 ? "after" : "before"));
    if (!committed.ok) return;
    renderAll();
    scheduleSave();
    const nextHandle = els.fragmentsList.querySelector(`[data-child-id="${childId}"] .drag-handle`);
    nextHandle?.focus();
  });
}

function setAttrInputWidth(input, value) {
  const text = String(value || "");
  const width = text ? Math.min(236, Math.max(24, [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 12.4 : 6.9), 0) + 6)) : 66;
  input.style.width = `${Math.ceil(width)}px`;
}

function buildChildrenPanel(subject) {
  const doc = state.doc;
  const slotOrder = getActiveSlotOrder(doc);
  const panel = h("div", { class: "children-panel" });
  const children = subject.children || [];
  const groups = getGroupsForSubject(doc, subject.id);

  const head = h("div", { class: "children-head" },
    h("span", { class: "children-title", text: "主体子级" }),
    h("span", { class: "children-count", text: children.length ? `· 原文中拆出 ${children.length} 个元素` : "· 还没拆出元素" }),
    h("span", { class: "children-hint", text: "改颜色 / 材质只回填对应短语" }),
  );
  panel.appendChild(head);

  if (!children.length) {
    panel.appendChild(h("div", { class: "empty-children" },
      "原文里没有明显拆出这里的主体元素。你可以从下方「未命中」或「添加元素」里点选添加；没加的元素不会写进合并结果。"));
  }

  for (const child of children) {
    const slot = getSlot(child.slotId) || { name: child.name, accent: "stone" };
    const group = groups.find((g) => g.childIds.includes(child.id));
    const canMove = children.length > 1 || Boolean(group && group.childIds.length > 1);
    const row = h("div", { class: "child-row", "data-child-id": child.id });

    const handle = h("div", {
      class: "drag-handle",
      role: "button",
      tabindex: canMove ? "0" : "-1",
      "aria-disabled": String(!canMove),
      "aria-label": canMove ? `拖动排序：${child.name}，也可用上、下方向键移动` : `${child.name}，暂不需要排序`,
      draggable: canMove ? "true" : "false",
      title: canMove ? "拖动排序（聚焦后也可按 ↑ / ↓）" : "只有一个元素，暂时不用排序",
      node: icon("grip"),
    });
    if (canMove) attachChildHandle(handle, row, child.id);

    const slotName = slot.name || child.name;
    const tag = h("span", { class: `child-tag acc-${slot.accent || "stone"}`, text: slotName });
    const attrsWrap = h("div", { class: "child-attrs" });
    for (const attr of child.attrs || []) {
      const pill = h("label", { class: "attr-pill", title: `编辑「${attr.label}」，对应文字会在主体里原地替换` });
      pill.appendChild(h("span", { class: "attr-label", text: attr.label }));
      let swatch = null;
      if (attr.kind === "color") {
        swatch = h("span", {
          class: "attr-swatch",
          "aria-hidden": "true",
          style: { background: colorToHex(attr.value) },
        });
        pill.appendChild(swatch);
      }
      const input = h("input", {
        class: "attr-input",
        type: "text",
        spellcheck: "false",
        autocomplete: "off",
        "aria-label": `${child.name}的${attr.label}`,
        placeholder: attr.value ? "" : `输入${attr.label}`,
      });
      input.value = attr.value || "";
      setAttrInputWidth(input, input.value);
      input.addEventListener("input", () => {
        if (!state.doc || isComposing) return;
        ensureHistory(`attr:${child.id}:${attr.id}`);
        editChildAttr(state.doc, child.id, attr.id, input.value);
        setAttrInputWidth(input, input.value);
        if (swatch) swatch.style.background = colorToHex(input.value);
        syncLive();
        scheduleSave();
      });
      pill.appendChild(input);
      attrsWrap.appendChild(pill);
    }
    const del = h("button", {
      class: "icon-btn child-delete",
      type: "button",
      title: `删除子项「${slotName}」，对应文字从主体中消失（可撤销）`,
      "aria-label": `删除子项：${slotName}`,
      node: icon("trash", "icon icon-sm"),
      onclick: () => handleDeleteChild(child.id),
    });
    row.append(handle, tag, attrsWrap, del);
    panel.appendChild(row);
  }

  // 旧草稿的细分槽位（上衣/裤子/鞋子…）统一按映射后的新分类去重。
  const present = new Set(children.map((c) => (getSlot(c.slotId) || {}).id || c.slotId));
  const missing = slotOrder.filter((id) => !present.has(id));
  const menuOpen = state.ui.childMenuFor === subject.id;
  const foot = h("div", { class: "children-foot" });
  const addBtn = h("button", {
    class: "add-child-btn",
    type: "button",
    "aria-expanded": String(menuOpen),
    title: "从当前模板的槽位里挑一个加到主体子级；没挑的不会硬加",
    onclick: () => {
      state.ui.childMenuFor = state.ui.childMenuFor === subject.id ? null : subject.id;
      renderFragments();
    },
  }, h("span", { class: "plus-inline", node: icon("plus", "icon icon-xs") }), h("span", { text: "添加元素" }));
  foot.appendChild(addBtn);
  if (missing.length) {
    foot.appendChild(h("span", { class: "suggest-label", text: "未命中：" }));
    for (const id of missing) {
      const slot = getSlot(id);
      foot.appendChild(h("button", {
        class: "suggest-chip",
        type: "button",
        title: `把「${slot.name}」加为主体子级（从空内容开始填）`,
        onclick: () => handleAddChild(id),
      }, slot.name));
    }
  } else {
    foot.appendChild(h("span", { class: "suggest-done", text: "模板槽位已全部拆出，可继续微调" }));
  }
  if (menuOpen) {
    const list = h("div", { class: "child-candidate-list" });
    if (!slotOrder.length) {
      list.appendChild(h("span", { class: "suggest-done", text: "当前模板没有可添加的主体子项。" }));
    }
    for (const id of slotOrder) {
      const slot = getSlot(id);
      const exists = present.has(id);
      list.appendChild(h("button", {
        class: "child-candidate",
        type: "button",
        disabled: exists,
        title: exists ? `已有「${slot.name}」子项` : `添加「${slot.name}」子项，内容先留空`,
        onclick: () => handleAddChild(id),
      }, exists ? `${slot.name} · 已有` : `＋ ${slot.name}`));
    }
    foot.appendChild(h("div", { class: "child-candidate-menu" },
      h("div", { class: "child-candidate-title", text: "模板里还有这些槽位：点上就会新增一行，只写你填进去的内容，不点不出现。" }),
      list,
    ));
  }
  panel.appendChild(foot);
  return panel;
}

function renderFragments() {
  const list = els.fragmentsList;
  const paramsList = els.paramsList;
  clearNode(list);
  clearNode(paramsList);
  const doc = state.doc;
  els.addFragmentBtn.disabled = !doc;
  if (!doc) {
    list.appendChild(h("div", { id: "emptyEditor" },
      h("div", { class: "empty-illustration", node: icon("layers", "icon") }),
      h("h3", { text: "拆解后的片段会出现在这里" }),
      h("p", { text: "先把提示词粘贴到左边，点「开始拆解」。每个字段都有独立输入框，可以改字、删掉、加新片段，也可以拖动排序。" }),
    ));
    renderAddFragmentMenu();
    return;
  }

  const visible = getVisibleFragments(doc);
  if (!visible.length) {
    list.appendChild(h("div", { class: "empty-children" },
      "当前没有可编辑的画面片段。可以点下方「添加一个片段」，或者回到左边修改原稿后重新拆解。"));
  }

  for (const frag of visible) {
    const isSubject = frag.type === "subject";
    const block = h("div", {
      class: `fragment-block${isSubject ? " is-subject" : ""}`,
      "data-fragment-id": frag.id,
    });
    const row = h("div", { class: "fragment-row" });
    const handle = h("div", {
      class: "drag-handle",
      role: "button",
      tabindex: "0",
      draggable: "true",
      "aria-label": `拖动排序：${frag.label}，也可以用上、下方向键移动`,
      title: "拖动排序（聚焦后也可按 ↑ / ↓）",
      node: icon("grip"),
    });
    attachFieldHandle(handle, block, frag.id);
    const accent = accentFor(frag.key);
    const tag = h("span", { class: `field-tag tag-${accent}`, text: frag.label });
    const input = h("textarea", {
      class: "fragment-input",
      rows: "1",
      spellcheck: "false",
      autocomplete: "off",
      "aria-label": `${frag.label}片段内容`,
      placeholder: isSubject ? "主体描述…" : "写下这个片段的内容…",
    });
    input.value = frag.value || "";
    input.addEventListener("input", () => {
      if (!state.doc || isComposing) return;
      ensureHistory(`field:${frag.id}`);
      updateFieldValue(state.doc, frag.id, input.value);
      autoGrow(input);
      syncLive();
      scheduleSave();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        input.blur();
      }
    });
    const actions = h("div", { class: "field-actions" });
    const del = h("button", {
      class: "icon-btn",
      type: "button",
      title: `删除「${frag.label}」片段${isSubject && (frag.children || []).length ? "（连同它的子项）" : ""}，可撤销`,
      "aria-label": `删除片段：${frag.label}`,
      node: icon("trash", "icon icon-sm"),
      onclick: () => handleDeleteField(frag.id),
    });
    actions.appendChild(del);
    row.append(handle, tag, input, actions);
    block.appendChild(row);
    if (isSubject && getActiveSlotOrder(doc).length) block.appendChild(buildChildrenPanel(frag));
    list.appendChild(block);
    autoGrow(input);
  }

  const params = getParamFragments(doc);
  for (const param of params) {
    const meta = PARAM_META[param.param] || { label: param.label };
    const block = h("div", {
      class: "fragment-block is-param",
      "data-fragment-id": param.id,
      "data-param": param.param,
    });
    const row = h("div", { class: "fragment-row" });
    const handle = h("div", {
      class: "drag-handle",
      role: "img",
      "aria-disabled": "true",
      "aria-label": "平台参数片段固定在最后",
      title: "平台参数固定在最后，随平台开关自动增减",
      node: icon("grip"),
    });
    const tag = h("span", { class: "field-tag", text: meta.label || param.label });
    const input = h("textarea", {
      class: "fragment-input",
      rows: "1",
      spellcheck: "false",
      autocomplete: "off",
      "aria-label": `${meta.label || param.label}参数值`,
      placeholder: meta.placeholder || "",
    });
    input.value = param.value || "";
    input.addEventListener("input", () => {
      if (!state.doc || isComposing) return;
      ensureHistory(`field:${param.id}`);
      updateFieldValue(state.doc, param.id, input.value);
      autoGrow(input);
      syncLive();
      scheduleSave();
    });
    const note = h("span", { class: "param-note", text: doc.platform === "midjourney" ? "平台参考 → Midjourney" : "当前平台不追加" });
    const actions = h("div", { class: "field-actions" });
    actions.appendChild(h("button", {
      class: "icon-btn",
      type: "button",
      title: `删除这个平台参数片段（可撤销）`,
      "aria-label": `删除参数：${meta.label || param.label}`,
      node: icon("trash", "icon icon-sm"),
      onclick: () => handleDeleteField(param.id),
    }));
    row.append(handle, tag, input, note, actions);
    block.appendChild(row);
    paramsList.appendChild(block);
    autoGrow(input);
  }
  renderAddFragmentMenu();
}

function infoRow({ mark = "✓", label, right, muted = false, title = null }) {
  return h("div", { class: `info-row${muted ? " is-muted" : ""}`, title },
    h("span", { class: "info-left" },
      h("span", { class: "info-mark", text: mark }),
      h("span", { text: label }),
    ),
    h("span", { class: "info-right", text: right }),
  );
}

function buildNegativePreview(mode) {
  const warning = mode === "unsupported";
  const head = h("div", { class: "negative-preview-head" },
    h("span", { text: warning ? "负向提示词 · 仅单独展示" : "负向提示词 · 单独输出" }),
    h("button", {
      class: "negative-copy-btn",
      type: "button",
      onclick: () => copyText(compiled.negativeText, "负向提示词已复制"),
    }, h("span", { node: icon("copy", "icon icon-xs") }), h("span", { text: "复制负向词" })),
  );
  return h("div", { class: `negative-preview${warning ? " is-warning" : ""}` },
    head,
    h("p", { class: "negative-preview-text", text: compiled.negativeText }),
    h("p", {
      class: "negative-preview-note",
      text: warning
        ? "当前平台没有统一负向语法，这段没有拼进正向提示词；请按平台能力自行填写或省略。"
        : "不拼进正向提示词。点右上角「复制负向词」后，粘贴到 Stable Diffusion / ComfyUI 的负向提示词栏。",
    }),
  );
}

function buildOptionRow(param, label, valueText, codeText) {
  const doc = state.doc;
  const frag = getParamFragment(doc, param);
  const checkbox = h("input", { type: "checkbox", checked: Boolean(frag), "aria-label": label });
  checkbox.addEventListener("change", () => handleParamToggle(param));
  return h("div", { class: `option-row${frag ? "" : " is-off"}` },
    h("label", { class: "option-check" }, checkbox, h("span", { text: label })),
    valueText ? valueText : null,
    h("span", { class: "option-code", text: codeText, title: codeText }),
  );
}

function buildMidjourneyOptions(doc) {
  const wrap = h("div", { class: "platform-options" });
  const ratioFrag = getParamFragment(doc, "ratio");
  const ratioInput = h("input", {
    type: "text",
    "aria-label": "画面比例值",
    placeholder: "16:9",
    spellcheck: "false",
    autocomplete: "off",
    disabled: !ratioFrag,
  });
  ratioInput.value = ratioFrag ? ratioFrag.value : "16:9";
  ratioInput.addEventListener("change", () => handleRatioValue(ratioInput.value));
  ratioInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); ratioInput.blur(); }
  });
  const ratioRow = buildOptionRow("ratio", "画面比例",
    h("span", { class: "option-control" }, ratioInput),
    `--ar ${ratioFrag?.value || "16:9"}`);
  wrap.appendChild(ratioRow);

  const styleFrag = getParamFragment(doc, "style_raw");
  wrap.appendChild(buildOptionRow("style_raw", "风格原片",
    h("span", { class: "option-value", text: styleFrag ? styleFrag.value : "Raw" }),
    `--style ${styleFrag?.value || "raw"}`));

  const versionFrag = getParamFragment(doc, "version");
  const versionSelect = h("select", { "aria-label": "模型版本值", disabled: !versionFrag });
  const versions = ["6.1", "6.0", "5.2", "5.1"];
  if (versionFrag && !versions.includes(versionFrag.value)) versions.unshift(versionFrag.value);
  for (const v of versions) {
    versionSelect.appendChild(h("option", { value: v, text: v, selected: v === (versionFrag?.value || "6.1") }));
  }
  versionSelect.addEventListener("change", () => handleVersionValue(versionSelect.value));
  wrap.appendChild(buildOptionRow("version", "模型版本",
    h("span", { class: "option-control" }, versionSelect),
    `--v ${versionFrag?.value || "6.1"}`));

  const negText = doc.negative.text.trim();
  wrap.appendChild(infoRow({
    mark: negText ? "✓" : "–",
    label: "排除内容（负向）",
    right: negText ? `--no ${truncateText(negText.replace(/\s+/g, " "), 18)}` : "在左侧「负向提示词」填写",
    muted: !negText,
    title: negText || "填写后会作为 --no 参数追加到提示词末尾",
  }));
  return wrap;
}

function buildStableDiffusionOptions(doc) {
  const wrap = h("div", { class: "platform-options" });
  const style = resolveJoinStyle(doc);
  const ratioFrag = getParamFragment(doc, "ratio");
  const negText = doc.negative.text.trim();
  wrap.append(
    infoRow({
      mark: "·",
      label: "画面比例",
      right: ratioFrag ? `请到平台里选 ${ratioFrag.value}` : "请到平台设置里选",
      muted: !ratioFrag,
      title: "SD / ComfyUI 的画幅在出图界面设置，不写进提示词",
    }),
    infoRow({
      mark: "✓",
      label: "正向提示词",
      right: style === "en" ? "英文逗号分隔" : "中文逗号连接",
      title: "中间片段照常合并；本平台不会追加 --ar 等参数",
    }),
    infoRow({
      mark: negText ? "✓" : "·",
      label: "独立负向提示词",
      right: negText ? "预览区单独输出" : "可单独填写并复制",
      muted: !negText,
    }),
    infoRow({
      mark: "✓",
      label: "权重语法",
      right: "(word:1.2) 整组保护",
      title: "括号权重和 LoRA 标签按原文保留，不会被拆坏",
    }),
    infoRow({
      mark: "–",
      label: "采样参数（CFG / 步数）",
      right: "不拼进提示词",
      muted: true,
      title: "采样参数属于出图设置，不写成提示词片段",
    }),
  );
  return wrap;
}

function buildGenericOptions(doc) {
  const wrap = h("div", { class: "platform-options" });
  const ratioFrag = getParamFragment(doc, "ratio");
  const negText = doc.negative.text.trim();
  wrap.append(
    infoRow({
      mark: "·",
      label: "画面比例",
      right: ratioFrag ? `请到平台里选 ${ratioFrag.value}` : "在平台设置里选画幅",
      muted: !ratioFrag,
      title: "通用平台没有统一比例参数，请在对应平台的界面里选择",
    }),
    infoRow({ mark: "·", label: "风格参考", right: "平台模板 / 参考图", muted: true }),
    infoRow({
      mark: negText ? "✓" : "·",
      label: "负向提示词",
      right: negText ? "只单独展示，不自动拼接" : "如有需要，在左侧填写",
      muted: !negText,
    }),
    infoRow({
      mark: "–",
      label: "提示词写法",
      right: "自然语言短句，不硬拼 -- 参数",
      muted: true,
    }),
  );
  return wrap;
}

function renderPlatformCard() {
  const doc = state.doc;
  const card = h("div", { class: "platform-card" });
  const select = h("select", { "aria-label": "选择目标平台" });
  for (const p of PLATFORMS) {
    select.appendChild(h("option", { value: p.id, text: p.label, selected: p.id === doc.platform }));
  }
  select.addEventListener("change", () => handlePlatformChange(select.value));
  const head = h("div", { class: "card-head" },
    h("span", { class: "card-icon", node: icon("sliders", "icon icon-sm") }),
    h("h4", { class: "card-title", text: "平台参考" }),
    h("span", { class: "select-pill" },
      select,
      h("span", { class: "select-chevron", node: icon("chevron") }),
    ),
  );
  card.appendChild(head);
  if (doc.platform === "midjourney") card.appendChild(buildMidjourneyOptions(doc));
  else if (doc.platform === "sd") card.appendChild(buildStableDiffusionOptions(doc));
  else card.appendChild(buildGenericOptions(doc));
  card.appendChild(h("p", { class: "platform-note", text: platformsNote[doc.platform] || platformsNote.generic }));
  return card;
}

function renderRuleCard() {
  const doc = state.doc;
  const resolved = resolveJoinStyle(doc);
  const details = h("details", { class: "rule-card", open: Boolean(state.ui.ruleOpen) });
  details.addEventListener("toggle", () => { state.ui.ruleOpen = details.open; });
  const summary = h("summary", null,
    h("span", { class: "card-icon", node: icon("sliders", "icon icon-sm") }),
    h("span", { class: "rule-title", text: "拼接规则" }),
    h("span", {
      class: "rule-summary-text",
      text: `${resolved === "en" ? "英文逗号 + 空格" : "中文逗号"}连接 · 参数前留空格 · 跳过空片段`,
    }),
    h("span", { class: "chevron", node: icon("chevron") }),
  );
  // 用户刚点开就立刻改下拉框时，toggle 事件可能还没送达；
  // 在点击时同步记下展开意图，避免重建面板后又合上。
  summary.addEventListener("click", () => { state.ui.ruleOpen = !details.open; });
  const joinSelect = h("select", { class: "rule-select", id: "joinStyleSelect" });
  const originalLabel = doc.originalJoinStyle === "en" ? "英文逗号 + 空格" : "中文逗号";
  const joinOptions = [
    ["auto", `跟随原文（${originalLabel}）`],
    ["cn", "中文逗号「，」"],
    ["en", "英文逗号「, 」"],
  ];
  for (const [value, label] of joinOptions) {
    joinSelect.appendChild(h("option", { value, text: label, selected: value === (doc.joinStyle || "auto") }));
  }
  joinSelect.addEventListener("change", () => handleJoinStyleChange(joinSelect.value));
  details.append(
    summary,
    h("div", { class: "rule-content" },
      h("label", { class: "rule-content-label", for: "joinStyleSelect", text: "片段之间用什么连接？" }),
      joinSelect,
      h("p", {
        class: "rule-note",
        text: "只改变片段之间的连接符；片段内部的标点、括号权重、LoRA 标签和平台参数保持原样。",
      }),
    ),
  );
  return details;
}

function renderChecksCard() {
  const list = h("ul", { class: "checks-list" });
  for (const check of compiled.checks) {
    const warn = check.status === "warn";
    list.appendChild(h("li", { class: `check-item${warn ? " is-warn" : ""}` },
      h("span", { class: "check-dot", "aria-hidden": "true", text: warn ? "!" : "✓" }),
      h("span", { text: check.text }),
    ));
  }
  return h("div", { class: "checks-card" },
    h("h4", { class: "checks-title", text: "合并检查" }),
    list,
    h("p", { class: "checks-footnote", text: "出现空片段、重复分隔符或括号不配对时会提醒，不会悄悄带错。" }),
  );
}

function renderRight() {
  const body = els.resultBody;
  clearNode(body);
  compiled = compilePrompt(state.doc);
  if (!state.doc) {
    body.appendChild(h("div", { class: "result-empty" },
      h("div", { class: "empty-illustration", node: icon("copy", "icon") }),
      h("h3", { text: "合并后的完整提示词会出现在这里" }),
      h("p", { text: "拆解之后，左边每改一个字，这里都会实时更新。调整满意了，再点底部按钮一键复制。" }),
    ));
    return;
  }
  const stats = compiled.stats;
  const kinds = h("div", { class: "preview-kinds" });
  if (compiled.pristine) kinds.appendChild(h("span", { class: "pristine-chip", text: "与原稿一致" }));
  kinds.appendChild(h("span", { class: "preview-plain", text: "纯文本" }));

  const previewCard = h("div", { class: "preview-card" },
    h("div", { class: "preview-top" },
      h("span", { text: "合并后的完整提示词" }),
      kinds,
    ),
    h("div", {
      class: `preview-text${compiled.positive ? "" : " is-empty"}`,
      text: compiled.positive || "还没有可合并的内容：在中间写点什么，或到左边重新拆解。",
    }),
  );
  const parts = [];
  if (stats.fieldCount) parts.push(`${stats.fieldCount} 字段`);
  if (stats.childCount) parts.push(`${stats.childCount} 子项`);
  if (stats.declaredParams) parts.push(`${stats.declaredParams} 参数`);
  previewCard.appendChild(h("div", { class: "preview-meta" },
    h("span", { class: "preview-meta-left" },
      h("span", { class: "meta-dot", "aria-hidden": "true" }),
      h("span", { text: parts.length ? parts.join(" + ") : "等待内容" }),
    ),
    h("span", { text: `共 ${stats.charCount} 字符` }),
  ));
  body.appendChild(previewCard);

  if (compiled.negativeText && (compiled.negativeMode === "separate" || compiled.negativeMode === "unsupported")) {
    body.appendChild(buildNegativePreview(compiled.negativeMode));
  }
  body.appendChild(renderPlatformCard());
  body.appendChild(renderRuleCard());
  body.appendChild(renderChecksCard());
}

/* ========================================================================== */
/*  渲染总入口与局部实时更新                                                    */
/* ========================================================================== */

function renderAll() {
  resetTransientUi();
  state.ui.copied = false;
  if (els.copyBtn) els.copyBtn.classList.remove("is-copied");
  compiled = state.doc ? compilePrompt(state.doc) : null;
  renderTemplateBar();
  renderFragments();
  renderRight();
  updateSourceMeta();
  updateHeaderUI();
}

/**
 * 改字、改颜色、改负向词时只刷新右栏预览，不重建中间输入框：
 * 焦点和光标留在用户正在编辑的地方。
 */
function syncLive() {
  if (!state.doc) return;
  state.ui.copied = false;
  els.copyBtn.classList.remove("is-copied");
  compiled = compilePrompt(state.doc);
  updateSourceMeta();
  renderRight();
}

/* ========================================================================== */
/*  动作：拆解、模板、增删、排序、平台参数、复制                                 */
/* ========================================================================== */

function mergeNegativeText(a, b) {
  const seen = new Set();
  const out = [];
  for (const part of `${a || ""}，${b || ""}`.split(/[，,]/)) {
    const value = part.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out.join("，");
}

/**
 * 按指定原稿重拆。只有确认过以后才会调用，所以这里直接把旧版本备份到历史。
 * 注意：平台由新内容自动识别（有 --ar 等参数就是 Midjourney）；
 * 手动设置的拼接规则和负向词属于用户的编辑，重拆时保留。
 */
function runParse({
  text = state.originalText,
  mode = state.splitMode,
  forceTemplate = undefined,
  forceAddons = undefined,
  backupReason = "重新拆解前",
  fresh = false,
} = {}) {
  const raw = String(text ?? "");
  if (!raw.trim()) {
    showToast("先贴一段提示词再拆解。", "warn");
    return false;
  }
  const previous = state.doc;
  const previousJoinStyle = previous?.joinStyle;
  const previousNegative = previous?.negative?.text || "";
  if (previous) createBackup(backupReason);

  const options = { mode: mode === "delimiters" ? "delimiters" : "rules" };
  if (forceTemplate) options.forceTemplate = forceTemplate;
  if (Array.isArray(forceAddons)) options.forceAddons = forceAddons;
  // 不裁剪原稿：首尾空白、全角标点和连续分隔符都属于用户原文。
  const next = parsePrompt(raw, options);

  let changedAfterParse = false;
  // fresh（PromptVault「送去拆解」载入新提示词）时不继承上一份草稿的拼接风格与负向词
  if (!fresh && previousJoinStyle && previousJoinStyle !== "auto") {
    next.joinStyle = previousJoinStyle;
    changedAfterParse = true;
  }
  if (!fresh && previousNegative.trim() && !next.negative.text.trim()) {
    next.negative.text = previousNegative;
    changedAfterParse = true;
  }
  if (state.pendingNegative.trim()) {
    next.negative.text = mergeNegativeText(next.negative.text, state.pendingNegative);
    changedAfterParse = true;
  }
  if (changedAfterParse) freezeBaseline(next, { userOverrides: true });

  state.originalText = raw;
  state.splitMode = next.mode;
  state.pendingNegative = "";
  state.doc = next;
  undoStack = [];
  redoStack = [];
  editKey = null;
  dragState = null;
  state.ui.copied = false;
  syncInputsFromState();
  renderAll();
  saveDraftNow();

  const parts = [];
  parts.push(next.mode === "delimiters" ? `${compiled.stats.visibleFields} 个片段` : `${compiled.stats.visibleFields} 个字段`);
  if (compiled.stats.totalChildren) parts.push(`${compiled.stats.totalChildren} 个子项`);
  if (compiled.stats.declaredParams) parts.push(`${compiled.stats.declaredParams} 个参数`);
  showToast(`拆解完成：${parts.join("、")}。每个输入框都能单独改。`, "success", 3000);
  return true;
}

function handleParseClick() {
  const text = state.originalText;
  if (!text.trim()) {
    showToast("先在左边粘贴一段提示词，再点开始拆解。", "warn");
    els.sourceText.focus();
    return;
  }
  const doc = state.doc;
  if (!doc) {
    runParse({ text, mode: state.splitMode, backupReason: "重新拆解前" });
    return;
  }
  const sourceChanged = text !== doc.originalText;
  const modeChanged = state.splitMode !== doc.mode;
  const edited = !compiled?.pristine;
  if (!sourceChanged && !modeChanged && !edited) {
    runParse({ text, mode: state.splitMode, backupReason: "重新拆解前" });
    return;
  }
  const reasons = [];
  if (sourceChanged) reasons.push("左边原稿改过了");
  if (modeChanged) reasons.push("拆解方式换了");
  if (edited && !sourceChanged && !modeChanged) reasons.push("中间片段有手动改动");
  else if (edited) reasons.push("中间也有手动改动");
  confirmDialog({
    title: "重新拆解这段提示词？",
    body: [
      h("p", { text: `${reasons.join("，")}。重新拆解会按当前原稿和拆解方式生成新的片段。` }),
      h("p", { text: "当前版本会先完整备份到顶栏的「历史」，随时可以点回来；也可以先把合并结果复制出来留底。" }),
    ],
    confirmLabel: "重新拆解",
    cancelLabel: "先不拆",
    onConfirm: () => {
      runParse({ text: state.originalText, mode: state.splitMode, backupReason: "重新拆解前" });
    },
  });
}

/** 模板或叠加模块变化：按新模板重新拆解，有手动内容时先确认。 */
function reparseForTemplate({ forceTemplate, forceAddons, backupReason }) {
  const doc = state.doc;
  if (!doc) return;
  const text = state.originalText.trim() ? state.originalText : doc.originalText;
  const dirty = isSourceDirty() || !compiled?.pristine;
  const perform = () => {
    if (doc.mode === "delimiters") {
      renderTemplateBar();
      return;
    }
    runParse({
      text,
      mode: "rules",
      forceTemplate,
      forceAddons,
      backupReason: backupReason || "切换模板前",
    });
  };
  if (!dirty) {
    perform();
    return;
  }
  renderTemplateBar();
  confirmDialog({
    title: "按新模板重新拆解？",
    body: [
      h("p", { text: "换模板或叠加模块需要按原文重新生成字段，你已经手动改过的内容不会直接保留。" }),
      h("p", { text: "确认后，当前版本会先备份到顶栏「历史」，随时可以还原；不想丢改动的话，先点「先不换」，把合并结果复制出来。" }),
    ],
    confirmLabel: "确认重新拆解",
    cancelLabel: "先不换",
    onConfirm: perform,
  });
}

function handleTemplateChange(templateId) {
  const doc = state.doc;
  if (!doc || doc.mode === "delimiters") {
    renderTemplateBar();
    return;
  }
  if (templateId === doc.templateId) {
    renderTemplateBar();
    return;
  }
  const tpl = getTemplate(templateId);
  const keptAddons = (doc.addons || []).filter(
    (id) => id !== templateId && (tpl.addonsAllowed || []).includes(id),
  );
  reparseForTemplate({
    forceTemplate: templateId,
    forceAddons: keptAddons,
    backupReason: "切换模板前",
  });
}

function handleAddAddon(addonId) {
  const doc = state.doc;
  if (!doc || doc.mode === "delimiters") return;
  state.ui.addonMenuOpen = false;
  const nextAddons = [...new Set([...(doc.addons || []), addonId])].filter((id) => id !== doc.templateId);
  reparseForTemplate({
    forceTemplate: doc.templateId,
    forceAddons: nextAddons,
    backupReason: "叠加模块前",
  });
}

function handleRemoveAddon(addonId) {
  const doc = state.doc;
  if (!doc || doc.mode === "delimiters") return;
  state.ui.addonMenuOpen = false;
  reparseForTemplate({
    forceTemplate: doc.templateId,
    forceAddons: (doc.addons || []).filter((id) => id !== addonId),
    backupReason: "移除模块前",
  });
}

function handleAddField(key, label) {
  if (!state.doc) return;
  state.ui.addFragmentMenuOpen = false;
  const committed = commitDocEdit((draft) => addField(draft, key, label));
  if (!committed.ok) return;
  const frag = committed.result;
  renderAll();
  scheduleSave();
  showToast(`已添加「${frag.label}」片段，输入内容后才会并入结果。`);
  requestAnimationFrame(() => {
    const input = els.fragmentsList.querySelector(`[data-fragment-id="${frag.id}"] .fragment-input`);
    if (!input) return;
    input.closest(".fragment-block")?.scrollIntoView({ block: "center", behavior: "smooth" });
    input.focus();
  });
}

function handleDeleteField(fragmentId) {
  const doc = state.doc;
  if (!doc) return;
  const frag = (doc.fragments || []).find((f) => f.id === fragmentId);
  if (!frag || frag.type === "childGroup") return;
  const hasChildren = frag.type === "subject" && (frag.children || []).length > 0;
  const doDelete = () => {
    if (!state.doc) return;
    const committed = commitDocEdit((draft) => deleteField(draft, fragmentId));
    if (!committed.ok) return;
    renderAll();
    scheduleSave();
    showToast(`已删除「${frag.label}」，可按 Ctrl+Z 撤销。`, "success", 3000);
  };
  if (hasChildren) {
    confirmDialog({
      title: `删除「${frag.label}」片段？`,
      body: [
        h("p", { text: `它下面还挂着 ${frag.children.length} 个子项，会一起删除，合并结果里对应的描述也会消失。` }),
        h("p", { text: "删掉以后可以按 Ctrl+Z 撤销，或者点顶栏「恢复原稿」回到最初拆解的样子。" }),
      ],
      confirmLabel: "删除主体和子项",
      cancelLabel: "保留",
      tone: "danger",
      onConfirm: doDelete,
    });
    return;
  }
  doDelete();
}

function handleDeleteChild(childId) {
  const doc = state.doc;
  if (!doc) return;
  const subject = getSubject(doc);
  const child = (subject?.children || []).find((c) => c.id === childId);
  if (!child) return;
  const committed = commitDocEdit((draft) => deleteChild(draft, childId));
  if (!committed.ok) return;
  renderAll();
  scheduleSave();
  showToast(`已删除子项「${child.name}」，对应描述也一起移出合并结果，可撤销。`, "success", 3000);
}

function handleAddChild(slotId) {
  const doc = state.doc;
  if (!doc) return;
  const slot = getSlot(slotId);
  if (!slot) return;
  state.ui.childMenuFor = null;
  const committed = commitDocEdit((draft) => addChild(draft, slotId));
  if (!committed.ok) return;
  const result = committed.result;
  renderAll();
  scheduleSave();
  showToast(`已加「${slot.name}」子项：填上属性才会并入结果，不填不出现。`, "success", 3000);
  requestAnimationFrame(() => {
    const row = els.fragmentsList.querySelector(`[data-child-id="${result.child.id}"]`);
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    const input = row.querySelector(".attr-input");
    if (input) {
      input.focus();
      try { input.select(); } catch { /* 忽略 */ }
    }
  });
}

function handleParamToggle(param) {
  const doc = state.doc;
  if (!doc) return;
  if (doc.platform !== "midjourney") {
    showToast("先在右栏把平台切到 Midjourney，才能追加这类参数。", "warn");
    renderAll();
    return;
  }
  const meta = PARAM_META[param];
  if (!meta) return;
  const added = !getParamFragment(doc, param);
  const committed = commitDocEdit((draft) => {
    toggleParam(draft, param);
    return true;
  });
  if (!committed.ok) return;
  renderAll();
  scheduleSave();
  showToast(added ? `已打开「${meta.label}」参数；未勾选的参数不会输出。` : `已移除「${meta.label}」参数，可撤销。`);
}

function normalizeRatio(raw) {
  let text = String(raw ?? "").trim();
  text = text.replace(/^--ar\s+/i, "").replace(/：/g, ":").replace(/\s+/g, "");
  return text;
}

function handleRatioValue(raw) {
  const doc = state.doc;
  if (!doc) return;
  const frag = getParamFragment(doc, "ratio");
  if (!frag) {
    renderAll();
    return;
  }
  const value = normalizeRatio(raw);
  if (!/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(value) || value.length > 24) {
    showToast("画面比例请写成 16:9、1:1 这样的格式。", "warn");
    renderAll();
    return;
  }
  if (value === frag.value) {
    renderRight();
    return;
  }
  const committed = commitDocEdit((draft) => updateFieldValue(draft, frag.id, value));
  if (!committed.ok) return;
  renderAll();
  scheduleSave();
  showToast(`画面比例已改为 ${value}。`);
}

function handleVersionValue(raw) {
  const doc = state.doc;
  if (!doc) return;
  const frag = getParamFragment(doc, "version");
  if (!frag) {
    renderAll();
    return;
  }
  const value = String(raw ?? "").trim();
  if (!/^[0-9A-Za-z._-]{1,12}$/.test(value)) {
    showToast("模型版本请填一个短版本号，例如 6.1；niji 6 请用模型选择，不要写进版本框。", "warn");
    renderAll();
    return;
  }
  if (value === frag.value) return;
  const committed = commitDocEdit((draft) => updateFieldValue(draft, frag.id, value));
  if (!committed.ok) return;
  renderAll();
  scheduleSave();
  showToast(`模型版本已改为 ${value}。`);
}

function handlePlatformChange(platform) {
  const doc = state.doc;
  if (!doc) return;
  if (!PLATFORMS.some((p) => p.id === platform) || platform === doc.platform) {
    renderRight();
    return;
  }
  const committed = commitDocEdit((draft) => setPlatform(draft, platform));
  if (!committed.ok) return;
  renderAll();
  scheduleSave();
  const label = PLATFORMS.find((p) => p.id === platform)?.label || platform;
  showToast(`已切换为 ${label} 的写法：片段内容没变，只换了参数的合并方式。`, "success", 3000);
}

function handleJoinStyleChange(style) {
  const doc = state.doc;
  if (!doc) return;
  if (!["auto", "cn", "en"].includes(style) || style === (doc.joinStyle || "auto")) return;
  const committed = commitDocEdit((draft) => setJoinStyle(draft, style));
  if (!committed.ok) return;
  renderAll();
  scheduleSave();
  const message = style === "auto"
    ? "已跟随原文的标点风格连接片段。"
    : style === "cn"
      ? "片段之间已改为中文逗号「，」连接。"
      : "片段之间已改为英文逗号加空格「, 」连接。";
  showToast(message, "success", 2800);
}

/* ------------------------------ 复制 ------------------------------ */

async function writeClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 权限或焦点导致失败时，继续尝试 execCommand 兜底。
    }
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.left = "-9999px";
  helper.style.top = "0";
  document.body.appendChild(helper);
  let ok = false;
  try {
    helper.focus();
    helper.select();
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    helper.remove();
  }
  if (!ok) throw new Error("clipboard unavailable");
}

function openManualCopyFallback(text, title = "自动复制没有成功") {
  const area = h("textarea", {
    id: "copyFallbackText",
    class: "modal-copy-area",
    readonly: true,
    rows: "5",
    "aria-label": "可手动复制的完整提示词",
  });
  area.value = text;
  openModal({
    title,
    body: h("div", null,
      h("p", { text: "浏览器没有放行剪贴板权限。全文已经放在下面的框里，点一下全选，再按 Ctrl+C 复制即可。" }),
      area,
    ),
    actions: [{ label: "知道了", primary: true }],
    focusSelector: "#copyFallbackText",
  });
  window.setTimeout(() => {
    if (!area.isConnected) return;
    try { area.focus(); area.select(); } catch { /* 忽略 */ }
  }, 0);
}

async function copyText(text, okMessage = "已复制") {
  const value = String(text ?? "");
  if (!value.trim()) {
    showToast("现在没有可复制的内容，先写点描述或拆解一段提示词。", "warn");
    return false;
  }
  try {
    await writeClipboard(value);
  } catch {
    openManualCopyFallback(value);
    return false;
  }
  showToast(okMessage);
  return true;
}

async function handleCopy() {
  if (!state.doc || !compiled) return;
  if (!compiled.positive.trim()) {
    showToast("合并结果是空的：先在中间写点内容，再回来复制。", "warn");
    return;
  }
  const copiedText = compiled.positive;
  clearTimeout(copiedTimer);
  const ok = await copyText(copiedText, "完整提示词已复制，去粘到绘图平台吧。");
  if (!ok) return;
  // 剪贴板写入是异步的；期间用户可能继续输入、撤消或重拆。
  // 只有当前合并结果仍等于实际复制的内容，才显示“已复制”状态。
  if (!state.doc || compilePrompt(state.doc).positive !== copiedText) {
    state.ui.copied = false;
    els.copyBtn.classList.remove("is-copied");
    showToast("已复制点击时的内容；之后又有改动，请再点一次复制最新版本。", "warn", 3200);
    return;
  }
  state.ui.copied = true;
  els.copyBtn.classList.add("is-copied");
  els.copyBtnText.textContent = "已复制，可继续修改";
  els.copyHint.textContent = "改完再点一次，就会复制最新内容";
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    if (!state.ui.copied) return;
    state.ui.copied = false;
    els.copyBtn.classList.remove("is-copied");
    if (state.doc) {
      els.copyBtnText.textContent = "复制完整提示词";
      els.copyHint.textContent = "复制后直接粘贴到你的 AI 绘图平台";
    }
  }, 2400);
}

/* ------------------------------ 左侧：样例、原稿、负向词 ------------------------------ */

function loadSampleNow(sample) {
  if (state.doc) createBackup("载入示例前");
  state.originalText = sample.text;
  state.pendingNegative = "";
  state.splitMode = "rules";
  state.doc = null;
  undoStack = [];
  redoStack = [];
  editKey = null;
  state.ui.copied = false;
  state.ui.addonMenuOpen = false;
  syncInputsFromState();
  runParse({
    text: sample.text,
    mode: "rules",
    backupReason: "载入示例前",
  });
}

function handleLoadSample(sample) {
  if (!sample || typeof sample.text !== "string") return;
  const hasContent = Boolean(state.originalText.trim() || state.doc);
  if (hasContent && state.originalText.trim() !== sample.text) {
    state.ui.sampleMenuOpen = false;
    updateSourceMeta();
    confirmDialog({
      title: "载入示例会替换当前内容",
      body: [
        h("p", { text: `即将载入「${sample.name}」示例并自动拆解。左边原稿、中间片段和右边的平台设置都会换成这个示例。` }),
        h("p", { text: "当前版本会先存进顶栏「历史」，以后可以找回；如果还要继续编辑当前内容，点「先不载入」。" }),
      ],
      confirmLabel: "载入示例",
      cancelLabel: "先不载入",
      onConfirm: () => loadSampleNow(sample),
    });
    return;
  }
  loadSampleNow(sample);
}

function handleClearAll() {
  if (!state.originalText.trim() && !state.doc && !state.pendingNegative.trim()) {
    showToast("现在没有可清空的内容。", "warn");
    return;
  }
  confirmDialog({
    title: "清空当前内容？",
    body: [
      h("p", { text: "左边原稿、中间可编辑片段和右边合并结果都会清空，负向词和平台设置也一起归零。" }),
      h("p", { text: "清空前的版本会先存进顶栏「历史」，点一下就能找回来。" }),
    ],
    confirmLabel: "清空",
    cancelLabel: "先不清空",
    tone: "danger",
    onConfirm: () => {
      if (state.doc) createBackup("清空之前");
      state.originalText = "";
      state.pendingNegative = "";
      state.doc = null;
      state.splitMode = "rules";
      undoStack = [];
      redoStack = [];
      editKey = null;
      state.ui.copied = false;
      state.ui.ruleOpen = false;
      state.ui.sampleMenuOpen = false;
      syncInputsFromState();
      renderAll();
      saveDraftNow();
      showToast("已清空。需要找回的话，点顶栏「历史」里清空前的版本。", "success", 3000);
    },
  });
}

function handleRestoreBaseline() {
  const doc = state.doc;
  if (!doc) {
    showToast("还没有拆解结果可以恢复；先贴一段提示词点「开始拆解」。", "warn");
    return;
  }
  if (compiled?.pristine) {
    showToast("当前内容已经和最初拆解出来的原稿一致。", "success");
    return;
  }
  confirmDialog({
    title: "恢复成刚拆解出来的原稿？",
    body: [
      h("p", { text: "中间所有字段、主体子项、平台参数、负向词和平台设置都会回到最初拆解时的样子，手动修改会全部撤销。" }),
      h("p", { text: "这一步也可以马上按 Ctrl+Z 撤销；想永久留底的话，先点「先不恢复」并复制一份合并结果。" }),
    ],
    confirmLabel: "恢复原稿",
    cancelLabel: "先不恢复",
    onConfirm: () => {
      if (!state.doc) return;
      pushHistory();
      const restored = restoreBaseline(state.doc);
      state.doc = restored;
      editKey = null;
      state.ui.copied = false;
      syncInputsFromState();
      renderAll();
      saveDraftNow();
      showToast("已恢复到原稿；刚才的修改仍可撤销或从历史找回。", "success", 3000);
    },
  });
}

/* ========================================================================== */
/*  历史版本弹窗                                                               */
/* ========================================================================== */

function openHistoryModal() {
  const body = h("div", { class: "history-body" });
  if (!state.backups.length) {
    body.appendChild(h("div", { class: "backup-empty" },
      h("p", { text: "还没有历史版本。" }),
      h("p", { text: "每次重新拆解、换模板、载入示例或清空之前，工具都会自动留一份备份。改坏了就回来点「恢复这个版本」。" }),
    ));
  } else {
    body.appendChild(h("p", { class: "history-intro", text: "下面都是你之前保留下来的版本。点「恢复这个版本」会把当前内容也留一份备份，再把这一份找出来。" }));
    const list = h("div", { class: "backup-list" });
    for (const backup of state.backups) {
      const timeText = formatTime(backup.at || Date.now());
      const statsParts = [];
      try {
        const preview = compilePrompt(backup.doc);
        if (preview.stats.fieldCount) statsParts.push(`${preview.stats.fieldCount} 个字段`);
        if (preview.stats.childCount) statsParts.push(`${preview.stats.childCount} 个子项`);
        if (preview.stats.declaredParams) statsParts.push(`${preview.stats.declaredParams} 个参数`);
      } catch { /* 历史版本缩略信息失败不影响恢复 */ }
      const snippet = truncateText(String(backup.doc.originalText || backup.originalText || "").replace(/\s+/g, " "), 84);
      const restoreBtn = h("button", {
        class: "backup-restore",
        type: "button",
        onclick: () => {
          if (!state.doc) {
            state.doc = cloneDoc(backup.doc);
          } else {
            createBackup("恢复历史版本前");
            state.doc = cloneDoc(backup.doc);
          }
          state.originalText = state.doc.originalText || state.originalText;
          state.splitMode = state.doc.mode || "rules";
          state.pendingNegative = "";
          undoStack = [];
          redoStack = [];
          editKey = null;
          state.ui.copied = false;
          syncInputsFromState();
          renderAll();
          saveDraftNow();
          showToast("已找回这个历史版本；恢复前的内容也备份到了历史里。", "success", 3000);
          return false;
        },
      }, "恢复这个版本");
      list.appendChild(h("div", { class: "backup-item" },
        h("div", { class: "backup-main" },
          h("div", { class: "backup-meta" },
            h("span", { class: "backup-time", text: `${timeText} · ${backup.reason || "历史版本"}` }),
            h("span", { class: "backup-reason", text: statsParts.join(" · ") || "空白或未拆解原稿" }),
          ),
          h("div", { class: "backup-snippet", text: snippet || "（当时还没有可拆解的提示词）" }),
        ),
        restoreBtn,
      ));
    }
    body.appendChild(list);
  }
  openModal({
    title: "历史版本",
    body,
    actions: [{ label: "关闭" }],
  });
}

/* ========================================================================== */
/*  事件绑定与启动                                                              */
/* ========================================================================== */

function isEditableElement(el) {
  if (!(el instanceof Element)) return false;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    return ["text", "search", "url", "tel", "email", "password", "number"].includes(type);
  }
  return false;
}

function bindEvents() {
  // 中文输入法组合期的中间字不写历史；选词结束后用一次 input 同步最终文本。
  document.addEventListener("compositionstart", () => { isComposing = true; });
  document.addEventListener("compositionend", (event) => {
    isComposing = false;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      target.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  // 窗口变窄或横竖屏切换后，多行片段需要按新宽度重新计算高度，避免文字被截掉。
  let growFrame = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(growFrame);
    growFrame = requestAnimationFrame(() => {
      document.querySelectorAll(".fragment-input").forEach(autoGrow);
    });
  });

  // 原稿输入：只更新左侧状态，不自动拆解，也不干扰选择框里的文本。
  els.sourceText.addEventListener("input", () => {
    if (isComposing) return;
    state.originalText = els.sourceText.value;
    state.ui.copied = false;
    updateSourceMeta();
    scheduleSave();
  });

  // 负向提示词：拆解前暂存，拆解后直接写进当前文档。
  els.negativeInput.addEventListener("input", () => {
    if (isComposing) return;
    const value = els.negativeInput.value;
    state.ui.copied = false;
    if (state.doc) {
      ensureHistory("negative");
      setNegativeText(state.doc, value);
      syncLive();
    } else {
      state.pendingNegative = value;
      updateSourceMeta();
    }
    scheduleSave();
  });
  els.negativeInput.addEventListener("blur", () => { editKey = null; });

  // 拆解方式切换。
  for (const btn of els.splitModeControl.querySelectorAll("[data-split-mode]")) {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.splitMode === "delimiters" ? "delimiters" : "rules";
      if (state.splitMode === mode) return;
      state.splitMode = mode;
      state.ui.copied = false;
      updateSourceMeta();
      scheduleSave();
    });
  }

  els.parseBtn.addEventListener("click", handleParseClick);

  // 示例下拉菜单。
  els.sampleBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    state.ui.sampleMenuOpen = !state.ui.sampleMenuOpen;
    updateSourceMeta();
  });
  els.clearBtn.addEventListener("click", handleClearAll);

  // 顶栏与复制按钮。
  els.historyBtn.addEventListener("click", openHistoryModal);
  els.undoBtn.addEventListener("click", handleUndo);
  els.redoBtn.addEventListener("click", handleRedo);
  els.restoreBtn.addEventListener("click", handleRestoreBaseline);
  els.copyBtn.addEventListener("click", handleCopy);

  // 中间：添加片段菜单。
  els.addFragmentBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!state.doc) return;
    state.ui.addFragmentMenuOpen = !state.ui.addFragmentMenuOpen;
    state.ui.childMenuFor = null;
    renderAddFragmentMenu();
  });

  // 弹窗关闭：✕ 按钮与 Esc（openModal 里的 modalKeyHandler）是明确关闭动作。
  els.modalCloseBtn.addEventListener("click", closeModal);
  // v0.8.5【弹窗防意外退出】：点击弹窗外的空白遮罩不再关闭，改为弹窗抖动警示 5 秒 + 提示
  initModalGuard({
    backdrop: els.modalBackdrop,
    onHint: (message, tone, duration) => showToast(message, tone, duration),
  });

  // 点击空白处收起小菜单。
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (state.ui.sampleMenuOpen && !els.sampleBtn.contains(target) && !els.sampleMenu.contains(target)) {
      state.ui.sampleMenuOpen = false;
      updateSourceMeta();
    }
    if (state.ui.addFragmentMenuOpen && !els.addFragmentWrap.contains(target)) {
      state.ui.addFragmentMenuOpen = false;
      renderAddFragmentMenu();
    }
    if (state.ui.addonMenuOpen && !target.closest(".addons") && !target.closest(".addon-menu")) {
      state.ui.addonMenuOpen = false;
      renderTemplateBar();
    }
    if (editKey && !target.closest(".fragment-input, .attr-input, .negative-input, #negativeInput")) {
      // 只有点击确实落在可编辑控件之外时才结束当前撤销合并。
      if (!isEditableElement(target)) editKey = null;
    }
  });

  // 键盘：Esc 收起菜单；Ctrl/Cmd+Z 撤销、Ctrl/Cmd+Shift+Z 或 Ctrl+Y 重做。
  document.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    const modalOpen = els.modalBackdrop && !els.modalBackdrop.hidden;
    if (event.key === "Escape" && !modalOpen) {
      let changed = false;
      if (state.ui.sampleMenuOpen) { state.ui.sampleMenuOpen = false; changed = true; }
      if (state.ui.addFragmentMenuOpen) { state.ui.addFragmentMenuOpen = false; renderAddFragmentMenu(); }
      if (state.ui.addonMenuOpen) { state.ui.addonMenuOpen = false; renderTemplateBar(); }
      if (state.ui.childMenuFor) { state.ui.childMenuFor = null; renderFragments(); }
      if (changed) updateSourceMeta();
      return;
    }
    if (modalOpen) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return;
    const key = String(event.key || "").toLowerCase();
    if (key !== "z" && key !== "y") return;
    // 左侧原稿输入框的撤销交给浏览器原生处理；其余编辑都走片段级的撤销栈。
    if (event.target === els.sourceText) return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) handleRedo();
    else handleUndo();
  });

  // 页面隐藏前把尚未落盘的自动保存补上。
  window.addEventListener("beforeunload", () => {
    if (saveTimer) saveDraftNow();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && saveTimer) saveDraftNow();
  });
}

function init() {
  cacheElements();
  renderSampleMenu();
  bindEvents();
  const restored = loadPersistedState();
  // 恢复历史草稿后，撤销从这一份开始，不把更早的浏览会话混进来。
  undoStack = [];
  redoStack = [];
  syncInputsFromState();
  renderAll();
  if (restored) {
    showToast("已恢复上次的草稿，可以接着改。", "success", 2600);
  } else if (!storageAvailable) {
    setSaveIndicator("error", "本地保存不可用");
  }
}

init();

/* PromptVault 同窗口嵌入桥接：只暴露「载入外部正向词」与「取回当前合并结果」两个纯文本方法 */
window.PV_SPLITTER_API = {
  loadText(text) {
    const raw = String(text == null ? "" : text);
    if (!raw.trim()) return false;
    const ok = runParse({ text: raw, mode: state.splitMode, backupReason: "PromptVault 送入前", fresh: true });
    updateSourceMeta();
    return ok !== false;
  },
  getMergedText() {
    if (!state.doc) return "";
    const out = compilePrompt(state.doc);
    return out && typeof out.positive === "string" ? out.positive : "";
  },
  hasDoc() {
    return !!state.doc;
  },
};

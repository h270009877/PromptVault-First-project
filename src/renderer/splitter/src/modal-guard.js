/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* Prompt 拆解台 · 【弹窗防意外退出】模块（内嵌版）
 *
 * 拆解台运行在独立 iframe 文档（pvsplitter://app）里，不能直接引用主界面的 modal-guard.js，
 * 因此这里放一份同规格实现（命名、时长、class、提示文案保持一致）：
 *   - 点击弹窗外空白遮罩（#modalBackdrop）不再关闭弹窗，改为弹窗卡片连续抖动警示 5 秒并提示；
 *   - 只有点右上角 ✕、弹窗内按钮、按 Esc（app.js 的 Esc 处理调用 closeModal）、
 *     或关闭整个窗口（Alt+F4 / 任务栏关闭）才真正退出。
 * 返回给调用方的 onHint(message, tone, duration) 由 app.js 的 showToast 承担提示展示。
 */

/** 模块名（供测试与文档引用） */
export const MODAL_GUARD_NAME = "弹窗防意外退出";
/** 抖动警示总时长：5 秒（与 css/app.css 的 .modal.pv-guard-shake 10 次 × 0.5 秒一致） */
export const MODAL_GUARD_SHAKE_MS = 5000;
/** 抖动 class：挂在弹窗卡片 .modal 上 */
export const MODAL_GUARD_CLASS = "pv-guard-shake";
/** 提示文案 */
export const MODAL_GUARD_HINT = "已开启「弹窗防意外退出」：点空白不会关闭，请点右上角 ✕ 或按 ESC 关闭";

let guardTimer = null;

/**
 * 找到遮罩里的弹窗卡片（.modal）。
 * @param {Element | null} backdrop
 * @returns {HTMLElement | null}
 */
function modalCardOf(backdrop) {
  if (!backdrop) return null;
  return /** @type {HTMLElement | null} */ (backdrop.querySelector(".modal"));
}

/**
 * 触发 5 秒抖动警示（重复触发重新计时）；不关闭弹窗。
 * @param {Element | null} backdrop
 * @returns {HTMLElement | null}
 */
export function triggerModalGuardShake(backdrop) {
  const modal = modalCardOf(backdrop);
  if (!modal) return null;
  clearTimeout(guardTimer);
  modal.classList.remove(MODAL_GUARD_CLASS);
  void modal.offsetWidth; // 强制重排：连续点空白也能从头重播抖动
  modal.classList.add(MODAL_GUARD_CLASS);
  guardTimer = setTimeout(() => {
    modal.classList.remove(MODAL_GUARD_CLASS);
    guardTimer = null;
  }, MODAL_GUARD_SHAKE_MS);
  return modal;
}

/** 停止抖动警示并清理计时器（关弹窗时可用）。 */
export function stopModalGuardShake(backdrop) {
  const modal = modalCardOf(backdrop);
  if (!modal) return;
  clearTimeout(guardTimer);
  guardTimer = null;
  modal.classList.remove(MODAL_GUARD_CLASS);
}

/** 是否正在抖动警示。 */
export function isModalGuardShaking(backdrop) {
  const modal = modalCardOf(backdrop);
  return !!modal && modal.classList.contains(MODAL_GUARD_CLASS);
}

/**
 * 接入弹窗遮罩：空白区域按下鼠标不关闭弹窗，改为抖动 5 秒并提示。
 * @param {{ backdrop: Element | null, onHint?: (message: string, tone?: string, duration?: number) => void }} opts
 */
export function initModalGuard({ backdrop, onHint }) {
  if (!backdrop) return;
  backdrop.addEventListener("mousedown", (event) => {
    if (event.target !== backdrop) return;
    const bd = /** @type {HTMLElement} */ (backdrop);
    if (bd.hidden) return;
    event.preventDefault();
    if (!triggerModalGuardShake(backdrop)) return;
    if (typeof onHint === "function") onHint(MODAL_GUARD_HINT, "warn", MODAL_GUARD_SHAKE_MS);
  });
}

// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · 【弹窗防意外退出】模块（modal-guard.js）
 *
 * 职责（v0.8.5 新增）：
 *   1. 任何弹窗（.modal-mask 内的 .modal）都不再因为「点到窗口外的空白遮罩」而关闭；
 *   2. 遇到这类点击时，弹窗卡片连续抖动警示 5 秒（10 次 × 0.5 秒）并弹出顶部提示，
 *      让用户明确知道「刚才点空了，内容还在，请用右上角 ✕ 或 Esc 关闭」；
 *   3. 只有明确动作才真正退出弹窗：点右上角 ✕ / 底栏「取消」「完成」等 data-close 按钮、
 *      按 Esc（分派逻辑在 shell.js 的 keydown 里，逐个弹窗调用 closeModal）、
 *      或关闭整个窗口（Alt+F4 / 任务栏关闭，由主进程 close 流程统一彻底退出）。
 *
 * 接入方式：入口 app.js 在所有模块求值完成后调用 initModalGuard()（与其它 init* 同序）。
 * 左上角 v0.4.1 起「快速捕获」曾单独做过点空白抖动，现统一由本模块接管（行为升级为 5 秒抖动），
 * 因而 capture.js 里旧的 .modal-mask 遮罩点击监听已移除；标题为空保存的 .shake 抖动仍归 capture.js。
 * 拆解台（独立 iframe 文档）内有一份同规格实现：src/renderer/splitter/src/modal-guard.js。
 */
import { toast } from './core.js';

/** 模块名（供测试与文档引用） */
export const MODAL_GUARD_NAME = '弹窗防意外退出';
/** 抖动警示总时长：5 秒（与 app.css 里 .modal.pv-guard-shake 的 10 次 × 0.5 秒动画一致） */
export const MODAL_GUARD_SHAKE_MS = 5000;
/** 抖动 class：挂在弹窗卡片 .modal 上 */
export const MODAL_GUARD_CLASS = 'pv-guard-shake';
/** 提示文案：说明「点空白不会关闭」，并给出两个明确的关闭方式 */
export const MODAL_GUARD_HINT = '已开启「弹窗防意外退出」：点窗口外的空白不会关闭，请点右上角 ✕ 或按 ESC 关闭';

/** @type {WeakMap<Element, ReturnType<typeof setTimeout>>} */
const guardTimers = new WeakMap();

/**
 * 找到遮罩（.modal-mask）里的弹窗卡片元素（.modal；没有 .modal 时退回第一个子元素）。
 * @param {Element} mask
 * @returns {HTMLElement | null}
 */
export function modalCardOf(mask) {
  if (!mask) return null;
  const card = mask.querySelector('.modal') || mask.firstElementChild;
  return /** @type {HTMLElement | null} */ (card);
}

/**
 * 触发一次【弹窗防意外退出】抖动警示：弹窗不关闭，卡片抖动 5 秒；重复触发会重新计时。
 * 只负责抖动（不含提示文案），供本模块的遮罩点击与其它需要抖动警示的入口复用。
 * @param {Element} mask 遮罩元素（如 #settingsMask）
 * @returns {HTMLElement | null} 被抖动的卡片
 */
export function triggerModalGuardShake(mask) {
  const card = modalCardOf(mask);
  if (!card) return null;
  const prev = guardTimers.get(card);
  if (prev) clearTimeout(prev);
  card.classList.remove(MODAL_GUARD_CLASS);
  void card.offsetWidth; // 强制重排：连续点空白也能从头重播 5 秒抖动
  card.classList.add(MODAL_GUARD_CLASS);
  const timer = setTimeout(() => {
    card.classList.remove(MODAL_GUARD_CLASS);
    guardTimers.delete(card);
  }, MODAL_GUARD_SHAKE_MS);
  guardTimers.set(card, timer);
  return card;
}

/**
 * 是否正在抖动警示（供测试 / 调试）。
 * @param {Element} mask
 * @returns {boolean}
 */
export function isModalGuardShaking(mask) {
  const card = modalCardOf(mask);
  return !!card && card.classList.contains(MODAL_GUARD_CLASS);
}

/** 停止某个遮罩的抖动警示并清理计时器（关闭弹窗时可调用）。 */
export function stopModalGuardShake(mask) {
  const card = modalCardOf(mask);
  if (!card) return;
  const timer = guardTimers.get(card);
  if (timer) clearTimeout(timer);
  guardTimers.delete(card);
  card.classList.remove(MODAL_GUARD_CLASS);
}

/**
 * 判定一次 mousedown 是否点在「弹窗外的空白遮罩」上。
 * 必须满足：事件源就是遮罩本身（不是弹窗内任何元素），且遮罩处于显示状态。
 * @param {Event} e
 * @param {Element} mask
 * @returns {boolean}
 */
export function isMaskBlankClick(e, mask) {
  const m = /** @type {HTMLElement} */ (mask);
  return !!e && e.target === mask && !m.hidden;
}

/* v0.7.2 模块化：事件注册集中在 initModalGuard()，由入口 app.js 在全部模块求值后调用。 */
export function initModalGuard() {
  const masks = Array.from(document.querySelectorAll('.modal-mask'));
  masks.forEach((mask) => {
    mask.addEventListener('mousedown', (e) => {
      if (!isMaskBlankClick(e, mask)) return;
      e.preventDefault();
      const card = triggerModalGuardShake(mask);
      if (card) toast(MODAL_GUARD_HINT, { ms: MODAL_GUARD_SHAKE_MS });
    });
  });
}

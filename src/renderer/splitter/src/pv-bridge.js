/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* PromptVault 同窗口嵌入桥接（仅在 iframe 内生效）：
   - 接收父窗口送来的正向提示词 → 调用拆解台 API 载入并拆解
   - 顶栏注入「回填到编辑框」按钮 → 把当前合并结果发回父窗口（父窗口只填入编辑框，不自动保存）
   页面 CSP 为 script-src 'self'，所以桥接必须放在独立的同源脚本文件里。 */
(function () {
  "use strict";

  const embedded = !!(window.parent && window.parent !== window);
  let localToastTimer = null;

  function localToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(localToastTimer);
    localToastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function api() {
    return window.PV_SPLITTER_API || null;
  }

  // 顶栏加入「回填到编辑框」按钮（沿用拆解台自己的按钮样式）
  function mountButton() {
    const actions = document.querySelector(".top-actions");
    if (!actions || document.getElementById("pvBackfillBtn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "pvBackfillBtn";
    btn.className = "btn-ghost pv-backfill-btn";
    btn.title = "把右边「合并后的完整提示词」送回 PromptVault 的编辑框（只填入，不会自动保存）";
    btn.innerHTML = '<svg class="icon icon-sm" aria-hidden="true"><use href="#i-restore" /></svg><span>回填到编辑框</span>';
    btn.addEventListener("click", () => {
      const a = api();
      const text = a ? a.getMergedText() : "";
      if (!String(text).trim()) {
        localToast("还没有可回填的内容：先在左边载入提示词并拆解。");
        return;
      }
      if (!embedded) return;
      window.parent.postMessage({ type: "pv:backfill", text: String(text) }, "*");
      localToast("已回填到 PromptVault 的编辑框（点保存才会写入）。");
    });
    actions.appendChild(btn);
  }

  window.addEventListener("message", (event) => {
    if (!embedded || event.source !== window.parent) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.type !== "pv:load-text") return;
    if (typeof data.text !== "string") return;
    const a = api();
    if (!a) {
      localToast("拆解台还没准备好，请稍后再试。");
      return;
    }
    if (a.loadText(data.text)) {
      localToast("已载入 PromptVault 的正向词，改完点右上角「回填到编辑框」。");
    }
  });

  function start() {
    mountButton();
    if (embedded) {
      try { window.parent.postMessage({ type: "pv:bridge-ready" }, "*"); } catch (_) { /* 忽略 */ }
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

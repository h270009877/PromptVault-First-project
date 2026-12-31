/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* PromptVault 悬浮球交互（从 ball.html 内联脚本拆出，便于启用严格 CSP） */
(function () {
  'use strict';
  var ball = document.getElementById('ball');
  var dragging = false;
  var dragPid = null;

  // Inbox 待归位角标：由主进程推送（0 时隐藏）
  try {
    window.pv.onBadge(function (n) {
      var b = document.getElementById('badge');
      if (!b) return;
      b.textContent = n;
      b.hidden = !n;
    });
  } catch (_) {}

  ball.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || dragging) return;
    e.preventDefault();
    dragging = true;
    dragPid = e.pointerId;
    try { ball.setPointerCapture(e.pointerId); } catch (_) {}
    document.body.classList.add('dragging');
    try {
      window.pv.ballDragStart();
    } catch (_) {
      // preload 未就绪或调用失败：立刻回滚，避免鼠标已松开但还停在拖拽状态
      dragging = false;
      dragPid = null;
      document.body.classList.remove('dragging');
    }
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('dragging');
    try {
      if (dragPid !== null && (!e || e.pointerId === undefined || e.pointerId === dragPid)) {
        ball.releasePointerCapture(dragPid);
      }
    } catch (_) {}
    dragPid = null;
    try { window.pv.ballDragEnd(); } catch (_) {}
  }

  ball.addEventListener('pointerup', endDrag);
  ball.addEventListener('pointercancel', endDrag);
  // 拖拽指针被系统收走（切窗口 / 锁屏 / 触控中断）也要通知主进程停表
  ball.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('blur', function () { if (dragging) endDrag(); });

  // 屏蔽右键菜单，避免遮挡悬浮球
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });
})();

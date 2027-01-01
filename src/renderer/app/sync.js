// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · sync.js
 * 团队同步：团队面板、同步状态刷新与自动上传。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, $$, PV, esc, setDB, toast } from './core.js';
import { renderAll } from './gallery.js';

/* v0.8.2 偏好设置整合：原来的参数设置 / 快捷键速查 / 团队协作三个弹窗共用 #settingsMask 外壳。
   这里只切左侧标签与右侧面板；团队数据仍只在 team 标签激活时刷新。 */
export const SETTINGS_TABS = Object.freeze(['general', 'hotkey', 'team']);
export function openSettingsTab(tab = 'general') {
  const root = $('#settingsMask');
  if (!root) return;
  const active = SETTINGS_TABS.includes(tab) ? tab : 'general';
  root.hidden = false;
  $$('#settingsMask [data-settings-tab]').forEach((btn) => {
    const on = btn.dataset.settingsTab === active;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
  });
  $$('#settingsMask [data-settings-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.settingsPane !== active;
  });
}

export let syncBusy = false;
  export let syncStateCache = null;
  export function syncWhenText(ts) {
    if (!ts) return '';
    try {
      const d = new Date(Number(ts));
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    } catch (_) { return ''; }
  }
  /* v0.6.3：共享位置可配置后，同步状态多了一种「未设置」（configured === false）：灰点提示去设置，不算出错 */
  export function syncPaintStatus(c) {
    const dot = $('#syncStateDot'), txt = $('#syncStateText'), btn = $('#syncState');
    if (!dot || !txt || !btn) return;
    dot.classList.remove('red', 'green', 'gray');
    if (c.configured === false) {
      dot.classList.add('gray');
      txt.textContent = '未设置共享位置 · 点此设置';
      btn.title = '还没设置团队同步的共享文件夹；点这里打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」';
    } else if (c.online === false) {
      dot.classList.add('red');
      txt.textContent = '共享地址连不上 · 点此重试';
      btn.title = `连不上 ${c.dir || ''}（本地照常用）；点击立即重试`;
    } else if (c.hasUpdate) {
      dot.classList.add('red');
      txt.textContent = `数据更新 ${syncWhenText(c.updateAt || Date.now())}`;
      btn.title = '共享里有同事的新数据，点击立即收取';
    } else {
      dot.classList.add('green');
      txt.textContent = `已更新 ${syncWhenText(c.lastSyncAt || Date.now())}`;
      btn.title = '已是最新；点击再检测一次共享是否有更新';
    }
  }
  /* v0.6.3：保存失败时的那句原因先「钉」在提示行上（sticky），不被后台定时同步推来的状态刷新冲掉；
     再次保存、改输入框或重新打开设置时清掉 */
  export let syncHintSticky = '';
  export function setSyncHint(text, kind, sticky) {
    const hint = $('#setSyncHint');
    if (!hint) return;
    hint.textContent = text || '';
    hint.classList.remove('warn', 'ok');
    if (kind === 'warn') hint.classList.add('warn');
    else if (kind === 'ok') hint.classList.add('ok');
    syncHintSticky = sticky ? String(text || '') : '';
  }
  /* v0.6.3：参数设置里的「团队同步 · 共享文件夹」一栏——标题后的状态字、提示语、输入框内容都以当前同步状态为准 */
  export function paintSyncSettings(st) {
    const c = st || syncStateCache || {};
    const tag = $('#setSyncState'), input = $('#setSyncDir');
    if (tag) tag.textContent = c.configured === false ? '未设置' : (c.online ? '已连接' : '连不上');
    const mask = $('#settingsMask');
    if (input && (!mask || mask.hidden) && document.activeElement !== input) input.value = c.dir || '';
    if (syncHintSticky) return; // 保存失败原因还在提示行上，后台状态刷新不覆盖它
    if (c.configured === false) setSyncHint('现在还没有设置共享位置，软件只在本机使用；填好路径点「保存」即可开始团队同步。', '');
    else if (!c.online) setSyncHint('已保存：' + (c.dir || '') + '（当前打不开：共享盘没连上 / 没权限 / 路径不对？本地照常用）', 'warn');
    else setSyncHint('已连接：' + (c.dir || ''), 'ok');
  }
  export function renderSyncState(st) {
    if (st) syncStateCache = st;
    const c = syncStateCache || {};
    const on = c.upload !== false;
    const tg = $('#syncToggle');
    if (tg) {
      tg.classList.toggle('on', on);
      tg.setAttribute('aria-pressed', on ? 'true' : 'false');
      tg.title = `自动同步：${on ? '开（每 60 分钟自动收取，每天 12:00、19:30 自动上传到共享）' : '关（只保存在本地电脑，不自动收取 / 上传）'}\n共享位置：${c.dir || '未设置（打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写）'}`;
      const lbl = $('#syncToggleText');
      if (lbl) lbl.textContent = on ? '同步开' : '同步关';
    }
    syncPaintStatus(c);
    paintSyncSettings(c);
    const td = $('#teamDot');
    if (td) { const n = (Number(c.pending) || 0) + (Number(c.conflicts) || 0); td.hidden = !(n > 0); }
  }
  export async function refreshSyncState() {
    try { renderSyncState(await PV.syncState()); } catch (_) {}
  }
  export async function toggleSyncUpload() {
    if (syncBusy) return;
    syncBusy = true;
    try {
      const cur = !syncStateCache || syncStateCache.upload !== false;
      const res = await PV.syncSetUpload(!cur);
      if (res && res.ok) {
        if (res.state) renderSyncState(res.state);
        else if (syncStateCache) renderSyncState(Object.assign({}, syncStateCache, { upload: res.upload }));
        if (!cur) toast((syncStateCache && syncStateCache.configured === false)
          ? '同步已开启；不过还没设置共享文件夹，打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填好位置后才会自动收发'
          : '同步已开启：每 60 分钟自动收取，每天 12:00、19:30 自动上传到共享');
        else toast('同步已关闭：不会自动收取 / 上传，数据只保存在本地电脑');
      } else toast('切换失败，请再试一次');
    } catch (_) { toast('切换失败，请再试一次'); }
    finally {
      syncBusy = false;
      // v0.7.2：团队面板开着时，面板里的开关与说明文字跟着刷新（和底栏开关是同一个状态）
      const tm = $('#teamMask');
      if (tm && !tm.hidden) await refreshTeamPanel();
    }
  }
  export async function syncCheckNow() {
    if (syncBusy) return;
    // v0.6.3：还没设置共享位置 → 不扫描，直接把「参数设置」打开到「团队同步 · 共享文件夹」并聚焦输入框
    if (syncStateCache && syncStateCache.configured === false) {
      syncHintSticky = '';
      openSettingsTab('general');
      paintSyncSettings(syncStateCache);
      const input = $('#setSyncDir');
      if (input) { input.focus(); if (input.select) input.select(); }
      return;
    }
    syncBusy = true;
    const btn = $('#syncState');
    if (btn) btn.disabled = true;
    try {
      // 已知共享里有更新：先把红字「数据更新 [时间]」显示出来，收完再切绿色「已更新 [时间]」
      if (syncStateCache && syncStateCache.online && syncStateCache.hasUpdate) {
        syncPaintStatus({ configured: true, online: true, hasUpdate: true, updateAt: syncStateCache.updateAt || Date.now(), dir: syncStateCache.dir });
      }
      const out = await PV.syncScan();
      const res = (out && out.res) || { ok: false, error: '收取失败' };
      if (out && out.state) renderSyncState(out.state);
      if (!res.ok) {
        // 连不上共享：按要求忽略这个错误，不弹报错，只把状态行更新为离线提示
      } else {
        if (res.added || res.updated) {
          toast(`已收回：新增 ${res.added} 条、更新 ${res.updated} 条（新增的放在「团队同步」文件夹）`);
        } else toast(res.msg || '共享里没有新内容');
        if (out && out.db) { setDB(out.db); renderAll(); }
      }
    } catch (_) {}
    finally { syncBusy = false; if (btn) btn.disabled = false; }
  }
  /* ---------- v0.7.0 团队化：团队协作面板（#teamMask） ---------- */
  export let teamBusy = false;
  export function teamTime(ts) { return ts ? syncWhenText(ts) : '—'; }
  export function paintTeamPanel(p) {
    if (!p) return;
    const nameEl = $('#teamName'), dirEl = $('#teamDir');
    if (nameEl && document.activeElement !== nameEl) nameEl.value = p.name || '';
    if (dirEl) {
      dirEl.textContent = p.configured === false ? '未设置（打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写）' : (p.dir || '');
      dirEl.title = p.dir || '';
      dirEl.classList.toggle('warn', p.configured !== false && !p.online);
    }
    const lr = $('#teamLastRecv'), ls = $('#teamLastSend'), tid = $('#teamId');
    if (lr) lr.textContent = '最近收取：' + (p.lastSyncAt ? syncWhenText(p.lastSyncAt) : '还没收过');
    if (ls) ls.textContent = '最近发送：' + (p.lastSendAt ? `${syncWhenText(p.lastSendAt)}（${p.lastSendCount || 0} 条）` : '还没发过');
    if (tid) tid.textContent = '我的标识：' + (p.installId || '—');
    // v0.7.2：面板里的自动同步开关 / 说明文字与底栏「同步开 / 同步关」是同一个状态（p.upload）
    const autoOn = p.upload !== false;
    const at = $('#teamAutoToggle'), atx = $('#teamAutoText');
    if (at) {
      at.classList.toggle('on', autoOn);
      at.setAttribute('aria-pressed', autoOn ? 'true' : 'false');
      at.title = `自动同步：${autoOn ? '开' : '关'}（和窗口底部状态栏的「同步开 / 同步关」是同一个开关，点一下切换）`;
      if (atx) atx.textContent = autoOn ? '同步开' : '同步关';
    }
    const hint = $('#teamHint');
    if (hint) {
      hint.textContent = p.configured === false
        ? '还没设置共享位置：请到「偏好设置 → 参数设置」页的「团队同步 · 共享文件夹」填好位置并保存，下面的按钮才能用。'
        : (!p.online ? '共享位置现在打不开（共享盘没连上 / 没权限？）；本地照常用，连上后再收发。'
          : (autoOn
            ? '自动同步已开（和底栏「同步开」同一个开关）：每 60 分钟自动收取一次，每天 12:00 / 19:30 自动上传；也可以随时点上面的按钮手动收发。'
            : '自动同步已关（和底栏「同步关」同一个开关）：不会自动收取 / 上传，数据只保存在本机；需要时可点上面的「立即收取」「立即发送我的改动」手动收发一次。'));
      hint.className = 'team-hint' + ((p.configured === false || !p.online) ? ' warn' : '');
    }
    const cf = Array.isArray(p.conflicts) ? p.conflicts : [];
    const cfEl = $('#teamConflicts');
    if (cfEl) {
      cfEl.innerHTML = `<div class="team-block-head"><b>版本不一致提示</b><span>${cf.length ? `${cf.length} 条与同事版本不一致：已保留你的版本，不会自动覆盖；需要的话请和同事对一下` : '没有和同事版本不一致的素材包'}</span></div>`
        + (cf.length ? `<ul class="team-list">${cf.map((x) => `<li><b>${esc(x.title || '未命名')}</b><span>来自 ${esc(x.sender || '同事')} · ${esc(teamTime(x.at))} · 对方更新于 ${esc(teamTime(x.theirs))}，你这边 ${esc(teamTime(x.mine))}</span></li>`).join('')}</ul>` : '');
    }
    const mb = Array.isArray(p.myBundles) ? p.myBundles : [];
    const rcEl = $('#teamReceipts');
    if (rcEl) {
      rcEl.innerHTML = `<div class="team-block-head"><b>我的发送回执</b><span>${mb.length ? `最近发出的 ${mb.length} 个包 · 同事收到后会自动签收` : '还没发过包；点「立即发送我的改动」或等自动上传'}</span></div>`
        + (mb.length ? `<ul class="team-list">${mb.map((b) => {
          const acks = Array.isArray(b.acks) ? b.acks : [];
          return `<li><b>${esc(teamTime(b.at))}</b><span>${esc(String(b.name))}（${b.lines} 条）· ${acks.length ? `已送达 ${acks.length} 人：${acks.map((a) => esc(a.name)).join('、')}` : '等待同事收取'}</span></li>`;
        }).join('')}</ul>` : '');
    }
    const dyn = Array.isArray(p.dyn) ? p.dyn : [];
    const dyEl = $('#teamDyn');
    if (dyEl) {
      dyEl.innerHTML = `<div class="team-block-head"><b>团队动态</b><span>最近 ${dyn.length} 条收发记录</span></div>`
        + (dyn.length ? `<ul class="team-list">${dyn.map((x) => `<li><b>${esc(teamTime(x.at))}</b><span class="team-dyn-${esc(x.kind || 'recv')}">${esc(x.text || '')}</span></li>`).join('')}</ul>` : '<div class="team-empty">还没有收发记录</div>');
    }
  }
  export async function refreshTeamPanel() {
    try {
      const out = await PV.syncPanel();
      if (out && out.ok && out.panel) {
        const p = out.panel;
        paintTeamPanel(p);
        // 底栏状态灯也跟着面板数据刷新（panel 内含 state 的全部字段，conflicts 换成条数）
        const st = Object.assign({}, p, { conflicts: (Array.isArray(p.conflicts) ? p.conflicts.length : 0) });
        renderSyncState(st);
      }
    } catch (_) {}
  }
  export async function openTeamPanel() {
    const mask = $('#teamMask');
    if (!mask) return;
    openSettingsTab('team');
    await refreshTeamPanel();
  }
  export async function teamScanNow() {
    if (teamBusy) return;
    teamBusy = true;
    const btn = $('#teamScan');
    if (btn) btn.disabled = true;
    try {
      const out = await PV.syncScan();
      const res = (out && out.res) || { ok: false, error: '收取失败' };
      if (out && out.state) renderSyncState(out.state);
      if (!res.ok) {
        toast(res.unset ? '还没设置共享位置：请到「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写' : (res.offline ? '共享地址暂时连不上（本地照常用）' : (res.error || '收取失败')));
      } else {
        const cN = Number(res.conflicts) || 0;
        if ((res.added || res.updated) && cN) toast(`已收回：新增 ${res.added} 条、更新 ${res.updated} 条；另有 ${cN} 条与同事版本不一致，已保留你的版本`);
        else if (res.added || res.updated) toast(`已收回：新增 ${res.added} 条、更新 ${res.updated} 条（新增的放在「团队同步」文件夹）`);
        else if (cN) toast(`${cN} 条与同事版本不一致，已保留你的版本（详情见团队面板）`);
        else toast(res.msg || '共享里没有新内容');
        if (out && out.db) { setDB(out.db); renderAll(); }
      }
    } catch (_) { toast('收取失败，请再试一次'); }
    finally { teamBusy = false; if (btn) btn.disabled = false; await refreshTeamPanel(); }
  }
  export async function teamSendNow() {
    if (teamBusy) return;
    teamBusy = true;
    const btn = $('#teamSend');
    if (btn) btn.disabled = true;
    try {
      const out = await PV.syncSendNow();
      const res = (out && out.res) || { ok: false, error: '发送失败' };
      if (out && out.state) renderSyncState(out.state);
      if (res.ok) toast(res.sent > 0 ? `已发送 ${res.sent} 条素材包（图片 ${res.images || 0} 张）到共享文件夹` : (res.msg || '没有新改动需要发送'));
      else toast(res.error || '发送失败');
    } catch (_) { toast('发送失败，请再试一次'); }
    finally { teamBusy = false; if (btn) btn.disabled = false; await refreshTeamPanel(); }
  }
  export async function teamSaveName() {
    const input = $('#teamName');
    if (!input) return;
    const btn = $('#teamNameSave');
    if (btn) btn.disabled = true;
    try {
      const r = await PV.syncSetName(input.value);
      if (r && r.state) renderSyncState(r.state);
      if (r && r.ok) { toast(r.changed ? `已保存署名：${r.name}` : `署名没变：${r.name}`); input.value = r.name || input.value; }
      else toast((r && r.error) || '保存署名失败');
    } catch (_) { toast('保存署名失败，请再试一次'); }
    finally { if (btn) btn.disabled = false; await refreshTeamPanel(); }
  }
  export async function teamOpenDir() {
    try {
      const r = await PV.syncOpenShare();
      if (r && r.ok) return;
      if (r && r.selfTest) { toast('自检模式不打开资源管理器'); return; }
      if (r && r.unset) { toast('还没设置共享位置：请到「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写'); return; }
      toast((r && r.error) || '打不开共享文件夹');
    } catch (_) { toast('打不开共享文件夹'); }
  }
  export async function teamExportBoard() {
    const btn = $('#teamBoard');
    if (btn) btn.disabled = true;
    try {
      const r = await PV.syncExportBoard();
      if (r && r.ok) toast(r.opened ? `已导出团队看板：${r.name}（已用默认浏览器打开）` : `已导出团队看板：${r.name}`);
      else toast((r && r.error) || '导出团队看板失败');
    } catch (_) { toast('导出团队看板失败'); }
    finally { if (btn) btn.disabled = false; }
  }

/* ---- 跨模块写入入口：ESM 导入绑定只读，其它模块通过这些函数回写本模块的 live binding ---- */
/** @param {any} v */
export function __set_syncHintSticky(v) { syncHintSticky = v; }

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initSync()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initSync() {
  const settingsTabs = $$('#settingsMask [data-settings-tab]');
  const activateSettingsTab = (tab) => {
    openSettingsTab(tab);
    if (tab === 'team') refreshTeamPanel();
  };
  settingsTabs.forEach((btn, i) => {
    btn.addEventListener('click', () => activateSettingsTab(btn.dataset.settingsTab));
    btn.addEventListener('keydown', (e) => {
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % settingsTabs.length;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + settingsTabs.length) % settingsTabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = settingsTabs.length - 1;
      if (next < 0) return;
      e.preventDefault();
      activateSettingsTab(settingsTabs[next].dataset.settingsTab);
      settingsTabs[next].focus();
    });
  });
  $('#btnTeam').addEventListener('click', openTeamPanel);
  $('#teamAutoToggle').addEventListener('click', toggleSyncUpload); // v0.7.2：面板开关与底栏开关同一个
  $('#teamNameSave').addEventListener('click', teamSaveName);
  $('#teamName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); teamSaveName(); } });
  $('#teamOpenDir').addEventListener('click', teamOpenDir);
  $('#teamScan').addEventListener('click', teamScanNow);
  $('#teamSend').addEventListener('click', teamSendNow);
  $('#teamBoard').addEventListener('click', teamExportBoard);
  $('#syncToggle').addEventListener('click', toggleSyncUpload);
  $('#syncState').addEventListener('click', syncCheckNow);
  // 后台定时：每 60 分钟自动检测收件；每天 12:00 / 19:30 按开关自动上传；结果都会推到这里刷新界面
  PV.onSyncState((payload) => {
    const res = payload && payload.res;
    if (payload && payload.state) renderSyncState(payload.state);
    // v0.7.2：面板开着时，后台/底栏状态变化也同步刷新面板（开关与说明文字不会停在旧状态）
    if (payload && payload.state) { const tm0 = $('#teamMask'); if (tm0 && !tm0.hidden) refreshTeamPanel(); }
    if (!res || !res.ok) return;
    // v0.3.2 修复：自动上传（type:'send'，带 sent 字段）与自动收件分开处理。
    // 上传结果里的 images 是「发出的图片数」，原来会被上面的 images 条件当成收到新素材而误刷新、误报。
    if (res.type === 'send' || typeof res.sent === 'number') {
      if (res.manual) return; // v0.7.0：团队面板手动点发送，结果提示由面板自己弹，这里不重复
      if (res.sent > 0) toast(`团队同步：已自动上传 ${res.sent} 条素材包（图片 ${res.images || 0} 张）`);
      return;
    }
    if (res.conflicts > 0) toast(`${res.conflicts} 条与同事版本不一致，已保留你的版本（详情见「团队」面板）`);
    if (!(res.added || res.updated || res.images)) { const tm = $('#teamMask'); if (tm && !tm.hidden) refreshTeamPanel(); return; }
    PV.getDB().then((db) => { if (db) { setDB(db); renderAll(); } }).catch(() => {});
    { const tm = $('#teamMask'); if (tm && !tm.hidden) refreshTeamPanel(); }
    toast(`团队同步：收到 ${res.added || 0} 条新素材${res.updated ? `、更新 ${res.updated} 条` : ''}（放在「团队同步」文件夹）`);
  });
}

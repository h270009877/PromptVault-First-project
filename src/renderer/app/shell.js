// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · shell.js
 * 界面外壳：折叠与高度、热键、粘贴/拖拽、设置/帮助/更新，以及启动函数 boot。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, $$, DB, PV, TOOLS, TOOL_ORDER, appEl, applyVarChip, cap, ed, multiOn, roundById, setDB, state, toast, varChipsHTML } from './core.js';
import { cardMenuFor, closeCardMenu, finalizeLine, getList, renderAll, resetMulti, selectLine, setMulti } from './gallery.js';
import { dlgSugClose, dlgSugOpen } from './dialogs.js';
import { openSettingsTab, paintSyncSettings, refreshSyncState, renderSyncState, setSyncHint, syncHintSticky, syncStateCache } from './sync.js';
import { closeDelDialog, openHotkeys, searchInput } from './browsing.js';
import { delTag, runKwAnalyze, toggleKwTag } from './editor.js';
import { capAddClip, closeLightbox, endLbCrop, endQueue, lbCrop, lbToolAct, lightboxStep, poolTargetOf, queueNext } from './media.js';
import { closeModal, openCapture } from './capture.js';
import { __set_syncHintSticky } from './sync.js';

  /* ---------- 顶栏与快捷键 ---------- */
  export let hideTimer = null;
  export function hideWithAnim() {
    appEl.classList.remove('enter');
    appEl.classList.add('exit');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = null;
      PV.hide();
      appEl.classList.remove('exit');
    }, 125);
  }

  /* ---------- 正 / 负向提示词框折叠（快速捕获 + 编辑轮次弹窗，共四处） ---------- */
  export const promptFoldState = {}; // 本次会话内记住每个框是否折叠；折叠只隐藏文本框，内容不动
  export const PROMPT_FOLD_IDS = ['capPos', 'capNeg', 'edMPos', 'edMNeg'];
  export function applyPromptFold(targetId, collapsed) {
    const ta = $('#' + targetId);
    if (!ta) return;
    const fld = ta.closest('.fld') || document.querySelector(`[data-prompt-fld="${targetId}"]`);
    if (fld) fld.classList.toggle('prompt-folded', !!collapsed);
    const btn = /** @type {HTMLElement | null} */ (document.querySelector(`.fold-btn[data-fold="${targetId}"]`));
    if (btn) {
      btn.textContent = collapsed ? '展开' : '折叠';
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.classList.toggle('is-collapsed', !!collapsed);
      btn.title = collapsed ? '展开这个提示词文本框（内容保留）' : '折叠这个提示词文本框（内容保留，可随时展开）';
    }
    promptFoldState[targetId] = !!collapsed;
  }
  export function syncPromptFolds() {
    PROMPT_FOLD_IDS.forEach((id) => {
      if (promptFoldState[id] != null) applyPromptFold(id, promptFoldState[id]);
    });
  }

  /* ---------- v0.3.10 正 / 负向提示词：剪贴板粘贴（折叠前按钮）+ 右下角缩放把手 ---------- */
  export const TA_MIN_H = 64, TA_MAX_H = 1200;
  export function resetTaSize(ta) {
    if (!ta) return;
    ta.style.height = '';
    ta.style.minHeight = '';
  }
  /** 单击把手：按文字实际高度贴合（先 auto 再量 scrollHeight，加上下边框；折叠/隐藏时保持原样） */
  export function taAutoFit(ta) {
    if (!ta) return;
    const prevH = ta.style.height, prevMin = ta.style.minHeight;
    // 先临时去掉 min-height（默认 350px），否则 scrollHeight 会被撑到 350，量不到文字真实高度
    ta.style.minHeight = '0px';
    ta.style.height = 'auto';
    const sh = ta.scrollHeight;
    if (!sh) { ta.style.height = prevH; ta.style.minHeight = prevMin; return; } // 折叠 / 隐藏时保持原样
    const cs = getComputedStyle(ta);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const h = Math.min(TA_MAX_H, Math.max(TA_MIN_H, Math.ceil(sh + border)));
    ta.style.minHeight = TA_MIN_H + 'px';
    ta.style.height = h + 'px';
  }
  /** 剪贴板按钮：读系统剪贴板文字贴进对应提示词框（有选区替换选区，否则接在末尾；末尾追加自动补换行） */
  export async function pasteClipInto(id) {
    const ta = $('#' + id);
    if (!ta) return;
    let text = '';
    try { text = String((await (PV.readClipboard ? PV.readClipboard() : '')) || ''); } catch (_) { text = ''; }
    if (!text) { toast('剪贴板里没有文字可粘贴'); return; }
    const cur = String(ta.value || '');
    const focused = document.activeElement === ta;
    let start = cur.length, end = cur.length;
    if (focused && typeof ta.selectionStart === 'number' && typeof ta.selectionEnd === 'number') {
      start = Math.min(cur.length, Math.max(0, ta.selectionStart));
      end = Math.min(cur.length, Math.max(start, ta.selectionEnd));
    }
    const before = cur.slice(0, start), after = cur.slice(end);
    let ins = text;
    if (start === cur.length && before && !/\s$/.test(before) && !/^\s/.test(ins)) ins = '\n' + ins;
    ta.value = before + ins + after;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const caret = before.length + ins.length;
    try { ta.focus(); ta.setSelectionRange(caret, caret); } catch (_) {}
    toast(id.indexOf('Neg') >= 0 ? '已把剪贴板文字粘贴进负向提示词' : '已把剪贴板文字粘贴进正向提示词');
  }
  export let taDrag = null;
  export function endTaDrag(e) {
    if (!taDrag || (e && e.pointerId !== undefined && e.pointerId !== taDrag.id)) return;
    const d = taDrag;
    taDrag = null;
    d.h.classList.remove('dragging');
    try { d.h.releasePointerCapture(d.id); } catch (_) {}
    if (!d.moved) taAutoFit(d.ta);
  }

  export const onUiState = (s) => {
    if (s === 'shown') {
      // 取消尚未执行的隐藏动画，避免“刚唤起又被 125ms 前的定时器收起”的竞态
      clearTimeout(hideTimer);
      hideTimer = null;
      appEl.classList.remove('exit', 'enter');
      void appEl.offsetWidth;
      appEl.classList.add('enter');
    } else if (s === 'hiding') hideWithAnim();
  };

  /* ---------- v0.3.11 更新说明（每个版本第一次启动提示一次；inbox 里的「更新说明」也可随时重看） ---------- */
  export const APP_VERSION = '0.8.5';
  export const WHATS_NEW = {
    '0.8.5': [
      '新增【弹窗防意外退出】模块：所有弹窗（快速捕获、编辑轮次、偏好设置、快捷键、团队协作、剪贴板盒子池、新建文件夹、轮次对比、历史版本等）点窗口外空白不再关闭，改为窗口连续抖动警示 5 秒并提示',
      '退出弹窗只认明确动作：右上角 ✕、弹窗里的「取消 / 完成」等按钮、按 Esc；点空白不会丢内容。关闭整个程序仍可用窗口 ✕、Alt+F4 或任务栏关闭',
      '快速捕获的 Esc 行为同步统一为可关闭（此前只抖动）；弹窗卡片抖动期间再次点空白会重新计时 5 秒',
    ],
    '0.8.4': [
      '自动更新：点「检查更新」发现新版本后出现「下载并更新」——下载官方更新包、校验 SHA-256、解压并自动重启替换程序文件；提示词与素材数据（PromptVault-data）完整保留',
      '更新前会再弹一次系统确认框，说明新版本、体积与保留数据；下载中实时显示进度并可取消；替换失败会自动回滚并重新打开旧版本',
      '仍保留「打开发布页」手动下载通道；未签名与 SmartScreen 首次提示的边界不变，启动与日常使用仍然不联网',
    ],
    '0.8.3': [
      '主动检查更新：在偏好设置 → 参数设置里点击「检查更新」，只读查询 PromptVault 官方 GitHub 正式发布；发现新版时可打开下载页，核心使用仍完全离线',
      '更新检查有超时与响应边界保护，只显示严格校验过的版本、说明与下载地址，不静默下载、不自动安装、不运行远端文件',
      '补充代码签名发布就绪检查与 Authenticode 验签工具；正式签名凭据仍须发布者自己配置，未签名包不会被伪装成已签名',
    ],
    '0.8.2': [
      '参数设置、快捷键速查、团队协作合为一个「偏好设置」标签页：左侧分类切换、右侧即时显示，三个功能区的参数、快捷键与团队操作全部保留',
      '偏好设置采用更清晰的分区与留白：参数滑块与数字框更集中、快捷键双栏速查、团队收发独立滚动，底部「完成」与右上角关闭都可一键退出',
      '单实例锁改为所有安装位置共用：重复启动、换目录启动其他版本或解压副本时只保留第一个实例，并唤醒它的主窗口；自检环境仍可独立并行',
      '主进程增加标准输出断管保护：父进程/终端提前关闭时不再因 EPIPE 弹出错误框',
    ],
    '0.8.1': [
      '修复退出后 Windows 通知区域残留托盘图标的问题：退出时先移除托盘图标并将其销毁，等待系统通知区域完成清理后再结束进程',
      '托盘菜单、关闭主窗口和快捷键退出统一走安全退出流程，界面先关闭、后台清理完成后再结束进程',
      '新增退出托盘清理顺序与宽限期回归测试，并在本机诊断日志记录托盘销毁与进程退出时间',
    ],
    '0.8.0': ['修复输入法注入导致的句柄泄漏：应用会自动清理过期、成对的自身 Process/Token 泄漏句柄，长时间运行更稳定（可用环境变量 PROMPTVAULT_DISABLE_HANDLE_GUARD=1 关闭）', '全量 TypeScript 渐进类型检查与 ESLint 零告警门禁；覆盖率夜间/手动 CI 增加行 85% 与分支 70% 双门禁，并补充上千条单元/分支回归', '新增本地故障诊断与渲染进程崩溃自动恢复、生产依赖 SBOM、启动/内存基准与大数据量压力基准；依赖告警持续为零', '内置《操作手册》同步更新到 v0.8.0'],
    '0.3.11': ['每日自动备份 data.json（保留 7 天）', 'data.json 损坏时自动从备份恢复', '升级到 Electron 45 内核（安全修复）', '卡片小按钮点击区域放大到 28px'],
    '0.4.0': ['搜索新增「模糊」模式：记不全、漏字也能搜到', '新增筛选：出图工具 / 成图比例 / 近 7·30 天，侧栏新增本周统计', '多选可批量打标签 / 移文件夹 / 设定稿 / 复制提示词', '卡片次要按钮收进「⋯」菜单，详情底部新增「相似素材包」', '新增单键快捷键：N 捕获、/ 搜、1-4 切视图、F 定稿、M 多选、? 速查'],
    '0.4.1': ['快速捕获只能点右上角 ✕ 关闭：点窗口外空白不关闭、改为抖动警告', '成品图 / 附图图片池改为每行 8 格：填满最后一格自动加一行 8 格（最多 8 行 64 张）'],
    '0.4.2': ['快速捕获 / 编辑弹窗「文字补充」前新增「来源」链接：点最右图标用默认浏览器打开来源页面', '来源随暂存 / 每轮素材包保存，详情与 Inbox 卡片都能直接点开'],
    '0.4.3': ['快速捕获标题改为必填：为空保存时窗口抖动 + 标题框灰底闪 5 次提示', '标签栏新增「智能填充」：按 品牌-品类-主体-视觉符号 自动组合标签，去重去近似（每个 ≤ 8 字）', '没识别到可组合的关键词时会提示手动输入；快速捕获与编辑轮次弹窗都可用'],
    '0.4.4': ['「智能填充」按钮从标签栏移到标题栏右侧，改为按正向提示词智能填充标题（≤20 字）', '标题已有内容时不覆盖，自动用「 · 」把新标题追加在后面；标签栏不再有智能填充按钮'],
    '0.4.5': ['标题栏新增「分组收集」入口：打开剪贴板盒子池，在任意页面正常复制就会自动收进对应格（收起即暂停监听）', '盒子池四行：成品图池 8 格 +「完成」、附图片池 8 格、文字池 3 格（正向 / 负向 / 文字补充）、链接池 1 格（来源）', '点「完成」后图片改收进附图片池（可再点撤回）；「录入词库」把盒子池内容原样带进快速捕获对应框，存入 Inbox 后才清空'],
    '0.4.6': ['分组收集图片池自动扩容：成品图池 / 附图片池收到第 8 张时自动多开一行 8 格，第 16 张再开一行，依此类推直到 8 行 64 格', '新增的续行编号顺延（9–16、17–24…），右侧标注行号与格号；删图后多出来的空行自动收回', '两个图片池的计数改为「N 张」；录入词库可把超过 8 张的成品图 / 附图片按顺序带进快速捕获并存入 Inbox'],
    '0.4.7': ['大图预览浮层左右新增上一张 / 下一张按钮：对本轮最终图循环翻看，首尾自动相接', '支持键盘 ← → 切换，底部标注「最终图 3 / 9」；切图时右侧详情同步选中对应成品图', '只有 1 张最终图时不显示切换按钮；在「编辑图」页签打开后点箭头可直接切到最终图'],
    '0.4.8': ['大图预览切换热区扩大：图片左右两侧的空白区域都能点击翻页（左侧上一张 / 右侧下一张），不再只能点小圆钮', '按图片实际显示尺寸动态适配：图片越窄两侧热区越宽，图片再宽也不超出预览窗口、不压住图片本身（留安全间距防误触）', '鼠标移到热区上会高亮对应箭头并显示淡淡渐变提示，窗口缩放 / 切换不同尺寸图片后热区自动重算'],
    '0.4.9': ['大图预览只能点右上角 ✕ 或按 Esc 关闭，点遮罩空白 / 说明文字不再误关', '遮罩空白处的鼠标指针恢复默认箭头，不再暗示可点击关闭；左右热区翻页、键盘 ← →、右侧详情联动保持不变', '关闭后仍会清掉图片地址并收回热区，再次打开从当前选中的最终图继续看'],
    '0.4.10': ['「把所选素材包移到文件夹」点目标文件夹输入框，会下拉列出全部已有文件夹 + 未分类 +「+ 新建分类…」', '点哪项就填入哪项，也可边打字边筛选；↑↓ 键盘选、回车确认、Esc 先收下拉', '点「+ 新建分类…」收起列表并保留已打的新名字，直接输入新文件夹名即可；弹窗关掉或点别处下拉自动收起'],
    '0.5.0': ['数据更安全：正文没写上盘时不再偷改索引、也不再清理原文件，界面会明说「没存上」并可重试', '每日备份现在连素材包正文一起备份，恢复前先校验；损坏或缺失的包只读展示、不会被空壳覆盖', '修掉「明明失败却提示成功」：写入失败统一提示，变量自动保存失败会真正重试，关窗前把没存的变量同步写完', '所见即所得：只切选中卡片 / 切详情页签时不再重画整面画廊卡片，减少闪烁'],
    '0.5.1': ['关闭主窗口（右上角 ✕、Alt+F4、任务栏关闭）现在会彻底退出：悬浮球、托盘图标、定时同步与剪贴板监听一起关闭，不再留在后台', '「收起到桌面悬浮球」（标题栏 — / Esc / 托盘切换）保持不变：只藏界面，后台常驻', '退出时主动销毁托盘图标并停掉同步 / 剪贴板定时器，避免退出瞬间残留托盘或后台任务'],
    '0.5.2': ['桌面悬浮球整体缩小：球体 68 → 48px，外环与星标同步缩小，参照豆包悬浮图标的大小量级，不再挡住画面', '悬浮球窗口同步收窄，悬停放大、角标、拖拽吸边与“打开提示词库”提示都按新尺寸重排', '升级后保留原来的悬浮球位置（按球心换算），不会跳到别处'],
    '0.5.3': ['运行文件全部收在程序目录内：缓存、会话、日志、崩溃转储显式固定在 PromptVault-data，不再写系统 AppData / 临时目录', '首次启动读取旧版数据改为只读复制，不再给旧目录改名或写标记；另存 / 导出对话框默认落在程序目录的 exports 里', '分发改为免安装目录版（不再用每次自解压到系统 TEMP 的单文件便携 EXE），真正做到零外部残留'],
    '0.7.0': ['新增「团队协作」面板：底栏「团队」入口，可改我的署名、看共享位置、立即收取 / 立即发送我的改动 / 打开共享文件夹，还能看到发送回执与团队动态', '同事共享来的素材包会标出来源（卡片「同事共享 · 署名」+ 详情「来自 谁 · 时间 同步」）；对方版本不比本地新但内容不同时，只提示「版本不一致，已保留你的版本」，不覆盖也不自动合并', '收到同事的包会在共享目录 acks/ 写一张签收条，发件人能在面板看到「已送达 X 人」；新增「导出团队看板」：导出只读网页（内嵌缩略图、成员贡献、素材墙、团队动态）', '补充文件不限个数：每行 4 格，填满自动加一行；单个文件上限放宽到 2048 MB；文件格右上角新增「⤓ 下载（另存为窗口）」与「✕ 删除所选文件」两个小按钮', '草稿暂存转素材包时的备注统一改为「来自草稿暂存捕获…」，清掉残留的 Inbox 旧叫法；内置《操作手册》同步更新到 v0.7.0'],
    '0.7.1': ['编辑 / 快速捕获弹窗「文字补充」右侧新增「＋ 添加补充」：点一下就在第一个文本框后面再加一个文本框，可以加多个；第 2 个起每个框都带「✕ 删除」按钮（第一个框始终保留）', '多个文字补充框保存时按顺序用「空一行」隔开（详情、分享快照、团队同步照旧是整段文字，老数据自动按空行拆回多个文本框）', '「补充文件」标题右侧新增「⤓ 全部下载」：选一个文件夹，一次把这一轮全部补充文件各存一份进去（重名自动加 (2)，不删库里副本）；快速捕获弹窗同样可用', '详情只读补充区同步：文字补充按段分开展示；补充文件提示里的旧文案「最多 4 个」改为「进「编辑」弹窗可添加」'],
    '0.7.2': ['参数设置里三项行间距（素材包 / 最终定稿 / 草稿暂存）默认都改成 10px，「恢复默认」也回到 10px', '参数设置弹窗里的「恢复默认 / 提示 / 完成」这一行上移到「团队同步 · 共享文件夹」上面，紧跟在三根滑块之后', '以前从没调过滑块（本机记忆正好是旧默认 100 / 100 / 10）的电脑会自动跟到新默认 10px；自己调过的数值保留','团队协作面板的「自动同步」说明与底栏「同步开 / 同步关」开关联动：面板里直接显示同一个开关（点它等于点底栏开关），开关关掉时不再自动收取 / 上传（只存本机，手动「立即收取」「立即发送」仍可用），说明文字也随开关实时变化'],
    '0.6.4': ['界面改名：顶栏「分组收集」改为「快捷收录」，左侧栏「草稿暂存」「全部收集」「最终定稿」，按钮提示、弹窗标题与内置操作手册同步更新', '卡片封面更干净：不再显示左上角出图工具角标（即梦 / SD 等）和右上角「定」标记，是否定稿改看封面左下「★ 最终定稿 Rn」标记和卡片下方按钮', '内置《操作手册》同步更新到 v0.6.4，帮助窗口离线可看'],
    '0.6.3': ['团队同步的共享文件夹位置改成可配置：顶栏「参数设置」→「团队同步 · 共享文件夹」里填写，或点「选择…」用系统弹框挑文件夹', '不再写死任何共享路径；留空就是「未设置」，软件只在本机使用、不参与同步，本地功能全部照常', '保存后立刻按新位置检测：连得上就变绿「已更新」，共享里已有同事的新素材会变红提示「数据更新」点一下就收', '底栏状态行在没设置时显示「未设置共享位置 · 点此设置」，点一下直接打开设置里的这一栏'],
    '0.6.2': ['参数设置弹窗底部新增开发者信息：开发者 jimmy-白石 · 版本号 · GitHub 主页入口（点击用默认浏览器打开）', '托盘右键菜单新增「关于 PromptVault」：显示版本、开发者、联系方式与 MIT 许可，可一键访问开发者主页', '使用说明、EXE 右键属性版权栏、README 与 LICENSE 同步标注开发者 jimmy-白石（https://github.com/h270009877/）'],
    '0.6.1': ['顶栏新增「帮助」按钮：点开在独立窗口里看《操作手册》，离线内置、不联网、跟程序一起走', '手册内容自动跟着版本更新：快捷键总表、大图工具栏按钮都从源码解析生成，不怕过时', '重复点「帮助」只会把已打开的手册窗口提到最前面，不会越开越多'],
    '0.6.0': ['大图预览顶部新增悬浮工具栏：旋转（每次顺时针 90°）、裁切（拖框选区域，四角手柄可调）、缩小 / 放大 / 适合 / 1:1、另存为、OCR 识别、打开位置', '旋转与裁切只在预览里生效（库里原图不动），改完点「另存为」选位置保存；工具栏会按状态出现「还原」按钮回到原图', '缩放支持滚轮以光标为中心放大、放大后按住拖拽平移、双击图片在「适合窗口 ↔ 1:1」切换，顶部实时显示百分比', 'OCR 文字识别用 RapidOCR 离线模型（随程序内置，不联网）：识别图片里的文字并自动复制到剪贴板，点一次即可粘贴'],
  };
  export let noticeShown = false;
  export function showWhatsNew(force) {
    const items = WHATS_NEW[APP_VERSION] || [];
    if (!items.length) return false;
    if (!force) {
      if (uiPrefs.lastSeenVersion === APP_VERSION) return false;
      if (PV.selfTest) { uiPrefs.lastSeenVersion = APP_VERSION; saveUiPrefs(); return false; } // 自检不弹，避免遮挡断言
    }
    uiPrefs.lastSeenVersion = APP_VERSION;
    saveUiPrefs();
    toast(`已更新到 v${APP_VERSION}：${items.join(' · ')}`, { ms: 9000 });
    return true;
  }
  /** 数据保险：主进程从每日备份恢复后，启动时明确告诉用户 */
  export function maybeShowDataNotice() {
    if (noticeShown) return;
    const n = DB && DB.notice;
    if (!n) return;
    if (n.type === 'restored') {
      noticeShown = true;
      const extraPack = n.packFiles ? `；同时从备份快照恢复了 ${n.packFiles} 个素材包正文` : '';
      const still = n.damagedCount ? `；但仍检测到 ${n.damagedCount} 个素材包正文损坏或缺失，无法自动恢复，请从 backup 备份里手动找回` : '';
      toast(`data.json 读取失败，已自动从每日备份恢复（${n.file}）；原损坏文件已另存为 .corrupt 留档` + extraPack + still, { ms: 12000 });
      return;
    }
    if (n.type === 'damaged') {
      noticeShown = true;
      const packs = Number(n.packs) || 0, trash = Number(n.trash) || 0;
      toast(`检测到 ${Number(n.count) || packs + trash} 个素材包的正文文件损坏或丢失（主线 ${packs} 个、回收站 ${trash} 个）。为保护数据，它们暂时不能修改或删除，原文件已保留；请从数据目录的 backup 备份里恢复，其它数据仍可正常使用`, { ms: 12000 });
    }
  }

  /* ---------- v0.2.30 参数设置：素材包 / 定稿 / Inbox 暂存 行间距（本机记忆，不同步） ---------- */
  export const UI_PREF_KEY = 'pv_ui_prefs_v1';
  // v0.7.2：三项行间距默认统一为 10px
  export const UI_PREF_DEF = { gapPack: 10, gapFinal: 10, gapInbox: 10 };
  export const UI_PREF_MAX = 300;
  export const UI_PREF_FIELDS = [
    { key: 'gapPack', range: '#setGapPackRange', input: '#setGapPack', cssVar: '--gap-pack' },
    { key: 'gapFinal', range: '#setGapFinalRange', input: '#setGapFinal', cssVar: '--gap-final' },
    { key: 'gapInbox', range: '#setGapInboxRange', input: '#setGapInbox', cssVar: '--gap-inbox' },
  ];
  export let uiPrefs = Object.assign({}, UI_PREF_DEF);
  export function clampGap(v, dft) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return dft;
    return Math.max(0, Math.min(UI_PREF_MAX, n));
  }
  export function applyUiPrefs() {
    const root = document.documentElement;
    UI_PREF_FIELDS.forEach((f) => root.style.setProperty(f.cssVar, uiPrefs[f.key] + 'px'));
  }
  export function saveUiPrefs() {
    // v0.7.2 修复：只要本机落过一次盘，就记下「已经是新默认口径」的标记，
    // 否则用户主动把三项调成 100 / 100 / 10 后，下次启动会被误当成旧默认再次改回 10
    uiPrefs.gapDefaults10 = true;
    try { localStorage.setItem(UI_PREF_KEY, JSON.stringify(uiPrefs)); } catch (_) {}
  }
  export function loadUiPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(UI_PREF_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        // v0.7.2：默认行间距统一改成 10px；从没动过滑块（正好是旧默认 100 / 100 / 10）的本机记忆跟着新默认走
        const legacyDefault = !raw.gapDefaults10 && Number(raw.gapPack) === 100 && Number(raw.gapFinal) === 100 && Number(raw.gapInbox) === 10;
        UI_PREF_FIELDS.forEach((f) => { uiPrefs[f.key] = clampGap(raw[f.key], UI_PREF_DEF[f.key]); });
        // 先接上「已看过更新说明的版本」，再写回迁移结果；否则迁移这一次保存会把 lastSeenVersion 丢掉
        if (typeof raw.lastSeenVersion === 'string') uiPrefs.lastSeenVersion = raw.lastSeenVersion; // v0.3.11：上次看过更新说明的版本
        if (legacyDefault) {
          uiPrefs.gapPack = 10; uiPrefs.gapFinal = 10; uiPrefs.gapInbox = 10;
          uiPrefs.gapDefaults10 = true;
          saveUiPrefs();
        }
      }
    } catch (_) {}
    applyUiPrefs();
  }
  export function syncSettingsInputs(skip) {
    UI_PREF_FIELDS.forEach((f) => {
      const r = $(f.range), i = $(f.input);
      if (r && skip !== f.key + ':range') r.value = uiPrefs[f.key];
      if (i && skip !== f.key + ':input') i.value = uiPrefs[f.key];
    });
  }
  export function setGapPref(key, raw, from) {
    const f = UI_PREF_FIELDS.find((x) => x.key === key);
    if (!f) return;
    const v = clampGap(raw, uiPrefs[key]);
    uiPrefs[key] = v;
    applyUiPrefs();
    saveUiPrefs();
    syncSettingsInputs(key + ':' + from);
  }
  /* v0.6.2 开发者信息：设置弹窗底部版本号跟随 APP_VERSION；点 GitHub 用默认浏览器打开开发者主页 */
  export const aboutVerEl = $('#aboutVer');
  export const aboutLinkEl = $('#aboutLink');
  /* v0.8.3 主动更新检查 + v0.8.4 自动更新：结果只来自主进程归一化的公开 release 元数据；
     只有用户点击「下载并更新」并在系统确认框点「立即更新并重启」后，主进程才会下载官方 zip、
     校验 SHA-256、解压并重启替换。启动、轮询、自检都不触网。 */
  const updateCheckEl = $('#updateCheck');
  const updateStatusEl = $('#updateStatus');
  const updateInstallEl = $('#updateInstall');
  const updateCancelEl = $('#updateCancel');
  const updateDotEl = $('#updateDot');
  let updateLastResult = null;
  let updateBusy = false;
  function paintUpdateStatus(text, cls) {
    if (!updateStatusEl) return;
    updateStatusEl.textContent = text;
    updateStatusEl.classList.toggle('is-error', cls === 'error');
    if (updateCheckEl) {
      updateCheckEl.title = text;
      updateCheckEl.classList.toggle('is-available', cls === 'available');
    }
  }
  /** @param {'idle'|'available'|'busy'|'restart'} mode */
  function paintUpdateActions(mode) {
    const showInstall = mode === 'available' || mode === 'busy' || mode === 'restart';
    if (updateInstallEl) {
      updateInstallEl.hidden = !showInstall;
      updateInstallEl.disabled = mode !== 'available';
    }
    if (updateDotEl) updateDotEl.hidden = !showInstall;
    if (updateCancelEl) updateCancelEl.hidden = mode !== 'busy';
    if (updateCheckEl) updateCheckEl.disabled = mode === 'busy' || mode === 'restart';
  }
  if (updateInstallEl) updateInstallEl.addEventListener('click', async () => {
    if (updateInstallEl.disabled || updateBusy) return;
    const seen = updateLastResult;
    if (!seen || !seen.ok || seen.status !== 'available') {
      toast('请先点击「检查更新」确认有可安装的新版本', { ms: 4000 });
      return;
    }
    updateBusy = true;
    paintUpdateActions('busy');
    updateInstallEl.textContent = '准备更新…';
    paintUpdateStatus(`正在准备更新到 v${seen.latest}…`, '');
    try {
      const r = await PV.installUpdate();
      if (!r || !r.ok) {
        const code = r && r.code;
        updateBusy = false;
        updateInstallEl.textContent = `下载并更新 v${seen.latest}`;
        paintUpdateActions('available');
        if (code === 'cancelled') {
          paintUpdateStatus(`已取消更新 · 当前 v${seen.current}，可随时重新下载`, 'available');
          toast('已取消更新', { ms: 3000 });
        } else {
          const msg = (r && r.error) || '自动更新失败';
          paintUpdateStatus(msg + ' · 可稍后重试，或点「打开发布页」手动下载。', 'error');
          toast(msg + '；可稍后重试或到发布页手动下载。', { ms: 6000 });
        }
        return;
      }
      // 主进程已启动替换脚本并将在 1.5 秒后退出；脚本等退出后替换并重启
      updateInstallEl.textContent = '即将重启完成更新…';
      paintUpdateActions('restart');
      paintUpdateStatus(`更新包已就绪，软件将自动重启并更新到 v${r.version}…`, '');
    } catch (e) {
      updateBusy = false;
      updateInstallEl.textContent = `下载并更新 v${seen.latest}`;
      paintUpdateActions('available');
      const msg = '自动更新失败：' + ((e && e.message) || '未知错误');
      paintUpdateStatus(msg + ' · 可稍后重试，或点「打开发布页」手动下载。', 'error');
      toast(msg + '；不影响离线使用。', { ms: 6000 });
    }
  });
  if (updateCancelEl) updateCancelEl.addEventListener('click', async () => {
    if (!updateBusy) return;
    updateCancelEl.disabled = true;
    try { await PV.cancelUpdate(); } catch (_) {}
    updateCancelEl.disabled = false;
  });
  if (typeof PV.onUpdateProgress === 'function') {
    PV.onUpdateProgress((p) => {
      if (!p || !updateBusy) return;
      if (p.phase === 'download' && updateInstallEl) {
        const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
        updateInstallEl.textContent = `下载中 ${pct}%`;
        if (updateStatusEl) updateStatusEl.textContent = p.message || `正在下载更新包… ${pct}%`;
      } else if (p.phase === 'extract' && updateInstallEl) {
        updateInstallEl.textContent = '正在解压并检查…';
        if (updateStatusEl) updateStatusEl.textContent = p.message || '正在解压更新包…';
      } else if (p.phase === 'restart') {
        if (updateInstallEl) updateInstallEl.textContent = '即将重启完成更新…';
        paintUpdateActions('restart');
        if (updateStatusEl) updateStatusEl.textContent = p.message || '更新准备完成，即将重启…';
      } else if (p.phase === 'check' && p.message && updateStatusEl) {
        updateStatusEl.textContent = p.message;
      }
    });
  }
  if (updateCheckEl) updateCheckEl.addEventListener('click', async () => {
    if (updateCheckEl.disabled || updateBusy) return;
    if (updateLastResult && updateLastResult.ok && updateLastResult.status === 'available' && updateLastResult.releaseUrl) {
      try {
        const opened = await PV.openExternal(updateLastResult.releaseUrl);
        if (!opened || !opened.ok) toast('打不开下载页：' + ((opened && opened.error) || '未知错误'), { ms: 5000 });
      } catch (e) { toast('打不开下载页：' + ((e && e.message) || '未知错误'), { ms: 5000 }); }
      return;
    }
    updateCheckEl.disabled = true;
    updateCheckEl.textContent = '检查中…';
    paintUpdateStatus('正在只读查询 GitHub 正式发布（尚未下载任何文件）…', '');
    try {
      const r = await PV.checkUpdate();
      updateLastResult = r && r.ok ? r : null;
      if (r && r.ok && r.status === 'available') {
        paintUpdateStatus(`发现新版本 v${r.latest} · 当前 v${r.current}。点「下载并更新」会下载官方更新包、校验 SHA-256 后自动重启完成更新；也可点「打开发布页」手动下载。`, 'available');
        updateCheckEl.textContent = '打开发布页';
        if (updateInstallEl) updateInstallEl.textContent = `下载并更新 v${r.latest}`;
        paintUpdateActions('available');
      } else if (r && r.ok && r.status === 'current') {
        paintUpdateStatus(`已是最新版本 v${r.latest} · 当前 v${r.current}。`, '');
        updateCheckEl.textContent = `已是最新 v${r.latest}`;
        paintUpdateActions('idle');
      } else if (r && r.ok && r.status === 'ahead') {
        paintUpdateStatus(`当前 v${r.current} 比公开正式版 v${r.latest} 更新 · 暂无需更新。`, '');
        updateCheckEl.textContent = '已比公开版新';
        paintUpdateActions('idle');
      } else {
        paintUpdateStatus((r && r.error ? r.error : '检查失败') + ' · 可稍后重试；不影响离线使用。', 'error');
        updateCheckEl.textContent = '检查更新';
        paintUpdateActions('idle');
        toast((r && r.error ? r.error : '检查失败') + '；不影响离线使用。', { ms: 5000 });
      }
    } catch (e) {
      updateLastResult = null;
      paintUpdateStatus('检查失败：' + ((e && e.message) || '未知错误') + ' · 可稍后重试；不影响离线使用。', 'error');
      updateCheckEl.textContent = '检查更新';
      paintUpdateActions('idle');
      toast('检查更新失败：' + ((e && e.message) || '未知错误') + '；不影响离线使用。', { ms: 5000 });
    } finally {
      updateCheckEl.disabled = updateBusy === true || (updateCheckEl.textContent === '即将重启完成更新…');
    }
  });
  /* v0.6.3 团队同步 · 共享文件夹：保存（留空＝清除）/ 选择…（系统文件夹选择框，选好自动保存）/ 回车保存 */
  export async function saveSyncDir() {
    const input = $('#setSyncDir');
    const btn = $('#setSyncSave');
    if (!input || (btn && btn.disabled)) return;
    if (btn) btn.disabled = true;
    try {
      const r = await PV.syncSetDir(input.value);
      __set_syncHintSticky(''); // 这次保存有结果了，先清掉上一次的失败提示
      if (r && r.state) renderSyncState(r.state);
      if (!r || !r.ok) {
        const msg = (r && r.error) || '保存失败';
        setSyncHint(msg, 'warn', true);
        toast('共享位置没保存：' + msg, { ms: 6000 });
        return;
      }
      input.value = r.dir || '';
      if (r.changed) toast(r.dir ? '共享位置已保存' : '已清空共享位置：本机只做本地使用，不再参与团队同步');
      else if (r.dir) toast('共享位置没有变化');
    } catch (e) {
      toast('保存共享位置失败：' + ((e && e.message) || '未知错误'), { ms: 6000 });
    } finally { if (btn) btn.disabled = false; }
  }
  export const setSyncSaveBtn = $('#setSyncSave');
  export const setSyncInputEl = $('#setSyncDir');
  export const setSyncPickBtn = $('#setSyncPick');

  /* ---------- 启动 ---------- */
  export async function boot() {
    loadUiPrefs(); // 先把本机记住的行间距参数铺到 CSS 变量，再渲染列表
    $('#capModel').innerHTML = TOOL_ORDER.map((k) => `<option value="${k}">${TOOLS[k].name}</option>`).join('');
    try {
      setDB(await PV.getDB());
    } catch (e) {
      console.error('getDB failed', e);
    }
    const list = getList();
    if (list.length) selectLine(list[0].id);
    else if (DB.lines.length) selectLine(DB.lines[0].id);
    renderAll({ forceTop: true });
    appEl.classList.add('enter');
    maybeShowDataNotice();          // 今天从备份恢复过：先告诉用户
    showWhatsNew(false);            // 新版本第一次打开：提示本次更新要点（自检时自动跳过）
    refreshSyncState();
    // 就绪信号：供自检/性能基准等待真实启动完成（不再靠固定 sleep 猜时机）。
    // 放在 boot 的最后，此时首屏已渲染、事件已绑定；重载页面后标记会随新文档重新设置。
    document.documentElement.dataset.pvBooted = '1';
    window.dispatchEvent(new CustomEvent('pv:booted'));
  }

/* ---- 跨模块写入入口：ESM 导入绑定只读，其它模块通过这些函数回写本模块的 live binding ---- */
/** @param {any} v */
export function __set_hideTimer(v) { hideTimer = v; }

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initShell()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initShell() {
$('#compareGrid').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pick-final]');
    if (!b) return;
    const id = b.dataset.pickFinal;
    setDB(await PV.roundFinal(id));
    closeModal('compareMask');
    renderAll();
    const nr = roundById(id);
    if (nr) toast(`已把 R${nr.n} 设为最终定稿`);
  });
  $('#btnHide').addEventListener('click', hideWithAnim);
  $('#btnQuit').addEventListener('click', () => PV.quit());
  // 常用变量快捷条：静态条（快速捕获弹窗）填充按钮；按下时 preventDefault 保住提示词框里的选区
  $$('.var-bar[data-target]').forEach((bar) => { bar.innerHTML = varChipsHTML(); });
  document.addEventListener('mousedown', (e) => {
    if (/** @type {Element} */ (e.target).closest('.var-chip')) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    const chip = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('.var-chip'));
    if (chip) applyVarChip(chip);
  });
  document.addEventListener('click', (e) => {
    const fold = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('.fold-btn[data-fold]'));
    if (!fold) return;
    e.preventDefault();
    const id = fold.dataset.fold;
    applyPromptFold(id, !promptFoldState[id]);
  });
  syncPromptFolds();
  document.addEventListener('click', (e) => {
    const clip = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-clip]'));
    if (clip) { pasteClipInto(clip.dataset.clip); return; }
    // 快速捕获弹窗：标签栏 ✕ 移除 / 关键词点击加入或移除（编辑弹窗走 #editMask 自己的点击委托）
    const capTagEl = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('#captureMask [data-act]'));
    if (!capTagEl) return;
    if (capTagEl.dataset.act === 'tag-del') delTag('cap', capTagEl.dataset.tag);
    else if (capTagEl.dataset.act === 'kw-add') toggleKwTag('cap', capTagEl.dataset.kw);
  });
  document.addEventListener('pointerdown', (e) => {
    const h = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('.ta-resize'));
    if (!h) return;
    const ta = $('#' + h.dataset.resize);
    if (!ta) return;
    e.preventDefault();
    e.stopPropagation();
    taDrag = { h, ta, id: e.pointerId, startY: e.clientY, startH: ta.getBoundingClientRect().height, moved: false };
    try { h.setPointerCapture(e.pointerId); } catch (_) {}
    h.classList.add('dragging');
  });
  document.addEventListener('pointermove', (e) => {
    if (!taDrag || e.pointerId !== taDrag.id) return;
    const dy = e.clientY - taDrag.startY;
    if (!taDrag.moved && Math.abs(dy) < 4) return; // 小抖动不算拖动，松手仍按「单击自动贴合」处理
    taDrag.moved = true;
    const next = Math.min(TA_MAX_H, Math.max(TA_MIN_H, Math.round(taDrag.startH + dy)));
    taDrag.ta.style.minHeight = TA_MIN_H + 'px';
    taDrag.ta.style.height = next + 'px';
  });
  document.addEventListener('pointerup', endTaDrag);
  document.addEventListener('pointercancel', endTaDrag);
  document.addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase(); // v0.3.7：个别输入法/合成事件的 key 可能为空，避免调 toLowerCase 抛错
    if (e.key === 'Escape') {
      if (cardMenuFor) return closeCardMenu();
      if (!$('#imgLightbox').hidden) {
        if (lbCrop) return endLbCrop(); // v0.6.0：裁切中按 Esc 先取消裁切，不直接关大图
        return closeLightbox();
      }
      if (dlgSugOpen) return dlgSugClose(); // v0.4.10 下拉开着时 Esc 先收下拉，再按一次才关弹窗
      if (!$('#dlgMask').hidden) return closeModal('dlgMask');
      if (!$('#hotkeyMask').hidden) return closeModal('hotkeyMask');
      if (!$('#teamMask').hidden) return closeModal('teamMask'); // v0.7.0 团队协作面板
      if (!$('#tagRuleMask').hidden) return closeModal('tagRuleMask');
      if (!$('#settingsMask').hidden) return closeModal('settingsMask');
      if (!$('#collectMask').hidden) return closeModal('collectMask'); // v0.4.5：Esc 收起盒子池并暂停监听（内容保留）
      if (!$('#delMask').hidden) return closeDelDialog();
      if (!$('#editMask').hidden) return closeModal('editMask');
      if (!$('#captureMask').hidden) return closeModal('captureMask'); // v0.8.5：Esc 是明确关闭动作，可退出快速捕获（点空白仍只抖动）
      if (!$('#compareMask').hidden) return closeModal('compareMask');
      if (multiOn) return setMulti(false);
      if (state.queue) return endQueue();
      return hideWithAnim();
    }
    // v0.4.7 大图预览打开时：← → 循环翻看本轮最终图，其他单键快捷键不再触发
    // v0.6.0 追加：+ / - 缩放、0 适合窗口、1 原始像素、R 旋转、C 裁切、Enter 确认裁切（裁切中 Esc 已在上方处理）
    const lb = $('#imgLightbox');
    if (lb && !lb.hidden) {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          if (!lbCrop) lightboxStep(e.key === 'ArrowRight' ? 1 : -1);
        } else if (e.key === '+' || e.key === '=') { e.preventDefault(); lbToolAct('zoom-in'); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); lbToolAct('zoom-out'); }
        else if (e.key === '0') { e.preventDefault(); lbToolAct('fit'); }
        else if (e.key === '1') { e.preventDefault(); lbToolAct('one'); }
        else if (k === 'r') { e.preventDefault(); lbToolAct('rotate'); }
        else if (k === 'c') { e.preventDefault(); lbToolAct('crop'); }
        else if (e.key === 'Enter' && lbCrop) { e.preventDefault(); lbToolAct('crop-ok'); }
      }
      return;
    }
    // v0.4 单键快捷键：N 新建捕获、/ 聚焦搜索、1–4 切视图、F 当前条设定稿、M 多选、? 速查
    // 只在「没开弹窗、没在输入框打字、没在拆解台 / 依次粘贴」时生效；带 Ctrl / Alt 的组合键不受影响
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const te = /** @type {any} */ (e.target || {});
      const tag = String(te.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || !!te.isContentEditable;
      const anyModal = $$('.modal-mask').some((m) => !m.hidden);
      if (e.key === '?' && !typing && !anyModal) { e.preventDefault(); openHotkeys(); return; }
      if (!typing && !anyModal && state.view !== 'splitter' && !state.queue) {
        if (k === 'n') { e.preventDefault(); openCapture(); return; }
        if (e.key === '/') { e.preventDefault(); searchInput.focus(); searchInput.select(); return; }
        // F（设定稿）/ M（多选）只对画廊视图（全部素材包 / 定稿）有意义，避免在 Inbox / 回收站里误改素材
        const galleryView = state.view === 'all' || state.view === 'final';
        if (k === 'm') { if (galleryView) { e.preventDefault(); setMulti(!multiOn); } return; }
        if (k === 'f') { if (galleryView && state.lineId) { e.preventDefault(); finalizeLine(state.lineId); } return; }
        const viewKey = { '1': 'all', '2': 'final', '3': 'inbox', '4': 'trash' }[e.key];
        if (viewKey) {
          e.preventDefault();
          resetMulti();
          state.view = viewKey; state.folder = null; state.tag = null;
          renderAll({ forceTop: true });
          return;
        }
      }
    }
    if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    if ((e.ctrlKey || e.metaKey) && k === 'enter') {
      const em = $('#editMask'), cm = $('#captureMask');
      if (em && !em.hidden && ed.kw.open) { e.preventDefault(); runKwAnalyze('ed'); }
      else if (cm && !cm.hidden && cap.kw.open) { e.preventDefault(); runKwAnalyze('cap'); }
    }
    if ((e.ctrlKey || e.metaKey) && k === 'n') { e.preventDefault(); openCapture(); }
    if ((e.ctrlKey || e.metaKey) && k === 'v') {
      const em = $('#editMask');
      if (em && !em.hidden) {
        const t = /** @type {any} */ (e.target || {});
        const tag = String(t.tagName || '').toLowerCase();
        const editing = tag === 'input' || tag === 'textarea' || t.isContentEditable;
        if (!editing) { e.preventDefault(); capAddClip(ed.target, 'edit'); }
      } else {
        const mask = $('#captureMask');
        if (mask && !mask.hidden) {
          const t = /** @type {any} */ (e.target || {});
          const tag = String(t.tagName || '').toLowerCase();
          const editing = tag === 'input' || tag === 'textarea' || t.isContentEditable;
          if (!editing) { e.preventDefault(); capAddClip(state.capTarget, 'cap'); }
        }
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === 'v' && state.queue) {
      const tag = (/** @type {HTMLElement} */ (e.target).tagName || '').toLowerCase();
      if (tag === 'textarea' || tag === 'input') return;
      e.preventDefault();
      queueNext();
    }
  });
  // 剪贴板里是图片时，焦点即使停在文字框里也直接把图加进图片池（截图后 Ctrl+V 即可）
  // 编辑轮次弹窗、快速捕获弹窗都支持：贴进当前「粘贴目标」池
  // 拖文件进窗口时别让 Chromium 直接导航成打开文件；编辑弹窗的补充文件池自己处理 drop
  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });
  document.addEventListener('paste', (e) => {
    const em = $('#editMask'), cm = $('#captureMask');
    const scope = em && !em.hidden ? 'edit' : (cm && !cm.hidden ? 'cap' : null);
    if (!scope) return;
    const t = /** @type {any} */ (e.target || {});
    const tag = String(t.tagName || '').toLowerCase();
    const editing = tag === 'input' || tag === 'textarea' || t.isContentEditable;
    const cd = e.clipboardData;
    const hasImg = !!(cd && Array.from(cd.items || []).some((it) => it.type && it.type.indexOf('image/') === 0));
    if (!hasImg) {
      if (editing) return; // 纯文字照常粘进输入框
      e.preventDefault();
      capAddClip(poolTargetOf(scope), scope);
      return;
    }
    e.preventDefault();
    capAddClip(poolTargetOf(scope), scope);
  });
  PV.onUiState(onUiState);
  UI_PREF_FIELDS.forEach((f) => {
    const r = $(f.range), i = $(f.input);
    if (r) r.addEventListener('input', () => setGapPref(f.key, r.value, 'range'));
    if (i) {
      i.addEventListener('input', () => {
        if (String(i.value).trim() === '') return; // 允许先清空再重打，不强行填回
        setGapPref(f.key, i.value, 'input');
        // 超范围 / 非数字：立刻把输入框夹回 0~300，不让框里停在 999 这种无效值
        const shown = Number(i.value);
        if (!Number.isFinite(shown) || Math.round(shown) !== uiPrefs[f.key]) i.value = uiPrefs[f.key];
      });
      i.addEventListener('change', () => { i.value = uiPrefs[f.key]; });
      i.addEventListener('blur', () => { i.value = uiPrefs[f.key]; });
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } });
    }
  });
  if (aboutVerEl) aboutVerEl.textContent = 'v' + APP_VERSION;
  if (aboutLinkEl) aboutLinkEl.addEventListener('click', async () => {
    try {
      const r = await PV.openExternal('https://github.com/h270009877/');
      if (!r || !r.ok) toast('打不开开发者主页：' + ((r && r.error) || '未知错误'), { ms: 5000 });
    } catch (e) {
      toast('打不开开发者主页：' + ((e && e.message) || '未知错误'), { ms: 5000 });
    }
  });
  $('#setReset').addEventListener('click', () => {
    const seen = uiPrefs.lastSeenVersion; // 重置行间距不该顺手清掉「已看过更新说明」的版本记录
    uiPrefs = Object.assign({}, UI_PREF_DEF);
    if (seen) uiPrefs.lastSeenVersion = seen;
    applyUiPrefs();
    saveUiPrefs();
    syncSettingsInputs();
    toast('已恢复默认行间距');
  });
  if (setSyncSaveBtn) setSyncSaveBtn.addEventListener('click', saveSyncDir);
  if (setSyncInputEl) {
    setSyncInputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveSyncDir(); } });
    // 用户改了输入框：上一次的失败提示作废，提示行回到当前状态说明
    setSyncInputEl.addEventListener('input', () => { if (syncHintSticky) { __set_syncHintSticky(''); paintSyncSettings(syncStateCache); } });
  }
  if (setSyncPickBtn) setSyncPickBtn.addEventListener('click', async () => {
    if (setSyncPickBtn.disabled) return;
    setSyncPickBtn.disabled = true;
    try {
      const r = await PV.syncPickDir();
      if (!r || !r.ok) {
        if (r && r.error) toast(r.error); // 用户点「取消」：什么都不做
        return;
      }
      if (setSyncInputEl) setSyncInputEl.value = r.path || '';
      await saveSyncDir(); // 选好文件夹直接保存，不用再点一次
    } catch (e) {
      toast('打不开文件夹选择框：' + ((e && e.message) || '未知错误'));
    } finally { setSyncPickBtn.disabled = false; }
  });
  /* v0.6.1 帮助：主进程开独立窗口加载离线操作手册；已开着就提到最前面（重复点不会多开） */
  $('#btnHelp').addEventListener('click', async () => {
    const btn = $('#btnHelp');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const r = await PV.openHelp();
      if (!r || !r.ok) toast('打不开操作手册：' + ((r && r.error) || '手册文件缺失'), { ms: 6000 });
    } catch (e) {
      toast('打不开操作手册：' + ((e && e.message) || '未知错误'), { ms: 6000 });
    } finally { btn.disabled = false; }
  });
  $('#btnSettings').addEventListener('click', () => {
    syncSettingsInputs();
    // v0.6.3：每次打开设置都把当前生效的共享位置回填到输入框，并按当前状态刷新提示
    const cfg = syncStateCache || {};
    const sd = $('#setSyncDir');
    if (sd) sd.value = cfg.dir || '';
    __set_syncHintSticky('');
    paintSyncSettings(cfg);
    openSettingsTab('general');
  });
  // 自检用调试接口（仅挂在 window 上，不参与业务）
  window.__pvDebug = { showWhatsNew: (f) => showWhatsNew(f !== false), APP_VERSION, WHATS_NEW };
}

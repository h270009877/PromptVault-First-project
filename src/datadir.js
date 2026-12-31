/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* ============================================================
   PromptVault · 数据目录定位（v0.3.9）
   ------------------------------------------------------------
   目标：所有运行方式都把数据放在「软件所在工作目录\PromptVault-data」里，
   不再固定写入系统 %APPDATA% 目录。

   规则：
   - 打包运行（单文件便携 EXE / 免安装目录版）→ EXE 所在目录。
     单文件便携 EXE 每次运行会解压到系统临时目录执行，但启动器会注入
     PORTABLE_EXECUTABLE_DIR（EXE 真正所在的目录），这里优先取它。
   - 开发运行（npm start / 启动PromptVault.bat）→ 项目根目录（src 的上一级）。
   - 自检脚本（tools/test-*.js）：main.js 传入 selfTest=true，不接管，保持脚本自己的临时 userData。
   旧数据迁移（v0.3.8 及更早版本的 %APPDATA%\PromptVault 提示词库）：
   - 只有「目标目录还没有 data.json，而系统默认目录里有旧库」时才迁移；
   - 先把业务数据（data.json / library / assets / files / exports / sync-config.json /
     ball-pos.json）复制到同级的临时目录，确认 data.json 大小一致后再整目录改名就位，
     中途失败不会留下半截数据；
   - v0.5.3 起迁移只读旧目录：只复制、不改名、不写标记，绝不在程序目录外新增或改动任何文件；
     迁移成功后目标里已有 data.json，自然不会重复迁移（旧版遗留的 .pv-migrated 仍兼容跳过）。
   软件目录不可写：不再偷偷退回 %APPDATA%，返回 { ok:false }，由 main.js 弹窗提示并退出。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const DATA_DIR_NAME = 'PromptVault-data';
// 需要迁移的业务数据；Electron 自己的缓存、锁文件、日志不搬
const MIGRATE_ITEMS = ['data.json', 'library', 'assets', 'files', 'exports', 'sync-config.json', 'ball-pos.json'];
// 可选迁移：内嵌「提示词拆解」的草稿存在 Local Storage 里（体积小）；复制失败不影响整体迁移
const OPTIONAL_ITEMS = ['Local Storage'];
const MIGRATED_MARK = '.pv-migrated';

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  const t = d || new Date();
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
}

/**
 * 计算数据目录方案；不需要接管（自检脚本等）时返回 null。
 * 注意：这里不调用 app.getPath('userData')——在 Electron 里调用它会顺手把默认的
 * %APPDATA%\PromptVault 提示词库 空目录建出来，违背「数据只放软件目录」的目标。
 * @param {{isPackaged?:boolean, portableDir?:string, exeDir?:string, projectDir?:string,
 *          legacyUserData?:string, selfTest?:boolean}} opt
 * @returns {{base:string, target:string, legacy:string}|null}
 */
function planDataDir(opt) {
  const o = opt || {};
  if (o.selfTest) return null; // 自检脚本（tools/test-*.js）：不接管，保持它自己的临时 userData
  const legacy = o.legacyUserData ? path.resolve(String(o.legacyUserData)) : '';
  const baseRaw = o.isPackaged ? (o.portableDir || o.exeDir) : o.projectDir;
  if (!baseRaw) return null;
  const base = path.resolve(String(baseRaw));
  const target = path.join(base, DATA_DIR_NAME);
  if (legacy && path.resolve(target) === legacy) return null; // 本来就在默认位置
  return { base, target, legacy };
}

function probeWritable(dir) {
  const probe = path.join(dir, '.write-test-' + process.pid + '-' + Date.now());
  fs.writeFileSync(probe, 'ok');
  fs.unlinkSync(probe);
}

/** 把旧目录的业务数据搬到暂存目录，校验后整目录改名就位；成功返回 true */
function migrate(plan, legacyDb) {
  const target = plan.target;
  const staged = path.join(plan.base, DATA_DIR_NAME + '.migrating-' + process.pid + '-' + Date.now());
  try {
    fs.rmSync(staged, { recursive: true, force: true });
    fs.mkdirSync(staged, { recursive: true });
    let copied = 0;
    MIGRATE_ITEMS.forEach((name) => {
      const src = path.join(plan.legacy, name);
      if (!fs.existsSync(src)) return;
      fs.cpSync(src, path.join(staged, name), { recursive: true, force: true });
      copied++;
    });
    // 草稿等本地存储：有就顺手带上，复制失败也继续（不阻塞主数据迁移）
    OPTIONAL_ITEMS.forEach((name) => {
      const src = path.join(plan.legacy, name);
      if (!fs.existsSync(src)) return;
      try { fs.cpSync(src, path.join(staged, name), { recursive: true, force: true }); copied++; } catch (_) {}
    });
    const dstDb = path.join(staged, 'data.json');
    // 校验：data.json 必须复制到位且大小与源一致，才认为迁移完整
    if (!fs.existsSync(dstDb) || fs.statSync(dstDb).size !== fs.statSync(legacyDb).size) {
      throw new Error('verify-failed');
    }
    // 目标目录此时只可能是不含 data.json 的空壳（或残留探测文件）；非空就不覆盖，放弃迁移
    if (fs.existsSync(target)) {
      const left = fs.readdirSync(target).filter((n) => !n.startsWith('.write-test'));
      if (left.length) throw new Error('target-not-empty');
      fs.rmSync(target, { recursive: true, force: true });
    }
    fs.renameSync(staged, target);
    return copied > 0;
  } catch (err) {
    try { fs.rmSync(staged, { recursive: true, force: true }); } catch (_) {}
    try { fs.mkdirSync(target, { recursive: true }); } catch (_) {}
    return false;
  }
}

/**
 * 建好目录并（必要时）迁移旧数据。
 * @returns {{ok:boolean, target?:string, migrated?:boolean, backup?:string, error?:string, note?:string}}
 */
function prepareDataDir(plan) {
  if (!plan || !plan.target) return { ok: false, error: 'no-target' };
  const target = plan.target;
  const base = plan.base || path.dirname(target);
  // 1) 先确认软件所在目录能写（不能写就直接失败，不偷偷改用 %APPDATA%）
  try {
    fs.mkdirSync(base, { recursive: true });
    probeWritable(base);
  } catch (err) {
    return { ok: false, target, error: (err && err.message) || String(err) };
  }
  // 2) 目录本身建好并试写一次
  try {
    fs.mkdirSync(target, { recursive: true });
    probeWritable(target);
  } catch (err) {
    return { ok: false, target, error: (err && err.message) || String(err) };
  }
  // 3) 需要时从系统默认目录迁移旧数据
  let migrated = false;
  let backup = '';
  let note = '';
  try {
    const hasDb = fs.existsSync(path.join(target, 'data.json'));
    const legacyDb = plan.legacy ? path.join(plan.legacy, 'data.json') : '';
    if (hasDb || !legacyDb || !fs.existsSync(legacyDb)) {
      return { ok: true, target, migrated: false };
    }
    if (fs.existsSync(path.join(plan.legacy, MIGRATED_MARK))) {
      return { ok: true, target, migrated: false, note: 'legacy-marked' };
    }
    migrated = migrate(plan, legacyDb);
    if (!migrated) return { ok: true, target, migrated: false, note: 'migrate-failed' };
    // v0.5.3：旧目录保持原样（不改名、不写 .pv-migrated），只读取复制，程序目录外不落任何文件
    return { ok: true, target, migrated: true, backup };
  } catch (err) {
    note = (err && err.message) || String(err);
    return { ok: true, target, migrated, note };
  }
}

module.exports = { DATA_DIR_NAME, MIGRATE_ITEMS, OPTIONAL_ITEMS, MIGRATED_MARK, planDataDir, prepareDataDir, stamp };

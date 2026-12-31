/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检辅助：按 v0.3.0 库结构读取落盘数据，还原成「整库快照」（lines/rounds/assets/inbox/shares/trash/folders）
   - 旧版 v4 整库 data.json（测试夹具）原样返回
   - v5：data.json 是索引，各包详情在 library/packs/<id>/pack.json；回收站在 library/trash/<lineId>/pack.json
   仅测试脚本使用，正式软件不加载。 */
const fs = require('fs');
const path = require('path');

function readIndex(ud) {
  return JSON.parse(fs.readFileSync(path.join(ud, 'data.json'), 'utf8'));
}

function readDiskDB(ud) {
  const idx = readIndex(ud);
  if (!idx || idx.format !== 'pv-index') return idx; // v4 夹具
  const lib = path.join(ud, 'library');
  const fmap = new Map((idx.folders || []).map((f) => [f.id, f.name]));
  const folderOf = (fid) => (fid && fmap.get(fid)) || '未分类';
  const lines = [], rounds = [];
  (idx.lines || []).forEach((e) => {
    let pack = null;
    try { pack = JSON.parse(fs.readFileSync(path.join(lib, 'packs', e.id, 'pack.json'), 'utf8')); } catch (_) {}
    if (pack) {
      const line = {};
      Object.keys(pack).forEach((k) => {
        if (['format', 'version', 'folderId', 'rounds', 'assets'].includes(k)) return;
        line[k] = pack[k];
      });
      line.folder = folderOf(pack.folderId);
      lines.push(line);
      (pack.rounds || []).forEach((r) => rounds.push(r));
    } else {
      const line = Object.assign({}, e, { folder: folderOf(e.folderId) });
      lines.push(line);
    }
  });
  const trash = [];
  (idx.trash || []).forEach((t) => {
    let pack = null;
    try { pack = JSON.parse(fs.readFileSync(path.join(lib, 'trash', t.lineId, 'pack.json'), 'utf8')); } catch (_) {}
    if (!pack) return;
    const line = {};
    Object.keys(pack).forEach((k) => {
      if (['format', 'version', 'folderId', 'rounds', 'assets', 'deleted_at', 'trashId'].includes(k)) return;
      line[k] = pack[k];
    });
    line.folder = folderOf(pack.folderId);
    trash.push({ id: t.id, deleted_at: t.deleted_at, line, rounds: pack.rounds || [], shares: t.shares || [] });
  });
  return {
    version: idx.version, format: idx.format,
    folders: (idx.folders || []).map((f) => f.name),
    lines, rounds, assets: idx.assets || [], inbox: idx.inbox || [], shares: idx.shares || [], trash,
  };
}

module.exports = { readIndex, readDiskDB };

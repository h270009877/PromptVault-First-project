/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/**
 * 基线、可编辑状态与“是否原封未动”的快照工具。
 * 未改动的稿件编译时直接返回原始字符串，保证权重、空格、标点逐字不差。
 */

function editableFragment(f) {
  const out = {
    id: f.id,
    type: f.type,
    key: f.key,
    label: f.label,
    hidden: !!f.hidden,
  };
  if ("value" in f) out.value = f.value;
  if (f.type === "param") out.param = f.param;
  if (f.type === "subject") out.children = (f.children || []).map(editableChild);
  if (f.type === "childGroup") {
    out.ownerId = f.ownerId;
    out.prefix = f.prefix || "";
    out.suffix = f.suffix || "";
    out.separator = f.separator || "和";
    out.childIds = [...f.childIds];
    out.order = f.order;
    out.module = f.module || "";
  }
  return out;
}

function editableChild(c) {
  return {
    id: c.id,
    slotId: c.slotId,
    name: c.name,
    text: c.text,
    attrs: (c.attrs || []).map((a) => ({
      id: a.id,
      key: a.key,
      label: a.label,
      value: a.value,
      kind: a.kind || "text",
    })),
  };
}

export function editableState(doc) {
  return {
    mode: doc.mode,
    templateId: doc.templateId,
    addons: [...(doc.addons || [])],
    platform: doc.platform,
    joinStyle: doc.joinStyle,
    originalJoinStyle: doc.originalJoinStyle,
    negativeText: doc.negative?.text || "",
    extraParams: [...(doc.extraParams || [])],
    fragments: (doc.fragments || []).map(editableFragment),
  };
}

export function stateSignature(doc) {
  return JSON.stringify(editableState(doc));
}

/**
 * 固定“恢复原稿”的基线。
 * userOverrides 用于拆解后仍停留在原稿文本的派生设置（例如首次拆解前
 * 填写的负向词、重拆时保留的拼接规则）：它们不是片段改动，不能走
 * compiler 的 originalText 快速返回路径，否则设置会被悄悄忽略。
 */
export function freezeBaseline(doc, { userOverrides = false } = {}) {
  const state = editableState(doc);
  doc._baseline = state;
  doc._baselineSig = JSON.stringify(state);
  if (!doc.meta || typeof doc.meta !== "object") doc.meta = {};
  doc.meta.userOverrides = Boolean(userOverrides);
  return doc;
}

export function isPristine(doc) {
  if (!doc || !doc._baselineSig) return false;
  try {
    return stateSignature(doc) === doc._baselineSig;
  } catch {
    return false;
  }
}

/** 丢弃当前修改，回到刚拆解完成时（文字内容的原始值不变）。 */
export function restoreBaseline(doc) {
  const base = doc && doc._baseline;
  if (!base) return doc;
  doc.mode = base.mode;
  doc.templateId = base.templateId;
  doc.addons = [...base.addons];
  doc.platform = base.platform;
  doc.joinStyle = base.joinStyle;
  doc.originalJoinStyle = base.originalJoinStyle;
  if (!doc.negative) doc.negative = { text: "" };
  doc.negative.text = base.negativeText;
  doc.extraParams = [...base.extraParams];
  doc.fragments = JSON.parse(JSON.stringify(base.fragments));
  return doc;
}

export function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

export function cloneDoc(doc) {
  // _baseline / _baselineSig 都是纯 JSON 数据，可直接深拷贝。
  return JSON.parse(JSON.stringify(doc));
}

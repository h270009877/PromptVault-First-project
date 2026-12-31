/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/**
 * 本地草稿/历史版本的结构校验。
 * localStorage 与导入的 JSON 一样不可信：格式损坏时应当丢弃无效条目，
 * 而不是让渲染层拿到缺字段的对象后崩溃。这里只做校验，不改写数据。
 */
import { TEMPLATES, getSlot } from "./templates.js";

const PLATFORMS = new Set(["midjourney", "sd", "generic"]);
const JOIN_STYLES = new Set(["auto", "cn", "en"]);
const ORIGINAL_STYLES = new Set(["cn", "en"]);

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isString = (value) => typeof value === "string";
const isStringArray = (value) => Array.isArray(value) && value.every(isString);
const isId = (value) => typeof value === "string" && value.length > 0 && value.length <= 200;
const isTemplateId = (value) => typeof value === "string" && Object.prototype.hasOwnProperty.call(TEMPLATES, value);

function validTemplateSettings(value) {
  if (!isRecord(value)) return false;
  if (!isTemplateId(value.templateId)) return false;
  if (!Array.isArray(value.addons) || value.addons.some((id, index) =>
    !isTemplateId(id) || id === value.templateId || value.addons.indexOf(id) !== index)) return false;
  if (!PLATFORMS.has(value.platform)) return false;
  if (!JOIN_STYLES.has(value.joinStyle)) return false;
  if (!ORIGINAL_STYLES.has(value.originalJoinStyle)) return false;
  return isStringArray(value.extraParams);
}

function validAttr(attr, ids) {
  if (!isRecord(attr) || !isId(attr.id) || !isString(attr.label) || !isString(attr.value)) return false;
  if (!isString(attr.key) || (attr.kind !== undefined && !isString(attr.kind))) return false;
  if (attr.start !== undefined && !Number.isInteger(attr.start)) return false;
  if (attr.end !== undefined && !Number.isInteger(attr.end)) return false;
  if (ids.has(attr.id)) return false;
  ids.add(attr.id);
  return true;
}

function validChild(child, ids) {
  if (!isRecord(child) || !isId(child.id) || ids.has(child.id)) return false;
  if (!isString(child.slotId) || !getSlot(child.slotId)) return false;
  if (!isString(child.name) || !isString(child.text) || !Array.isArray(child.attrs)) return false;
  ids.add(child.id);
  return child.attrs.every((attr) => validAttr(attr, ids));
}

/**
 * 同时接受完整文档片段与基线里的“可编辑片段”。
 * 基线只保存编辑字段，所以 original* 一律是可选的。
 */
function validFragment(frag, ids, childIdsBySubject, { baseline = false } = {}) {
  if (!isRecord(frag) || !isId(frag.id) || ids.has(frag.id)) return false;
  if (!isString(frag.type) || (frag.hidden !== undefined && typeof frag.hidden !== "boolean")) return false;
  ids.add(frag.id);
  if (frag.type === "field") {
    return isString(frag.key) && isString(frag.label) && isString(frag.value);
  }
  if (frag.type === "param") {
    if (!isString(frag.key) || !isString(frag.label) || !isString(frag.param) || !isString(frag.value)) return false;
    return baseline || frag.originalValue === undefined || isString(frag.originalValue);
  }
  if (frag.type === "subject") {
    if (!isString(frag.label) || !isString(frag.value) || !Array.isArray(frag.children)) return false;
    const childIds = new Set();
    for (const child of frag.children) {
      if (!validChild(child, ids)) return false;
      childIds.add(child.id);
    }
    childIdsBySubject.set(frag.id, childIds);
    return true;
  }
  if (frag.type === "childGroup") {
    if (!isId(frag.ownerId) || !isString(frag.prefix) || !isString(frag.separator) || !isStringArray(frag.childIds)) return false;
    if (frag.suffix !== undefined && !isString(frag.suffix)) return false;
    if (!Number.isFinite(frag.order) || (frag.module !== undefined && !isString(frag.module))) return false;
    if (frag.childIds.some((id, index) => !isId(id) || frag.childIds.indexOf(id) !== index)) return false;
    return true;
  }
  return false;
}

function validFragmentList(fragments, { baseline = false } = {}) {
  if (!Array.isArray(fragments)) return false;
  const ids = new Set();
  const childIdsBySubject = new Map();
  for (const frag of fragments) {
    if (!validFragment(frag, ids, childIdsBySubject, { baseline })) return false;
  }
  const subjects = fragments.filter((frag) => frag.type === "subject");
  if (subjects.length > 1) return false;
  for (const frag of fragments) {
    if (frag.type !== "childGroup") continue;
    const owned = childIdsBySubject.get(frag.ownerId);
    if (!owned || frag.childIds.some((id) => !owned.has(id))) return false;
  }
  return true;
}

function validBaseline(baseline) {
  if (!validTemplateSettings(baseline)) return false;
  if (!isString(baseline.negativeText) || !isString(baseline.mode) || !["rules", "delimiters"].includes(baseline.mode)) return false;
  return validFragmentList(baseline.fragments, { baseline: true });
}

export function isValidDocument(doc) {
  try {
    if (!isRecord(doc) || doc.schema !== 1 || !isString(doc.version) || !isString(doc.originalText)) return false;
    if (!["rules", "delimiters"].includes(doc.mode) || !isTemplateId(doc.templateId)) return false;
    if (!validTemplateSettings(doc)) return false;
    if (!isRecord(doc.negative) || !isString(doc.negative.text)) return false;
    if (doc.meta !== undefined && !isRecord(doc.meta)) return false;
    if (!validFragmentList(doc.fragments)) return false;
    if (!isRecord(doc._baseline) || !validBaseline(doc._baseline)) return false;
    if (!isString(doc._baselineSig) || doc._baselineSig !== JSON.stringify(doc._baseline)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidBackup(backup) {
  if (!isRecord(backup) || !isId(backup.id) || !Number.isFinite(backup.at) || !isString(backup.reason)) return false;
  return isValidDocument(backup.doc);
}

/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/**
 * 文档变更操作（纯函数式修改传入的 doc，不涉及 DOM/历史栈）。
 * 每个操作都保持 doc.fragments = [可见字段..., 隐藏子级组..., 平台参数...] 的整洁顺序。
 */

import { uid } from "./text.js";
import { getSlot, FIELD_ACCENTS } from "./templates.js";
import { makeEmptyChild } from "./parser.js";
import { getSubject, getGroupsForSubject } from "./compiler.js";

export const PARAM_META = {
  ratio: { label: "比例", key: "param.ratio", defaultValue: "16:9" },
  style_raw: { label: "风格原片", key: "param.style_raw", defaultValue: "raw" },
  version: { label: "版本", key: "param.version", defaultValue: "6.1" },
};

export function getVisibleFragments(doc) {
  return (doc.fragments || []).filter((f) => !f.hidden && f.type !== "childGroup" && f.type !== "param");
}

export function getParamFragments(doc) {
  return (doc.fragments || []).filter((f) => f.type === "param");
}

export function reassembleFragments(doc) {
  const visible = (doc.fragments || []).filter((f) => !f.hidden && f.type !== "childGroup" && f.type !== "param");
  const hidden = (doc.fragments || []).filter((f) => f.type === "childGroup");
  const params = (doc.fragments || []).filter((f) => f.type === "param");
  doc.fragments = [...visible, ...hidden, ...params];
  return doc;
}

export function updateFieldValue(doc, fragmentId, value) {
  const frag = (doc.fragments || []).find((f) => f.id === fragmentId);
  if (!frag) return null;
  if (frag.type === "subject" || frag.type === "field" || frag.type === "param") frag.value = value;
  return frag;
}

export function deleteField(doc, fragmentId) {
  const frag = (doc.fragments || []).find((f) => f.id === fragmentId);
  if (!frag || frag.hidden || frag.type === "childGroup") return false;
  if (frag.type === "subject") {
    doc.fragments = (doc.fragments || []).filter(
      (f) => f.id !== fragmentId && !(f.type === "childGroup" && f.ownerId === fragmentId),
    );
  } else {
    doc.fragments = (doc.fragments || []).filter((f) => f.id !== fragmentId);
  }
  reassembleFragments(doc);
  return true;
}

export function reorderFields(doc, sourceId, targetId, position = "before") {
  if (!sourceId || !targetId || sourceId === targetId) return false;
  if (position !== "before" && position !== "after") return false;
  const visible = getVisibleFragments(doc);
  const fromIndex = visible.findIndex((f) => f.id === sourceId);
  if (fromIndex < 0) return false;
  const next = [...visible];
  const [moved] = next.splice(fromIndex, 1);
  let targetIndex = next.findIndex((f) => f.id === targetId);
  if (targetIndex < 0) return false;
  if (position === "after") targetIndex += 1;
  next.splice(targetIndex, 0, moved);
  if (next.every((f, index) => f.id === visible[index].id)) return false;
  const hidden = (doc.fragments || []).filter((f) => f.type === "childGroup");
  const params = (doc.fragments || []).filter((f) => f.type === "param");
  doc.fragments = [...next, ...hidden, ...params];
  return true;
}

/**
 * 新增一个普通片段。
 * @param {string} key 字段规则 key，例如 light / style / detail / plain
 * @param {string} label 展示标签，例如 光线 / 自定义片段
 */
export function addField(doc, key = "detail", label = "补充片段") {
  const frag = {
    id: uid("f"),
    type: "field",
    key: key || "detail",
    label: label || "补充片段",
    value: "",
    originalValue: "",
  };
  const visible = getVisibleFragments(doc);
  const hidden = (doc.fragments || []).filter((f) => f.type === "childGroup");
  const params = (doc.fragments || []).filter((f) => f.type === "param");
  visible.push(frag);
  doc.fragments = [...visible, ...hidden, ...params];
  return frag;
}

/** 给当前主体新增一个模板候选子元素（空描述，等待用户输入）。 */
export function addChild(doc, slotId) {
  const subject = getSubject(doc);
  const slot = getSlot(slotId);
  if (!subject || !slot) return null;
  const child = makeEmptyChild(slotId);
  if (!child) return null;
  const groups = (doc.fragments || []).filter((f) => f.type === "childGroup" && f.ownerId === subject.id);
  const maxOrder = groups.reduce((max, g) => Math.max(max, g.order), -1);
  const group = {
    id: uid("g"),
    type: "childGroup",
    key: "children",
    hidden: true,
    ownerId: subject.id,
    prefix: slot.addPrefix || "",
    suffix: "",
    separator: "和",
    childIds: [child.id],
    order: maxOrder + 1,
    module: slot.module,
  };
  if (!Array.isArray(subject.children)) subject.children = [];
  doc.fragments.push(group);
  subject.children.push(child);
  reassembleFragments(doc);
  return { child, group };
}

/** 重新按子级组顺序整理 subject.children，展示顺序和合并顺序永远一致。 */
export function rebuildSubjectChildren(doc) {
  const subject = getSubject(doc);
  if (!subject) return;
  const existing = new Map((subject.children || []).map((c) => [c.id, c]));
  const groups = getGroupsForSubject(doc, subject.id);
  // 归一化 order，避免 float 累加造成漂移。
  groups.forEach((g, index) => { g.order = index; });
  const ordered = [];
  for (const group of groups) {
    for (const id of group.childIds) {
      if (existing.has(id)) ordered.push(existing.get(id));
    }
  }
  subject.children = ordered;
}

export function deleteChild(doc, childId) {
  const subject = getSubject(doc);
  if (!subject) return false;
  const group = (doc.fragments || []).find((f) => f.type === "childGroup" && f.childIds.includes(childId));
  if (!group) return false;
  group.childIds = group.childIds.filter((id) => id !== childId);
  if (group.childIds.length === 0) {
    doc.fragments = doc.fragments.filter((f) => f.id !== group.id);
  }
  subject.children = (subject.children || []).filter((c) => c.id !== childId);
  // 删除后空组消失，其它组的相对顺序保持；重建以归一化 order。
  rebuildSubjectChildren(doc);
  reassembleFragments(doc);
  return true;
}

/**
 * 子元素排序。
 * - 同一组且组内有多个子项（例如“上衣和裤子”）：在组内换序，连接词/载体不变。
 * - 跨组：把来源子项所在的整个组移到目标组的前/后，再按组顺序重排展示。
 */
export function reorderChild(doc, sourceChildId, targetChildId, position = "before") {
  if (!sourceChildId || !targetChildId || sourceChildId === targetChildId) return false;
  if (position !== "before" && position !== "after") return false;
  const subject = getSubject(doc);
  if (!subject) return false;
  const groups = getGroupsForSubject(doc, subject.id);
  const sourceGroup = groups.find((g) => g.childIds.includes(sourceChildId));
  const targetGroup = groups.find((g) => g.childIds.includes(targetChildId));
  if (!sourceGroup || !targetGroup) return false;

  if (sourceGroup.id === targetGroup.id) {
    if (sourceGroup.childIds.length < 2) return false;
    const ids = [...sourceGroup.childIds];
    const from = ids.indexOf(sourceChildId);
    ids.splice(from, 1);
    let to = ids.indexOf(targetChildId);
    if (to < 0) return false;
    if (position === "after") to += 1;
    ids.splice(to, 0, sourceChildId);
    if (ids.every((id, index) => id === sourceGroup.childIds[index])) return false;
    sourceGroup.childIds = ids;
    rebuildSubjectChildren(doc);
    return true;
  }

  const ordered = [...groups];
  const fromIndex = ordered.indexOf(sourceGroup);
  ordered.splice(fromIndex, 1);
  let targetIndex = ordered.indexOf(targetGroup);
  if (targetIndex < 0) return false;
  if (position === "after") targetIndex += 1;
  ordered.splice(targetIndex, 0, sourceGroup);
  const previousIds = groups.flatMap((g) => g.childIds);
  const nextIds = ordered.flatMap((g) => g.childIds);
  if (nextIds.every((id, index) => id === previousIds[index])) return false;
  ordered.forEach((g, index) => { g.order = index; });
  rebuildSubjectChildren(doc);
  return true;
}

/**
 * 给属性建立文本区间。区间只是编辑游标，不进入状态签名；
 * 因此旧草稿、旧快照和已有测试都不需要迁移。
 */
function ensureAttrAnchors(child) {
  const text = String(child.text ?? "");
  let cursor = 0;
  for (const attr of child.attrs || []) {
    const value = String(attr.value ?? "");
    const anchored =
      Number.isInteger(attr.start) && Number.isInteger(attr.end) &&
      attr.start >= 0 && attr.start <= attr.end && attr.end <= text.length &&
      text.slice(attr.start, attr.end) === value;
    if (anchored) {
      if (value) cursor = Math.max(cursor, attr.end);
      continue;
    }
    if (value === "") {
      // 新子项的空白描述从文本起点开始；其它空属性的旧存档没有位置，从末尾追加。
      const at = text === "" ? 0 : Math.min(Math.max(cursor, 0), text.length);
      attr.start = at;
      attr.end = at;
      continue;
    }
    let index = text.indexOf(value, cursor);
    if (index < 0) index = text.indexOf(value);
    if (index < 0) {
      // 找不到旧值的旧草稿：不伪造锚点，继续走原来的追加分支。
      delete attr.start;
      delete attr.end;
      continue;
    }
    attr.start = index;
    attr.end = index + value.length;
    cursor = Math.max(cursor, attr.end);
  }
}

/**
 * 修改子元素的属性（颜色/材质/款式/状态…）。
 * 属性是 child.text 上的一个可替换子串；锚点让清空后重填仍回到原位，
 * 也会在同一次编辑里平移其它属性的位置。
 */
export function editChildAttr(doc, childId, attrId, newValue) {
  const subject = getSubject(doc);
  if (!subject) return null;
  const child = (subject.children || []).find((c) => c.id === childId);
  if (!child) return null;
  const attr = (child.attrs || []).find((a) => a.id === attrId);
  if (!attr) return null;
  ensureAttrAnchors(child);
  const oldValue = String(attr.value ?? "");
  const replacement = String(newValue ?? "");
  if (oldValue === replacement) return child;

  let text = String(child.text ?? "");
  let start = attr.start;
  let end = attr.end;
  const hasAnchor =
    Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start &&
    end <= text.length && text.slice(start, end) === oldValue;
  if (!hasAnchor) start = end = text.indexOf(oldValue);
  if (start < 0) {
    if (!replacement) {
      attr.value = "";
      return child;
    }
    start = end = text.length;
  }
  const delta = replacement.length - (end - start);
  text = text.slice(0, start) + replacement + text.slice(end);
  for (const other of child.attrs || []) {
    if (other === attr || !Number.isInteger(other.start) || !Number.isInteger(other.end)) continue;
    if (other.start >= end) {
      other.start += delta;
      other.end += delta;
    } else if (other.start >= start && other.end > start) {
      // 异常的重叠旧数据无法可靠平移，丢弃锚点，下次编辑重新定位。
      delete other.start;
      delete other.end;
    }
  }
  attr.start = start;
  attr.end = start + replacement.length;
  attr.value = replacement;
  child.text = text;
  return child;
}

export function setPlatform(doc, platform) {
  if (!["midjourney", "sd", "generic"].includes(platform)) return false;
  doc.platform = platform;
  return true;
}

export function toggleParam(doc, param) {
  if (doc.platform !== "midjourney") return false;
  const meta = PARAM_META[param];
  if (!meta) return false;
  const existing = (doc.fragments || []).find((f) => f.type === "param" && f.param === param);
  if (existing) {
    doc.fragments = doc.fragments.filter((f) => f.id !== existing.id);
    return false;
  }
  doc.fragments.push({
    id: uid("f"),
    type: "param",
    key: meta.key,
    label: meta.label,
    param,
    value: meta.defaultValue,
    originalValue: "",
  });
  reassembleFragments(doc);
  return true;
}

export function setJoinStyle(doc, style) {
  if (!["auto", "cn", "en"].includes(style)) return false;
  doc.joinStyle = style;
  return true;
}

export function setNegativeText(doc, text) {
  if (!doc.negative) doc.negative = { text: "" };
  doc.negative.text = String(text ?? "");
  return doc.negative.text;
}

/** 界面用：字段标签的色系 class。 */
export function accentFor(key) {
  return FIELD_ACCENTS[key] || "plain";
}

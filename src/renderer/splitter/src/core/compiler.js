/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/**
 * 合并器：遍历片段顺序，把主体子级按载体骨架回填，再按平台规则追加参数。
 */

import { joinSeparator, bracketReport, countChars } from "./text.js";
import { isPristine } from "./snapshot.js";
import { normalizeNegativeForMidjourney } from "./parser.js";

export function resolveJoinStyle(doc) {
  return doc.joinStyle === "auto" ? doc.originalJoinStyle || "cn" : doc.joinStyle;
}

export function getSubject(doc) {
  return (doc.fragments || []).find((f) => f.type === "subject" && !f.hidden) || null;
}

export function getChildById(doc, childId) {
  for (const f of doc.fragments || []) {
    if (f.type === "subject") {
      const child = (f.children || []).find((c) => c.id === childId);
      if (child) return child;
    }
  }
  return null;
}

export function getGroupForChild(doc, childId) {
  return (doc.fragments || []).find((f) => f.type === "childGroup" && f.childIds.includes(childId)) || null;
}

export function getGroupsForSubject(doc, subjectId, { sorted = true } = {}) {
  const groups = (doc.fragments || []).filter((f) => f.type === "childGroup" && f.ownerId === subjectId);
  return sorted ? groups.sort((a, b) => a.order - b.order) : groups;
}

/** 单个子元素参与合并的文本（来自可编辑的 child.text，属性只是它的子串视图）。 */
export function renderChildText(child) {
  return String(child && child.text !== undefined ? child.text : "").trim();
}

/** 子级组渲染：前缀 + 子项(按组内顺序，用连接词分隔) + 后缀；空子项被跳过。 */
export function renderChildGroup(doc, group) {
  const children = (group.childIds || [])
    .map((id) => getChildById(doc, id))
    .filter(Boolean)
    .map((c) => ({ child: c, text: renderChildText(c) }))
    .filter((x) => x.text.length > 0);
  if (!children.length) return "";
  const core = children.map((x) => x.text).join(group.separator || "和");
  return `${group.prefix || ""}${core}${group.suffix || ""}`;
}

/** 主体组渲染：主体文字 + 按原顺序回填的子级组，用当前拼接逗号连接。 */
export function renderSubject(doc, subject, separator = joinSeparator(resolveJoinStyle(doc))) {
  const chunks = [];
  const base = String(subject.value || "").trim();
  if (base) chunks.push(base);
  const groups = getGroupsForSubject(doc, subject.id);
  for (const group of groups) {
    const text = renderChildGroup(doc, group).trim();
    if (text) chunks.push(text);
  }
  return chunks.join(separator);
}

function normalizeParamValue(value) {
  return String(value || "").trim();
}

/**
 * 编译文档。
 * - 原封未动：直接返回 originalText，保证和原文逐字一致。
 * - 有改动：所有普通片段按顺序 join；主体子级先回填；最后按平台规则追加参数。
 */
export function compilePrompt(doc) {
  if (!doc) {
    return {
      positive: "", base: "", args: [], negativeMode: "none", negativeText: "", negative: "",
      stats: {
        fieldCount: 0, childCount: 0, paramCount: 0, emptyFields: 0, emptyChildren: 0, charCount: 0,
        visibleFields: 0, totalChildren: 0, declaredParams: 0,
      },
      pristine: false, separator: "，", checks: [], bracket: { balanced: true, pairs: 0 }, dupSeparator: false,
    };
  }
  const baselinePristine = isPristine(doc);
  // 片段与原稿相同，但用户另加了负向词/拼接规则时仍需应用这些设置。
  // 如果只是新增了尾部参数（拼接符仍沿用原文、原文也没有旧 --no），
  // 正向下半句继续使用原文，避免把「一位留着长发的女子」这类
  // 内联修饰重排成等价但不同的句式。
  const pristine = baselinePristine && !doc.meta?.userOverrides;
  const style = resolveJoinStyle(doc);
  const separator = joinSeparator(style);
  const originalHasNegative = /(^|[ \t\r\n，,；;、])--no(?=\s)/i.test(doc.originalText || "");
  const rawWithDerivedSettings = baselinePristine && Boolean(doc.meta?.userOverrides)
    && style === (doc.originalJoinStyle || "cn") && !originalHasNegative;
  const useOriginalBase = baselinePristine && (!doc.meta?.userOverrides || rawWithDerivedSettings);
  const visibleFragments = (doc.fragments || []).filter((f) => !f.hidden && f.type !== "childGroup" && f.type !== "param");
  const textParts = [];
  let fieldCount = 0;
  let emptyFields = 0;
  for (const frag of visibleFragments) {
    let value = "";
    if (frag.type === "subject") value = renderSubject(doc, frag, separator);
    else value = String(frag.value || "").trim();
    if (value) {
      fieldCount += 1;
      textParts.push(value);
    } else {
      emptyFields += 1;
    }
  }

  // 子项统计
  const allChildren = [];
  for (const frag of doc.fragments || []) {
    if (frag.type === "subject") allChildren.push(...(frag.children || []));
  }
  let childCount = 0;
  let emptyChildren = 0;
  for (const child of allChildren) {
    if (renderChildText(child)) childCount += 1;
    else emptyChildren += 1;
  }

  const negativeText = String(doc.negative?.text || "").trim();
  const positiveBase = textParts.join(separator);
  const args = [];
  if (doc.platform === "midjourney") {
    for (const frag of doc.fragments || []) {
      if (frag.type !== "param" || frag.hidden) continue;
      const value = normalizeParamValue(frag.value);
      if (!value) continue;
      if (frag.param === "ratio") args.push(`--ar ${value}`);
      else if (frag.param === "style_raw") args.push(`--style ${value}`);
      else if (frag.param === "version") args.push(`--v ${value}`);
    }
    if (negativeText) args.push(`--no ${normalizeNegativeForMidjourney(negativeText)}`);
    for (const raw of doc.extraParams || []) {
      const value = String(raw || "").trim();
      if (value) args.push(value);
    }
  }
  let positive;
  if (useOriginalBase) {
    positive = doc.originalText;
    if (rawWithDerivedSettings && doc.platform === "midjourney" && negativeText) {
      positive += ` --no ${normalizeNegativeForMidjourney(negativeText)}`;
    }
  } else {
    positive = [positiveBase, ...args].filter(Boolean).join(" ");
  }

  let negativeMode = "none";
  let negativeOutput = "";
  if (negativeText) {
    if (doc.platform === "midjourney") negativeMode = "inline";
    else if (doc.platform === "sd") {
      negativeMode = "separate";
      negativeOutput = negativeText;
    } else {
      negativeMode = "unsupported";
      negativeOutput = negativeText;
    }
  }

  const bracket = bracketReport(positive);
  const dupSeparator = /[，,]\s*[，,]/.test(positive) || /[；;]\s*[；;]/.test(positive);
  const checks = [];
  if (pristine) checks.push({ status: "ok", text: "与原稿逐字一致，未改动任何字符" });
  else if (fieldCount === 0 && args.length === 0) checks.push({ status: "warn", text: "还没有可合并的内容" });
  else checks.push({ status: "ok", text: "已按片段顺序重新合并" });

  if (allChildren.length > 0 && emptyChildren === 0) {
    checks.push({ status: "ok", text: `${childCount} 个子项已回填，没有重复追加` });
  } else if (childCount > 0) {
    checks.push({ status: "warn", text: `${emptyChildren} 个空子项已跳过` });
  }

  if (emptyFields > 0) checks.push({ status: "warn", text: `${emptyFields} 个空白片段已跳过` });
  if (bracket.balanced) checks.push({ status: "ok", text: bracket.pairs > 0 ? "括号权重与标签已配对保护" : "平台参数与标点已保留" });
  else checks.push({ status: "warn", text: "检测到括号或尖括号不配对，请检查权重标签" });
  if (dupSeparator) checks.push({ status: "warn", text: "发现重复的逗号分隔，请检查片段末尾标点" });
  if (negativeMode === "unsupported") checks.push({ status: "warn", text: "当前平台没有标准负向语法，负向内容没有拼进正向" });
  if (pristine && allChildren.length === 0 && visibleFragments.length > 0) {
    // 原文本身如此时不额外警告。
  }

  return {
    positive,
    base: positiveBase,
    args,
    negativeMode,
    negativeText: negativeOutput,
    negative: negativeText,
    stats: {
      fieldCount,
      childCount,
      paramCount: doc.platform === "midjourney" ? args.length : 0,
      emptyFields,
      emptyChildren,
      charCount: countChars(positive),
      visibleFields: visibleFragments.length,
      totalChildren: allChildren.length,
      declaredParams: (doc.fragments || []).filter((f) => f.type === "param").length,
    },
    pristine,
    baselinePristine,
    separator,
    checks,
    bracket,
    dupSeparator,
  };
}

/** 界面用的小工具：当前平台实际生效的参数数量等。 */
export function getParamFragment(doc, param) {
  return (doc.fragments || []).find((f) => f.type === "param" && f.param === param) || null;
}

export function hasNegative(doc) {
  return Boolean(doc && doc.negative && String(doc.negative.text || "").trim());
}

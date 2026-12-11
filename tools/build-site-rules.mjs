#!/usr/bin/env node
/**
 * 从参考扩展（沉浸式翻译 1.35.x）的 default_config.json 生成站点规则数据。
 *
 * 用法：
 *   node tools/build-site-rules.mjs /path/to/reference/extension/default_config.json
 *   LIT_REFERENCE_CONFIG=/path/to/default_config.json node tools/build-site-rules.mjs
 *
 * 生成结果：src/shared/site-rules.data.js
 * 只保留本扩展能执行的字段，参考项目本身不会被修改。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
const configPath = process.argv[2] || process.env.LIT_REFERENCE_CONFIG || "";
const outputPath = path.join(projectRoot, "src/shared/site-rules.data.js");

if (!configPath) {
  console.error(
    "请提供参考扩展的 default_config.json 路径：\n" +
      "  node tools/build-site-rules.mjs /path/to/default_config.json\n" +
      "  LIT_REFERENCE_CONFIG=/path/to/default_config.json node tools/build-site-rules.mjs"
  );
  process.exit(1);
}

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const general = config.generalRule || {};
const rules = Object.values(config.rules || {});

const LIST_FIELDS = [
  "matches",
  "excludeMatches",
  "selectors",
  "additionalSelectors",
  "extraBlockSelectors",
  "extraInlineSelectors",
  "additionalInlineSelectors",
  "excludeSelectors",
  "additionalExcludeSelectors",
  "stayOriginalSelectors",
  "additionalStayOriginalSelectors",
  "injectedCss",
  "excludeTags",
  "selectorMatches"
];

const NUMBER_FIELDS = [
  "blockMinTextCount",
  "blockMinWordCount",
  "paragraphMinTextCount",
  "paragraphMinWordCount",
  "urlChangeDelay"
];

const BOOLEAN_FIELDS = ["isTranslateTitle", "observeUrlChange"];

function toList(value) {
  if (value === undefined || value === null || value === "") return [];
  if (Array.isArray(value)) return value.flatMap(toList);
  if (typeof value === "string" || typeof value === "number") return [String(value)];
  return [];
}

function parseSuffix(suffix) {
  // 返回 { op, version } 或 null
  if (!suffix) return { op: "base", version: "" };
  let match = suffix.match(/^\.(add|remove|replace)(?:_v)?\.\[([^\]]+)\]$/) ||
    suffix.match(/^\.(add|remove|replace)\.([^.[\]]+)$/);
  if (match) return { op: match[1], version: match[2] };
  match = suffix.match(/^\.(add|remove|replace)$/);
  if (match) return { op: match[1], version: "" };
  return null;
}

function compareVersion(a, b) {
  const pa = String(a).split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function mergeListField(rule, field, currentVersion) {
  let result = [];
  let replaced = false;

  for (const key of Object.keys(rule)) {
    if (key !== field && !key.startsWith(`${field}.`)) continue;
    const suffix = key.slice(field.length);
    const parsed = parseSuffix(suffix);
    if (!parsed) continue;
    if (parsed.version && compareVersion(parsed.version, currentVersion) > 0) continue;

    const values = toList(rule[key]);
    if (parsed.op === "base" || parsed.op === "replace") {
      result = values;
      replaced = true;
    } else if (parsed.op === "add") {
      result = result.concat(values);
    } else if (parsed.op === "remove") {
      const removeSet = new Set(values);
      result = result.filter((item) => !removeSet.has(item));
    }
  }

  const seen = new Set();
  return result.filter((item) => {
    const value = String(item).trim();
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function mergeNumberField(rule, field, currentVersion) {
  let result;
  for (const key of Object.keys(rule)) {
    if (key !== field && !key.startsWith(`${field}.`)) continue;
    const parsed = parseSuffix(key.slice(field.length));
    if (!parsed || (parsed.version && compareVersion(parsed.version, currentVersion) > 0)) continue;
    const value = rule[key];
    if (typeof value === "number" && Number.isFinite(value)) result = value;
  }
  return result;
}

function mergeBooleanField(rule, field, currentVersion) {
  let result;
  for (const key of Object.keys(rule)) {
    if (key !== field && !key.startsWith(`${field}.`)) continue;
    const parsed = parseSuffix(key.slice(field.length));
    if (!parsed || (parsed.version && compareVersion(parsed.version, currentVersion) > 0)) continue;
    if (typeof rule[key] === "boolean") result = rule[key];
  }
  return result;
}

function mergeGlobalStyles(rule, currentVersion) {
  let result = [];
  for (const key of Object.keys(rule)) {
    if (key !== "globalStyles" && !key.startsWith("globalStyles.")) continue;
    const parsed = parseSuffix(key.slice("globalStyles".length));
    if (!parsed || (parsed.version && compareVersion(parsed.version, currentVersion) > 0)) continue;
    const value = rule[key];
    const cssList = [];
    if (Array.isArray(value)) {
      cssList.push(...value.map((item) => String(item || "").trim()).filter(Boolean));
    } else if (typeof value === "string") {
      if (value.trim()) cssList.push(value.trim());
    } else if (value && typeof value === "object") {
      for (const [selector, css] of Object.entries(value)) {
        if (typeof css === "string" && selector.trim() && css.trim()) {
          cssList.push(`${selector.trim()} { ${css.trim()} }`);
        }
      }
    }
    if (parsed.op === "base" || parsed.op === "replace") result = cssList;
    else if (parsed.op === "add") result = result.concat(cssList);
  }
  return Array.from(new Set(result));
}

function mergeSubtitleRule(rule, currentVersion) {
  let merged = null;
  for (const key of Object.keys(rule)) {
    if (key !== "subtitleRule" && !key.startsWith("subtitleRule.")) continue;
    const parsed = parseSuffix(key.slice("subtitleRule".length));
    if (!parsed || (parsed.version && compareVersion(parsed.version, currentVersion) > 0)) continue;
    const value = rule[key];
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    if (!merged) merged = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      if (Array.isArray(childValue) && Array.isArray(merged[childKey])) {
        merged[childKey] = merged[childKey].concat(childValue);
      } else if (
        childValue &&
        typeof childValue === "object" &&
        !Array.isArray(childValue) &&
        merged[childKey] &&
        typeof merged[childKey] === "object" &&
        !Array.isArray(merged[childKey])
      ) {
        merged[childKey] = { ...merged[childKey], ...childValue };
      } else {
        merged[childKey] = childValue;
      }
    }
  }
  if (!merged) return null;

  const sub = {
    type: merged.type || "",
    hookType: merged.hookType || "",
    subtitleUrlRegExp: merged.subtitleUrlRegExp || "",
    translateSelectors: toList(merged.translateSelectors),
    videoPlayerSelector: merged.videoPlayerSelector || "",
    videoSelector: merged.videoSelector || "",
    loadingContainerSelector: merged.loadingContainerSelector || "",
    captionContainerSelector: merged.captionContainerSelector || "",
    captionWindowSelector: merged.captionWindowSelector || "",
    filterAmbientSoundsRegexForNormalSubtitle:
      merged.filterAmbientSoundsRegexForNormalSubtitle || "",
    translationOnlyPattern: toList(merged.translationOnlyPattern),
    liveSubtitleRule: null
  };

  if (merged.liveSubtitleRule && typeof merged.liveSubtitleRule === "object") {
    sub.liveSubtitleRule = {
      containerSelector: merged.liveSubtitleRule.containerSelector || "",
      reportSelector: merged.liveSubtitleRule.reportSelector || "",
      textSelectors: toList(merged.liveSubtitleRule.textSelectors),
      mutationChangeDelay: merged.liveSubtitleRule.mutationChangeDelay || 0
    };
  }

  return sub;
}

// 参考配置的 latestVersion 不在配置里，这里按备份版本固定为 1.35.4。
const currentVersion = process.env.REFERENCE_VERSION || "1.35.4";

const output = [];
for (const rule of rules) {
  const matches = mergeListField(rule, "matches", currentVersion);
  const selectorMatches = mergeListField(rule, "selectorMatches", currentVersion);
  if (!matches.length && !selectorMatches.length) continue;

  const selectors = mergeListField(rule, "selectors", currentVersion);
  const additionalSelectors = mergeListField(rule, "additionalSelectors", currentVersion);
  const atomicBlockSelectors = mergeListField(rule, "atomicBlockSelectors", currentVersion);
  const extraBlockSelectors = [
    ...mergeListField(rule, "extraBlockSelectors", currentVersion),
    ...atomicBlockSelectors
  ];
  const inlineSelectors = [
    ...mergeListField(rule, "extraInlineSelectors", currentVersion),
    ...mergeListField(rule, "additionalInlineSelectors", currentVersion)
  ];
  const excludeSelectors = [
    ...mergeListField(rule, "excludeSelectors", currentVersion),
    ...mergeListField(rule, "additionalExcludeSelectors", currentVersion),
    ...mergeListField(rule, "mutationExcludeSelectors", currentVersion)
  ];
  const stayOriginalSelectors = [
    ...mergeListField(rule, "stayOriginalSelectors", currentVersion),
    ...mergeListField(rule, "additionalStayOriginalSelectors", currentVersion),
    ...mergeListField(rule, "stayOriginalTags", currentVersion)
  ];
  const injectedCss = [
    ...mergeListField(rule, "injectedCss", currentVersion),
    ...mergeGlobalStyles(rule, currentVersion)
  ];

  const generalTags = new Set(toList(general.excludeTags));
  for (const tag of toList(general.additionalExcludeTags)) generalTags.add(tag);
  const excludeTags = new Set(generalTags);
  for (const tag of mergeListField(rule, "excludeTags", currentVersion)) {
    excludeTags.add(tag);
  }
  const removeTags = new Set();
  for (const key of Object.keys(rule)) {
    if (!key.startsWith("excludeTags.")) continue;
    const parsed = parseSuffix(key.slice("excludeTags".length));
    if (!parsed || parsed.op !== "remove") continue;
    if (parsed.version && compareVersion(parsed.version, currentVersion) > 0) continue;
    for (const tag of toList(rule[key])) removeTags.add(tag);
  }
  for (const tag of removeTags) excludeTags.delete(tag);
  const tagsChanged =
    excludeTags.size !== generalTags.size ||
    Array.from(excludeTags).some((tag) => !generalTags.has(tag));

  const item = {
    id: String(rule.id || "").trim() || `rule-${output.length}`,
    matches,
    excludeMatches: mergeListField(rule, "excludeMatches", currentVersion),
    selectors: [...selectors, ...additionalSelectors],
    extraBlockSelectors,
    inlineSelectors,
    excludeSelectors,
    stayOriginalSelectors,
    injectedCss
  };
  if (tagsChanged) item.excludeTags = Array.from(excludeTags);

  for (const field of NUMBER_FIELDS) {
    const value = mergeNumberField(rule, field, currentVersion);
    if (value !== undefined) item[field] = value;
  }
  for (const field of BOOLEAN_FIELDS) {
    const value = mergeBooleanField(rule, field, currentVersion);
    if (value !== undefined) item[field] = value;
  }
  if (selectorMatches.length) item.selectorMatches = selectorMatches;

  const subtitleRule = mergeSubtitleRule(rule, currentVersion);
  if (subtitleRule && subtitleRule.type) item.subtitleRule = subtitleRule;

  // 丢弃完全无用的规则，减少体积。
  const useful =
    item.selectors.length ||
    item.extraBlockSelectors.length ||
    item.inlineSelectors.length ||
    item.excludeSelectors.length ||
    item.stayOriginalSelectors.length ||
    item.injectedCss.length ||
    item.subtitleRule ||
    item.excludeTags ||
    item.isTranslateTitle ||
    item.urlChangeDelay !== undefined ||
    item.observeUrlChange !== undefined ||
    item.blockMinTextCount !== undefined ||
    item.blockMinWordCount !== undefined ||
    item.paragraphMinTextCount !== undefined ||
    item.paragraphMinWordCount !== undefined;
  if (!useful) continue;

  output.push(item);
}

output.sort((a, b) => a.id.localeCompare(b.id));

const header = `/* eslint-disable */
/* 由 tools/build-site-rules.mjs 从沉浸式翻译 1.35.4 的 default_config.json 生成，请勿手工修改。 */
/* matched rules: ${output.length} */
`;
const body = `globalThis.LIT_SITE_RULES = ${JSON.stringify(output)};\n`;

fs.writeFileSync(outputPath, header + body, "utf8");
const size = fs.statSync(outputPath).size;
console.log(`wrote ${output.length} rules, ${(size / 1024).toFixed(1)} KiB -> ${outputPath}`);

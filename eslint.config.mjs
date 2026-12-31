/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
// ESLint 扁平配置（flat config，ESLint 10）
// 运行：npm run lint（检查 src/**、tools/**、配置文件）
//   - src/*.js           主进程、预加载脚本与公共模块：Node + Electron 环境，CommonJS
//   - src/renderer/*.js  渲染层：无打包器的浏览器脚本（普通 <script>，不能用 import）
//   - tools/**           自检脚本与工具：Node 环境（.mjs 为 ES Module，.js 为 CommonJS）
import js from '@eslint/js';
import globals from 'globals';

// 历史代码成立的宽松规则：不阻挡 lint，但保留对真实错误的检查
const sharedRules = {
  'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  // 以下规则在界面/测试脚本中大量属于有意写法，不视为问题
  'no-control-regex': 'off',
  'no-useless-escape': 'off',
  'no-prototype-builtins': 'off',
  'no-case-declarations': 'off',
  'no-cond-assign': 'off',
  'no-fallthrough': 'off',
  'no-inner-declarations': 'off',
  'no-constant-condition': 'off',
  'no-self-assign': 'off',
  'no-useless-assignment': 'off',
  'no-redeclare': ['error', { builtinGlobals: false }],
};

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'PromptVault-data/**',
      'preview/**',
      'assets/**',
      'tools/_run-all.log',
    ],
  },
  js.configs.recommended,
  // 主进程、预加载脚本与公共模块
  {
    files: ['src/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: sharedRules,
  },
  // 渲染层：浏览器普通脚本（无打包器，无 import/export）
  // collect-core.js / keywords.js / search-core.js 末尾带 `if (typeof module !== 'undefined') module.exports = ...`
  // 以便 Node 单测直接 require，所以这里同时放行 module / exports / require
  {
    files: ['src/renderer/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser, module: 'writable', exports: 'writable', require: 'readonly' },
    },
    rules: sharedRules,
  },
  // 内嵌「提示词拆解」页面：浏览器 ES Module（import / export，无构建步骤）
  {
    files: ['src/renderer/splitter/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: sharedRules,
  },
  // 自检脚本与工具（CommonJS）
  {
    files: ['tools/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: sharedRules,
  },
  // 自检脚本与工具（ES Module）
  {
    files: ['tools/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: sharedRules,
  },
];

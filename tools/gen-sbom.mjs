#!/usr/bin/env node
/* 生成可复现的 CycloneDX 1.5 SBOM（只读 package.json / package-lock.json，不联网、不新增依赖）
 *   node tools/gen-sbom.mjs          → 写 docs/sbom.cdx.json
 *   node tools/gen-sbom.mjs --check  → 校验已提交的 SBOM 与锁文件一致（CI 用）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'sbom.cdx.json');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
const packages = lock.packages || {};
const check = process.argv.includes('--check');

function packageName(key) {
  const marker = 'node_modules/';
  const normalized = key.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf(marker);
  return normalized.slice(idx + marker.length);
}

/** 从 lockfile 的安装路径出发，按 Node 的 node_modules 冒泡规则解析依赖目标。 */
function resolveDep(fromKey, name) {
  let base = fromKey;
  for (;;) {
    const candidate = (base ? base + '/' : '') + 'node_modules/' + name;
    if (packages[candidate]) return candidate;
    if (!base) return null;
    const idx = base.lastIndexOf('/node_modules/');
    base = idx === -1 ? '' : base.slice(0, idx);
  }
}

function licenseEntry(raw) {
  const license = String(raw || 'UNKNOWN').trim();
  if (/\(|\)|\s(AND|OR|WITH)\s/i.test(license)) return { expression: license };
  // clipper-lib 的 package.json 简写为 BSL，SPDX 正式 ID 是 BSL-1.0；其余单 ID 原样输出。
  const normalized = license === 'BSL' ? 'BSL-1.0' : license;
  const known = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'BSL-1.0', 'LGPL-3.0-or-later']);
  if (known.has(normalized)) return { license: { id: normalized } };
  if (/^[A-Za-z0-9.+-]+$/.test(license) && license !== 'UNKNOWN') return { license: { id: license } };
  return { license: { name: license } };
}

function hashes(integrity) {
  const out = [];
  for (const part of String(integrity || '').split(/\s+/).filter(Boolean)) {
    const m = /^(sha512|sha384|sha256|sha1|md5)-([A-Za-z0-9+/=]+)$/.exec(part);
    if (!m) continue;
    const alg = { sha512: 'SHA-512', sha384: 'SHA-384', sha256: 'SHA-256', sha1: 'SHA-1', md5: 'MD5' }[m[1]];
    out.push({ alg, content: Buffer.from(m[2], 'base64').toString('hex') });
  }
  return out;
}

// 运行时交付物 = lockfile 中非纯 dev 的包（含平台可选的二进制包）。
const prodKeys = Object.keys(packages).filter((k) => k && !packages[k].dev).sort();
const prodSet = new Set(prodKeys);
const components = prodKeys.map((key) => {
  const v = packages[key];
  const name = packageName(key);
  const version = v.version || '0.0.0';
  const c = {
    type: 'library',
    'bom-ref': key,
    name,
    version,
    scope: v.optional ? 'optional' : 'required',
    licenses: [licenseEntry(v.license)],
    purl: `pkg:npm/${name.startsWith('@') ? name.replace('/', '%2F') : encodeURIComponent(name)}@${encodeURIComponent(version)}`,
    externalReferences: v.resolved ? [{ type: 'distribution', url: String(v.resolved) }] : [],
    properties: [{ name: 'promptvault:installPath', value: key }],
  };
  const hs = hashes(v.integrity);
  if (hs.length) c.hashes = hs;
  return c;
});

// CycloneDX dependencies 图：根 → 直接生产依赖，各包 → 实际解析到的生产依赖。
const dependencies = [];
const rootDependsOn = [];
for (const name of Object.keys(pkg.dependencies || {}).sort()) {
  const target = resolveDep('', name);
  if (!target) throw new Error(`SBOM: 生产依赖 ${name} 在 package-lock.json 中没有安装项`);
  rootDependsOn.push(target);
}
dependencies.push({ ref: 'prompt-vault@' + pkg.version, dependsOn: rootDependsOn });
const missingOptional = [];
for (const key of prodKeys) {
  const v = packages[key];
  const targets = new Set();
  for (const name of [...Object.keys(v.dependencies || {}), ...Object.keys(v.optionalDependencies || {})].sort()) {
    const target = resolveDep(key, name);
    if (target && prodSet.has(target)) targets.add(target);
    else if (!(v.optionalDependencies && Object.prototype.hasOwnProperty.call(v.optionalDependencies, name))) {
      missingOptional.push(`${key} → ${name}`);
    }
  }
  dependencies.push({ ref: key, dependsOn: [...targets].sort() });
}
if (missingOptional.length) {
  // lockfile 在不同平台会裁掉部分可选二进制；必需依赖解析不到说明锁文件坏了。
  throw new Error('SBOM: 必需依赖解析失败：\n' + missingOptional.join('\n'));
}

const bom = {
  $schema: 'http://cyclonedx.org/schema/bom-1.5.schema.json',
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: '',
  version: 1,
  metadata: {
    tools: { components: [{ type: 'application', name: 'prompt-vault-sbom-generator', version: '1.0.0' }] },
    component: {
      type: 'application',
      'bom-ref': 'prompt-vault@' + pkg.version,
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      licenses: [{ license: { id: pkg.license || 'MIT' } }],
      purl: `pkg:npm/${pkg.name}@${pkg.version}`,
    },
    properties: [
      { name: 'promptvault:sbom:source', value: 'package-lock.json (lockfileVersion ' + lock.lockfileVersion + ')' },
      { name: 'promptvault:sbom:scope', value: 'production (non-dev, including optional platform packages)' },
    ],
  },
  components,
  dependencies,
};
// 确定性 serialNumber：同一依赖树生成同一份字节，--check 才能逐字节比较。
const digest = crypto.createHash('sha256').update(JSON.stringify(bom)).digest('hex');
bom.serialNumber = `urn:uuid:${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
const text = JSON.stringify(bom, null, 2) + '\n';

if (check) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== text) {
    console.error('SBOM 已过期：请运行 npm run sbom 后提交 docs/sbom.cdx.json');
    process.exit(1);
  }
  console.log(`PASS SBOM_UP_TO_DATE (${components.length} 个生产组件，${dependencies.length} 条依赖关系)`);
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log(`已生成 docs/sbom.cdx.json：${components.length} 个生产组件，${dependencies.length} 条依赖关系`);
}

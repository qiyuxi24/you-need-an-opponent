#!/usr/bin/env node
/**
 * 仓库契约检查。改完任何正文或结构，跑一遍：node scripts/check.mjs
 * 退出码 0 = 全过，1 = 有错误。
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join, dirname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BOOK = join(ROOT, 'book')

let errors = 0
let warnings = 0

const fail = (msg) => { errors++; console.log(`[ FAIL ] ${msg}`) }
const warn = (msg) => { warnings++; console.log(`[ warn ] ${msg}`) }
const pass = (msg) => console.log(`[  ok  ] ${msg}`)

// ── 1. 版本号必须出现在 CHANGELOG ─────────────────────────────
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
if (!changelog.includes(`v${pkg.version}`)) {
  fail(`package.json 的版本号 v${pkg.version} 没有出现在 CHANGELOG.md 里`)
} else {
  pass(`版本号 v${pkg.version} 与 CHANGELOG 一致`)
}

// ── 2. book/ 下每个文件都要被 README 链接 ─────────────────────
const chapters = readdirSync(BOOK).filter((f) => f.endsWith('.md')).sort()
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')

const linked = new Set()
for (const m of readme.matchAll(/\]\(([^)]+\.md)\)/g)) {
  linked.add(decodeURIComponent(m[1]).replace(/^\.\//, ''))
}

for (const f of chapters) {
  if (!linked.has(`book/${f}`)) {
    fail(`book/${f} 没有被 README.md 链接到（孤儿章节，读者找不到它）`)
  }
}

// ── 3. README 里每个 .md 链接都要解析得到 ─────────────────────
for (const rel of linked) {
  const target = resolve(ROOT, rel)
  if (!existsSync(target)) fail(`README.md 链接指向不存在的文件：${rel}`)
}
if (errors === 0) pass(`README 目录 ${linked.size} 个链接全部可解析，${chapters.length} 章无孤儿`)

// ── 4. 正文里的相对 md 引用要能解析 ───────────────────────────
let refCount = 0
for (const f of chapters) {
  const txt = readFileSync(join(BOOK, f), 'utf8')
  for (const m of txt.matchAll(/\]\(([^)]+\.md)(?:#[^)]*)?\)/g)) {
    refCount++
    const target = resolve(BOOK, decodeURIComponent(m[1]))
    if (!existsSync(target)) fail(`book/${f} 引用了不存在的文件：${m[1]}`)
  }
}

// ── 5. 每章以一级标题开头 ────────────────────────────────────
for (const f of chapters) {
  const first = readFileSync(join(BOOK, f), 'utf8').split(/\r?\n/)[0]
  if (!/^#\s+\S/.test(first)) fail(`book/${f} 第一行不是一级标题（第一行是：${first.slice(0, 40)}）`)
}
pass(`章节标题检查完成`)

// ── 6. 不许有 ASCII 直引号 ───────────────────────────────────
for (const f of chapters) {
  const txt = readFileSync(join(BOOK, f), 'utf8')
  const n = (txt.match(/"/g) || []).length
  if (n > 0) fail(`book/${f} 有 ${n} 个 ASCII 直引号，全书统一用中文弯引号`)
}
pass(`引号检查完成`)

// ── 7. 字数区间（警告） ──────────────────────────────────────
const sizes = []
for (const f of chapters) {
  const txt = readFileSync(join(BOOK, f), 'utf8')
  const chars = txt.replace(/\s/g, '').length
  sizes.push({ f, chars })
  if (chars < 800) warn(`book/${f} 只有 ${chars} 字符，可能太薄`)
  if (chars > 9000) warn(`book/${f} 有 ${chars} 字符，可能该拆`)
}
const total = sizes.reduce((s, x) => s + x.chars, 0)

// ── 8. 生成产物是否落后于源文件 ─────────────────────────────
const siteDir = join(ROOT, 'site')
if (!existsSync(siteDir)) {
  warn('site/ 还没生成，跳过产物检查（本地跑 node scripts/build.mjs；CI 里由 workflow 生成）')
} else {
  for (const f of chapters) {
    const html = join(siteDir, 'book', f.replace(/\.md$/, '.html'))
    if (!existsSync(html)) {
      fail(`site/book/${f.replace(/\.md$/, '.html')} 不存在，跑 node scripts/build.mjs`)
      continue
    }
    if (statSync(join(BOOK, f)).mtimeMs > statSync(html).mtimeMs + 1000) {
      fail(`book/${f} 比生成产物新，跑 node scripts/build.mjs`)
    }
  }
}

// ── 汇总 ────────────────────────────────────────────────────
console.log('')
console.log(`全书 ${chapters.length} 个文件，${total} 字符（不含空白）。`)
if (warnings > 0) console.log(`${warnings} 个警告。`)
if (errors === 0) {
  console.log('全部检查通过。')
  process.exit(0)
} else {
  console.log(`${errors} 个错误。`)
  process.exit(1)
}

#!/usr/bin/env node
/**
 * 把 book/*.md 和 README.md 编译成静态站点（site/）。
 * 不引入任何依赖——自己写一个小转换器，够这本书用。
 *
 * 用法：node scripts/build.mjs
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BOOK = join(ROOT, 'book')
const OUT = join(ROOT, 'site', 'book')
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version

/**
 * 本地待办清单。**刻意不提交**（.gitignore 挡着）。
 * 文件存在时才渲染 site/TODO.html 并在侧边栏挂入口；CI 里没有这个文件，入口自动消失。
 */
const TODO_SRC = join(ROOT, 'TODO.md')
const HAS_TODO = existsSync(TODO_SRC)

/** 章节顺序。新加章节在这里登记，否则不会出现在导航里。 */
const ORDER = [
  '00-全景导览.md',
  '01-议论文到底是什么.md',
  '02-你写不好的真正原因.md',
  '03-考场是什么.md',
  '04-找靶子.md',
  '05-定观点.md',
  '06-搭结构.md',
  '07-论证.md',
  '08-论据.md',
  '09-腔调.md',
  '10-卷面与时间.md',
  '11-自检与修改.md',
  '附录A-思维工具手册.md',
  '附录B-靶子题库.md',
  '附录C-素材索引.md',
  '附录D-范文库.md',
  '附录E-书单.md',
  '前言.md',
  '后记.md',
]

/** 导航分组。 */
const GROUPS = [
  { title: '第零章', files: ['00-全景导览.md'] },
  { title: '第一段 · 观念', files: ['01-议论文到底是什么.md', '02-你写不好的真正原因.md', '03-考场是什么.md'] },
  { title: '第二段 · 操作', files: ORDER.slice(4, 12) },
  { title: '第三段 · 参考', files: ORDER.slice(12, 17) },
  { title: '首尾', files: ['前言.md', '后记.md'] },
]

// ─────────────────────────────────────────── 行内转换

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** .md 链接改写成 .html，站外的原样保留。 */
function fixHref(href) {
  if (/^(https?:|mailto:|#)/.test(href)) return href
  if (href.endsWith('.md')) return href.replace(/\.md(#.*)?$/, '.html$1')
  return href
}

function inline(src, forIndex = false) {
  const codes = []
  let s = src.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(`<code>${esc(c)}</code>`)
    return `\u0000${codes.length - 1}\u0000`
  })

  s = esc(s)

  // 图片
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, href) =>
    `<img src="${fixHref(href)}" alt="${alt}" loading="lazy">`)

  // 链接
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) =>
    `<a href="${fixHref(href)}">${text}</a>`)

  // 粗体、斜体、删除线。顺序不能反。
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>')

  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)])
  return s
}

// ─────────────────────────────────────────── 块级转换

function renderTable(lines) {
  const cells = (row) =>
    row.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim())

  const head = cells(lines[0])
  const aligns = cells(lines[1]).map((c) => {
    if (/^:-+:$/.test(c)) return ' style="text-align:center"'
    if (/^-+:$/.test(c)) return ' style="text-align:right"'
    return ''
  })
  const body = lines.slice(2).map(cells)

  let html = '<table>\n<thead><tr>'
  head.forEach((c, i) => { html += `<th${aligns[i] || ''}>${inline(c)}</th>` })
  html += '</tr></thead>\n<tbody>\n'
  for (const row of body) {
    html += '<tr>'
    head.forEach((_, i) => { html += `<td${aligns[i] || ''}>${inline(row[i] ?? '')}</td>` })
    html += '</tr>\n'
  }
  html += '</tbody>\n</table>'
  return html
}

/**
 * 剥掉 HTML 注释（如 <!-- book-v2 第 2 章 -->）。
 * 不剥的话它会被当成普通段落，转义后印在页面上，读者会看到 &lt;!-- book-v2 第 2 章 --&gt;。
 *
 * 但要跳过代码：``` 围栏块和 `行内代码` 里出现的 `<!--` 是**正文**，比如讲这个 bug 本身的时候。
 * split 带捕获组时，下标为奇数的段就是那两段代码。
 */
function stripHtmlComments(md) {
  return md
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/<!--[\s\S]*?-->/g, '')))
    .join('')
}

function mdToHtml(md) {
  const lines = stripHtmlComments(md).split(/\r?\n/)
  const out = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // 空行
    if (!line.trim()) { i++; continue }

    // 围栏代码块
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim()
      const buf = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++ }
      i++
      out.push(`<pre><code${lang ? ` class="language-${lang}"` : ''}>${esc(buf.join('\n'))}</code></pre>`)
      continue
    }

    // 表格：本行有 | 且下一行是分隔行
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[i + 1])) {
      const buf = [line, lines[i + 1]]
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { buf.push(lines[i]); i++ }
      out.push(renderTable(buf))
      continue
    }

    // 标题
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) {
      const level = h[1].length
      const text = h[2].trim()
      const id = text.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase()
      out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`)
      i++
      continue
    }

    // 分隔线
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue }

    // 引用
    if (/^\s*>/.test(line)) {
      const buf = []
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      out.push(`<blockquote>\n${mdToHtml(buf.join('\n'))}\n</blockquote>`)
      continue
    }

    // 无序列表
    if (/^\s*[-*+]\s+/.test(line)) {
      const buf = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*[-*+]\s+/, ''))
        i++
      }
      out.push('<ul>\n' + buf.map((t) => `<li>${inline(t)}</li>`).join('\n') + '\n</ul>')
      continue
    }

    // 有序列表
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const buf = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''))
        i++
      }
      out.push('<ol>\n' + buf.map((t) => `<li>${inline(t)}</li>`).join('\n') + '\n</ol>')
      continue
    }

    // 普通段落：吃到空行或下一个块级起始
    const buf = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*([-*_])\1{2,}\s*$/.test(lines[i])
    ) {
      buf.push(lines[i])
      i++
    }
    out.push(`<p>${inline(buf.join('\n'))}</p>`)
  }

  return out.join('\n')
}

// ─────────────────────────────────────────── 页面模板

function titleOf(md) {
  const m = md.match(/^#\s+(.+)$/m)
  return m ? m[1].trim() : '无标题'
}

function nav(current, { chapterPrefix = '', homeHref = '../index.html', todoHref = '../TODO.html' } = {}) {
  let html = `<nav class="toc">\n<p class="toc-title"><a href="${homeHref}">你写不好议论文，是因为你没有对手</a></p>\n`
  for (const g of GROUPS) {
    html += `<p class="toc-group">${g.title}</p>\n<ul>\n`
    for (const f of g.files) {
      if (!existsSync(join(BOOK, f))) continue
      const href = chapterPrefix + f.replace(/\.md$/, '.html')
      const t = titleOf(readFileSync(join(BOOK, f), 'utf8'))
      const cls = f === current ? ' class="current"' : ''
      html += `<li${cls}><a href="${href}">${esc(t)}</a></li>\n`
    }
    html += '</ul>\n'
  }
  if (HAS_TODO) {
    const cls = current === 'TODO.md' ? ' class="current"' : ''
    html += `<p class="toc-group">本地</p>\n<ul>\n`
    html += `<li${cls}><a href="${todoHref}">待办清单</a></li>\n`
    html += '</ul>\n'
  }
  html += '</nav>'
  return html
}

function page({ title, body, current, prev, next, index = false, root = false }) {
  // site/index.html 与 site/TODO.html 在根；site/book/*.html 在子目录。
  // 根页面引用章节要带 book/ 前缀，章节页直接同级引用。
  const depth = index || root ? '' : '../'
  const navOpts = index || root
    ? { chapterPrefix: 'book/', homeHref: 'index.html', todoHref: 'TODO.html' }
    : { chapterPrefix: '', homeHref: '../index.html', todoHref: '../TODO.html' }
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${depth}style.css">
</head>
<body>
<div class="layout">
<aside class="sidebar">${nav(current, navOpts)}</aside>
<main>
<article>
${body}
</article>
<footer class="pager">
${prev ? `<a class="prev" href="${prev.href}">← ${esc(prev.title)}</a>` : '<span></span>'}
${next ? `<a class="next" href="${next.href}">${esc(next.title)} →</a>` : '<span></span>'}
</footer>
<footer class="meta">
<p>《你写不好议论文，是因为你没有对手》v${VERSION} ·
<a href="https://github.com/qiyuxi24/you-need-an-opponent">GitHub</a> ·
CC BY-NC-SA 4.0</p>
<p>觉得哪一章读不下去，去仓库提个 issue。那比「写得不错」有用得多。</p>
</footer>
</main>
</div>
</body>
</html>
`
}

// ─────────────────────────────────────────── 主流程

mkdirSync(OUT, { recursive: true })

const missing = ORDER.filter((f) => !existsSync(join(BOOK, f)))
if (missing.length) {
  console.error('ORDER 里登记了不存在的文件：', missing.join(', '))
  process.exit(1)
}

const extra = readdirSync(BOOK).filter((f) => f.endsWith('.md') && !ORDER.includes(f))
if (extra.length) {
  console.error('book/ 里有文件没登记进 ORDER（不会出现在站点上）：', extra.join(', '))
  process.exit(1)
}

for (let i = 0; i < ORDER.length; i++) {
  const f = ORDER[i]
  const md = readFileSync(join(BOOK, f), 'utf8')
  const title = titleOf(md)
  const prev = ORDER[i - 1]
    ? { href: ORDER[i - 1].replace(/\.md$/, '.html'), title: titleOf(readFileSync(join(BOOK, ORDER[i - 1]), 'utf8')) }
    : null
  const next = ORDER[i + 1]
    ? { href: ORDER[i + 1].replace(/\.md$/, '.html'), title: titleOf(readFileSync(join(BOOK, ORDER[i + 1]), 'utf8')) }
    : null

  writeFileSync(
    join(OUT, f.replace(/\.md$/, '.html')),
    page({ title, body: mdToHtml(md), current: f, prev, next }),
    'utf8',
  )
}

// 首页 = README
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
writeFileSync(
  join(ROOT, 'site', 'index.html'),
  page({ title: '你写不好议论文，是因为你没有对手', body: mdToHtml(readme), current: '', index: true }),
  'utf8',
)

// 样式
writeFileSync(join(ROOT, 'site', 'style.css'), readFileSync(join(ROOT, 'scripts', 'style.css'), 'utf8'), 'utf8')

// README 里 [CHANGELOG.md](CHANGELOG.md) 会被 fixHref 改成 CHANGELOG.html，
// 所以这里必须真的产出一个 CHANGELOG.html，否则首页那个链接是 404。
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
writeFileSync(
  join(ROOT, 'site', 'CHANGELOG.html'),
  page({ title: titleOf(changelog), body: mdToHtml(changelog), current: '', root: true }),
  'utf8',
)

// README 里 [LICENSE](LICENSE) 不会被改写，链接相对 site/index.html，
// 所以要把 LICENSE 原样复制进 site/，否则同样是 404。
copyFileSync(join(ROOT, 'LICENSE'), join(ROOT, 'site', 'LICENSE'))

// 本地待办清单：只在 TODO.md 存在时生成，不进版本库，CI 里自然没有
const TODO_OUT = join(ROOT, 'site', 'TODO.html')
if (HAS_TODO) {
  const todo = readFileSync(TODO_SRC, 'utf8')
  writeFileSync(
    TODO_OUT,
    page({ title: titleOf(todo), body: mdToHtml(todo), current: 'TODO.md', root: true }),
    'utf8',
  )
} else if (existsSync(TODO_OUT)) {
  // site/ 不会被清空。TODO.md 被删掉后，上一次的产物会留在原地变成孤儿页，
  // 而且它自己的侧边栏还挂着「待办清单」入口。这里主动清掉。
  rmSync(TODO_OUT)
}

console.log(
  `生成 ${ORDER.length} 章 + 首页${HAS_TODO ? ' + 待办清单' : ''} -> site/`,
)

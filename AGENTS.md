# 给改这本书的人看

这个文件不进阅读站点，只给在这本书上干活的人看。

## 仓库是什么

一本书 + 一个自己写的静态站点生成器。**零运行时依赖**——没有 `node_modules`，
不会因为某个包升级而崩。

```
you-need-an-opponent/
├── README.md          # 首页，也是站点首页
├── CHANGELOG.md       # 版本历史（package.json 的版本号必须在这里出现）
├── LICENSE            # CC BY-NC-SA 4.0
├── book/              # 19 个正文文件，唯一的真源
├── site/              # 由 build.mjs 生成，不要手改
└── scripts/
    ├── build.mjs      # md -> html
    ├── check.mjs      # 契约检查，退出码 0/1
    ├── style.css      # 样式（build 时会复制到 site/）
    └── serve.mjs      # 本地预览
```

## 三条规矩

**1. `book/` 是唯一真源。** 改内容只改这里。`site/` 每次 build 全量覆盖，
手改会被冲掉。

**2. 新增章节要改三处。** `scripts/build.mjs` 的 `ORDER`（顺序）和 `GROUPS`
（导航分组）、`README.md` 的目录。漏了 `ORDER`，`build.mjs` 会报错退出；
漏了 `README.md`，`check.mjs` 会报「孤儿章节」。

**3. 改完必须跑两遍，顺序不能反。**

```bash
node scripts/build.mjs   # 先重新生成
node scripts/check.mjs   # 再检查（它检查产物是否落后于源文件）
```

## check.mjs 查什么

| 检查 | 为什么 |
|---|---|
| 版本号出现在 CHANGELOG | 版本历史不能断 |
| README 的链接全可解析 | 断链 = 读者点到 404 |
| 每章都被 README 链接 | 孤儿章节读者找不到 |
| 正文里的相对引用可解析 | 同上 |
| 每章以 `#` 开头 | 站点靠一级标题生成页面标题 |
| 全书无 ASCII 直引号 | 混用引号是排版事故 |
| 字数区间（警告） | 提醒可能太薄或该拆 |
| 产物不落后于源文件 | 防止改了 md 忘了 build |

## 本地预览

```bash
node scripts/serve.mjs
```

然后打开 `http://localhost:4173`。改完 md 记得先 build 再刷新。

## 这一版已知的缺口

详细清单在作者本机的 `TODO.md`（`.gitignore` 挡着，不进仓库）。最要紧的四处：

- **靶子有两套分类法**。第 4 章按**来源**分五类，附录 B 按**性质**分六类，两者互不相引用，
  而 `book/10-卷面与时间.md:63` 说「第 4 章那五类里挑一个」。
- **附录 B「值不值」只有一道真题**，其余五类各 2—4 道。
- **应用文 / 任务驱动型体裁零覆盖**（演讲稿、书信、倡议书、发言稿、读后感），
  且前言与 README 都没声明这个边界。
- **多材料题只有例子没有方法**，全书仅 `附录B:63` 的 2025 全国一卷「歌唱」一个案例。

## 不做的事

- 不引入构建工具链（webpack / vite / eleventy）。自己那个 300 行转换器够用。
- **不把 `site/` 提交进仓库**——它是产物，`.gitignore` 挡着。CI 每次 push 时用
  `.github/workflows/deploy.yml` 重新 build，然后部署到 GitHub Pages。
- 不为统一而压缩章节。每章要独立承担一个完整动作。

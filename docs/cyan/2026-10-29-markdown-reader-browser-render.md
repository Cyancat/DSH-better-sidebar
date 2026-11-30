# 计划：让 Markdown Reader 扩展渲染 `/sidebar/file` 打开的 Markdown

> 日期：2026-10-29 ｜ 状态：根因定位 + 可行性验证 + 复审补全 + **已按 §5 实现、打包 0.28.3 并挂载 3080（工作区未提交）**
> 目标仓库：`~/agentdev/dsh/DSH-better-sidebar`（分支 `local/my-prs-0.28`，基线 HEAD `dd95d5d`，版本 `0.28.2`）
> **基线变更**：原计划基于 `5c85650`（0.28.1）。其后 `629e1c6 feat(editor): open Markdown in browser from the header` 已改动同一批文件
> （`src/client/open-in-browser.ts` / `src/client/builtins/viewers.tsx` / `tests/open-in-browser.spec.ts` / `tests/builtins.spec.ts` /
> `tests/file-tree-open-in-browser.spec.tsx` / 指南 / 两份 CHANGELOG），本计划的文件引用、行号与测试面已按 `dd95d5d` 刷新。

## 1. 背景

- 插件 0.28.1–0.28.2 本地开发线增加了文件树 / 搜索结果的「在浏览器中打开」（`d70926c feat(files): open Markdown in browser from row menus`），
  点 `.md` 行会新开 `/sidebar/file?sessionId=…&path=….md&cwd=…`。
- 浏览器里看到的是 Markdown **源码**，不是渲染后的页面；用户装了 Chrome 扩展 **Markdown Reader 3.6.31**
  （`medapdbncneneejhbgcjceippjlfkmkg`），期望由它来渲染。
- 插件的 `docs/external-plugin-guide.md` 已把这个行为写成「设计如此」：`.md` 响应是
  `text/markdown; charset=utf-8`，Chromium 只会显示 `<pre>` 源码，阅读用侧栏预览。
- 本轮复审的结论：**方案 A 机制成立**；补全的重点不是「能不能做」，而是测试面、证据留档与验收口径。

## 2. 根因

**不是 MIME 不对，也不是 CSP 拦截，是扩展的 content script 根本没被注入。**

| 环节 | 事实 | 结论 |
|:--|:--|:--|
| 扩展注入条件 | `manifest.json` 的 `content_scripts.matches` 只有 `*://*/*.md`、`*://*/*.md?*`、`*://*/*.markdown?*` 等形态 | Chrome match pattern 的 path 不能表达「query 里的 `path` 参数以 `.md` 结尾」 |
| 实际 URL | `/sidebar/file?sessionId=…&path=….md&cwd=…`，路径段 `/sidebar/file` 无扩展名 | 不匹配任何一条 → 不注入 |
| 注入后的判断 | `hasCorrectType`：`document.contentType ∈ {text/plain, text/markdown, text/x-markdown, text/md, text/mkd, text/mdx}`；`hasRawElement`：页面存在 `body > pre` | DSH 两条都满足（`src/index.ts:132` 的 `text/markdown` + Chromium 的 `<pre>`），所以只要注入就一定能渲染 |
| 拒绝路径 | 任一不满足时打印 `[Markdown Reader EXT] Not a markdown file` 并 return | 便于以后自查 |

> 措辞更正：match pattern 的 path 是否把 query 一起比较，Chromium 文档与实现的口径并不一致（扩展作者额外列 `?*` 变体正是为了覆盖
> query）。本方案不依赖这个细节：无论 query 是否参与比较，现行 URL 的 path 都是 `/sidebar/file`、不以 `.md` 结尾；加上尾段后 path
> 本身以 `.md` 结尾，两种语义都能命中。

扩展侧证据（`dist/content/index.global.js`）：

```js
const pXe = "body > pre";
const mXe = ["text/plain","text/markdown","text/x-markdown","text/md","text/mkd","text/mdx"];
const { enable, enableFolderUrl, enableTxtExt, hasRawElement, hasCorrectType } = settings();
if (!hasRawElement || !hasCorrectType) { console.info('[Markdown Reader EXT] Not a markdown file'); return }
```

DSH 侧证据（`src/index.ts`）：

```ts
'.md': 'text/markdown; charset=utf-8',   // :132，charset 显式，避免 windows-1252 乱码
export const MEDIA_INLINE_CSP = "sandbox allow-scripts allow-downloads; object-src 'none'"
```

## 3. 验证（已实测）

| # | 实验 | 结果 |
|:--|:--|:--|
| 1 | 用同样响应头（`text/markdown` + `CSP: sandbox allow-scripts` + `nosniff` + `no-referrer`）起探针 `http://127.0.0.1:3999/test.md?x=1` | 扩展正常渲染（标题/列表/代码块，左侧大纲）→ **CSP sandbox 不影响扩展**，`sessionStorage` 之类也没有炸 |
| 2 | 把真实地址的路径改成以文件名结尾：`/sidebar/file/external-plugin-guide.md?sessionId=…&path=…` | **渲染成功**（表格、目录、代码块全在）。媒体路由 `kind: 'prefix'` 且只读 query，多出来的路径段被忽略，响应仍是 200 |
| 3 | （复审新增）按方案 A 打临时补丁后跑现有 4 个相关 spec | 3 个按预期变红（仅 URL 期望），1 个绿 → 测试清单见 §5.2/§5.3，实测记录见 §8.3 |

截图：`agentfw/tmp/output/probe-rendered.png`、`agentfw/tmp/output/dsh-md-suffix-rendered.png`
（**注意**：这两个路径与脚本当前不在仓库、也不在本机，见 §7）。

### 3.1 复审（代码级复核，2026-10-29）

| 复核项 | 结论 | 证据 |
|:--|:--|:--|
| 媒体路由只读 query、忽略尾段 | 是 | `src/index.ts:1650-1697` 注册 `kind: 'prefix'`；`:1664-1692` 只读 `url.searchParams`，路径段不参与 |
| `prefix` 匹配 `p` 与 `p/<anything>` | 是（宿主契约） | 宿主 `packages/host/webserver/src/index.ts:43`（类型注释）、`:547-551`（派发：`pathname === prefix \|\| startsWith(prefix + '/')`） |
| 反代前缀不会丢 | 是 | `hostRouteUrl`（`src/client/host-route-url.ts:46-48`）+ `directoryBase`（`:64-69`）；`mediaUrl` → `fileUrl`（`src/client/api.ts:729-734`） |
| 追加后的 URL 形状 | 与预期一致 | §8.2 的 node 实测：前缀、查询参数与顺序都不变 |
| 接入面是否单点 | 是，3 个调用方共用 `browserOpenUrl` | `FileTree.tsx:1737`、`SearchResultMenu.tsx:192`、`builtins/viewers.tsx:60-69` |
| 现有测试的覆盖 | 4 个文件与 1 个 e2e 相关；其中 3 个断言旧 URL | §8.3：补丁试跑 `3 failed / 1 passed` |

## 4. 方案对比

| 方案 | 做法 | 成本 | 结论 |
|:--|:--|:--|:--|
| **A. 给「在浏览器中打开」的 URL 加文件名尾段** | `browserOpenUrl` 对 Markdown 追加 `/<basename>` | 小（1 个源文件 + 4 个 spec + 1 个 e2e + 文档） | **推荐**：不动响应头、不动 CSP 契约、扩展即插即用 |
| B. 服务端渲染成 HTML 再返回 | 新增 `/sidebar/md` 路由 + 自带渲染器 bundle | 大（要新打包 marked/DOMPurify/KaTeX，且与预览栈漂移） | 暂不做 |
| C. 用户脚本 | Tampermonkey 读 `body > pre` 文本后本地渲染 | 小，但要用户额外装脚本 | 备选，已备好 `agentfw/tmp/output/dsh-md-in-browser.user.js`（该文件同样不在本机，见 §7） |
| D. 改扩展 manifest | 加宽 matches 后重打包 | 商店扩展不可改；且 match pattern 表达不了 query 判断 | 不可行 |
| E. 专用文档路由（后续可选） | `/sidebar/md/<sessionId>/<path>`，让相对图片 / 链接也回到同一路由 | 中（新路由 + 权限 + 测试） | 能顺带解决 §6 的相对资源问题，**本轮不做** |

> 不采纳的窄化改动：直接把尾段塞进 `mediaUrl()`。那会改掉编辑器图片 / 预览 / 下载等所有媒体 URL（`markdown-images.ts`、缓存键与
> 大量断言），而 `browserOpenUrl` 恰好是「只对真实浏览器 tab 生效」的唯一窄口。

## 5. 实施步骤（复审后的完整清单）

### 5.1 代码：`src/client/open-in-browser.ts`

```ts
import { mediaUrl, type SessionScope } from './api.ts'
import { baseName, extOf } from './paths.ts'

/** 需要「文件名尾段」的类型：阅读器扩展要按 URL path 匹配 `.md`，query 表达不了。 */
const MARKDOWN_EXTS: ReadonlySet<string> = new Set(['md', 'markdown'])

/** Types with a row-menu entry: browsers render PDF natively; Markdown is
 *  printed as source text, with the file name appended to the URL so a reader
 *  extension can match it. */
export const BROWSER_OPENABLE_EXTS: ReadonlySet<string> = new Set(['pdf', ...MARKDOWN_EXTS])

export function browserOpenUrl(scope: SessionScope, path: string): string {
  const url = mediaUrl(scope, path)
  if (!MARKDOWN_EXTS.has(extOf(path))) return url      // PDF 不动：浏览器自带阅读器
  const name = baseName(path)
  if (name === '') return url                           // 防御：尾斜杠等异常路径
  const named = new URL(url)
  // 尾段只是装饰：媒体路由只读 sessionId/path/cwd，多出来的路径段被忽略；
  // 阅读器扩展靠它判断「这是 .md」。只改 pathname（不拼 origin），保住反代前缀。
  named.pathname = `${named.pathname.replace(/\/$/, '')}/${encodeURIComponent(name)}`
  return named.href
}
```

同时：

- 模块头注释（`:9-13`）改成「源码 + 阅读器扩展可用」：无扩展时仍是 `<pre>` 源码，有扩展时由扩展渲染；侧栏预览仍是默认阅读面。
- `BROWSER_OPENABLE_EXTS` 的注释（`:26-28`）同步。
- 集合只保留一份真源（`MARKDOWN_EXTS` 派生 `BROWSER_OPENABLE_EXTS`），避免以后加扩展名时两处漂移。
- 依赖检查：`baseName` / `extOf` 都已在 `src/client/paths.ts`（`:93` / `:104`），`paths.ts` 属核心 bundle，无 chunk / 构建纯度影响。

### 5.2 单测：改 `tests/open-in-browser.spec.ts`（**已存在，不新建**）

现有 `describe('browserOpenUrl')`（`:70-93`）只断言 PDF。补一个 Markdown 用例（复用同一 `document.baseURI` override）：

```ts
it('appends the file name for Markdown so reader extensions can match', () => {
  // ……同一段 baseURI = 'https://host.example.test/dataops/proxy/3080/' 的覆盖
  expect(browserOpenUrl(scope, '/ws/README.md')).toBe(
    'https://host.example.test/dataops/proxy/3080/sidebar/file/README.md'
    + '?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws',
  )
  // 相对路径先按 cwd 解析进 query，尾段只取文件名
  expect(browserOpenUrl(scope, 'docs/guide.markdown'))
    .toContain('/sidebar/file/guide.markdown?')
  // 非 ASCII / 空格：段被编码，query 不变
  expect(browserOpenUrl(scope, '/ws/说明 文档.markdown'))
    .toContain('/sidebar/file/%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.markdown?')
  // PDF 不加尾段：用精确相等，别用 not.toContain
  expect(browserOpenUrl(scope, '/ws/manual.pdf')).toBe(
    'https://host.example.test/dataops/proxy/3080/sidebar/file'
    + '?sessionId=s1&path=%2Fws%2Fmanual.pdf&cwd=%2Fws',
  )
  // 尾段不影响 query 里的真实路径
  expect(new URL(browserOpenUrl(scope, '/ws/README.md')).searchParams.get('path'))
    .toBe('/ws/README.md')
})
```

### 5.3 回归：3 个断言旧 URL 的 spec（实测会红）

| 文件 | 位置 | 现在断言 | 改为 |
|:--|:--|:--|:--|
| `tests/builtins.spec.ts` | `:315-318` | `http://localhost/sidebar/file?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws` | `http://localhost/sidebar/file/README.md?…`（第二条 `guide.markdown` 同理） |
| `tests/file-tree-open-in-browser.spec.tsx` | `:144-152` | `mediaUrlOf(…, '/tmp/notes.md')` | `http://host.test/sidebar/file/notes.md?sessionId=s1&path=%2Ftmp%2Fnotes.md`；PDF 期望不动 |
| `tests/file-tree-search-persist.spec.tsx` | `:426-432` | `mediaUrlOf(…, '/tmp/readme.md')` | `http://host.test/sidebar/file/readme.md?sessionId=s1&path=%2Ftmp%2Freadme.md`；PDF 期望不动 |

注意：后两个 spec 里的 `mediaUrlOf` 只是 mock（`file-tree-open-in-browser.spec.tsx:54-55`、`file-tree-search-persist.spec.tsx:61-62`），
不会自动产生尾段；Markdown 的期望串要显式写出（或加一个 `browserOpenUrlOf` 本地 helper），PDF 的调用仍用原 helper。

### 5.4 部署层回归钉：`tests/e2e/open-in-browser.e2e.ts`（新增 Markdown 用例）

现有 e2e 只覆盖 html（`beforeAll` 只 seed 了 `open-in-browser.html`，`:53-59`）。补一个 Markdown 用例，钉住「方案 A 的前提」：

1. `beforeAll` 里同一 `WORKSPACE_PATH` 再写一个 `README.md`（内容随意，含标题/列表即可）。
2. 流程与 html 用例一致：打开 files 面板 → 点行 → 编辑器 header 的 `button[aria-label="Open in browser"]` → 等 popup。
3. 断言（headless 里没有扩展，所以只钉 URL / MIME / `<pre>` / 标题，不钉渲染结果）：
   - `new URL(popup.url()).pathname` 以 `/sidebar/file/README.md` 结尾；
   - `searchParams.get('path')` 仍是真实绝对路径（尾段没有吃掉 query）；
   - `document.contentType === 'text/markdown'`；
   - `document.body > pre` 恰好 1 个（扩展的 `hasRawElement` 依据）；
   - `popup.title()` 包含 `README.md`（Chromium 用最后路径段作标题；用 `toContain` 以免框架改写）；
   - `window.opener === null` 与侧栏 tab 关闭沿用 html 用例的断言。

> 这条用例是**宿主 prefix 语义的唯一部署层保险**：单测只验证 URL 字符串，若宿主哪天把 `'prefix'` 改成 `'exact'`，扩展会静默停止注入而
> 单测全绿。合并进现有文件（同 lane `pnpm test:mount`），不新增 e2e 文件。

### 5.5 文档

- `docs/external-plugin-guide.md:575` 的 markdown 段：补「URL 尾段带文件名（`/sidebar/file/README.md?…`）供阅读器扩展匹配；浏览器本身
  仍把源码显示为 `<pre>`，是否渲染取决于用户装没装扩展；侧栏预览仍是默认阅读面」。
- `docs/external-plugin-guide.md:577` 的 PDF/Markdown 入口段：补一句尾段说明，并保留「阅读渲染后的 Markdown 仍用侧栏预览」。
- `docs/external-plugin-guide.md:505-506` 的 `browserUrl` 字段注释：注明 markdown 会带文件名尾段（普通 http(s) URL，仍走
  `hostRouteUrl()` 的页面前缀安全解析）。
- `src/client/builtins/viewers.tsx:65-68` 的 markdown 描述符注释同步。
- `CHANGELOG.md` 的 `Unreleased`（`:7` 段）与 `CHANGELOG_EN.md:9` 段各加一条：
  「`在浏览器中打开` 的 Markdown URL 尾段带文件名，让依赖 `*://*/*.md` 的阅读器扩展注入并渲染；无扩展时行为不变，PDF /
  `?download=1` 不变」。

### 5.6 分支与版本

- **分支**：按 `AGENTS.md` §0/§1，非文档改动从 `dev` 切 `fix/files-markdown-browser-suffix`、合回 `dev`；当前
  `local/my-prs-0.28` 只作为本地整合/验证基线，**合入 `dev` 前必须改基**。本计划文件属 docs-only，可直接在当前分支提交。
- **版本**：不随功能提交升版；落地后进 `Unreleased`，按现有流程在发版时同步 `package.json` / `dsh.plugin.json` /
  `src/client/service.ts` 的 `SIDEBAR_SERVICE_VERSION`（当前 `'0.28.2'`，`tests/service.spec.ts` 钉住三者一致）。

### 5.7 验收 / 门禁

```bash
pnpm typecheck
pnpm lint
./node_modules/.bin/vitest run \
  tests/open-in-browser.spec.ts \
  tests/builtins.spec.ts \
  tests/file-tree-open-in-browser.spec.tsx \
  tests/file-tree-search-persist.spec.tsx
# 改了 e2e 之后（与 CI 同 lane）
pnpm build && pnpm pack && pnpm exec playwright install chromium && pnpm test:mount
```

- 本机 `pnpm exec` 曾因 pnpm store 路径报 `ENOENT`；CI 用 `pnpm test`，本地可退回 `./node_modules/.bin/vitest` 或修 store 权限。
- 手动（扩展侧）：
  - `dsh web` 起真实实例 → 文件树右键 `.md` →「在浏览器中打开」→ 标签页标题是文件名、内容是扩展渲染后的页面；
  - 同一文件用编辑器 header 的按钮再验一次（两条入口共用 `browserOpenUrl`）；
  - 反向代理前缀场景（`https://host/dataops/proxy/3080/`）下 URL 仍带前缀；
  - 扩展「网站访问权限」为「点击时」的话，对 `127.0.0.1` 放行一次；
  - **图片预期不显示**（见 §6 第 1 条），不要把它当回归。

## 6. 风险、约束与已知边界

1. **相对图片 / 链接在扩展渲染页里失效（本轮不解决）**：扩展按文档 base URL 解析 `img/a.png` → `/sidebar/file/img/a.png`
   （无 query）→ 路由 400 `sessionId and path are required`（`src/index.ts:1668`）。侧栏预览不受影响，因为它有
   `markdown-images.ts` 把相对 src 重写成带 session 的绝对 `/sidebar/file?...` URL。验收只承诺文字 / 表格 / 代码 / TOC；
   若以后要图片也工作，走方案 E（专用文档路由），不并入本轮。
2. **扩展名大小写**：match pattern 的 path 比较大小写敏感。本轮**原样追加** basename（URL 与磁盘名一致、验收直观），因此
   `.MD` / `.Markdown` 能否命中取决于扩展 manifest 是否列了大写变体；若要覆盖，把尾段扩展名小写化即可（一行改动 + 一条用例，
   代价是标签页标题显示小写扩展名）。
3. **依赖宿主的 prefix 契约**：整个方案假设 `/sidebar/file/<name>` 仍落到媒体路由。这是宿主 `WebRouteKind` 的公开语义
   （`packages/host/webserver/src/index.ts:43`），但仍用 §5.4 的 e2e 钉住；否则契约一变，扩展静默失效。
4. **反向代理前缀**：只能改 `URL.pathname`（在 `mediaUrl` 结果上追加），不能自己拼 origin，否则前缀丢失。
5. **编码**：文件名先 `encodeURIComponent`；`URL.pathname` setter 不会二次编码合法的 `%XX`，但会编码未转义字符（本方案已全部转义）。
   形如 `a b#c?d%e.md` 的名字实测变成 `a%20b%23c%3Fd%25e.md`（§8.2）。
6. **PDF 不变**：不加尾段，保持现有 URL 与测试；`.markdown` 与 `.md` 同规则。
7. **对外可见的 URL 形状变化**：`browserUrl` 是公开扩展点；外部插件若把 `browserUrl()` 的结果与 `mediaUrl()` 字符串逐字比较会感知到
   尾段。语义兼容（媒体路由忽略尾段），但要在指南里写明。
8. **只对装了扩展的用户生效**：无扩展时仍是源码文本；文档不得写成「插件内建 Markdown 渲染」。
9. **不动的部分**：`text/markdown` 的 Content-Type、`CSP: sandbox allow-scripts`、`nosniff`、`no-referrer` 全部保持（README 的
   `body > pre` 是扩展判断的依据，换成 HTML 反而会让扩展不认；`sandbox` 不要加 `allow-same-origin`）。
10. **基线漂移**：`629e1c6` 已动过同一批文件，施工前先 rebase/对齐；行号以 §8.1 为准。
11. **无关面**：不新增 i18n key（无词典改动）、不新增 CSS / 皮肤令牌、不新增轮询器或全局单例，`steady-state` / `theme` 门禁不受影响。
12. **禁止删除文件**；本轮只写计划与探针脚本。

## 7. 遗留

- 远端仓库**未做任何改动**；实现已落在工作区（未提交），变更清单与校验结果见 §9。
- 复审时打过的临时补丁已还原（`git checkout -- src/client/open-in-browser.ts`），当前 `git status` 只剩本计划文件（未跟踪）。
- **探针证据缺失**：计划引用的 `agentfw/tmp/scripts/md_header_probe.py`、`agentfw/tmp/output/probe-rendered.png`、
  `dsh-md-suffix-rendered.png`、`dsh-md-in-browser.user.js` 在仓库与本机都不存在（`agentfw/` 目录不存在，
  `find /home/cyan -name md_header_probe.py` 无结果）——实施前需要复跑，或把脚本/截图/扩展 manifest 的 `content_scripts.matches`
  摘录落到本文件同目录，避免结论只靠转述。
- 验证时在用户 Chrome 开过的两个标签页已关闭；误关的 DSH 会话标签可用 `Ctrl+Shift+T` 恢复。

## 8. 附录：证据与行号索引（基线 `dd95d5d`）

### 8.1 行号索引

| 位置 | 内容 |
|:--|:--|
| `src/index.ts:128-134` | `MEDIA_TYPES`，`.md` / `.markdown` → `text/markdown; charset=utf-8` |
| `src/index.ts:145` | `MEDIA_INLINE_CSP` |
| `src/index.ts:1650-1697` | `/sidebar/file` 媒体路由（prefix，只读 query） |
| `src/client/open-in-browser.ts:9-13` / `:26-28` / `:37-39` | 模块注释 / 可打开集合 / `browserOpenUrl` |
| `src/client/host-route-url.ts:46-48`、`:64-69` | 页面前缀安全解析、base 归一 |
| `src/client/api.ts:729-734` | `fileUrl`（`mediaUrl` / `downloadUrl` 共用） |
| `src/client/builtins/viewers.tsx:60-69` | markdown viewer 的 `browserUrl` |
| `src/client/paths.ts:93` / `:104` | `baseName` / `extOf` |
| `tests/open-in-browser.spec.ts:70-93` | 现有 `browserOpenUrl` 用例（只有 PDF） |
| `tests/builtins.spec.ts:293-318` | 内置 viewer 的 `browserUrl` 精确断言 |
| `tests/file-tree-open-in-browser.spec.tsx:127-152` | 文件树右键打开（mock 在 `:54-55`） |
| `tests/file-tree-search-persist.spec.tsx:405-432` | 搜索结果右键打开（mock 在 `:61-62`） |
| `tests/e2e/open-in-browser.e2e.ts:65-127` | 部署层 html 用例（Markdown 用例加在这里） |
| `docs/external-plugin-guide.md:505-506` / `:575` / `:577` | `browserUrl` 字段注释 / 两段「在浏览器中打开」说明 |
| `CHANGELOG.md:7` / `CHANGELOG_EN.md:9` | 两份 `Unreleased` |

### 8.2 URL 构造实测（node）

输入 media URL：`https://host.example.test/dataops/proxy/3080/sidebar/file?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws`

```text
媒体 URL : https://host.example.test/dataops/proxy/3080/sidebar/file?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws
追加尾段 : https://host.example.test/dataops/proxy/3080/sidebar/file/README.md?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws
异常名   : a b#c?d%e.md → .../sidebar/file/a%20b%23c%3Fd%25e.md?sessionId=s1&path=...
query 保持: searchParams.get('path') === '/ws/README.md'
```

### 8.3 补丁试跑记录

把 §5.1 的代码打到 `src/client/open-in-browser.ts` 后运行：

```bash
./node_modules/.bin/vitest run \
  tests/open-in-browser.spec.ts tests/builtins.spec.ts \
  tests/file-tree-open-in-browser.spec.tsx tests/file-tree-search-persist.spec.tsx
```

结果：

```text
Test Files  3 failed | 1 passed (4)
Tests       3 failed | 54 passed (57)

FAIL tests/builtins.spec.ts:316
  Expected: http://localhost/sidebar/file?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws
  Received: http://localhost/sidebar/file/README.md?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws
FAIL tests/file-tree-open-in-browser.spec.tsx:144
  Received: http://host.test/sidebar/file/notes.md?sessionId=s1&path=%2Ftmp%2Fnotes.md
FAIL tests/file-tree-search-persist.spec.tsx:426
  Received: http://host.test/sidebar/file/readme.md?sessionId=s1&path=%2Ftmp%2Freadme.md
```

- 三处失败都只是期望串，没有运行时错误；`tests/open-in-browser.spec.ts` 通过，说明它缺少 Markdown 用例（§5.2）。
- 试跑后已 `git checkout -- src/client/open-in-browser.ts` 还原，工作区只剩本计划文件。

## 9. 实施记录（2026-10-29，工作区未提交）

- **代码**：`src/client/open-in-browser.ts` —— `MARKDOWN_EXTS` 单一真源、`BROWSER_OPENABLE_EXTS` 由它派生、`browserOpenUrl` 对 Markdown 追加 `/<basename>`（PDF 原样）。
- **测试**：
  - `tests/open-in-browser.spec.ts`：抽出 `withPageBase`，新增 Markdown 尾段 / 相对路径 / 非 ASCII / `.MD` 大小写 / PDF 不变共 3 个用例；
  - `tests/builtins.spec.ts`、`tests/file-tree-open-in-browser.spec.tsx`、`tests/file-tree-search-persist.spec.tsx`：期望 URL 同步为带尾段的形式（PDF 不动）；
  - `tests/e2e/open-in-browser.e2e.ts`：抽出 `openFilesPane`，新增 Markdown 用例（URL 尾段、`?path=` 不变、`document.contentType`、`body > pre`、标题、`opener`、tab 关闭）。
- **文档**：指南 `:505-509` 的 `browserUrl` 字段注释与 `:577` / `:579` 两段「在浏览器中打开」；`src/client/builtins/viewers.tsx` 的 markdown 注释；`CHANGELOG.md` 与 `CHANGELOG_EN.md` 的 `Unreleased`。
- **本机校验**：
  - `tsc --noEmit` 通过；改动文件 `eslint` 通过；
  - `vitest run tests/open-in-browser.spec.ts tests/builtins.spec.ts tests/file-tree-open-in-browser.spec.tsx tests/file-tree-search-persist.spec.tsx tests/editor-host.spec.tsx` → **5 files / 79 tests 全绿**；
  - `tsc -p tsconfig.build.json` + `tsdown` 打包通过（`lib/` 为 gitignored 产物）。
- **未跑**：`pnpm test:mount`（挂载 e2e lane）。PATH 上没有 `dsh`（checkout 里的 `@deepseek-ai/dsh` bin 是 0.2.1-rc.2，可显式调用）；该 lane 还要全新 scratch profile、Playwright Chromium 与网络安装，本轮直接挂载了真实 3080 profile（§10），没有另跑 scratch lane。

## 10. 0.28.3 打包与 3080 挂载记录（2026-10-29）

- **版本**：`0.28.2 → 0.28.3`，三处同步：`package.json`、`dsh.plugin.json`、`src/client/service.ts#SIDEBAR_SERVICE_VERSION`；`tests/service.spec.ts` 的版本对一致。
- **产物**：`output/dsh-better-sidebar-0.28.3.tgz`（4.6 MB，sha256 `e2abe972af1f8c7a4dc46b1d36f8f27d9e127da7aacb54e6412ce1da23a338a2`）。打包命令为 `npm pack --pack-destination output --cache /tmp/npm-cache --ignore-scripts`（沙箱内 npm/pnpm 的默认缓存/store 只读；先 `tsc -p tsconfig.build.json` + `tsdown` 出 `lib/`）。
- **备份**：挂载前把 profile 的 `package.json` / `pnpm-lock.yaml` / `node_modules/dsh-better-sidebar` 备份到 `output/profile-backup/20261029-031113-0283/`。
- **挂载**：把 `~/.dsh/profiles/web/package.json` 的依赖改指 `output/dsh-better-sidebar-0.28.3.tgz`，在 profile 目录执行 `pnpm install --prefer-offline`（这一步需要在 workspace 沙箱之外写 `~/.dsh` 与 pnpm store）；结果 `dsh-better-sidebar 0.28.2 → 0.28.3`，`node_modules/dsh-better-sidebar/lib/client.js` 与工作区构建产物 **sha1 完全一致**（`67da4a1bcb7e2a4dce8984a70707fc2bff62eb45`），`client-registry.js` 同（`a83cb0d0…`）。
- **生效方式**：本次只改 client half。`@deepseek-ai/dsh-web-app` 的 patch 里 `client-hmr` 是**常挂**行（500 ms stat 轮询每个 client bundle），profile 又是 `nodeLinker: hoisted`，所以它盯的 `node_modules/dsh-better-sidebar/lib/client.js` 被替换后（mtime/ctime/size 变化）会走 `clientModules.rebuilt()` 重发布并通过 `/plugins/events` SSE 通知浏览器重载该 client 模块；宿主半（`lib/index.js` 内容未变，sha1 一致）无需重启 `dsh web`。页面若未自动更新，硬刷新一次即可。
- **回滚**：把 `~/.dsh/profiles/web/package.json` 指回 `output/dsh-better-sidebar-0.28.2.tgz` 并在 profile 目录 `pnpm install`；或整目录还原 `output/profile-backup/20261029-031113-0283/` 里备份的 `dsh-better-sidebar`。
- **未直接验证**：3080 的 GUI 有鉴权（不带 cookie 访问 `/` 为 401、`/plugins/...` 为 404），沙箱内无法抓取线上 bundle；线上效果以页面行为为准——打开 `.md` 的「在浏览器中打开」应得到 `/sidebar/file/<文件名>.md?sessionId=…`。
- **门禁**：`tsc --noEmit`、改动文件 `eslint`、`tests/service.spec.ts` 与 4 个 URL 相关 spec 均绿；`tests/market-manifest.spec.ts` 的 packed-manifest 用例在沙箱内因 `pnpm pack` 无法写 store 失败（环境限制，与本改动无关）。

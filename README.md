# AnswerLens

**Read AI answers deeply, without losing your place.**

A local, math-friendly reading workspace for long AI-generated answers. Read actively, ask questions about specific passages, and explore connected explanations without losing context.

**读懂 AI 的长回答，而不只是读完。**

[English](#english) · [简体中文](#简体中文) · [Download / 下载](https://github.com/yuhangchenn/answerlens/releases/latest)

![Platform](https://img.shields.io/badge/macOS-15%2B%20%7C%20Apple%20silicon-333333) ![Release](https://img.shields.io/github/v/release/yuhangchenn/answerlens) ![API key](https://img.shields.io/badge/API%20key-not%20required-2e7d32)

## English

### Why AnswerLens?

AI can generate a detailed explanation in seconds. Understanding it takes much longer.

When reading a mathematical proof, studying a paper with AI, or learning an unfamiliar technical concept, you rarely understand everything on the first pass. You need to revisit definitions, question individual steps, compare explanations, and keep track of what you have actually read.

Chat is linear. Understanding is not. Each follow-up produces another answer, pushing the original explanation further away. After a few rounds, finding the right equation can become harder than understanding it.

**AnswerLens turns AI answers into documents you can actively read, question, and revisit.** It connects the original text, your reading progress, your questions, and their replies into a navigable reading workspace.

It complements your existing ChatGPT workflow rather than replacing it. You keep using the AI interface you prefer, while AnswerLens helps you work through its output at your own pace. No separate AI API key or browser extension is required.

### Quick start

Requires an Apple silicon Mac running macOS 15 or later.

1. Download the [latest DMG](https://github.com/yuhangchenn/answerlens/releases/latest).
2. Open the DMG, drag AnswerLens into Applications, and launch it. Quit the existing app before upgrading.
3. Copy an AI answer, switch to AnswerLens, and press **⌘I** to import it. Use **⌘O** to open a local Markdown file instead.
4. Start reading, highlighting, and asking questions.

The app uses an ad-hoc signature and is not notarized by Apple. macOS may display a security warning.

### How it works

1. **Import.** Copy a long AI answer as Markdown, or open a local Markdown file.
2. **Read.** Track reading progress and highlight important passages. Use the table of contents or keyboard shortcuts to navigate.
3. **Question.** Attach questions to sentences, equations, sections, or the entire document. Keep reading without sending every question immediately.
4. **Ask.** Select your questions and copy a generated prompt containing the relevant excerpts and LaTeX. Paste it into your original ChatGPT conversation.
5. **Connect.** Import the AI's reply, review the proposed question–reply matches, and save them. Read each explanation beside its source text.
6. **Explore.** Open a reply as a new document, ask further questions, or return to an earlier explanation through the relationship graph. Resume later without reconstructing the conversation.

The exchange with ChatGPT uses copy and paste. AnswerLens generates follow-up prompts and helps match replies; it does not call an AI API, automatically send requests, or verify the correctness of an AI answer.

### Features

| Area | What you can do |
| --- | --- |
| **Active reading** | Mark passages and sections as read, enable an optional dwell-time-based reading estimate, or disable progress tracking. Highlight text and equations independently of questions. |
| **Ask and explore** | Anchor questions to source passages, send them in batches, customize five levels of answer detail, and link the returned explanations. Mark questions as resolved when you understand them. |
| **Connected documents** | Follow recursive replies, link documents as previous and next chapters, and navigate both types of relationships in a single graph. |
| **Technical reading** | Render LaTeX, open numbered equation references across related documents, search a dedicated notation table by LaTeX, and repair recognized broken Mermaid imports by pasting their source. |
| **Split-view workspace** | Keep the current explanation in view while opening a reply, another section, an earlier document, or a PDF in the right pane. Drag related documents and sections into the reading workspace. |
| **Local library** | Organize saved documents and replies into folders, rename or archive them, and resume reading. Customize the interface, reading colors, keyboard shortcuts, and AI reply language. |

### Follow the question, not just the conversation

Suppose you are studying a convergence proof. You understand the theorem, but not why a conditional expectation vanishes. You attach a question to that step and ask for an explanation. That explanation leads to another question about Markovian noise.

Instead of scrolling through a growing chat thread, you can navigate the main line of study and its follow-up branches together:

```text
Convergence of stochastic gradient descent
├── Why is this conditional expectation zero?
│   └── Martingale difference noise
│       └── What changes under Markovian noise?
│           └── The Poisson equation
├── Why do we need this step-size condition?
│   └── Summability and convergence
↓ Next chapter
Stochastic approximation with Markovian noise
└── How does the mixing rate affect convergence?
    └── Finite-time error analysis
```

Each imported reply can become a document with its own questions and reading progress. The relationship graph connects both sequential chapters and recursive follow-ups.

You can also drag a related document into the right pane to compare two explanations, or drop a PDF there to keep the original paper alongside the AI's explanation.

The goal is to organize reading around what you are trying to understand, rather than the order in which messages were generated.

### Read with the keyboard

The desktop app includes customizable, Vim-inspired reading shortcuts. The defaults below apply to a fresh desktop installation; existing preferences take precedence.

| Shortcut | Action |
| --- | --- |
| J / K | Move to the next / previous passage |
| N / Shift+N | Jump to the next / previous unread passage |
| L | Toggle the current passage as read (manual mode) |
| Shift+R | Mark preceding passages as read (manual mode) |
| Q / Shift+Q | Ask about the current passage / entire document |
| ⌘F | Search the notation table, when available |
| ⌘I / ⌘O | Import the clipboard / open a Markdown file |
| ⌘L | Open the library |

Choose manual progress tracking when checking a derivation step by step, or automatic reading estimation when working through longer material. The latter accumulates time spent on visible passages in a configurable reading area. It estimates reading activity, not comprehension.

### Make AI answers easier to read

AnswerLens imports plain text or Markdown from any AI that lets you copy its answer as text. Check that copied formulas retain their LaTeX source. Use `$` for inline math and `$$` for display math. Import also converts `\(\)` and `\[\]`. You can add the following to your AI's custom instructions:

```text
Write mathematical explanations in Markdown and LaTeX.

Give important displayed equations unique labels using \tag{...},
for example \tag{3.1} or \tag{A.2}. Refer back to them using
"Equation (3.1)" or "Equation (A.2)".

At the end of each mathematical answer, include:

### Notation Table

| Symbol | Meaning |
| --- | --- |
| $\lambda$ | Risk parameter |

List the important symbols in order of first appearance, one
symbol per row. Use LaTeX for the symbols. Omit the table if
there is no mathematical notation.
```

**Equation references.** AnswerLens looks up `Eq. (3.1)` by the number in `\tag{3.1}`. For example, put `x=1 \tag{3.1}` between two lines containing `$$`. Without a matching label, the formula can still render and the reference stays plain text. Click a recognized reference to preview its defining equation in the right pane. AnswerLens looks in the current document and eligible related documents: ancestors, earlier linked chapters, and their follow-up replies. If multiple formulas match in the selected search scope, choose the intended source. Use unique labels to avoid ambiguity.

**Notation table.** Use exactly two columns, `Symbol` and `Meaning` or `符号` and `含义`, with at least one data row. Tables that fail extraction stay in the document. A correctly formatted `Notation Table` (or `符号表`) at the end of a document is extracted into a dedicated reference pane. Search the Symbol column using LaTeX source, such as `\lambda` or `\mathbb{E}`. Switch between the notation table and the relationship graph as needed.

**Mermaid diagrams.** If a recognized ChatGPT Mermaid import contains broken diagram text, paste the original Mermaid source, preview it, and save the repair. The original content remains recoverable.

**Matching imported replies.** Exported questions carry an ID marker. Ask the AI to start each reply with `## [AL:document-id:question-id] Short title`, copying the actual marker from the prompt exactly once. Use level-three or deeper headings inside each reply and paste the Markdown without an outer code fence. Headings such as `## Question 1` can still identify reply sections. Only a unique marker for a question in the current document links automatically. Assign missing, repeated, or unknown markers manually in the import preview.

To check another AI, first import a sample containing a formula, then export two questions and verify that their markers survive in the pasted reply. The workflow requires no AI API.

### Local data and privacy

AnswerLens runs a local service bound to loopback (port `18731` by default). The default archive for new installations is:

```text
~/Library/Application Support/AnswerLens/Archive
```

Markdown documents, annotations, linked replies, chapter relationships, manual reading progress, and diagram repairs are stored in the archive. You can keep the archive in a folder you sync yourself, such as OneDrive.

Some data is specific to the browser or desktop WebView: ordinary highlights, automatic reading estimates, interface preferences, and cached PDF previews. These are not all included in an archive backup and do not automatically sync between clients. Back up the archive before upgrading or migrating, and keep the existing client data if you rely on these local settings and previews.

AnswerLens does not send prompts to an AI service on your behalf. Content you choose to paste into ChatGPT remains subject to its data policies. Remotely hosted images or external links in documents may access their respective hosts.

### Advanced installation and development

<details>
<summary>Standalone CLI and agent-assisted setup</summary>

The recommended installation is the desktop DMG. If you prefer the browser-based CLI or want a system-wide clipboard-import shortcut, the standalone prebuilt [v0.3.1 CLI release](https://github.com/yuhangchenn/answerlens/releases/tag/v0.3.1) is available for Apple silicon. It predates some v0.3.2 reader features.

Extract and install the executable:

```sh
tar -xzf answerlens-v0.3.1-macos-arm64.tar.gz
cd answerlens-v0.3.1-macos-arm64
mkdir -p "$HOME/.local/bin"
install -m 755 answerlens "$HOME/.local/bin/answerlens"
"$HOME/.local/bin/answerlens" --version
"$HOME/.local/bin/answerlens" library
```

Other commands:

```sh
"$HOME/.local/bin/answerlens" clipboard
"$HOME/.local/bin/answerlens" open "/path/to/notes.md"
```

For a global shortcut, create a macOS Shortcut with a **Run Shell Script** action that runs `"$HOME/.local/bin/answerlens" clipboard`, then assign an available keyboard shortcut. Unlike the desktop app's ⌘I, this can be invoked outside the app.

You can also ask Codex, Claude Code, or another agent with access to your Mac to help:

```text
Install AnswerLens from https://github.com/yuhangchenn/answerlens.
Check my Mac's compatibility, use the official release, and
preserve existing data. If I request a global clipboard shortcut,
help me configure it and explain which client it opens.
```

Installation agents should verify release checksums when available, avoid sudo and changes to Gatekeeper, preserve existing archives and preferences, and ask before modifying keyboard shortcuts or reading the user's clipboard. For a non-interactive CLI check, use `answerlens library --no-open`.

The CLI supports the following environment variables:

| Variable | Purpose |
| --- | --- |
| `ANSWERLENS_ARCHIVE` | Archive directory |
| `ANSWERLENS_STATE_DIR` | Runtime state directory |
| `ANSWERLENS_PORT` | Local service port |

</details>

<details>
<summary>Build from source and run tests</summary>

The project uses Bun, React, TypeScript, and a native macOS wrapper. From the repository root, build the standalone reader:

```sh
bun install --frozen-lockfile --ignore-scripts --filter @answerlens/app
bun run build:answerlens
```

The executable is at `apps/answerlens/dist/answerlens`.

To build the macOS DMG from the v0.3.2 source on Apple silicon with the Xcode command-line tools installed:

```sh
bash apps/answerlens/macos/build-dmg.sh --release
```

Run checks and tests:

```sh
bun run --cwd apps/answerlens typecheck
bun test apps/answerlens/tests/store.test.ts
DOM_TESTS=1 bun test --isolate apps/answerlens/tests/ui.test.tsx
python3 -B apps/answerlens/tests/migration_test.py -v
```

See the [technical guide](docs/agent-guides/answerlens.md) for architecture and migration details.

</details>

### Feedback and contributions

AnswerLens is built around the everyday experience of studying with AI. If a part of your reading workflow still feels unnecessarily difficult, open an [issue](https://github.com/yuhangchenn/answerlens/issues) and describe what you were trying to understand and what interrupted you.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance.

---

## 简体中文

### 为什么做 AnswerLens？

AI 几秒钟就能生成一篇很长的解释，但人真正理解它，往往需要很久。

尤其是在读数学证明、借助 AI 阅读论文或学习陌生的技术概念时，你很难从头到尾一次读懂。你需要回顾定义、核对推导、追问某个公式，并记住自己究竟读到了哪里，还有哪些疑问没有解决。

聊天是线性的，理解却不是。每一次追问都会产生新的回答，把原来的解释推得更远。几轮对话之后，找到此前的某个公式，可能比理解它还麻烦。

**AnswerLens 将 AI 的长回答变成可以持续阅读、批注和深入探索的文档。** 原文、阅读进度、疑问和回复被组织在同一个可导航的阅读工作台中。

它不是新的 AI 聊天客户端，而是现有 ChatGPT 工作流的补充。你可以继续使用熟悉的 AI 界面，再按照自己的节奏消化它生成的内容。无需额外的 AI API Key，也不需要浏览器扩展。

### 快速开始

支持运行 macOS 15 或以上版本的 Apple 芯片 Mac。

1. 下载[最新版 DMG](https://github.com/yuhangchenn/answerlens/releases/latest)。
2. 打开 DMG，将 AnswerLens 拖入「应用程序」并启动。升级前请先退出旧版本。
3. 复制一段 AI 回答，切换至 AnswerLens，按 **⌘I** 导入；也可以按 **⌘O** 打开本地 Markdown 文件。
4. 开始阅读、高亮和提问。

App 使用 ad-hoc 签名，尚未通过 Apple 公证，macOS 可能显示安全提示。

### 使用流程

1. **导入：** 复制 AI 回答的 Markdown，或打开本地 Markdown 文件。
2. **阅读：** 记录阅读进度、高亮重点，通过目录或快捷键定位内容。
3. **记录疑问：** 针对句子、公式、章节或整篇文档提问，不必每次遇到疑问就中断阅读。
4. **批量追问：** 选中需要解决的疑问，一键生成包含原文及 LaTeX 的提示词，粘贴回原来的 ChatGPT 会话。
5. **关联回复：** 导入 AI 的新回答，检查疑问与回复的配对关系并保存，在右栏对照阅读。
6. **继续探索：** 将回复打开为新文档，进一步追问，也可以通过关系图谱返回之前的解释，下次继续阅读。

与 ChatGPT 的交互通过复制、粘贴完成。AnswerLens 帮助生成追问提示词及关联回复，不会自动向 AI 发起请求，也不会替你验证回答的正确性。

### 核心功能

| 模块 | 功能 |
| --- | --- |
| **主动阅读** | 手动标记段落及章节已读，启用基于停留时间的自动阅读估计，或关闭进度追踪；独立高亮文字和公式。 |
| **提问与探索** | 针对原文提问、批量追问、自定义五档回答详略提示词、关联回复、标记已解决的疑问。 |
| **关联文档** | 递归追问、前后篇关联，以及统一展示两类关系的关系图谱。 |
| **技术阅读** | LaTeX 渲染、跨关联文档公式引用、独立符号表及 LaTeX 搜索；通过粘贴源码修复可识别的 Mermaid 导入乱码。 |
| **分屏工作台** | 在保留当前阅读位置的同时，通过右栏查阅回复、其他章节、关联文档或 PDF；支持拖拽文档和章节。 |
| **本地阅读库** | 文档及回复的持久化保存、文件夹管理、重命名、归档，以及界面、阅读配色、快捷键和回答语言设置。 |

### 让理解决定阅读路径

假设你正在学习随机梯度下降的收敛性证明。你看懂了定理的大致结论，却不明白为什么某个条件期望为零。追问之后，你又想知道在 Markovian noise 下，这一步应该如何处理。

在 AnswerLens 中，这些疑问不会只留下不断增长的聊天记录，而是形成可以随时回顾的阅读路径：

```text
随机梯度下降的收敛性
├── 为什么这里的条件期望为零？
│   └── Martingale difference noise
│       └── 如果是 Markovian noise 呢？
│           └── Poisson equation
├── 为什么需要这个步长条件？
│   └── 可求和性与收敛
↓ 下一篇
Markovian noise 下的随机逼近
└── Mixing rate 如何影响收敛性？
    └── Finite-time error analysis
```

每一篇回复都可以作为独立文档继续阅读，并拥有自己的疑问及阅读进度。关系图谱同时保留连续阅读的主线和递归探索的分支。

你也可以把关联文档拖到右栏，对照两份解释；或者拖入 PDF，在阅读 AI 推导的同时查阅论文原文。

**让阅读由知识点和理解进度组织，而不是由 AI 消息的生成顺序组织。**

### 键盘优先的阅读体验

桌面版支持可自定义的 Vim 风格阅读快捷键。新安装的默认配置如下，已有设置优先：

| 快捷键 | 操作 |
| --- | --- |
| J / K | 下一段 / 上一段 |
| N / Shift+N | 下一个 / 上一个未读位置 |
| L | 切换当前段落已读状态（手动模式） |
| Shift+R | 将此前内容标为已读（手动模式） |
| Q / Shift+Q | 针对当前段落 / 整篇文档提问 |
| ⌘F | 搜索符号表（存在符号表时） |
| ⌘I / ⌘O | 导入剪贴板 / 打开 Markdown 文件 |
| ⌘L | 打开阅读库 |

核对数学推导时，可以选择手动标记；阅读较长的一般解释时，可以开启自动阅读估计，自定义阅读区域和停留时间阈值。自动模式估计的是阅读活动，而非真正的理解程度。

### 让 AI 输出更适合深度阅读

只要 AI 的回答能复制为文本，AnswerLens 就可以导入纯文本或 Markdown。请确认复制后的公式保留 LaTeX 源码。行内公式使用 `$`，独立公式使用 `$$`，导入时也会转换 `\(\)` 和 `\[\]`。如果你经常阅读数学或技术内容，建议在 AI 的自定义指令中加入以下约定：

```text
使用 Markdown 和 LaTeX 撰写数学解释。

重要的独立公式使用 \tag{...} 添加唯一编号，
例如 \tag{3.1} 或 \tag{A.2}。
引用时使用「公式（3.1）」或「公式（A.2）」。

每次数学回答末尾附上：

### Notation Table

| Symbol | Meaning |
| --- | --- |
| $\lambda$ | 风险参数 |

按首次出现的顺序列出重要符号，每行一个符号，
使用 LaTeX 书写。没有数学符号时省略符号表。
```

**公式查阅。** AnswerLens 通过编号将「公式（3.1）」与带 `\tag{3.1}` 的独立公式匹配。例如，将 `x=1 \tag{3.1}` 放在各自占一行的两个 `$$` 之间。找不到对应编号时，公式仍可渲染，引用保留为普通文字。点击可识别的公式引用，在右栏查看对应公式及原始上下文。查找范围包括当前文档、父级文档、此前关联章节及其追问回复；当选定的查找范围内存在多个候选公式时，可以选择来源。建议尽量使用唯一编号。

**符号表。** 表格必须有且只有两列，表头为 `Symbol` 和 `Meaning` 或 `符号` 和 `含义`，且至少有一行数据。提取失败时，表格保留在正文。文档末尾符合格式的 `Notation Table` 或 `符号表` 会被提取至独立参考栏。可以直接搜索 `\lambda`、`\mathbb{E}` 等 LaTeX 源码，并在符号表与关系图谱之间切换。

**Mermaid 图表。** 如果从 ChatGPT 导入的可识别 Mermaid 图表出现乱码，可以粘贴原始 Mermaid 源码、预览并保存修复，也可以恢复原始内容。

**回复自动关联。** 导出的每道问题都带有一个标记。让 AI 用 `## [AL:文档ID:问题ID] 简短标题` 开始每道回答，每题原样复制一次 Prompt 中的真实标记。题内用三级或更深的标题，粘贴时去掉包住整篇回复的代码围栏。`## 问题 1` 等标题也可用于识别回复段。只有标记对应当前文档中的问题且只出现一次时才自动关联。标记缺失、重复或无法识别时，可在导入预览中手动选择问题。

验证其他 AI 时，先导入一条带公式的回答，再导出两道问题，检查粘贴回来的回复是否保留各自的标记。整个流程无需配置 AI API。

### 本地数据与隐私

AnswerLens 在本机运行，服务仅监听 loopback，默认端口为 `18731`。新安装的默认归档目录为：

```text
~/Library/Application Support/AnswerLens/Archive
```

Markdown 原文、疑问、回复、前后篇关系、手动阅读进度和图表修复信息保存在归档中。你可以将归档放入 OneDrive 等自行管理的同步目录。

普通荧光高亮、自动阅读估计、界面设置和 PDF 预览等部分数据保存在浏览器或桌面 WebView 的本地存储中，并非全部包含在归档备份中，也不会自动在不同客户端之间同步。升级或迁移前建议备份归档，并保留所需的客户端数据。

AnswerLens 不会替你向 AI 服务发送提示词。主动粘贴到 ChatGPT 的内容仍遵循其数据政策；文档中的远程图片及外部链接可能访问相应的站点。

### 进阶安装与开发

推荐使用 DMG 桌面版。如果需要独立 CLI、系统级剪贴板导入快捷键、Agent 辅助安装或从源码构建，请参考英文部分的 [Advanced installation and development](#advanced-installation-and-development)。独立预编译 CLI 当前仍为 v0.3.1，不包含 v0.3.2 的全部新增功能。

架构及迁移说明见 [AnswerLens 技术指南](docs/agent-guides/answerlens.md)。

### 反馈与贡献

AnswerLens 围绕使用 AI 学习和科研时的真实阅读体验开发。如果某个环节仍然打断你的思路，欢迎在 [Issues](https://github.com/yuhangchenn/answerlens/issues) 中反馈你当时想理解什么，以及遇到了什么障碍。

贡献说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## Acknowledgments and licenses / 上游与许可证

AnswerLens is an independent fork of [Plannotator](https://github.com/backnotprop/plannotator) v0.29.8, reusing its Markdown rendering and annotation components.

AnswerLens 是 Plannotator v0.29.8 的独立分支，沿用其 Markdown 渲染及批注组件。

[Upstream provenance / 上游来源](UPSTREAM.md) · [MIT](LICENSE-MIT) · [Apache 2.0](LICENSE-APACHE)

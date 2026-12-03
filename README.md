# AnswerLens

**Read AI answers deeply, without losing your place.**

A local Markdown reader for long AI-generated answers, built for active reading, passage-level questions, and recursive follow-ups.

**读懂 AI 的长回答，而不只是读完。**

[English](#english) · [简体中文](#简体中文) · [Download / 下载](https://github.com/yuhangchenn/answerlens/releases/latest)

![Platform](https://img.shields.io/badge/macOS-Apple%20silicon-333333) ![Release](https://img.shields.io/github/v/release/yuhangchenn/answerlens) ![API key](https://img.shields.io/badge/API%20key-not%20required-2e7d32)

## English

### Why AnswerLens?

AI can generate a detailed explanation in seconds. Understanding it takes much longer.

Ask GPT one question and you get an essay. Ask about a single equation in that essay and you get another essay. A few follow-ups later, you spend more time scrolling than studying. This frustration also shows up in [Reddit discussions about long conversations](https://www.reddit.com/r/ChatGPT/comments/1tg1bvd/chatgpt_really_needs_conversation_markers_or/) and [follow-up questions breaking the reading flow](https://www.reddit.com/r/ChatGPT/comments/1qnka7l/is_it_just_me_or_chatgpt_chats_become_a_mess/). Asking for shorter answers helps sometimes, but detailed explanations are often exactly what you need.

When studying a mathematical proof, reading an unfamiliar technical concept, or working through a long explanation, you rarely read from beginning to end without questions. You need to revisit earlier sections, ask about individual steps, and keep track of what you actually understand.

A linear chat thread makes that difficult: every follow-up pushes the original answer further away, and there is no dedicated reading-progress tracker.

**AnswerLens turns a chat response into a document you can study at your own pace.** It keeps the original text, your questions, AI replies, and reading progress connected.

It complements your existing ChatGPT workflow rather than replacing it. There is no separate AI API key to configure.

### How it works

1. **Import.** Copy a long AI answer as Markdown and paste it into AnswerLens, or open a local Markdown file.
2. **Read and annotate.** Mark passages as read and attach questions directly to sentences, equations, or sections.
3. **Ask.** Select one or more questions and copy a generated prompt containing their original excerpts and LaTeX. Paste it into your existing ChatGPT conversation.
4. **Connect the answers.** Import ChatGPT's reply. AnswerLens matches replies to their questions, so you can read them beside the source text.
5. **Go deeper or resume later.** Open a reply as a full document, ask further questions, return to its parent, or pick up where you left off tomorrow.

The workflow uses copy and paste; AnswerLens does not automatically send requests to ChatGPT.

### Features

| Feature | What it helps you do |
| --- | --- |
| **Reading progress** | Mark individual passages or whole sections as read. Resume without rereading everything. |
| **Anchored questions** | Ask about a particular sentence, formula, or section without losing its context. |
| **Batch follow-ups** | Collect several questions while reading, choose the desired answer detail, and send them together. |
| **Recursive reading** | Treat a follow-up answer as another document with its own questions and progress. Navigate back through breadcrumbs. |
| **Split-view review** | Read replies or earlier sections in the right pane while keeping your place in the main text. |
| **Math-friendly Markdown** | Read LaTeX equations rendered in place, with support for annotating formulas and fitting wide equations. |
| **Persistent library** | Keep documents, related replies, annotations, and reading state organized with folders and archiving. |
| **Independent language settings** | Choose the interface language and the requested AI reply language separately. |

### Follow a question, not just a conversation

For example, while reading an explanation of a convergence theorem, you may understand the overall result but not why a particular inequality holds. Select that inequality, write your question, and continue reading. Later, send all your collected questions in a single prompt.

A recursive follow-up might look like this:

```text
Original explanation: Convergence of stochastic gradient descent
├── Q1: Why is this conditional expectation zero?
│   └── Reply: Martingale difference noise
│       └── Q: What changes under Markovian noise?
│           └── Reply: Poisson equation and Markovian dependence
└── Q2: Why do we need this step-size condition?
    └── Reply: Summability and convergence
```

Each reply remains associated with the passage that prompted it. You can revisit the original explanation through breadcrumbs, and mark questions as resolved once you understand them.

### Install

#### Install with an AI agent

Already using Codex, Claude Code, or another agent with access to your Mac? Give it this repository URL or copy the prompt below. Let your agent handle the setup instead of following the terminal instructions yourself.

```text
Install and configure AnswerLens on my Mac:
https://github.com/yuhangchenn/answerlens

Check compatibility, install the latest prebuilt release, and
verify that it works. Set up a macOS Shortcut and a global
keyboard shortcut to import my clipboard. Keep my existing
data and settings, and show me how to start reading.
```

**For installation agents:** Check macOS and CPU architecture first. Download the matching release from the official GitHub Releases page and verify the archive against `SHA256SUMS`. Install the executable at `~/.local/bin/answerlens` without requiring sudo. Verify it with `~/.local/bin/answerlens --version` and `~/.local/bin/answerlens library --no-open`. Preserve any existing archive and settings.

For the clipboard workflow, create a macOS Shortcut with a **Run Shell Script** action that runs `"$HOME/.local/bin/answerlens" clipboard`. Help the user assign an available keyboard shortcut (e.g. ⌘⇧L); if you cannot configure Shortcuts directly, provide the few remaining UI steps. Ask before changing existing shortcuts or security settings. Do not disable Gatekeeper or read the user's clipboard during installation.

Once configured, the everyday workflow is simply: **Copy an AI answer → press the shortcut → start reading.**

#### Manual installation

For the macOS app, download the latest DMG from GitHub Releases and drag AnswerLens into Applications. The app requires macOS 15 or later and uses an ad-hoc signature without Apple notarization.

The current prebuilt release targets Apple silicon Macs (arm64). Download the [v0.3.1 command-line release](https://github.com/yuhangchenn/answerlens/releases/tag/v0.3.1). For the CLI, extract the downloaded archive in Terminal and launch the library:

```sh
tar -xzf answerlens-v0.3.1-macos-arm64.tar.gz
cd answerlens-v0.3.1-macos-arm64
./answerlens library
```

The executable includes the reader and opens it in your default browser. There is no separate browser extension or AI API setup.

To install the command in your user directory (optional):

```sh
mkdir -p "$HOME/.local/bin"
install -m 755 answerlens "$HOME/.local/bin/answerlens"
"$HOME/.local/bin/answerlens" clipboard
```

From the extracted directory, you can also run:

```sh
./answerlens clipboard
./answerlens open "/path/to/notes.md"
```

The distributed executable uses an ad-hoc signature, without Developer ID signing or Apple notarization.

### Local data and storage

AnswerLens runs a local service bound to loopback, using port `18731` by default. The default archive for new installations is:

```text
~/Library/Application Support/AnswerLens/Archive
```

Each document has its own Markdown source, annotations, and reading progress. Linked replies are stored as separate documents and grouped with the original in the library.

You can place your archive in a OneDrive-synced folder. If there is exactly one existing OneDrive AnswerLens archive and no local archive, AnswerLens continues using the existing archive. The runtime authentication key remains in the local state directory.

| Environment variable | Purpose |
| --- | --- |
| `ANSWERLENS_ARCHIVE` | Select the archive location |
| `ANSWERLENS_STATE_DIR` | Select the runtime-state directory |
| `ANSWERLENS_PORT` | Change the local server port |

Your reading library is stored locally (or in a sync folder you choose). Text you paste into ChatGPT remains subject to ChatGPT's own data policies.

### Build from source

The release was built with Bun 1.4.5. From the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts --filter @answerlens/app
bun run build:answerlens
```

The executable is at `apps/answerlens/dist/answerlens`.

Run checks and tests:

```sh
bun run --cwd apps/answerlens typecheck
bun test apps/answerlens/tests/store.test.ts
DOM_TESTS=1 bun test --isolate apps/answerlens/tests/ui.test.tsx
python3 -B apps/answerlens/tests/migration_test.py -v
```

See the [AnswerLens technical guide](docs/agent-guides/answerlens.md) for architecture and migration details.

### Feedback and contributions

If AnswerLens helps with your learning or research, or if something interrupts your reading workflow, feel free to open an [issue](https://github.com/yuhangchenn/answerlens/issues). See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance.

### Acknowledgments and licenses

AnswerLens is an independent fork of [Plannotator](https://github.com/backnotprop/plannotator) v0.29.8. It reuses upstream Markdown rendering and annotation components.

[Upstream provenance](UPSTREAM.md) · [MIT license](LICENSE-MIT) · [Apache 2.0 license](LICENSE-APACHE)

---

## 简体中文

### 为什么做 AnswerLens？

AI 几秒钟就能生成一篇很长的解释，但人真正理解它，往往需要很久。

问 GPT 一个问题，它给你一篇小论文；对其中一个公式追问，又得到一篇小论文。追问几轮之后，时间都花在上下翻找了。Reddit 上也有用户吐槽[长对话难以导航](https://www.reddit.com/r/ChatGPT/comments/1tg1bvd/chatgpt_really_needs_conversation_markers_or/)，以及[频繁追问打乱阅读节奏](https://www.reddit.com/r/ChatGPT/comments/1qnka7l/is_it_just_me_or_chatgpt_chats_become_a_mess/)。当然，可以要求 GPT 少说一点，但很多时候，我们恰恰需要足够详细的解释。

尤其是在读数学证明、技术文档或学习陌生概念时，你不太可能从头到尾一次看懂。你需要反复回顾前文，追问某个公式或推导，并记住自己究竟读到了哪里、还有哪些地方没弄明白。

但传统聊天界面是线性的：追问几轮，原回答就被推到了很远的地方。想继续阅读时，还得重新找原文、找对应的回复。

**AnswerLens 把 AI 的长回答变成可以持续阅读、批注和深入追问的文档。** 原文、阅读进度、疑问及其回复始终关联在一起。

它不是新的 AI 聊天客户端，而是现有 ChatGPT 工作流的补充。不需要额外配置 AI API Key，也不需要放弃已经习惯的网页端。

### 使用流程

1. **导入回答：** 从 AI 聊天页面复制 Markdown，粘贴到 AnswerLens，也可以打开本地 Markdown 文件。
2. **边读边问：** 标记已经读懂的段落，选中有疑问的句子、公式或章节，记录具体问题。
3. **批量追问：** 勾选想问的问题，设置回答详略，一键复制包含原文和 LaTeX 的提示词，粘贴回原来的 ChatGPT 会话。
4. **对照阅读：** 导入 AI 的新回复，AnswerLens 将回复与对应疑问关联。点击原文中的批注，即可在右栏查看解释。
5. **深入阅读或稍后继续：** 将回复打开为新的完整文档，继续提出下一层疑问；也可以返回原文，或者关闭阅读器，下次接着读。

目前通过复制、粘贴完成与 ChatGPT 的交互，AnswerLens 不会自动向 ChatGPT 发起请求。

### 核心功能

| 功能 | 解决什么问题 |
| --- | --- |
| **阅读进度** | 支持段落级、章节级已读标记。下次打开时，不必重新判断自己读到了哪里。 |
| **原文关联提问** | 针对某句话、某个公式或整个章节提问，保留准确的上下文。 |
| **批量追问** | 阅读时先积累疑问，再统一发送给 AI，不必每遇到一个问题就中断阅读。 |
| **递归追问** | 每篇回复都可以作为独立文档继续阅读和提问，通过面包屑返回任意上层文档。 |
| **分屏回顾** | 主栏继续阅读，右栏查看回复、同一文档的其他章节或父文档；两栏独立滚动，重开时恢复右栏内容和位置。 |
| **Markdown 与 LaTeX** | 原地渲染数学公式，支持公式批注，超宽公式可自动缩小。 |
| **持久化阅读库** | 保留文档、阅读进度、批注、疑问及回复，支持文件夹和归档。 |
| **独立语言设置** | 界面语言与要求 AI 使用的回答语言可以分别设置。 |

### 一个实际的学习场景

假设你正在读 AI 对随机梯度下降收敛性的解释。大部分内容都能理解，但你不明白某一步为什么可以交换条件期望，也不知道某个步长条件为什么必要。

你可以先标记已读部分，把疑问直接挂在相应的公式上，继续往下读。读完一节后，再集中把所有疑问发送给 ChatGPT。

追问不是只能沿着聊天记录不断向下滚动，而是可以围绕具体知识点逐层展开：

```text
原回答：随机梯度下降的收敛性
├── 疑问 1：为什么这里的条件期望为零？
│   └── 回复：鞅差噪声
│       └── 进一步追问：如果是 Markovian noise 呢？
│           └── 回复：Poisson equation 与马尔可夫依赖
└── 疑问 2：为什么需要这个步长条件？
    └── 回复：可求和性与收敛
```

每一层都有自己的阅读进度和疑问。通过面包屑可以回到任意上层回复；看懂之后，也可以手动将疑问标为已解决。

这正是 AnswerLens 想解决的问题：**让阅读由知识点和理解进度组织，而不是由 AI 消息的生成顺序组织。**

### 安装（Apple 芯片 Mac）

#### 让 AI Agent 帮你安装

如果你已经在用 Codex、Claude Code 或其他能够操作本机的 Agent，可以直接把本仓库链接发给它，或者复制下面的提示词。不必自己研究终端命令和快捷指令。

```text
帮我在 Mac 上安装并配置 AnswerLens：
https://github.com/yuhangchenn/answerlens

检查兼容性，安装最新的预编译发行版并验证运行。
帮我配置读取剪贴板的 macOS 快捷指令和全局快捷键，
保留已有数据与设置，最后告诉我如何开始阅读。
```

**给安装 Agent 的说明：** 先检查 macOS 系统和 CPU 架构，从官方 GitHub Releases 下载匹配的发行包，并通过 `SHA256SUMS` 校验。将可执行文件安装到 `~/.local/bin/answerlens`，无需 sudo。使用 `~/.local/bin/answerlens --version` 和 `~/.local/bin/answerlens library --no-open` 验证运行，保留已有归档和设置。

创建一个 macOS 快捷指令，添加「运行 Shell 脚本」操作，执行 `"$HOME/.local/bin/answerlens" clipboard`。协助用户设置不冲突的键盘快捷键（如 ⌘⇧L）。如果无法直接操作快捷指令 App，则说明剩余的几个手动步骤。修改现有快捷键或安全设置前征得用户同意，不要关闭 Gatekeeper，也不要在安装时读取用户的剪贴板。

配置完成后，日常使用只需：**复制 AI 回答 → 按下快捷键 → 开始阅读。**

#### 手动安装

macOS App 可从 GitHub Releases 下载最新版 DMG，将 AnswerLens 拖入「应用程序」。App 要求 macOS 15 或以上，使用临时签名，未通过 Apple 公证。

目前提供 Apple silicon（arm64）Mac 的预编译版本。前往 [Releases](https://github.com/yuhangchenn/answerlens/releases/latest) 下载。以 v0.3.1 为例，在终端中进入下载文件所在目录，解压并启动：

```sh
tar -xzf answerlens-v0.3.1-macos-arm64.tar.gz
cd answerlens-v0.3.1-macos-arm64
./answerlens library
```

阅读器已经打包在可执行文件中，启动后会在默认浏览器打开。无需另外安装浏览器扩展或配置 AI API。

可选：安装命令到个人目录，以便快速打开剪贴板中的回答。

```sh
mkdir -p "$HOME/.local/bin"
install -m 755 answerlens "$HOME/.local/bin/answerlens"
"$HOME/.local/bin/answerlens" clipboard
```

也可以在解压目录下直接使用：

```sh
./answerlens clipboard
./answerlens open "/path/to/notes.md"
```

此发行版采用 ad-hoc 签名，尚未使用 Developer ID 签名或 Apple 公证。

### 数据存放与同步

AnswerLens 在本机运行，服务仅监听 loopback，默认端口为 `18731`。新安装的默认归档目录是：

```text
~/Library/Application Support/AnswerLens/Archive
```

每篇文档独立保存 Markdown 原文、批注和阅读进度。关联回复作为独立文档保存，在阅读库中归到原文下。

可以把归档放在 OneDrive 同步目录中。如果本地归档尚未创建，且只找到一个已有的 OneDrive AnswerLens 归档，应用会继续使用它。运行时认证密钥保存在本机状态目录。

| 环境变量 | 用途 |
| --- | --- |
| `ANSWERLENS_ARCHIVE` | 自定义归档目录 |
| `ANSWERLENS_STATE_DIR` | 自定义运行状态目录 |
| `ANSWERLENS_PORT` | 修改本地服务端口 |

阅读库保存在本机或你主动选择的同步目录中。主动粘贴到 ChatGPT 的内容仍遵循 ChatGPT 自身的数据政策。

### 从源码构建

发行版使用 Bun 1.4.5 构建。构建及测试命令见 [Build from source](#build-from-source)。

可执行文件位于 `apps/answerlens/dist/answerlens`。架构和数据迁移说明见 [AnswerLens 技术指南](docs/agent-guides/answerlens.md)。

### 反馈与贡献

如果你也经常用 AI 学习、读论文或理解技术问题，欢迎试用。如果有任何打断阅读体验的细节，或者有希望加入的功能，欢迎在 [Issues](https://github.com/yuhangchenn/answerlens/issues) 中反馈。

贡献说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

### 上游与许可证

AnswerLens 是 [Plannotator](https://github.com/backnotprop/plannotator) v0.29.8 的独立分支，沿用其 Markdown 渲染及批注组件。

[上游来源](UPSTREAM.md) · [MIT 许可证](LICENSE-MIT) · [Apache 2.0 许可证](LICENSE-APACHE)

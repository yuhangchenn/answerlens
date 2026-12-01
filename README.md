# AnswerLens

**Read AI answers deeply, without losing your place.**

A local Markdown reader for long AI-generated answers, built for active reading, passage-level questions, and recursive follow-ups.

**读懂 AI 的长回答，而不只是读完。**

[English](#english) · [简体中文](#简体中文) · [Download / 下载](https://github.com/yuhangchenn/answerlens/releases/latest)

![Platform](https://img.shields.io/badge/macOS-Apple%20silicon-333333) ![Release](https://img.shields.io/github/v/release/yuhangchenn/answerlens) ![API key](https://img.shields.io/badge/API%20key-not%20required-2e7d32)

## English

### AI can write faster than you can read

Ask ChatGPT one question and you get an essay. Ask about a sentence in that essay and you get another essay. By the third follow-up, the formula you originally wanted to understand is several screens away.

Sound familiar? You're not alone. People on r/ChatGPT have described the same frustrations:

- [“ChatGPT's answers too long, verbose and a lot of noises”](https://www.reddit.com/r/ChatGPT/comments/1s7ij9h/chatgpts_answers_too_long_verbose_and_a_lot_of/) — even reading and scrolling through an answer can become work in itself.
- [“Why do GPT responses feel exhausting even when they're right?”](https://www.reddit.com/r/ChatGPT/comments/1sl80c0/why_do_gpt_responses_feel_exhausting_even_when/) — a well-formatted answer isn't necessarily an easy one to think through.
- [“ChatGPT really needs conversation ‘markers’ or better UI navigation”](https://www.reddit.com/r/ChatGPT/comments/1tg1bvd/chatgpt_really_needs_conversation_markers_or/) — a few follow-ups later, finding the original explanation becomes a scrolling exercise.

Of course, you can ask ChatGPT to be more concise. But what if you actually **want** a detailed explanation? A mathematical proof or a technical concept cannot always be reduced to three bullet points.

The problem is not just how much AI writes. It's that a linear chat is a poor reading environment for complex material. Chat history records what was said, not what you have read, understood, or still need to ask about.

### Enter AnswerLens

**ChatGPT generates the answer. AnswerLens helps you work through it.**

Instead of treating every answer as another message in a conversation, AnswerLens treats it as a document you can study at your own pace.

- Know what you have already read and where to resume.
- Attach a question to the exact sentence or equation that confused you.
- Collect questions without interrupting your reading, then ask them together.
- Explore follow-up answers recursively, without losing the original context.

Keep using the ChatGPT interface and model you already prefer. AnswerLens is a companion reader, not another AI chatbot. No separate AI API key is required.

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

The current prebuilt release targets Apple silicon Macs (arm64). Download the [latest release](https://github.com/yuhangchenn/answerlens/releases/latest). For v0.3.0, extract the downloaded archive in Terminal and launch the library:

```sh
tar -xzf answerlens-v0.3.0-macos-arm64.tar.gz
cd answerlens-v0.3.0-macos-arm64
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

### GPT 写得太快了，人却读不了那么快

问 GPT 一个问题，它给你一篇小论文。对其中一个公式追问，又得到一篇小论文。追问三轮之后，最初想弄懂的公式已经被推到了好几屏之外。

这并不只是我一个人的感受。Reddit 上的 r/ChatGPT 也有不少类似的吐槽：

- [ChatGPT 的回答太长、太啰嗦，噪声太多](https://www.reddit.com/r/ChatGPT/comments/1s7ij9h/chatgpts_answers_too_long_verbose_and_a_lot_of/)：光是阅读和滚动，就已经很耗费精力。
- [为什么 GPT 的回答即使是对的，读起来也这么累？](https://www.reddit.com/r/ChatGPT/comments/1sl80c0/why_do_gpt_responses_feel_exhausting_even_when/)：排版清晰不等于容易理解，更不等于容易思考。
- [ChatGPT 真的需要更好的对话标记和导航](https://www.reddit.com/r/ChatGPT/comments/1tg1bvd/chatgpt_really_needs_conversation_markers_or/)：追问几次之后，回顾原回答就变成了不断向上翻找。

当然，可以在自定义指令里要求 GPT 少说一点。但如果你本来就需要一份详细的回答呢？数学证明、论文讲解、复杂的技术概念，并不总能压缩成三条 bullet points。

**问题不只是 AI 写得太多，而是聊天界面并不适合深度阅读。** 聊天记录能告诉你 AI 说过什么，却很难告诉你哪些内容已经读过、哪些已经理解、哪些疑问还没解决。

### 所以有了 AnswerLens

**ChatGPT 负责生成回答，AnswerLens 帮你真正读懂回答。**

AnswerLens 不再把长回答仅仅当作聊天记录中的一条消息，而是把它当作一份可以慢慢消化的文档。

- 记录阅读进度，不用每次重新寻找自己读到了哪里。
- 把疑问直接挂在看不懂的句子、公式或章节上。
- 边读边积累问题，集中追问，而不是频繁打断思路。
- 对回复继续递归追问，同时保留返回原文的路径。

它不是另一个 AI 聊天客户端，而是现有 ChatGPT 工作流的补充。你仍然可以使用熟悉的网页端和模型，无需额外配置 AI API Key。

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

目前提供 Apple silicon（arm64）Mac 的预编译版本。前往 [Releases](https://github.com/yuhangchenn/answerlens/releases/latest) 下载。以 v0.3.0 为例，在终端中进入下载文件所在目录，解压并启动：

```sh
tar -xzf answerlens-v0.3.0-macos-arm64.tar.gz
cd answerlens-v0.3.0-macos-arm64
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

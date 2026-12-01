# AnswerLens

[English](#english) · [简体中文](#简体中文)

## English

AnswerLens is a Mac reader for long AI-generated answers. In a chat thread, a follow-up can push the original explanation far up the page. When you return to a tricky sentence or formula, you have to scroll back and work out which reply went with it. AnswerLens keeps the answer, your questions, and the replies together.

## Read, ask, and follow up

1. **Read by section.** Paste the answer as Markdown or open a file. Equations render in place. Use the outline to jump between sections and mark passages or whole sections as read.
2. **Ask about a specific passage.** Select a sentence or equation and write your question. Choose which questions to send and how much detail you want. Copy a single prompt with the original excerpts and LaTeX, then paste it into the same ChatGPT conversation.
3. **Read the follow-up beside the original.** Import the reply to match it to your questions. Clicking a question highlight opens the reply in the right pane. Opening a reply from the question list jumps the reader back to the original passage.
4. **Follow up recursively.** Choose **Read and follow up** to open a reply in the full reader. Ask new questions about that reply and use the breadcrumbs to return to an earlier document. Mark questions as resolved when you’re satisfied.
5. **Resume later.** Reopen a document with your reading progress, annotations, and replies in place. Organize documents with folders and archiving. Set the interface and requested reply languages independently.
6. **Review in split view.** Drag a heading from the outline into the right pane to reopen the full document at that section. Drag a parent title from the breadcrumb trail to read an earlier document in the same pane. The main text stays where you left it. AnswerLens restores the right pane and its scroll position when you reopen the document.

## Install on an Apple silicon Mac

Download the [Apple silicon release](https://github.com/yuhangchenn/answerlens/releases/tag/v0.3.0), then extract it and run the included executable from Terminal.

```sh
tar -xzf answerlens-v0.3.0-macos-arm64.tar.gz
cd answerlens-v0.3.0-macos-arm64
./answerlens library
```

To install the command in your user directory:

```sh
mkdir -p "$HOME/.local/bin"
install -m 755 answerlens "$HOME/.local/bin/answerlens"
"$HOME/.local/bin/answerlens" clipboard
```

Use `answerlens open "/path/to/notes.md"` for a Markdown file, or paste a response on the library page. The executable embeds the reader and opens it in your default browser. This release uses an ad-hoc signature, with no Developer ID signature or Apple notarization.

## Data

The service binds to loopback, on port 18731 by default. For a new installation, the default archive is `~/Library/Application Support/AnswerLens/Archive`. If there is exactly one existing OneDrive AnswerLens archive and no local archive, AnswerLens continues using the existing archive. Use `ANSWERLENS_ARCHIVE` to select an archive and `ANSWERLENS_STATE_DIR` to set the runtime-state directory. Set `ANSWERLENS_PORT` to use another local port.

Each document has its own Markdown, annotations and reading progress. Linked replies are stored as separate documents and grouped under the original in the library. OneDrive can sync an archive stored there. The runtime authentication key belongs to the local state directory.

## Build from source

The release was built with Bun 1.4.5.

```sh
bun install --frozen-lockfile --ignore-scripts --filter @answerlens/app
bun run build:answerlens
bun run --cwd apps/answerlens typecheck
bun test apps/answerlens/tests/store.test.ts
DOM_TESTS=1 bun test --isolate apps/answerlens/tests/ui.test.tsx
python3 -B apps/answerlens/tests/migration_test.py -v
```

The executable is `apps/answerlens/dist/answerlens`. For migration details, see the [AnswerLens guide](docs/agent-guides/answerlens.md).

## Upstream

AnswerLens is an independent fork of Plannotator v0.29.8. It uses upstream Markdown rendering and annotation components. See [upstream provenance](UPSTREAM.md), [MIT license](LICENSE-MIT) and [Apache 2.0 license](LICENSE-APACHE).

## 简体中文

AnswerLens 是一个面向 Mac 的长篇 AI 回答阅读器。在聊天网页里，追问几轮后，原回答常常被推到很上面。想回看某句话或公式时，还要找它对应的回复。AnswerLens 把原文、你的疑问和 AI 的回复关联在一起，方便边读边问。

### 阅读与追问

1. **按章节阅读。** 粘贴 Markdown 或打开文件。公式会直接渲染，可以用目录跳转，并把选中的段落或整个章节标为已读。
2. **针对原文提问。** 选中一句话或一个公式并写下疑问。勾选要追问的问题，选择回答详略，再把包含原文摘录和 LaTeX 的提示词复制回原 ChatGPT 会话。
3. **对照原文看回复。** 导入 AI 的回复后，AnswerLens 会将其关联到对应的疑问。点击正文高亮可在右栏预览。从疑问列表打开回复时，正文会跳到对应段落。
4. **继续追问回复。** 点击「深入阅读」可把回复打开为完整文档，在其中选中文字并提出下一层问题。通过顶部面包屑返回原文或任一上层回复。看懂后，可以手动将疑问标为已解决。
5. **稍后接着读。** 阅读进度、批注和回复会保存。阅读库支持文件夹和归档。界面语言和提示词要求的回复语言可以分别设置。
6. **分屏回顾。** 把左侧目录项拖到右栏，即可打开当前文档全文并定位到该节。想回顾前面的回答时，把顶部路径里的父文档标题拖到右栏即可。主栏停在原来的位置，重开文档时也会恢复右栏内容和滚动位置。

### 在 Apple 芯片 Mac 上安装

下载 [Apple 芯片版](https://github.com/yuhangchenn/answerlens/releases/tag/v0.3.0)，在终端解压并启动。

```sh
tar -xzf answerlens-v0.3.0-macos-arm64.tar.gz
cd answerlens-v0.3.0-macos-arm64
./answerlens library
```

可选。将命令安装到个人目录，再用它打开剪贴板中的回答。

```sh
mkdir -p "$HOME/.local/bin"
install -m 755 answerlens "$HOME/.local/bin/answerlens"
"$HOME/.local/bin/answerlens" clipboard
```

也可以运行 `./answerlens open "/path/to/notes.md"` 打开 Markdown 文件，或直接在阅读库页面粘贴内容。阅读器随可执行文件一起提供，会在默认浏览器中打开。此发行版使用临时签名，未使用 Developer ID 签名或 Apple 公证。

### 数据存放

服务仅监听本机，默认端口为 `18731`。新安装的默认归档目录为 `~/Library/Application Support/AnswerLens/Archive`。如果本地归档尚未创建，且只找到一个已有的 OneDrive AnswerLens 归档，应用会继续使用它。可用 `ANSWERLENS_ARCHIVE` 指定归档目录，用 `ANSWERLENS_STATE_DIR` 指定运行状态目录，用 `ANSWERLENS_PORT` 指定端口。

每篇文档独立保存 Markdown、批注和阅读进度。关联回复单独保存为文档，在阅读库中归到原文下。放在 OneDrive 的归档可由 OneDrive 同步，运行时认证密钥保存在本机状态目录。

### 从源码构建

发行版使用 Bun 1.4.5 构建。构建和测试命令见 [Build from source](#build-from-source)。可执行文件位于 `apps/answerlens/dist/answerlens`。迁移说明见 [AnswerLens 指南](docs/agent-guides/answerlens.md)。

### 上游与许可证

AnswerLens 是 Plannotator v0.29.8 的独立分支，沿用其 Markdown 渲染和批注组件。[上游来源](UPSTREAM.md) · [MIT 许可证](LICENSE-MIT) · [Apache 2.0 许可证](LICENSE-APACHE)

# AnswerLens

AnswerLens is a Mac reader for long AI-generated answers. In a chat thread, a follow-up can push the original explanation far up the page. When you return to a tricky sentence or formula, you have to scroll back and work out which reply went with it. AnswerLens keeps the answer, your questions, and the replies together.

## Read, ask, and follow up

1. **Read by section.** Paste the answer as Markdown or open a file. Equations render in place. Use the outline to jump between sections and mark passages or whole sections as read.
2. **Ask about a specific passage.** Select a sentence or equation and write your question. Choose which questions to send and how much detail you want. Copy a single prompt with the original excerpts and LaTeX, then paste it into the same ChatGPT conversation.
3. **Read the follow-up beside the original.** Import the reply to match it to your questions. Clicking a question highlight opens the reply in the right pane. Opening a reply from the question list jumps the reader back to the original passage.
4. **Resume later.** Reopen a document with your reading progress, annotations, and replies in place. Organize documents with folders and archiving. Set the interface and requested reply languages independently.

## Install on an Apple silicon Mac

Download the [Apple silicon release](https://github.com/yuhangchenn/answerlens/releases/tag/v0.1.0), then extract it and run the included executable from Terminal.

```sh
tar -xzf answerlens-v0.1.0-macos-arm64.tar.gz
cd answerlens-v0.1.0-macos-arm64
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

Each document folder stores its Markdown, annotations, replies and reading progress. OneDrive can sync an archive stored there. The runtime authentication key belongs to the local state directory.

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

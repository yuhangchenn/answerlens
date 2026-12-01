# AnswerLens

AnswerLens is a local Markdown reader for AI answers. It renders equations, tracks which passages you have read, and lets you attach questions and imported replies to the original text.

## Install on an Apple silicon Mac

Extract the release archive and run the included executable from Terminal.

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

## Read and annotate

- Select a passage to mark it as read or unread, or to attach a question.
- Copy selected questions at one of five detail levels. Paste the prompt into the original chat, then import the answer to match its replies to your questions.
- Organize documents into folders, archive them, or permanently delete the managed copy. Use Settings to switch appearance, change reading colors, or choose interface and reply languages independently.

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

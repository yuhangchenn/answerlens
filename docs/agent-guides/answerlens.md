# AnswerLens native reader

The fork's user-facing app lives in `apps/answerlens`. It reuses `packages/ui/components/Viewer` with the existing `onHostDraft` seam. It does not intercept fetch, inject browser scripts, or call the old /api/plan and /api/draft routes. Work here should not change the upstream hook/plan/Inbox apps.

## Architecture

- `server/store.ts`: controlled archive import, unchanged-source reopen, annotation upsert/delete, v1/v2 read-state compatibility, per-operation merging and atomic writes.
- `server/http.ts`: authenticated reader-only API, HTML bootstrap, controlled images and idle lifecycle.
- `server/cli.ts`: clipboard/open/library CLI; starts the compiled daemon lazily. `--no-open` never opens a browser.
- `src/App.tsx`: native Viewer, host-owned unified selection toolbar and comment composer, automatic saved-comment restore, question copy and document library.
- `src/useReading.ts`: canonical UTF-16 selection ranges and Custom Highlight painting. Refresh DOM node references before painting: the shared highlighter splits and replaces text nodes, and stale segments can throw Range IndexSizeError.
- `src/reading.js` / `questions.js`: pure algorithms carried forward from the old reader, not browser extension entrypoints.

Native APIs are under `/api/reader/`: health, document list/register/load, per-document progress/annotations and image assets. Document access checks canonical archive paths. API calls require a runtime key and reject cross-origin writes. Image subrequests use a same-site HTTP-only cookie plus origin context. Do not expose arbitrary filesystem endpoints or reintroduce browser extension transports.

## Data migration

`scripts/migrate.py` backs up the full previous archive outside OneDrive, imports matching unsent native drafts above their tombstones, moves Plannotator to AnswerLens, rewrites only known absolute-path fields, and verifies every source.md hash. It refuses to overwrite an existing destination. Re-running after successful migration is a no-op.

The script writes `~/Library/Application Support/AnswerLens/migration.json`, which names the backup, original/new roots and document hashes. Launch configuration backups are kept in that migration backup's `launch-config` folder. Legacy CLI paths are mapped to the new archive without cloud symlinks.

For rollback, preserve the new archive first, reconcile any newer saved comments, restore the archive/config backups, then restart the old bridge. Do not kill unrelated localhost services. Tests must use isolated temp archive/state roots, never actual user data. CLI probes must use --no-open; any upstream test calling openBrowser must use tests/helpers/no-browser.ts.

## Verification

Run the app's typecheck, production build, store/API tests, DOM_TESTS=1 native UI test, and the Python migration tests. These guard actual KaTeX rendering, restored/editable notes, exact read marking through real shared-highlighter DOM changes, copy and deletion, old path compatibility, API authentication and migration. Real Finder visibility and browser appearance remain user-verified; do not use computer usage.

# Spec Delta: Library-wide search — V1

Status: approved — keep `Ctrl+K` unhandled whenever an editable field has focus.

## Objective and baseline

Find an existing glossary entry without remembering which glossary contains it. Published 1.3.0 has local search within one glossary; the native-tested local `feat/keyboard-shortcuts` baseline (`29aa1b9`) adds shortcut hints and leaves `Ctrl+K` free. This change is separate from import undo and is a candidate for 1.4.0, not authorization to release it.

## User-visible behavior

- A visible, localized **Search library / Поиск по библиотеке** command opens a compact dialog and focuses the search input. `Ctrl+K` opens the same dialog from the main view, using the same physical key in RU and EN. Like other new Ctrl shortcuts, it does not steal focus while editing a text field or open over another dialog, popup, or native chooser. `Ctrl+F` remains unchanged.
- Match by case-insensitive substring in either the term or its translation across all loaded glossaries. Ignore leading and trailing query whitespace. Do not search notes or glossary titles. Rank exact matches ahead of prefixes, then other substrings; for equal ranks preserve library and row order. Identical entries in different glossaries remain distinct.
- Show term, translation, and glossary name in each result. Show separate prompts for an empty query, an empty library, and no matches. Cap the displayed list at 50 and ask the user to refine the query when more matches exist.
- Arrow keys move through results, Enter or click opens the selected result, and Escape closes the dialog and restores the opener's focus. Navigation opens the correct glossary, clears any local filter that would hide the row, and scrolls to and focuses the exact row. Escape does not change glossary or local filter. Resolve the match against live objects when navigating so stale selections cannot open a different entry.

## Implementation boundaries

Use the existing Tauri/Svelte app, JS editor, native dialog conventions and theme tokens. Search data is already available in `db.books` with rows shaped as `[term, translation, note, status]`; keep search and its results in memory. Put pure matching under `src/` and test it separately from the editor interaction. Reuse existing glossary navigation and focus helpers where they fit; do not broaden the current `Ctrl+F` behavior. Existing navigation may update the active-glossary preference, but searching, cancelling, and navigating must not rewrite term or glossary content or create an import/undo operation.

Style: use explicit names for matching and selection; e.g., `const query = rawQuery.trim().toLowerCase();`. Escape user strings using text nodes or the existing escape helper. Use accessible dialog naming, visible keyboard focus, and clear announcements for result state in both UI locales.

- **Always:** test behavior before production changes; verify with isolated library fixtures in browser tests and the desktop WebViews. Keep the shortcut branch and public release intact.
- **Ask first:** new dependencies, storage/schema changes, production install, pushing or publishing.
- **Never:** send queries or library data to an external service or render literal query/row text as HTML.
- **Deferred:** fuzzy/transliterated search, notes and title search, persistent history, external indexes, AI, and cloud sync.

## Verification

- `node --test` — matching across multiple glossaries, Cyrillic/Latin case, duplicates, ordering, empty inputs and bounds, with no mutation of input data.
- `CHROME_BIN=google-chrome-stable bash tests/browser-shortcuts.sh` — existing shortcuts still work. Add the search dialog flow to the browser suite: opening, cancel/focus return, modal and editable guards, selecting a result below the fold and clearing a conflicting filter, empty states and live library replacement.
- `npm run build` and `cargo test --locked --manifest-path src-tauri/Cargo.toml` — existing desktop build and Rust regression suite.
- Fedora WebKitGTK and Windows WebView2 with disposable SQLite: test real key and pointer navigation, EN/RU UI, available keyboard layouts, duplicate text in different glossaries, and compare the fixture's glossary and entry rows after search/cancel/jump. Note any unavailable exact keyboard layout rather than claiming it was tested.

No open storage or architecture decisions. Review the proposed shortcut behavior and scope before implementation.

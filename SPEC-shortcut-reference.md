# Spec Delta: In-app keyboard shortcuts — V1

Status: implemented and verified locally; not published.

## Objective and acceptance

A visible localized `Горячие клавиши` / `Keyboard shortcuts` button next to save status opens a compact, read-only dialog. The footer remains available in an empty library and with the sidebar closed. The dialog groups existing shortcuts into Search, Creation and files, Table, and the Library search dialog; include a distinct contextual line for column sizing. Explain the `Ctrl+K` editable-focus guard at its row, and distinguish text undo from import undo. Use familiar key labels with physical Latin letters in both UI locales.

Keyboard users can open with the focused button, scroll the list, and dismiss with Escape or Close. Focus returns to the footer button. Do not open over another dialog. Closing help must not change the active glossary, filter, search text, or database. It is not a command palette; entries do not execute actions. No new binding for help, system setting, onboarding, dependency, upload or publication.

## Implementation plan

- Add a browser fixture mounting the actual Svelte shell with an isolated fixture and verify it fails before the help exists. Add a single JS catalogue with RU/EN group and row labels: custom global/row key strings drive existing `keydown`, tooltips, `aria-keyshortcuts`, and the dialog. Contextual rows document existing controls, not new global handlers.
- Build the native Svelte modal and footer entry point with existing CSS tokens, readable at a narrow window; include a focusable scroll area and explicit focus restoration. Preserve all prior handlers and local search behavior.
- Verify with `node --test`, existing browser shortcut/search fixtures and the new locale/viewport fixture, `npm run build`, `cargo test --locked --manifest-path src-tauri/Cargo.toml`, and native preview smoke. No modifications to the working library.

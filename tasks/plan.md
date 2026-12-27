# Implementation Plan: Library-wide search

Source: `SPEC-library-search.md`. Start from the isolated `feat/library-search` worktree.

1. Exercise the approved keyboard guard and build the smallest end-to-end search: a compact named dialog with a toolbar command; matching in the live in-memory library; result jump by object identity without entering the SQLite save path. Give `Ctrl+F` no new behavior.
2. Exercise ranking and bounds in Node, and interaction/accessibility states in the existing browser runner; cover composition, text fields, no results, result focus, restored focus, and replacement of the backing library while the dialog is open. Check small layouts and both themes.
3. Build and verify Windows and Fedora in isolated profiles on disposable databases. Compare glossary/entry tables after the UI flow, document usage and produce separate development artifacts. Do not publish, update the release, or modify the installed program.

Boundaries and risks: local filters must never hide the selected row; stale indices must not identify a different row; redraw must not field-steal or break global shortcuts; never embed glossary text as raw HTML. Limit displayed options to keep DOM and navigation responsive.

Task list: `tasks/todo.md`.

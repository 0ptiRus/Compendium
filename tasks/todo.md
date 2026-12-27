# Library-wide search tasks

- [ ] Search and jump: search terms/translations across loaded books from a visible command or `Ctrl+K`; open the exact row with no database save. Verify: Node matching tests, browser keyboard and pointer path, Vite build. (Editor, search module, CSS, browser fixture, matching tests.)
- [ ] Behavioral checkpoint: bound options, preserve ordering and duplicate results, ignore editing and modals, retain local filters on cancel and remove conflicts on jump, invalidate a stale result. Verify: browser selection and focus assertions, full JS tests, accessibility smoke. (Search module, editor/CSS and tests.)
- [ ] Desktop proof: run native Fedora and Windows smoke tests on copied SQLite; verify original glossary and entry rows, test EN/RU UI and actual keyboard layouts, then document and package previews. (Documentation and QA artifacts only.)

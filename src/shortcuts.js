const command = (id, binding, label, note) => ({ id, binding, keys: [binding], label, note });
const context = (keys, label, note) => ({ keys, label, note });

// A command's binding drives event dispatch, the toolbar hint, and the reference.
// Context-only rows document the existing behavior of a focused control.
export const shortcutGroups = [
  { title: ["Поиск", "Search"], rows: [
    command("library-search", "Ctrl+K", ["Поиск по всей библиотеке", "Search the whole library"],
      ["При фокусе в поле ввода нажмите лупу вверху.", "When a text field has focus, use the magnifying glass in the toolbar."]),
    command("search", "Ctrl+F", ["Поиск в текущем глоссарии", "Search the current glossary"]),
  ] },
  { title: ["Создание и файлы", "Creation and files"], rows: [
    command("new", "Ctrl+Shift+N", ["Новый глоссарий", "New glossary"]),
    command("add", "Ctrl+N", ["Новый термин", "New term"]),
    command("import", "Ctrl+I", ["Импорт CSV / Excel", "Import CSV / Excel"]),
    command("export", "Ctrl+E", ["Меню экспорта", "Export menu"]),
  ] },
  { title: ["Таблица", "Table"], rows: [
    command("row-menu", "Shift+F10", ["Меню строки", "Row actions"],
      ["Когда строка в фокусе и текст не выделен.", "When a row has focus and no text is selected."]),
    context(["Enter"], ["Перейти из термина в перевод или на следующую строку", "Move to the translation or the next row"]),
    context(["Esc"], ["Сбросить поиск и фильтр в таблице", "Clear the table search and filter"]),
    context(["Ctrl+V"], ["Вставить список терминов", "Paste a term list"],
      ["В ячейке термина — для многострочного текста или столбцов с табуляцией.", "In a term cell, this applies to multiline or tab-separated text."]),
    context(["Ctrl+Z"], ["Отменить правку текста", "Undo a text edit"],
      ["Не отменяет импорт.", "Does not undo an import."]),
    context(["←", "→"], ["Изменить ширину столбцов с фокусом на разделителе", "Resize columns while a divider has focus"]),
    context(["Shift+←", "Shift+→"], ["Изменить ширину большим шагом", "Resize columns in larger steps"]),
    context(["Enter", "Home"], ["Сбросить ширину с фокусом на разделителе", "Reset column widths while a divider has focus"]),
  ] },
  { title: ["В окне поиска", "In library search"], rows: [
    context(["↑", "↓"], ["Выбрать результат", "Select a result"]),
    context(["Enter"], ["Перейти к строке", "Go to the result row"]),
    context(["Esc"], ["Закрыть поиск и вернуть фокус", "Close search and restore focus"]),
  ] },
];

const commands = shortcutGroups.flatMap(({ rows }) => rows.filter((row) => row.binding));
const bindings = new Map(commands.map(({ id, binding }) => [id, binding]));
const actions = new Map(commands.map(({ id, binding }) => [binding, id]));

export const shortcutFor = (id) => bindings.get(id);
export const shortcutAria = (id) => shortcutFor(id)?.replace(/^Ctrl\+/, "Control+");

export function shortcutAction(event) {
  // Ctrl-letter bindings use the same physical key in RU and EN.
  const key = event.ctrlKey ? /^Key([A-Z])$/.exec(event.code)?.[1] : event.key;
  if (!key) return;
  return actions.get(`${event.ctrlKey ? "Ctrl+" : ""}${event.shiftKey ? "Shift+" : ""}${key}`);
}

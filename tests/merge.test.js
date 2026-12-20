import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMerge, planMerge } from "../src/merge.js";

const original = [
  ["Settings", "Настройки", "Экран", 1],
  ["Écran d’accueil", "Главный экран", "", 1],
  ["Exit", "Выход", "", 1],
];

const incoming = [
  ["Backup", "Резервная копия", "", 2],
  ["Settings", "Параметры", "", 1],
  ["e\u0301cran  d’accueil", "Главный экран", "", 2],
];

test("preview separates additions, duplicates and conflicts without mutating either side", () => {
  const before = structuredClone([original, incoming]);
  const plan = planMerge(original, incoming);
  assert.deepEqual(plan.added, [incoming[0]]);
  assert.deepEqual(plan.duplicates, [incoming[2]]);
  assert.deepEqual(
    plan.conflicts.map(({ before, after }) => [before, after]),
    [[original[0], ["Settings", "Параметры", "Экран", 2]]],
  );
  assert.deepEqual([original, incoming], before);
});

test("applying without a conflict selection leaves verified rows unchanged", () => {
  const plan = planMerge(original, incoming);
  assert.deepEqual(applyMerge(original, plan, new Set()), [
    ...original,
    incoming[0],
  ]);
});

test("applying one selected replacement preserves notes and sends the translation back for review", () => {
  const plan = planMerge(original, incoming);
  assert.deepEqual(applyMerge(original, plan, new Set([0])), [
    ["Settings", "Параметры", "Экран", 2],
    ...original.slice(1),
    incoming[0],
  ]);
  assert.equal(original[0][3], 1);
});

test("repeated rows are skipped; a different meaning of the same term is left unresolved", () => {
  const plan = planMerge(
    [],
    [
      ["Case", "Дело", "Юриспруденция", 1],
      [" case ", "Дело", "Юриспруденция", 2],
      ["case", "Чехол", "Аксессуары", 1],
      ["Draft", "Черновик", "", 2],
      ["DRAFT", "Черновик", "", 1],
    ],
  );
  assert.deepEqual(plan.added, [["Draft", "Черновик", "", 2]]);
  assert.equal(plan.duplicates.length, 2);
  assert.deepEqual(
    plan.blocked.map(({ term, reason }) => [term, reason]),
    [["Case", "file"]],
  );
});

test("multiple matches in the target cannot be overwritten by the preview", () => {
  const existing = [
    ["Case", "Дело", "", 1],
    ["Case", "Чехол", "", 1],
  ];
  const plan = planMerge(existing, [["Case", "Падеж", "", 1]]);
  assert.deepEqual(
    plan.blocked.map(({ term, reason }) => [term, reason]),
    [["Case", "glossary"]],
  );
  assert.deepEqual(applyMerge(existing, plan, new Set([0, 1])), existing);
});

test("blank cells and status alone never modify an existing row; note-only changes preserve approval", () => {
  const plan = planMerge(original, [
    ["Settings", "", "Другой контекст", 0],
    ["Exit", "", "", 0],
  ]);
  assert.equal(plan.duplicates.length, 1);
  assert.deepEqual(applyMerge(original, plan, new Set([0]))[0], [
    "Settings",
    "Настройки",
    "Другой контекст",
    1,
  ]);
});

test("filling an untranslated entry stays at its original index and needs review", () => {
  const existing = [["Exit", "", "Кнопка", 0]];
  const plan = planMerge(existing, [["EXIT", "Выход", "", 1]]);
  assert.deepEqual(applyMerge(existing, plan, new Set([0])), [
    ["Exit", "Выход", "Кнопка", 2],
  ]);
});

test("an ambiguous group does not hide an unambiguous addition later in the file", () => {
  const existing = [
    ["x", "one", "", 1],
    ["Y", "", "", 0],
  ];
  const plan = planMerge(existing, [
    ["x", "two", "", 2],
    ["x", "three", "", 2],
    ["Z", "four", "", 2],
  ]);
  assert.equal(plan.blocked.length, 1);
  assert.deepEqual(applyMerge(existing, plan, new Set()), [
    ...existing,
    ["Z", "four", "", 2],
  ]);
});

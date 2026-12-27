import test from "node:test";
import assert from "node:assert/strict";
import { findLibraryEntries } from "../src/library-search.js";

const row = (term, translation = "", note = "") => [term, translation, note, 0];
const glossary = (name, ...rows) => ({ name, rows });

// A match carries the live objects; the caller checks their presence at activation.
test("ranks exact and prefix matches before substrings, maintaining library order for ties", () => {
  const a = glossary("A", row("AB-CD"), row("Suffix", "aB"), row("Crab"), row("AB"));
  const b = glossary("B", row("Cab"), row("Abs"), row("AB"));
  const { hits, total } = findLibraryEntries([a, b], " Ab ");
  assert.equal(total, 7);
  assert.deepEqual(hits.map(({ glossary, row }) => [glossary.name, row[0]]), [
    ["A", "Suffix"], ["A", "AB"], ["B", "AB"], ["A", "AB-CD"], ["B", "Abs"], ["A", "Crab"], ["B", "Cab"],
  ]);
  assert.strictEqual(hits[2].glossary, b);
  assert.strictEqual(hits[2].row, b.rows[2]);
});

test("matches Unicode and case without searching notes or crossing field boundaries", () => {
  const a = glossary("та Йод", row("Café", "Край и Йод"), row("та", "Йод"), row("Empty", "", "Йод"));
  assert.deepEqual(findLibraryEntries([a], "  йОД ").hits.map(({ row }) => row[0]), ["та", "Café"]);
  assert.equal(findLibraryEntries([a], "CAFE\u0301").total, 1);
  assert.equal(findLibraryEntries([a], "та Йод").total, 0);
  assert.equal(findLibraryEntries([a], "").total, 0);
  assert.deepEqual(findLibraryEntries([], "anything"), { hits: [], total: 0 });
});

test("limits displayed results without dropping a later, more relevant hit or mutating rows", () => {
  const a = glossary("A", ...Array.from({ length: 60 }, (_, i) => row(`Example ${i}`)));
  const b = glossary("B", row("Example"));
  const library = [a, b], before = JSON.stringify(library);
  const { hits, total } = findLibraryEntries(library, "example");
  assert.equal(total, 61);
  assert.equal(hits.length, 50);
  assert.equal(hits[0].glossary, b);
  assert.equal(hits[49].row[0], "Example 48");
  assert.equal(JSON.stringify(library), before);
});

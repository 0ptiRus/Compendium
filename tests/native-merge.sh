#!/usr/bin/env bash
# Launch the test-only GTK build under Xvfb and check its saved rows from disk.
set -euo pipefail
cd "$(dirname "$0")/.."
export GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 NO_AT_BRIDGE=1
unset WAYLAND_DISPLAY
for format in csv xlsx; do
  stage=$(mktemp -d "${TMPDIR:-/tmp}/compendium-merge.XXXXXX")
  export COMPENDIUM_TEST_DIR="$stage" XDG_DATA_HOME="$stage" XDG_CONFIG_HOME="$stage/config" XDG_CACHE_HOME="$stage/cache"
  export TEST_MERGE="$format"
  printf '%s smoke profile: %s\n' "$format" "$stage"
  if ! xvfb-run -a -s '-screen 0 1280x876x24' dbus-run-session -- timeout 28 ./src-tauri/target/debug/compendium >"$stage/run.log" 2>&1; then
    printf 'Native smoke did not finish. See %s/run.log\n' "$stage" >&2
    exit 1
  fi
  python3 - "$stage/app.compendium.glossary/library.sqlite3" <<'PY'
import json
from pathlib import Path
import sqlite3
import sys

fixture = json.loads(Path('src-tauri/src/smoke-fixture.json').read_text(encoding='utf-8'))
with sqlite3.connect(Path(sys.argv[1]).as_uri() + '?mode=ro', uri=True) as db:
    failure = db.execute("select note from entries where note like 'MERGE_FAIL:%'").fetchone()
    if failure:
        raise SystemExit(failure[0])
    assert db.execute('pragma integrity_check').fetchone() == ('ok',)
    books = fixture['books']
    expected = [tuple(b[field] for field in ('name', 'from', 'to', 'topic')) for b in books]
    assert db.execute('select name,src,dst,topic from glossaries order by id').fetchall() == expected
    expected_rows = [list(map(tuple, b['rows'])) for b in books]
    expected_rows[0][0] = ('Ability check', 'Испытание', 'Механика бросков', 2)
    expected_rows[0].append(('<kbd>Save point</kbd>', 'Точка сохранения', '', 2))
    for i, rows in enumerate(expected_rows):
        saved = db.execute('select term,translation,note,status from entries where book=? order by pos', (i,))
        assert saved.fetchall() == rows, i
    print('PASS: selected conflict and new row persisted with original metadata, notes and untouched glossaries')
PY
done

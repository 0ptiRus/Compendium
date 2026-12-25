#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 NO_AT_BRIDGE=1
unset WAYLAND_DISPLAY
run() {
  local stage=$1 mode=$2 format=$3
  COMPENDIUM_TEST_DIR="$stage" XDG_DATA_HOME="$stage" XDG_CONFIG_HOME="$stage/config" XDG_CACHE_HOME="$stage/cache" \
    TEST_IMPORT_UNDO="$mode" TEST_MERGE="$format" \
    xvfb-run -a -s '-screen 0 1280x876x24' dbus-run-session -- timeout 28 ./src-tauri/target/debug/compendium >"$stage/$mode.log" 2>&1 || { printf 'See %s/%s.log\n' "$stage" "$mode" >&2; return 1; }
  python3 - "$stage/app.compendium.glossary/library.sqlite3" "$mode" <<'PY'
import json, sqlite3, sys
from pathlib import Path
mode = sys.argv[2]
expected = json.loads(Path('src-tauri/src/smoke-fixture.json').read_text())['books']
with sqlite3.connect(Path(sys.argv[1]).as_uri()+'?mode=ro', uri=True) as db:
    failure = db.execute("select note from entries where note like 'UNDO_FAIL:%'").fetchone()
    if failure:
        raise SystemExit(failure[0])
    assert db.execute('pragma integrity_check').fetchone() == ('ok',)
    count = db.execute('select count(*) from glossaries').fetchone()[0]
    assert count == len(expected) + (mode == 'create'), (mode, count)
    if mode == 'create':
        assert db.execute('select name from glossaries where id=?', (len(expected),)).fetchone() == (expected[0]['name'],)
    if mode != 'block':
        for i, book in enumerate(expected):
            assert db.execute('select term,translation,note,status from entries where book=? order by pos',(i,)).fetchall() == list(map(tuple,book['rows'])), (mode, i)
    else:
        assert db.execute('select translation,note from entries where book=0 and pos=0').fetchone() == ('Испытание', 'manual note')
    assert db.execute('select count(*) from import_undo').fetchone()[0] == (mode in ('create', 'block'))
print('PASS: native',mode)
PY
}
merge=$(mktemp -d "${TMPDIR:-/tmp}/compendium-undo-merge.XXXXXX")
run "$merge" merge csv
create=$(mktemp -d "${TMPDIR:-/tmp}/compendium-undo-create.XXXXXX")
run "$create" create xlsx
run "$create" resume xlsx
block=$(mktemp -d "${TMPDIR:-/tmp}/compendium-undo-block.XXXXXX")
run "$block" block csv
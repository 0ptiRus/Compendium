#!/usr/bin/env bash
# Real WebKitGTK and GTK file choosers; each scenario starts in an empty profile.
set -euo pipefail
cd "$(dirname "$0")/.."
export GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 NO_AT_BRIDGE=1 TEST_BACKUP=1
unset WAYLAND_DISPLAY TEST_AI TEST_MERGE TEST_EMPTY
for lang in ru en; do
  stage=$(mktemp -d "${TMPDIR:-/tmp}/compendium-backup.XXXXXX")
  mkdir -m 700 "$stage/runtime"
  export XDG_RUNTIME_DIR="$stage/runtime"
  export COMPENDIUM_TEST_DIR="$stage" XDG_DATA_HOME="$stage" XDG_CONFIG_HOME="$stage/config" XDG_CACHE_HOME="$stage/cache"
  unset TEST_EN
  if [[ $lang = en ]]; then export TEST_EN=1; fi
  printf '%s smoke profile: %s\n' "$lang" "$stage"
  if ! xvfb-run -a -s '-screen 0 1280x876x24' dbus-run-session -- timeout 28 ./src-tauri/target/debug/compendium >"$stage/run.log" 2>&1; then
    printf 'Native smoke did not finish. See %s/run.log\n' "$stage" >&2
    exit 1
  fi
  python3 - "$stage" "$lang" <<'PY'
import json, sqlite3, sys
from pathlib import Path
stage, lang = Path(sys.argv[1]), sys.argv[2]
app = stage / 'app.compendium.glossary'
fixture = json.loads(Path('src-tauri/src/smoke-fixture.json').read_text(encoding='utf-8'))

def check_payload(doc, note):
    assert doc['format'] == 'compendium-library' and doc['version'] == 1
    assert set(doc) == {'format', 'version', 'sha256', 'library'}
    data = doc['library']
    assert set(data) == {'revision', 'lang', 'theme', 'id', 'books'}
    assert data['lang'] == lang
    assert data['books'][0]['rows'][0][2] == note
    data['books'][0]['rows'][0][2] = fixture['books'][0]['rows'][0][2]
    assert data['books'] == fixture['books']

with sqlite3.connect((app / 'library.sqlite3').as_uri() + '?mode=ro', uri=True) as db:
    failure = db.execute("select note from entries where note like 'BACKUP_FAIL%'").fetchone()
    if failure:
        raise SystemExit(failure[0])
    assert db.execute('pragma integrity_check').fetchone() == ('ok',)
    assert db.execute('select lang from settings').fetchone() == (lang,)
    assert db.execute('select name,src,dst,topic from glossaries order by id').fetchall() == [tuple(b[field] for field in ('name','from','to','topic')) for b in fixture['books']]
    fixture['books'][0]['rows'][0][2] = 'Saved in snapshot'
    for i, b in enumerate(fixture['books']):
        assert db.execute('select term,translation,note,status from entries where book=? order by pos', (i,)).fetchall() == list(map(tuple, b['rows']))
fixture['books'][0]['rows'][0][2] = json.loads(Path('src-tauri/src/smoke-fixture.json').read_text(encoding='utf-8'))['books'][0]['rows'][0][2]
[saved] = stage.glob('*.compendium-backup.json')
[recovery] = (app / 'backups').glob('before-restore-*.compendium-backup.json')
check_payload(json.loads(saved.read_text(encoding='utf-8')), 'Saved in snapshot')
check_payload(json.loads(recovery.read_text(encoding='utf-8')), 'Saved before restore')
print('PASS: save, cancel chooser, discard preview, restore, reload and independent recovery readback')
PY
done

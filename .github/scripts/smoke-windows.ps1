$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Run this only on a disposable GitHub runner.' }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$bundle = (Resolve-Path 'src-tauri/target/x86_64-pc-windows-msvc/release/bundle').Path
$portableName = "Compendium_${version}_x64-portable.exe"
$setup = Join-Path $bundle "nsis/Compendium_${version}_x64-setup.exe"
$installed = Join-Path $env:LOCALAPPDATA 'Compendium/compendium.exe'
$profileDb = Join-Path $env:APPDATA 'app.compendium.glossary/library.sqlite3'
$root = Join-Path $env:RUNNER_TEMP "Compendium smoke $([guid]::NewGuid())"
$working = New-Item -ItemType Directory -Path (Join-Path $root 'working')
$portable = New-Item -ItemType Directory -Path (Join-Path $root 'portable')

function Test-Launch([string] $exe, [string] $db, [string] $webview) {
  $app = Start-Process -FilePath $exe -WorkingDirectory $working.FullName -PassThru
  try {
    $deadline = (Get-Date).AddSeconds(75)
    do {
      Start-Sleep -Seconds 1
      $app.Refresh()
      if ($app.HasExited) { throw "App exited early: $($app.ExitCode)" }
      if ($app.MainWindowTitle -eq 'Compendium' -and (Test-Path $db)) {
        # A settings row is written only after the web frontend loads and invokes IPC.
        python -c 'from pathlib import Path; import sqlite3,sys; p=Path(sys.argv[1]); db=sqlite3.connect(p.as_uri()+"?mode=ro",uri=True); assert db.execute("PRAGMA quick_check").fetchone()==("ok",); assert db.execute("SELECT count(*) FROM settings").fetchone()==(1,)' $db 2>$null
        if ($LASTEXITCODE -eq 0 -and (!$webview -or (Test-Path $webview))) { return }
      }
    } while ((Get-Date) -lt $deadline)
    throw "App did not initialize frontend and SQLite: $exe"
  } finally {
    if (!$app.HasExited) {
      [void]$app.CloseMainWindow()
      if (!$app.WaitForExit(10000)) { $app.Kill(); $app.WaitForExit() }
    }
  }
}

if ((Test-Path $profileDb) -or (Test-Path $installed)) { throw 'Expected a clean runner.' }
Copy-Item (Join-Path $bundle $portableName) $portable.FullName
$portableDb = Join-Path $portable.FullName 'data/library.sqlite3'
Test-Launch (Join-Path $portable.FullName $portableName) $portableDb (Join-Path $portable.FullName 'data/webview/EBWebView')
if ((Test-Path $profileDb) -or (Test-Path (Join-Path $working.FullName 'data'))) {
  throw 'Portable data escaped the executable directory.'
}
Move-Item $portableDb (Join-Path $root 'portable-backup.sqlite3')
$backup = Join-Path $root 'portable-backup.sqlite3'
Copy-Item $backup $portableDb
$before = (Get-FileHash $portableDb).Hash
$moved = Join-Path $root 'portable moved'
Move-Item -LiteralPath $portable.FullName -Destination $moved
$movedDb = Join-Path $moved 'data/library.sqlite3'
Test-Launch (Join-Path $moved $portableName) $movedDb (Join-Path $moved 'data/webview/EBWebView')
if ((Get-FileHash $movedDb).Hash -ne $before) { throw 'Portable database changed during relocation.' }
Write-Host 'PASS: native Windows portable launch, WebView2, relocation, unchanged SQLite'

$installer = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
if ($installer.ExitCode -ne 0 -or !(Test-Path $installed)) { throw "NSIS installation failed: $($installer.ExitCode)" }
# GitHub runners already have Visual C++ runtimes; startup alone misses this regression.
python (Join-Path $PSScriptRoot 'check-windows-crt.py') $installed
if ($LASTEXITCODE -ne 0) { throw 'Installed executable must not require a separate Visual C++ runtime.' }
Test-Launch $installed $profileDb ''
Write-Host 'PASS: native Windows silent installation, WebView2 and SQLite'

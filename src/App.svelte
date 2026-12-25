<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { start } from "./editor.js";
  import BackupDialog from "./BackupDialog.svelte";
  type UndoStatus = { state: "none" | "blocked" } | { state: "available"; operation: number; revision: number; name: string; created: boolean; added: number; replaced: number };
  type EditorState = { library: { revision: number }; keys: string[]; undo: UndoStatus };
  let ru = $state(true),
    stats = $state(""),
    status = $state("loading"),
    error = $state("");
  let revision = 0,
    pending = "",
    saving: Promise<void> | undefined,
    timer: number;
  let backupDialog: { show: () => void; isBusy: () => boolean };
  let backupAvailable = $state(false), backupNote = $state(""), recovered = $state("");
  let importBusy = $state(false);
  let editor: ReturnType<typeof start> | undefined;
  async function savedRevision() {
    await flush();
    if (pending) throw "unsaved";
    return revision;
  }
  function queue(data: string) {
    pending = data;
    status = "pending";
    clearTimeout(timer);
    timer = window.setTimeout(() => flush(), 220);
  }
  async function drain() {
    error = "";
    while (pending) {
      const data = pending;
      pending = "";
      try {
        const { library, keys } = JSON.parse(data);
        const saved = await invoke<{ revision: number; undo: UndoStatus }>("save_editor", {
          library: { ...library, revision }, keys,
        });
        revision = saved.revision;
        editor?.setUndo(saved.undo);
      } catch (e) {
        if (!pending) pending = data;
        status = "error";
        error = e === "stale"
          ? ru ? "Библиотека изменилась в другом окне." : "The library changed in another window."
          : ru ? "Не удалось сохранить библиотеку в SQLite." : "Could not save the library to SQLite.";
        return;
      }
    }
    status = "saved";
  }
  function flush() {
    clearTimeout(timer);
    return (saving ??= drain().finally(() => {
      saving = undefined;
    }));
  }
  async function importOperation(command: string, args: Record<string, unknown> = {}) {
    if (importBusy || backupDialog?.isBusy()) throw "busy";
    importBusy = true;
    try {
      const current = await savedRevision();
      // The confirmation belongs to the revision shown in its preview, not to a later save.
      if (command === "apply_import_undo" && args.revision !== current) throw "stale";
      if (command === "preview_import_undo") {
        const undo = await invoke<UndoStatus>(command, { revision: current });
        editor?.setUndo(undo);
        return undo;
      }
      const next = await invoke<EditorState>(command, { ...args, revision: current });
      revision = next.library.revision;
      editor?.replaceLibrary(next);
      return next;
    } finally {
      importBusy = false;
    }
  }
  async function close() {
    if (importBusy || backupDialog?.isBusy()) return;
    await flush();
    if (importBusy || backupDialog?.isBusy()) return;
    if (!pending) await invoke("finish");
    else if (
      confirm(
        ru
          ? "Изменения не сохранены. Закрыть без сохранения?"
          : "Unsaved changes. Discard and close?",
      )
    )
      await invoke("finish");
  }
  onMount(() => {
    void init();
  });
  async function init() {
    try {
      const data = await invoke<EditorState | null>("load_editor");
      revision = data?.library.revision ?? 0;
      editor = start(
        data,
        (value: string) => queue(value),
        (lang: string, text: string) => {
          ru = lang === "ru";
          stats = text;
        },
        importOperation,
      );
      await flush();
      backupAvailable = true;
      try {
        recovered = sessionStorage.getItem("compendium-recovery-notice") ?? "";
        sessionStorage.removeItem("compendium-recovery-notice");
      } catch { /* Optional success notice. */ }
      if (!pending)
        await invoke("ready", {
          visibleRows: document.querySelectorAll("tbody tr").length,
        });
      Object.assign(window, { flushAndClose: close });
    } catch (e) {
      status = "error";
      error = String(e);
    }
  }
</script>

{#if status === "loading"}<div class="start">Compendium · SQLite…</div>{/if}
<div id="app" inert={importBusy}></div>
<dialog id="modal" aria-labelledby="title"></dialog>
<BackupDialog bind:this={backupDialog} {ru} {savedRevision} notice={(text) => (backupNote = text)} />
<div id="toast" role="status"></div>
{#if error}<div class="error flex" role="alert">
    {error}<button onclick={() => (pending ? flush() : location.reload())}>
      {ru ? "Повторить" : "Retry"}
    </button>
  </div>{/if}
{#if backupNote || recovered}
  <div class="backup-notice flex" role="status">
    <span>{recovered ? (ru ? "Библиотека восстановлена. Страховочная копия: " : "Library restored. Recovery copy: ") + recovered : backupNote}</span>
    <button onclick={() => { backupNote = ""; recovered = ""; }}>{ru ? "Закрыть" : "Dismiss"}</button>
  </div>
{/if}
<footer>
  <span>{stats}</span>
  <button type="button" class="backup-trigger" disabled={!backupAvailable || importBusy} onclick={() => backupDialog.show()}>
    {ru ? "Резервные копии" : "Library backups"}
  </button>
  <span class="push" role="status">
    {status === "saved"
      ? ru
        ? "Сохранено локально"
        : "Saved locally"
      : status === "error"
        ? ru
          ? "Ошибка SQLite"
          : "SQLite error"
        : ru
          ? "Сохранение…"
          : "Saving…"}
  </span>
</footer>

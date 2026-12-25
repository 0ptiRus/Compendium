<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { start } from "./editor.js";
  import BackupDialog from "./BackupDialog.svelte";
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
        revision = await invoke<number>("save", {
          library: { ...JSON.parse(data), revision },
        });
      } catch (e) {
        if (!pending) pending = data;
        status = "error";
        error = String(e);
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
  async function close() {
    if (backupDialog?.isBusy()) return;
    await flush();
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
      const data = await invoke<{ revision: number } | null>("load");
      revision = data?.revision ?? 0;
      start(
        data,
        (value: string) => queue(value),
        (lang: string, text: string) => {
          ru = lang === "ru";
          stats = text;
        },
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
<div id="app"></div>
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
  <button type="button" class="backup-trigger" disabled={!backupAvailable} onclick={() => backupDialog.show()}>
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

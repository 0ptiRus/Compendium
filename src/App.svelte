<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { start } from "./editor.js";
  let ru = $state(true),
    stats = $state(""),
    status = $state("loading"),
    error = $state("");
  let revision = 0,
    pending = "",
    saving: Promise<void> | undefined,
    timer: number;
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
<div id="toast" role="status"></div>
{#if error}<div class="error flex" role="alert">
    {error}<button onclick={() => (pending ? flush() : location.reload())}>
      {ru ? "Повторить" : "Retry"}
    </button>
  </div>{/if}
<footer>
  <span>{stats}</span><span class="push" role="status">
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

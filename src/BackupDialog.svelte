<script lang="ts">
  import { tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";

  type Preview = { id: number; filename: string; incoming: [number, number]; current: [number, number] };
  let { ru, savedRevision, notice }: {
    ru: boolean;
    savedRevision: () => Promise<number>;
    notice: (message: string) => void;
  } = $props();
  let dialog: HTMLDialogElement;
  let intro: HTMLHeadingElement;
  let keep = $state<HTMLButtonElement>();
  let preview = $state<Preview | null>(null);
  let busy = $state(false);
  let error = $state("");
  const t = (r: string, e: string) => (ru ? r : e);

  export function show() {
    if (busy || dialog.open || document.querySelector("dialog[open]")) return;
    error = "";
    dialog.showModal();
    intro.focus();
  }
  export function isBusy() { return busy; }

  function message(code: unknown) {
    switch (String(code)) {
      case "unsaved": return t("Сначала сохрани изменения в библиотеке.", "Save your library changes first.");
      case "invalid": return t("Файл повреждён или не является копией Compendium.", "The file is damaged or is not a Compendium backup.");
      case "unsupported": return t("Эта версия файла не поддерживается.", "This backup version is not supported.");
      case "too_large": return t("Копия превышает 64 МиБ.", "The backup exceeds 64 MiB.");
      case "exists": return t("Файл уже есть. Выбери другое имя.", "The file already exists. Choose another name.");
      case "read": return t("Не удалось прочитать файл.", "Could not read the file.");
      case "write": return t("Не удалось записать копию. Проверь папку и свободное место.", "Could not write the backup. Check the folder and free space.");
      case "recovery": return t("Не удалось сохранить страховочную копию. Библиотека не заменена.", "Could not save a recovery copy. The library was not replaced.");
      case "stale": return t("Библиотека или предпросмотр изменились. Открой восстановление заново.", "The library or preview changed. Open the restore again.");
      default: return t("Не удалось выполнить операцию с библиотекой.", "Could not complete the library operation.");
    }
  }

  async function create() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const revision = await savedRevision();
      const stamp = new Date().toISOString().slice(0, -1).replace("T", "_").replace(/[:.]/g, "-");
      if (await invoke<boolean>("backup_create", { revision, stamp })) {
        notice(t("Резервная копия сохранена.", "Library backup saved."));
        dialog.close();
      }
    } catch (e) { error = message(e); }
    finally { busy = false; }
  }

  async function load() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      preview = await invoke<Preview | null>("backup_preview", { revision: await savedRevision() });
    } catch (e) { error = message(e); }
    finally { busy = false; }
    if (preview) { await tick(); keep?.focus(); }
  }

  function discard() {
    if (preview) void invoke("backup_discard", { id: preview.id }).catch(() => {});
    preview = null;
  }

  async function back() {
    if (busy) return;
    discard();
    await tick();
    intro.focus();
  }

  async function apply() {
    if (busy || !preview) return;
    busy = true;
    error = "";
    try {
      const path = await invoke<string>("backup_restore", { id: preview.id, revision: await savedRevision() });
      try { sessionStorage.setItem("compendium-recovery-notice", path); } catch { /* The restore itself succeeded. */ }
      location.reload();
    } catch (e) {
      discard();
      error = message(e);
      busy = false;
      await tick();
      intro.focus();
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="library-backup"
  aria-labelledby="backup-title"
  aria-busy={busy}
  oncancel={(event) => { if (busy) event.preventDefault(); }}
  onclose={discard}
>
  <h2 id="backup-title" tabindex="-1" bind:this={intro}>
    {preview ? t("Восстановление библиотеки", "Restore library") : t("Резервные копии", "Library backups")}
  </h2>
  {#if preview}
    <p class="backup-filename"><strong>{preview.filename}</strong></p>
    <dl class="backup-counts">
      <dt>{t("Сейчас", "Current library")}</dt>
      <dd>{t(`Глоссариев: ${preview.current[0]} · Записей: ${preview.current[1]}`, `Glossaries: ${preview.current[0]} · Entries: ${preview.current[1]}`)}</dd>
      <dt>{t("В копии", "In the backup")}</dt>
      <dd>{t(`Глоссариев: ${preview.incoming[0]} · Записей: ${preview.incoming[1]}`, `Glossaries: ${preview.incoming[0]} · Entries: ${preview.incoming[1]}`)}</dd>
    </dl>
    <p>{t("Копия заменит всю библиотеку. Перед заменой Compendium сохранит текущую версию в папке backups рядом с базой.", "This replaces the whole library. Before replacing it, Compendium saves the current version in the backups folder beside the database.")}</p>
    <div class="flex backup-actions">
      <button type="button" bind:this={keep} disabled={busy} onclick={back}>{t("Назад", "Back")}</button>
      <button type="button" id="backup-apply" class="primary destructive" disabled={busy} onclick={apply}>{t("Заменить библиотеку", "Replace library")}</button>
    </div>
  {:else}
    <p>{t("Сохрани всю библиотеку в файл или восстанови её из копии. Данные входа в аккаунт в копию не входят.", "Save the whole library to a file or restore it from a backup. Account sign-in data is not included.")}</p>
    <div class="flex backup-actions">
      <button type="button" id="backup-close" disabled={busy} onclick={() => dialog.close()}>{t("Закрыть", "Close")}</button>
      <button type="button" id="backup-select" disabled={busy} onclick={load}>{t("Открыть копию…", "Open backup…")}</button>
      <button type="button" id="backup-create" class="primary" disabled={busy} onclick={create}>{t("Сохранить копию…", "Save backup…")}</button>
    </div>
  {/if}
  {#if busy}<p role="status">{t("Подожди…", "Working…")}</p>{/if}
  {#if error}<p class="backup-error" role="alert">{error}</p>{/if}
</dialog>

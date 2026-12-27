<script lang="ts">
  import { shortcutGroups } from "./shortcuts.js";

  let { ru, disabled = false }: { ru: boolean; disabled?: boolean } = $props();
  let dialog: HTMLDialogElement;
  let trigger: HTMLButtonElement;
  let closeButton: HTMLButtonElement;
  const t = (text: readonly string[]) => text[ru ? 0 : 1];
  const title = ["Горячие клавиши", "Keyboard shortcuts"];

  function open() {
    if (disabled || document.querySelector("dialog[open]")) return;
    dialog.showModal();
    closeButton.focus();
  }
  function close() {
    dialog.close();
    if (trigger.isConnected) trigger.focus();
  }
  function cancel(event: Event) {
    event.preventDefault();
    close();
  }
</script>

<button class="shortcut-trigger" type="button" {disabled} bind:this={trigger} onclick={open}
  aria-haspopup="dialog" aria-controls="shortcuts-help">
  <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 15h10"/></svg>
  {t(title)}
</button>

<dialog id="shortcuts-help" class="shortcut-dialog" aria-labelledby="shortcuts-help-title" bind:this={dialog} oncancel={cancel}>
  <div class="flex shortcut-heading">
    <h2 id="shortcuts-help-title">{t(title)}</h2>
    <button id="shortcuts-help-close" class="border push" type="button" bind:this={closeButton} onclick={close}>{t(["Закрыть", "Close"])}</button>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard users must be able to scroll the reference) -->
  <div class="shortcuts-help-body" role="region" aria-label={t(["Список сочетаний", "Shortcut list"])} tabindex="0">
    {#each shortcutGroups as group}
      <section>
        <h3>{t(group.title)}</h3>
        <dl>
          {#each group.rows as row}
            <div class="shortcut-row" data-shortcut-id={"id" in row ? row.id : undefined}>
              <dt>{t(row.label)}{#if row.note}<small>{t(row.note)}</small>{/if}</dt>
              <dd>{#each row.keys as key}<kbd>{key}</kbd>{/each}</dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
</dialog>

<style>
  .shortcut-trigger {
    color: var(--sage);
    font-size: inherit;
    flex: none;
    min-height: 34px;
  }
  .shortcut-trigger:disabled { opacity: .6; cursor: default; }
  .shortcut-dialog[open] {
    display: flex;
    flex-direction: column;
    width: min(810px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    padding: 0;
  }
  .shortcut-heading {
    padding: clamp(12px, 3vw, 22px);
    border-bottom: 1px solid var(--line);
    gap: 12px;
  }
  h2 { font-size: clamp(22px, 4vw, 29px); }
  .shortcuts-help-body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: start;
    gap: 18px 24px;
    padding: clamp(12px, 3vw, 22px);
    overflow: auto;
    overscroll-behavior: contain;
    font-size: 13px;
    line-height: 1.4;
  }
  .shortcuts-help-body:focus-visible { outline: 2px solid var(--sage); outline-offset: -2px; }
  h3 { font: inherit; font-weight: 650; color: var(--sage); margin: 0 0 5px; }
  dl { margin: 0; }
  .shortcut-row { display: flex; justify-content: space-between; gap: 8px; padding: 7px 0; }
  .shortcut-row + .shortcut-row { border-top: 1px solid var(--line); }
  dt { min-width: 0; overflow-wrap: anywhere; }
  dt small { display: block; margin-top: 3px; }
  dd { margin: 0; display: flex; flex: none; flex-wrap: wrap; align-content: start; justify-content: end; gap: 4px; max-width: 50%; }
  kbd { font: inherit; font-size: 12px; white-space: nowrap; padding: 1px 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); color: var(--ink); }
  @media (max-width: 660px) {
    .shortcuts-help-body { grid-template-columns: minmax(0, 1fr); gap: 12px; }
    .shortcut-trigger { padding-inline: 8px; }
  }
</style>

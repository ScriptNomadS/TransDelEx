/**
 * Modal controller built on the native <dialog> element:
 * focus trapping, Esc handling and the top layer come from the platform.
 * Triggers: any element with [data-modal-open="<dialog id>"].
 * Dispatches `modal:open` / `modal:close` (detail: { trigger }) on the dialog.
 */

export function initModals() {
  const controller = new AbortController();
  const { signal } = controller;
  let lastTrigger = null;

  document.addEventListener(
    'click',
    (event) => {
      const opener = event.target.closest('[data-modal-open]');
      if (opener) {
        const dialog = document.getElementById(opener.dataset.modalOpen);
        if (!(dialog instanceof HTMLDialogElement)) return;
        event.preventDefault();
        lastTrigger = opener;
        if (!dialog.open) dialog.showModal();
        dialog.dispatchEvent(new CustomEvent('modal:open', { detail: { trigger: opener } }));
        return;
      }

      if (event.target.closest('[data-modal-close]')) {
        event.target.closest('dialog')?.close();
        return;
      }

      // click on the backdrop (the dialog element itself, outside its panel)
      const dialog = event.target;
      if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
    },
    { signal },
  );

  document.addEventListener(
    'close',
    (event) => {
      const dialog = event.target;
      if (!(dialog instanceof HTMLDialogElement)) return;
      dialog.dispatchEvent(new CustomEvent('modal:close', { detail: { trigger: lastTrigger } }));
      lastTrigger?.focus({ preventScroll: true });
      lastTrigger = null;
    },
    { capture: true, signal },
  );

  return () => controller.abort();
}

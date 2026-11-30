/* The dock's disclosure and file intake work before its controller loads. */
import { Alpine } from '../alpine.mjs';

const captureType = type => /^application\/(?:vnd\.tcpdump\.pcap|x-pcap(?:ng)?)$/i.test(type);
const imageFile = file => /^image\//.test(file.type) ||
  (!file.type && /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(file.name));
export function importKind(file) {
  if (/\.(?:pcap|pcapng)$/i.test(file.name) || captureType(file.type)) return 'capture';
  return imageFile(file) ? 'image' : null;
}
const isEditor = target => target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])');

const dock = document.getElementById('screen-import');
if (dock) {
  Alpine.store('importInbox', { expanded: false, count: '', reading: false });
  const inbox = Alpine.store('importInbox');
  const input = dock.querySelector('[data-import="files"]');
  const heading = dock.querySelector('#import-title');
  const launch = document.getElementById('import-launch');
  let controller, loading, opener, dragZone;

  function show(trigger, focus) {
    if (inbox.expanded) return;
    opener = trigger || launch;
    inbox.expanded = true;
    dock.dataset.open = 'true';
    dock.hidden = false;
    controller?.scrollToSelection();
    if (focus) heading.focus({ preventScroll: true });
  }

  function close() {
    if (!inbox.expanded) return;
    controller?.beforeClose();
    inbox.expanded = false;
    dock.dataset.open = 'false';
    dock.hidden = true;
    opener?.focus({ preventScroll: true });
  }

  function activate(files) {
    if (controller) {
      if (files) controller.addFiles(files);
      return;
    }
    loading ||= import(new URL(dock.dataset.importModule, document.baseURI).href).then(async ({ mountScreenImport }) => {
      if (!window.Alpine) await new Promise(resolve => document.addEventListener('alpine:initialized', resolve, { once: true }));
      controller = mountScreenImport(dock, close);
      return controller;
    }).catch(error => {
      loading = null;
      console.warn('[screen-import]', error?.message || error);
    });
    if (files) void loading.then(ready => ready?.addFiles(files));
  }

  function take(files, accept) {
    const selected = Array.from(files || []).filter(accept);
    if (!selected.length) return false;
    show(null, false);
    activate(selected);
    return true;
  }

  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-screen-import]');
    if (!trigger) return;
    event.preventDefault();
    const action = trigger.dataset.screenImport;
    if (action === 'close' || (action === 'toggle' && inbox.expanded)) { close(); return; }
    show(trigger, action !== 'pick');
    // Keep the picker in the original input event, even on a cold load.
    if (action === 'pick') input.click();
    activate();
  });
  dock.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  });
  input.addEventListener('change', () => {
    take(input.files, importKind);
    input.value = '';
  });

  function endDrag() {
    delete document.documentElement.dataset.screenImportDrag;
    if (dragZone) { delete dragZone.dataset.dragging; dragZone = null; }
  }
  document.addEventListener('dragover', event => {
    const transfer = event.dataTransfer;
    if (event.defaultPrevented || isEditor(event.target) || !transfer?.types.includes('Files')) return;
    if (transfer.items.length && !Array.from(transfer.items).some(item => item.kind === 'file' &&
      (!item.type || item.type.startsWith('image/') || item.type === 'application/octet-stream' || captureType(item.type)))) return;
    event.preventDefault();
    transfer.dropEffect = 'copy';
    const zone = event.target.closest?.('[data-screen-import-drop]');
    if (zone !== dragZone) { endDrag(); dragZone = zone; }
    document.documentElement.dataset.screenImportDrag = '';
    if (dragZone) dragZone.dataset.dragging = 'true';
  });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) endDrag(); });
  document.addEventListener('dragend', endDrag);
  document.addEventListener('drop', event => {
    endDrag();
    if (event.defaultPrevented || isEditor(event.target)) return;
    if (take(event.dataTransfer?.files, importKind)) event.preventDefault();
  });
  document.addEventListener('paste', event => {
    if (event.defaultPrevented || isEditor(event.target)) return;
    if (take(event.clipboardData?.files, imageFile)) event.preventDefault();
  });
}

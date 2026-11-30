import { isGuest, slotName } from '../save-slots.mjs';

const EN = {
  default: 'Your save', failed: 'Could not change saves. This save is still open.',
  invalid: 'Enter a save name of 1 to 40 characters.', renamed: 'Save renamed.',
  guest: 'Load mine to change saves.'
};
const text = key => globalThis.I18N?.tr(`saveSlots.${key}`, EN[key]) || EN[key];
const guest = isGuest;

function connect() {
  const slots = globalThis.SaveSlots, dialog = document.getElementById('save-slots');
  if (!slots || !dialog) return;
  const triggers = [...document.querySelectorAll('[data-save-slots-open]')];
  const choice = dialog.querySelector('select'), input = dialog.querySelector('input');
  const status = dialog.querySelector('[data-slot-status]');
  let opener, message;
  function showStatus(key) { message = key; status.textContent = key ? text(key) : ''; }
  function refresh() {
    for (const trigger of triggers) {
      trigger.querySelector('[data-save-slot-name]').textContent = slotName();
      trigger.disabled = !!guest();
      trigger.title = trigger.disabled ? text('guest') : '';
    }
    if (dialog.open) showStatus(message);
  }
  function showOptions(selected = slots.id) {
    choice.replaceChildren(...slots.list().map(slot => new Option(slot.name ?? text('default'), slot.id)));
    choice.value = selected;
  }
  function openSlot(id) {
    if (guest() || !slots.isCurrent()) throw new Error('stale-slot');
    if (id === slots.id) { dialog.close(); return; }
    slots.select(id);
    try { sessionStorage.removeItem(slots.key('bh:island-copy:open')); } catch { /* Selection is already committed. */ }
    // An open page deck holds a history entry; it steps off it and then reloads.
    const leave = new CustomEvent('deck:leave', { cancelable: true, detail: { href: location.href } });
    if (document.dispatchEvent(leave)) location.reload();
  }
  for (const trigger of triggers) trigger.addEventListener('click', () => {
    if (guest() || dialog.open) return;
    opener = trigger;
    input.value = '';
    showStatus(null);
    dialog.showModal();
    try { showOptions(); } catch { showStatus('failed'); }
  });
  dialog.querySelector('[data-slot-select]').addEventListener('submit', event => {
    event.preventDefault();
    try { openSlot(choice.value); } catch { showStatus('failed'); }
  });
  dialog.querySelector('[data-slot-name]').addEventListener('submit', event => {
    event.preventDefault();
    const name = slots.cleanName(input.value);
    if (!name) { showStatus('invalid'); input.focus(); return; }
    try {
      if (guest() || !slots.isCurrent()) throw new Error('stale-slot');
      if (event.submitter?.value === 'create') openSlot(slots.create(name));
      else {
        slots.rename(slots.id, name);
        input.value = '';
        showOptions();
        showStatus('renamed');
      }
    } catch { showStatus('failed'); }
  });
  dialog.addEventListener('close', () => { if (opener?.isConnected) opener.focus(); });
  document.addEventListener('i18n:change', () => {
    refresh();
    if (dialog.open && choice.value) try { showOptions(choice.value); } catch { showStatus('failed'); }
  });
  document.addEventListener('page-sheet:change', refresh);
  addEventListener('save-slot:name', refresh);
  refresh();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', connect, { once: true });
else connect();

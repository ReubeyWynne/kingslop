/* The motif and primitive glossary (/motifs/): interactive specimens for ink-wells,
   undo toasts, segmented tabs, rails, chips, modal dialogs, and live page themes. */
import { Alpine } from '../alpine.mjs';

Alpine.data('glossaryLevel', start => ({
  level: start,
  bump() { this.level = this.level % 10 + 1; }
}));

Alpine.data('glossaryReset', () => ({
  set: true, toast: false, timer: null,
  get gear() { return this.set ? '12 pieces set' : 'nothing set'; },
  reset() {
    this.set = false; this.toast = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.toast = false; }, 6000);
  },
  undo() { this.set = true; this.toast = false; clearTimeout(this.timer); }
}));

Alpine.data('glossaryPrimitives', () => ({
  page: 'motifs',
  seg: 'kvk',
  rail: 'bag',
  chips: { inf: true, cav: false, arc: false, lead: false },
  setTheme() {
    document.documentElement.setAttribute('data-page', this.page);
  },
  toggleChip(key) {
    this.chips[key] = !this.chips[key];
  },
  openModal() {
    this.$refs.modal?.showModal();
  },
  closeModal() {
    this.$refs.modal?.close();
  }
}));

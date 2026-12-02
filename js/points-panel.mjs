import { Alpine } from './alpine.mjs';

export function pointsPanel(name, empty, present, decorate = table => table) {
  Alpine.data(name, () => ({
    view: empty,
    init() {
      Alpine.effect(() => {
        Alpine.store('i18n').v;
        this.view = present(Alpine.store('ledger').snapshot);
      });
    },
    placeEvents(el) {
      const { events } = this.view;
      if (!events.length) return el.replaceChildren();
      const table = globalThis.EventPoints.table(globalThis.BH, events, 'hero-event-points');
      el.replaceChildren(decorate(table, events));
    }
  }));
}

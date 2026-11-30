import HeroSpend from './hero-spend.mjs';
import HeroDirectory from './hero-directory-engine.mjs';
import { pointsWords } from './points-words.mjs';

const EN = {
    'missing.heroes': 'your heroes', 'missing.stars': '{hero} stars', 'missing.shards': '{hero} shards', 'missing.widgetLevel': '{hero} widget level', 'missing.widgets': '{hero} widgets', 'missing.chest': 'generation {n} widget chests',
    total: '{n} KvK prep points', more: '{n} more',
    empty: 'Mark the heroes you own, with their stars, to see what their shards and widgets can score.',
    stars: '{from} → {to}', maxed: 'maxed', none: '—', pieces: '{own} own + {general} general', widgetPieces: '{own} own + {general} chest', widgetLevel: 'widget {from} → {to}',
    eventShards: 'Shards', eventWidgets: 'Widgets', leftShards: 'Unused general shards: {mythic} mythic, {epic} epic, {rare} rare.', leftWidgets: 'Unused widget chests: {n}.', keptMythic: 'Mythic general shards are kept for your next new hero.', unknownCount: '?'
};
const words = pointsWords('spend.', EN, HeroSpend.missing, (api, need) =>
  need.hero ? { hero: need.hero.name } : need.generation ? { n: api.fmt(need.generation) } : null);

export default {
  ...words,
  stars(api, index) {
    const { stars, tier } = HeroDirectory.stars(index);
    return api.fmt(stars) + '★' + (tier ? ' ' + api.fmt(tier) + '/6' : '');
  }
};

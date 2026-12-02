import MasterSpend from './master-spend.mjs';
import { pointsWords } from './points-words.mjs';

const EN = {
    'missing.masters': 'your masters', 'missing.affinity': '{master} affinity', 'missing.skills': '{master} skill levels', 'missing.emblems': '{master} emblems', 'missing.research': '{master} Special Research level',
    researchSteps: 'Special Research {from} → {to}',
    total: '{n} KvK prep points', complete: 'Every master count this uses is entered.', partial: 'The total leaves out {names} until you enter them.', more: '{n} more',
    empty: 'Mark the masters you have unlocked, with their affinity and skill levels, to see what their emblems and manuscripts can score.',
    none: '—', classStep: '→ {name}', emblemPieces: '{own} own + {general} general', skillSteps: '{n} skill levels', learning: '{n} learning XP',
    eventEmblems: 'Emblems', eventManuscripts: 'Manuscripts', left: 'Unused: {general} general emblems, {manuscripts} manuscripts.', unknownCount: '?'
};
export default pointsWords('masterPoints.', EN, MasterSpend.missing,
  (_, need) => need.master ? { master: need.master.name } : null,
  (api, id) => id === MasterSpend.GENERAL ? api.tr('masters.generalEmblem', 'General Master Emblems') : id);

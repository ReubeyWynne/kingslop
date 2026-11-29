#!/usr/bin/env python3
"""Write _data/masters.json from the game's own master tables.

Usage: python3 .dsh/build-masters.py

.dsh/masters-game.json holds the ten masters as the Kingshot client stores them (made by
.dsh/extract-masters-game.py from the client's config tables). Every number on the site comes
from it: affinity ladders, class emblems, talents, skills with their manuscripts, learning XP and
requirements, and Special Research. Power values are left out; the pages and the spending plan
only need the steps, their prices and their effects.

Before the game tables, the site used two community databases (Kingshot Optimizer and Kingshot
Data). They agree with the game row by row for the eight masters they list, except Wilson's
Viking Bounty, which the game now pays a chest every 100,000 points, up to 20 per event (the
databases still had 200,000 and 10). `sources` keeps the databases that list a master next to
the game.

.dsh/masters-guide.json adds what each master is for, in plain words, and a sentence per
talent and skill paraphrasing the in-game description, filled with the data's values."""
import json, re
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / '_data' / 'masters.json'
GAME = json.loads((HERE / 'masters-game.json').read_text(encoding='utf-8'))
GUIDE = json.loads((HERE / 'masters-guide.json').read_text(encoding='utf-8'))['masters']
CHECKED = '2026-11-29'
# Unlock order, then the game's order within a day.
ORDER = ['valora', 'pan', 'roman', 'cassia', 'guinevere', 'wilson', 'aena', 'isnor', 'olander', 'catherine']
# Community databases that list each master, compared with the game on 29 November 2026.
COMMUNITY = {m: ['optimizer', 'kingshotdata'] for m in ['valora', 'pan', 'roman', 'cassia', 'guinevere', 'wilson']}
COMMUNITY.update(aena=['optimizer'], isnor=['optimizer'], olander=[], catherine=[])
# When each master's wave reaches a kingdom, in the kingdom timeline's own terms
# (_data/kingdom_progression.json): generation 3 heroes (server day ~113), Truegold 5 (~155),
# generation 4 (~197), generation 5 (~281) and generation 6 (~365).
KINGDOM = {'valora': {'generation': 3}, 'pan': {'generation': 3}, 'roman': {'generation': 3}, 'cassia': {'truegold': 5},
           'guinevere': {'generation': 4}, 'wilson': {'generation': 4}, 'aena': {'generation': 5}, 'isnor': {'generation': 5},
           'olander': {'generation': 6}, 'catherine': {'generation': 6}}
# The game labels these two journey-time values "Recovery Time Down"; the site has always said Rapid Travel.
LABELS = {('aena', 'Shortcuts', 'Recovery Time Down'): 'Rapid Travel', ('isnor', 'Survival Skills', 'Recovery Time Down'): 'Rapid Travel'}
# Special Research raises troop stats; the milestones say which troop.
TROOPS = {range(10101, 10105): 'infantry', range(10105, 10109): 'cavalry', range(10109, 10113): 'archery'}
SOURCES = {
    'game': {'label': 'Kingshot client 1.14.27 (game files)'},
    'optimizer': {'label': 'Kingshot Optimizer', 'url': 'https://kingshotoptimizer.com/masters'},
    'kingshotdata': {'label': 'Kingshot Data', 'url': 'https://kingshotdata.com/masters/'},
}

by_id = {m['name'].lower(): m for m in GAME['masters']}
assert sorted(by_id) == sorted(ORDER), sorted(by_id)


def number(value):
    return int(value) if float(value).is_integer() else value


def amount(effect):
    value = number(effect['value'])
    text = f'{value:,}' if isinstance(value, int) else f'{value}'
    return text + ('%' if effect['percent'] else '')


def effects(master, skill, rows):
    out = []
    for e in rows:
        stat = LABELS.get((master, skill, e['stat']), e['stat'])
        out.append({'stat': stat, 'value': number(e['value']), 'percent': bool(e['percent']), 'text': f'{stat} +{amount(e)}'})
    return out


def say(template, rows):
    """A guide sentence with the top level's effect values filled in; it must not name a value the level lacks."""
    wanted = [int(n) for n in re.findall(r'\{(\d)\}', template)]
    assert all(n < len(rows) for n in wanted), (template, rows)
    return re.sub(r'\{(\d)\}', lambda m: amount(rows[int(m.group(1))]), template)


def ramp(first, top):
    """How each top-level value grows from level 1: '30,000 → 300,000 · 1 → 3'. A value level 1 lacks starts at 0."""
    start = {e['stat']: e for e in first}
    return ' · '.join(f"{amount(start[e['stat']]) if e['stat'] in start else amount(dict(e, value=0))} → {amount(e)}" for e in top)


def requirement(req):
    if not req:
        return None
    if req['kind'] == 'affinity':
        return {'affinity': req['masterLevel']}
    if req['kind'] == 'totalSkillLevel':
        return {'total': req['value']}
    raise ValueError(req)


def focus(research):
    ids = {m['attrId'] for page in research for m in page['milestones']}
    for span, troop in TROOPS.items():
        if ids <= set(span):
            return troop
    return 'all'


def master(key):
    m, guide = by_id[key], GUIDE[key]
    aff = m['affinity']
    assert len(aff['toNext']) == 101 and len(aff['percent']) == 101 and aff['toNext'][-1] is None
    classes = [{'level': c['level'], 'name': c['name'], 'emblems': c['emblems']} for c in m['classes']]
    assert [c['level'] for c in classes] == [1] + list(range(10, 101, 10)), classes
    talent = [effects(key, None, t['effects']) for t in m['talent']['levels']]
    assert len(talent) == 11, key
    skills = []
    assert len(guide['skills']) == len(m['skills']) == 4, key
    for s, words in zip(m['skills'], guide['skills']):
        levels = s['levels']
        assert [l['level'] for l in levels] == list(range(1, s['maxLevel'] + 1)), (key, s['name'])
        assert levels[0]['manuscripts'] == 0 and levels[0]['learningXp'] == 0 and levels[0]['requirement']['kind'] == 'affinity'
        rows = [{'effects': effects(key, s['name'], l['effects']), 'manuscripts': l['manuscripts'], 'learningXp': l['learningXp'],
                 'requires': requirement(l['requirement'])} for l in levels]
        first, top = rows[0]['effects'], rows[-1]['effects']
        skills.append({'name': s['name'], 'max': s['maxLevel'], 'manuscripts': sum(l['manuscripts'] for l in levels),
                       'learningXp': sum(l['learningXp'] for l in levels), 'levels': rows,
                       'where': words['where'], 'say': say(words['say'], top), 'ramp': ramp(first, top)})
    research = [{'page': p['page'], 'name': p['name'], 'levels': p['levels'], 'stat': p['stat'], 'emblems': p['emblemsPerResearch'],
                 'percentAtEnd': p['percentAtEnd'],
                 'milestones': [{'level': x['level'], 'stat': x['attr'], 'percent': x['percent']} for x in p['milestones']]}
                for p in m['research']]
    assert [p['levels'] for p in research] == [[1, 200], [201, 400], [401, 600], [601, 800], [801, 1000]], key
    sources = ['game'] + COMMUNITY[key]
    return {
        'id': key, 'name': m['name'], 'title': m['title'], 'unlockDay': m['unlockDay'], 'emblem': m['emblem'],
        'focus': focus(m['research']), 'kingdom': KINGDOM[key], 'sources': sources, 'verified': 'game' in sources,
        'kindredSoul': [{'stat': s, 'percent': aff['percent'][100], 'text': f"{s} +{amount({'value': aff['percent'][100], 'percent': True})}"} for s in aff['stats']],
        'emblemsToMax': sum(c['emblems'] for c in classes),
        'pointsToMax': sum(aff['toNext'][:100]),
        'affinity': {
            'stats': aff['stats'],
            # toNext[L]: affinity points from level L to L + 1; percent[L]: each stat at level L.
            'toNext': aff['toNext'],
            'percent': aff['percent'],
            'classes': classes,
        },
        'talent': {'name': m['talent']['name'], 'levels': talent, 'say': say(guide['talent'], talent[-1]), 'ramp': ramp(talent[0], talent[-1])},
        # Plain-language guide (.dsh/masters-guide.json): what the master is for and who wants it.
        'scope': guide['scope'], 'summary': guide['summary'], 'who': guide['who'],
        'skills': skills,
        # Special Research, open from Kindred Soul: five pages of 200 levels; each level costs `emblems` of this
        # master's emblems and raises `stat` towards `percentAtEnd`; milestones add a troop stat.
        'research': research,
        'researchEmblems': sum(p['emblems'] * (p['levels'][1] - p['levels'][0] + 1) for p in research),
    }


out = {
    'checkedAt': CHECKED,
    'note': ("Read from the Kingshot client's master tables (.dsh/masters-game.json). A class costs its emblems when the master "
             'reaches its level. A skill level costs its manuscripts and learning XP and needs its requirement: an affinity level, '
             "or a total of the master's four skill levels. Special Research opens at Kindred Soul; each of its 1,000 levels costs "
             "the master's emblems at its page's price. Generated by .dsh/build-masters.py."),
    'sources': SOURCES,
    'classes': [c['name'] for c in by_id['valora']['classes']],
    'masters': [master(k) for k in ORDER],
}
OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
print(f'{OUT.relative_to(OUT.parent.parent)}: {len(out["masters"])} masters, {OUT.stat().st_size:,} bytes')

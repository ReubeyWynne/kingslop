#!/usr/bin/env python3
"""Write .dsh/masters-game.json, the master tables as the Kingshot client holds them.

Usage: python3 .dsh/extract-masters-game.py <config json dir> [client version]

<config json dir> holds the client's game_config_default_expert_* tables, item_config and
game_languages_local_en as JSON. They come from the client's Lua bundle: the tables are LuaJIT
modules that return one table each, so loading them in LuaJIT and reading every row by key is
enough (game-of-kingshot-re: tools/extract_lua_bundle.py, then tools/dump_config_json.py).

Encodings this relies on (client 1.14.27):
 * expert_level.need_expect_impress is the affinity total needed for that level, counted from 0;
   expert_config.unlock_impress is level 1's.
 * slg_buff / sp_buff lists are flat [stat id, value x100, ...].
 * expert_skill rows with skill_id = the master id are the talent; skill_01..04 are the skills.
   cost = [Master's Manuscript item, count]; exp_need = learning XP from level 1 (a running total);
   condition = [102, master, class] (the affinity level that opens that class) or
   [107, master, n] (a total of the master's four skill levels).
 * expert_drawing / expert_drawing_level are Special Research: five pages of 200 levels, the
   emblem price per level shared by every master.
 * expert_config.condition = [11, server day the master unlocks].
"""
import json, re, sys
from pathlib import Path

SRC = Path(sys.argv[1])
VERSION = sys.argv[2] if len(sys.argv) > 2 else '1.14.27'
OUT = Path(__file__).resolve().parent / 'masters-game.json'


def load(name):
    return json.loads((SRC / f'{name}.json').read_text(encoding='utf-8'))


lang = load('game_languages_local_en')
cfg = {n: load('game_config_default_' + n) for n in
       ('expert_config', 'expert_class', 'expert_level', 'expert_skill', 'expert_drawing', 'expert_drawing_level', 'buff_config', 'item_config')}


def text(key):
    base, _, arg = str(key or '').partition('||')
    value = lang.get(base)
    return value.replace('%<1>', arg) if value and arg else value


def stat(attr):
    return text(cfg['buff_config'][str(attr)]['attr_type_desc'])


def flat(values, size):
    values = values or []
    return [values[i:i + size] for i in range(0, len(values) - size + 1, size)]


def number(value):
    return int(value) if float(value).is_integer() else value


def buffs(values):
    return [{'attrId': a, 'attr': stat(a), 'percent': number(v / 100)} for a, v in flat(values, 2)]


def plain(desc):
    return re.sub(r'<[^>]+>', '', lang.get(desc) or '')


def effects(row):
    names = [text(n) for n in row.get('value_name') or []]
    shown = row.get('is_show_percent') or []
    values = row.get('value') or []
    # A value with no name is a placeholder for an effect a later level adds; it is always 0.
    assert all(v == 0 for v in values[len(names):]), row
    return [{'stat': names[i], 'value': number(v), 'percent': bool(shown[i]) if i < len(shown) else False}
            for i, v in enumerate(values[:len(names)])]


def requirement(row, classes):
    cond = row.get('condition') or []
    if not cond:
        return None
    kind, _, value = cond
    if kind == 102:
        return {'kind': 'affinity', 'masterLevel': classes[value], 'affinityClass': value}
    if kind == 107:
        return {'kind': 'totalSkillLevel', 'value': value}
    raise ValueError(cond)


skills_by = {}
for row in cfg['expert_skill'].values():
    skills_by.setdefault(row['skill_id'], []).append(row)
for rows in skills_by.values():
    rows.sort(key=lambda r: r['level'])

def affinity(levels, cls, total):
    attrs, percent = None, [0]
    for n in range(1, 101):
        own = flat(levels[n - 1]['slg_buff'], 2)
        top = flat(next(c for c in reversed(cls) if c['need_expect_level'] <= n)['slg_buff'], 2)
        assert [a for a, _ in own] == [a for a, _ in top] and len({v for _, v in own}) == 1 and len({v for _, v in top}) == 1, n
        attrs = attrs or [a for a, _ in own]
        assert attrs == [a for a, _ in own], n
        percent.append(number((own[0][1] + top[0][1]) / 100))
    return {'attrIds': attrs, 'stats': [stat(a) for a in attrs],
            'toNext': [total[n + 1] - total[n] for n in range(100)] + [None], 'percent': percent}


prices = sorted(((int(k), v) for k, v in cfg['expert_drawing_level'].items()))
masters = []
for key, m in sorted(cfg['expert_config'].items(), key=lambda kv: int(kv[0])):
    mid = int(key)
    cls = sorted((c for c in cfg['expert_class'].values() if c['expert'] == mid), key=lambda c: c['expert_class'])
    classes = {c['expert_class']: c['need_expect_level'] for c in cls}
    levels = sorted((l for l in cfg['expert_level'].values() if l['expert_id'] == mid), key=lambda l: l['expert_level'])
    assert [l['expert_level'] for l in levels] == list(range(1, 101)), mid
    total = [0] + [l.get('need_expect_impress') or m['unlock_impress'] for l in levels]
    assert total[1] == m['unlock_impress'] and total == sorted(total), mid
    talent = skills_by[mid]
    skills = []
    for i in range(1, 5):
        rows = skills_by[m[f'skill_0{i}']]
        xp = [r.get('exp_need') or 0 for r in rows]
        skills.append({'name': text(rows[0]['name']), 'desc': plain(rows[0]['desc']), 'maxLevel': len(rows), 'levels': [{
            'level': r['level'], 'effects': effects(r),
            'manuscripts': (r.get('cost') or [0, 0])[1], 'learningXp': xp[n] - (xp[n - 1] if n else 0),
            'requirement': requirement(r, classes)} for n, r in enumerate(rows)]})
    pages = sorted((d for d in cfg['expert_drawing'].values() if d['expert_id'] == mid), key=lambda d: d['page'])
    research = []
    for d in pages:
        lo, hi = d['drawing_level']
        band = [v for n, v in prices if lo <= n <= hi]
        assert len({v['cost'] for v in band}) == 1, (mid, d['page'])
        marks = [n for n, v in prices if lo <= n <= hi and v.get('sp_buff')]
        research.append({'page': d['page'], 'name': text(d['name']), 'levels': [lo, hi], 'stat': stat(d['buff']),
                         'emblemsPerResearch': band[0]['cost'], 'emblemsTotal': sum(v['cost'] for v in band),
                         'percentAtEnd': number(band[-1]['buff_value'] / 100),
                         'milestones': [dict(b, level=lv) for lv, b in zip(marks, buffs(d['sp_buff']))]})
    masters.append({
        'gameId': mid, 'name': text(m['name']), 'title': text(m['type_name']),
        'unlockDay': m['condition'][1] if m.get('condition', [None])[0] == 11 else None,
        'emblem': text(cfg['item_config'][str(m['state_up_item'])]['name']),
        # The affinity stat at a level is that level's value plus its class's; every stat of a level shares it.
        'affinity': affinity(levels, cls, total),
        'classes': [{'class': c['expert_class'], 'name': text(c['name']), 'level': c['need_expect_level'],
                     'emblems': c.get('debris_cost') or 0, 'buffs': buffs(c['slg_buff'])} for c in cls],
        'talent': {'name': text(talent[0]['name']), 'desc': plain(talent[0]['desc']),
                   'levels': [{'level': r['level'], 'effects': effects(r)} for r in talent]},
        'skills': skills,
        'research': research,
    })

out = {'source': f'Kingshot client {VERSION} (game_config_default_expert_*), generated by .dsh/extract-masters-game.py',
       'masters': masters}
OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
print(f'{OUT.name}: {len(masters)} masters, {OUT.stat().st_size:,} bytes')

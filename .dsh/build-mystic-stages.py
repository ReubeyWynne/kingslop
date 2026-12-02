"""Mystic Trial (climbtower) stage tables from the Kingshot client config, checked against captured reports.

usage: KINGSHOT_RE=<game-of-kingshot-re checkout> python .dsh/build-mystic-stages.py \
           <json_dir> <dec_dir> <staged.jsonl> <out.json> [<site_out.json>]
The site table js/mystic-stages.json is <site_out.json>.

Inputs:
  <json_dir>     JSON dumps of these client tables (APK 1.14.27), made with
                 game-of-kingshot-re/tools/extract_lua_bundle.py <split_game_asset.apk> <lua_dir> and then
                 tools/dump_config_json.py <lua_dir> <json_dir> game_config_default_<name> ...:
                   climbtower_checkpoint, climbtower_monster_team, monster, climbtower_tower,
                   climbtower_teamnum, climbtower_monster_hero_1, climbtower_monster_hero_6
  <dec_dir>      folder of *.jsonl from tools/sproto_decode.py <pcap> --filter climbtower
                 (raw capture pcaps); used only for the report check
  <staged.jsonl> game-of-kingshot-re/captures/mystic_trials_staged.jsonl (reports tagged with level_id)
  also reads     $KINGSHOT_RE/data/hero_names_en.json, $KINGSHOT_RE/tools (sproto_decode, pretty)
                 and _data/heroes.json (site hero keys)
Outputs:
  <out.json>       every stage of all 6 rooms (full detail)
  <site_out.json>  compact Coliseum + Radiant Spire table for the site (teams/heroes deduplicated by id)
Run without `python -I`; the decoder tools need lupa, lz4 and msgpack.
"""
import json, sys, os, glob, collections
RE = os.environ.get('KINGSHOT_RE')  # path to a game-of-kingshot-re checkout (tools/, data/, protocol/)
if not RE:
    sys.exit('set KINGSHOT_RE to the game-of-kingshot-re checkout')
sys.path.insert(0, os.path.join(RE, 'tools'))
import sproto_decode as sd
import pretty

jd, decd, staged, out = sys.argv[1:5]
site_out = sys.argv[5] if len(sys.argv) > 5 else None
J = lambda n: json.load(open(os.path.join(jd, f'game_config_default_{n}.json'), encoding='utf-8'))
cp, mt, mon = J('climbtower_checkpoint'), J('climbtower_monster_team'), J('monster')
tw = J('climbtower_tower')
heroes = {1: J('climbtower_monster_hero_1'), 6: J('climbtower_monster_hero_6')}
names = json.load(open(os.path.join(RE, 'data', 'hero_names_en.json'), encoding='utf-8'))['hero_name']
ROOM = {1: 'Coliseum', 2: 'Forest of Life', 3: 'Crystal Cave', 4: 'Knowledge Nexus', 5: 'Molten Fort', 6: 'Radiant Spire'}
TYPE = {1241000: 'infantry', 1242000: 'cavalry', 1243000: 'archer'}
STAT = ['attack', 'defense', 'lethality', 'health']


def hname(hid):
    v = names.get(str(hid)) if isinstance(names, dict) else None
    return v if isinstance(v, str) else (v or {}).get('name') if isinstance(v, dict) else None


def buffs(sb):
    kv = dict(zip(sb[0::2], sb[1::2]))
    o = {}
    for t, base in (('infantry', 10101), ('cavalry', 10105), ('archer', 10109), ('all', 10113)):
        o[t] = {STAT[i]: kv.get(base + i, 0) / 100 for i in range(4)}
    return o, kv


def monster_soldier(sid):
    # 1240000 + (type-1)*1000 + tier*100: 1241000/1242000/1243000 = T10 inf/cav/arc, 1240600/1241600/1242600 = T6 inf/cav/arc
    off = sid - 1240000
    for tier in range(10, 0, -1):
        typ, rem = divmod(off - tier * 100, 1000)
        if rem == 0 and 0 <= typ <= 2:
            return ('infantry', 'cavalry', 'archer')[typ], tier
    return '?', None


def troops(s):
    out = []
    for i in range(0, len(s), 3):
        typ, tier = monster_soldier(s[i])
        out.append({'id': s[i], 'type': typ, 'tier': tier, 'star': s[i + 1], 'count': s[i + 2]})
    return out


def hero(room, hid):
    h = heroes.get(room, {}).get(str(hid))
    if not h:
        return {'npc_id': hid}
    sk = h['skill'] if isinstance(h['skill'], list) else []
    eq = h['equipment'] if isinstance(h['equipment'], list) else []
    return {'npc_id': hid, 'hero_id': h['hero_id'], 'name': hname(h['hero_id']), 'level': h['level'],
            'star_lv': h['star_lv'], 'stars': h['star_lv'] // 6 if h['star_lv'] else 0,
            'skills': [{'id': sk[i], 'lv': sk[i + 1]} for i in range(0, len(sk), 2)],
            'gear': [{'id': eq[i], 'lv': eq[i + 1], 'refine': eq[i + 2]} for i in range(0, len(eq), 3)],
            'exclusive_lv': h['exclusive']}


stages = []
for k, c in sorted(cp.items(), key=lambda x: int(x[0])):
    room = c['tower_id']
    squads = []
    for tid in c['monster_team_id']:
        t = mt[str(tid)]
        m = mon[str(t['monster_id'])]
        b, _ = buffs(m['soldier_buff'])
        tr = troops(m['soldier'])
        hl = t['monster_hero_id'] if isinstance(t['monster_hero_id'], list) else []
        squads.append({'team_id': tid, 'monster_id': t['monster_id'], 'power': t['power'],
                       'troops': tr, 'troop_total': sum(x['count'] for x in tr),
                       'bonus_pct': b, 'heroes': [hero(room, h) for h in hl]})
    ch, st = c['checkpoint_chapter_num']
    stages.append({'level_id': int(k), 'room': room, 'battletype': 900 + room, 'room_name': ROOM[room],
                   'stage': f'{ch}-{st}', 'chapter': ch, 'step': st, 'recommend_power': c['recommendpower'],
                   'squad_count': len(squads), 'squads': squads})
by_id = {s['level_id']: s for s in stages}

# ---------------- reports ----------------
reps = {}
for l in open(staged, encoding='utf-8'):
    r = json.loads(l); m = r['_meta']
    reps[m['report_id']] = (m['level_id'], r['result_data'])
sch = {'S2C': sd.Schema(os.path.join(sd.PROTO, 's2c.sproto'))}
for f in sorted(glob.glob(os.path.join(decd, '*.jsonl'))):
    rid_by_sess, lvl_by_rid = {}, {}
    recs = [json.loads(l) for l in open(f, encoding='utf-8')]
    for d in recs:
        if d['name'] == 'req_climbtower_reports.response':
            for rec in d['body'].get('records', []):
                for i in rec.get('infos', []):
                    lvl_by_rid[i['id']] = rec['level_id']
    for d in recs:
        if d['name'] == 'req_climbtower_report_detail':
            rid_by_sess[d['session']] = d['body']['id']
    for d in recs:
        if d['name'] == 'req_climbtower_report_detail.response':
            rid = rid_by_sess.get(d['session'])
            rep = pretty.extract_report(d, sch)
            if rid is None or rep is None:
                continue
            lvl = lvl_by_rid.get(rid)
            reps[rid] = (lvl, rep.get('result_data', rep))

# validate
stat = collections.Counter(); mism = []; cover = collections.defaultdict(set); seen_lvls = {}
for key, (lvl, rd) in reps.items():
    if lvl is None or lvl not in by_id:
        stat['no_level_'+str(rd.get('battletype'))] += 1
        stat['no_level'] += 1; continue
    s = by_id[lvl]; d = rd['def']
    room = s['room']
    bt = rd.get('battletype')
    if bt != s['battletype']:
        stat['battletype_mismatch'] += 1
    rb = {e['k']: e['v'] for e in d.get('buff', [])}
    cfgkv = buffs(mon[str(s['squads'][0]['monster_id'])]['soldier_buff'])[1]
    cfgkv = {k: v for k, v in cfgkv.items() if v}
    rbn = {k: v for k, v in rb.items() if v}
    ok_buff = rbn == cfgkv
    f0 = d['formations'][0]
    cnt = {int(x['id']): x['count'] for slot in f0['formation'].values() for x in slot['detail'].values()}
    cfgcnt = {x['id']: x['count'] for x in s['squads'][0]['troops']}
    ok_cnt = cnt == cfgcnt
    carried = (not ok_cnt) and all(cnt.get(k,0) <= v for k,v in cfgcnt.items()) and set(cnt) <= set(cfgcnt)
    stat['carried_over'] += carried
    if not ok_cnt and not carried: stat['count_bad'] += 1
    hids = sorted(h['id'] for h in f0.get('hero_list', {}).values())
    teams = [sorted(h['npc_id'] for h in q['heroes']) for q in s['squads']]
    ok_hero = (not hids and not any(teams)) or hids in teams
    stat['reports'] += 1
    stat['buff_ok'] += ok_buff; stat['count_ok'] += ok_cnt; stat['hero_ok'] += ok_hero
    cover[room].add(s['stage'])
    if not (ok_buff and (ok_cnt or carried) and ok_hero) and len(mism) < 15:
        mism.append({'key': key, 'level': lvl, 'stage': s['stage'], 'room': room, 'buff_ok': ok_buff,
                     'report_buff': rbn, 'cfg_buff': cfgkv, 'cnt': [cnt, cfgcnt], 'heroes': [hids, teams]})

json.dump({'source': 'Kingshot client 1.14.27 split_game_asset.apk: game_config_default_climbtower_checkpoint / '
                     'climbtower_monster_team / monster / climbtower_monster_hero_{1,6} / climbtower_tower',
           'notes': ['bonus_pct = soldier_buff/100 (keys 10101+4*type+stat, type inf/cav/arc, stat atk/def/leth/hp; 10113-16 all-types).',
                     'Values are the raw stage stats before any of the player\'s enemy-debuff keys (pets 10223/10224 etc.), which the in-game Bonus Details then divide out.',
                     'Monster troop id = 1240000 + (type-1)*1000 + tier*100 (1241000 = T10 infantry; early Spire stages use T6-T9).',
                     'Rooms 1 and 6: up to 3 enemy squads (relay); squad heroes from climbtower_monster_hero_<room>. Rooms 2-5: one squad, no heroes.',
                     'Player squad size = room soldier_num (150,000) + troop-limit bonus from the room\'s own system (room 1: hero troop_limit_increase; 2: pets; 3: gems; 4: research; 5: lord gear; 6: Strongest-mode buffs + pet skills).'],
           'rooms': {str(k): {'name': ROOM[int(k)], 'battletype': 900 + int(k), 'room_buff_key': v['buff'],
                              'additional_values': v['additional_values'], 'additional_values_2': v['additional_values_2'],
                              'base_squad_size': v['soldier_num'], 'player_soldier_ids': v['soldier_id'],
                              'soldier_change_type': v['soldier_change_type'], 'hide_hero': v['hide_hero'],
                              'show_soldier': v['show_soldier'], 'daily_fail': v['daily_fail']}
                     for k, v in sorted(tw.items(), key=lambda x: int(x[0]))},
           'team_unlock': J('climbtower_teamnum'),
           'stages': stages}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(dict(stat)); print({k: len(v) for k, v in sorted(cover.items())})
for m in mism: print(json.dumps(m)[:900])
print('stages', len(stages))


# ---------------- compact site table (Coliseum + Radiant Spire) ----------------
if site_out:
    site_heroes = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '_data', 'heroes.json'), encoding='utf-8'))['heroes']
    key_by_name = {h['name'].lower(): h['key'] for h in site_heroes}
    STATKEYS = list(range(10101, 10117))
    mons, hers, out_st = {}, {}, {}
    for s in stages:
        if s['room'] not in (1, 6):
            continue
        teams = []
        for q in s['squads']:
            mid = str(q['monster_id'])
            if mid not in mons:
                m = mon[mid]
                kv = dict(zip(m['soldier_buff'][0::2], m['soldier_buff'][1::2]))
                by = {x['type']: x for x in q['troops']}
                mons[mid] = {'troops': [[by[t]['tier'], by[t]['star'], by[t]['count']] if t in by else [0, 0, 0] for t in ('infantry', 'cavalry', 'archer')],
                             'stats': [kv.get(k, 0) / 100 for k in STATKEYS], 'power': q['power']}
            hl = []
            for h in q['heroes']:
                hk = str(h['npc_id'])  # climbtower_monster_hero_1 and _6 hold identical rows for shared ids
                if hk not in hers:
                    nm = (h.get('name') or '').lower()
                    sk = sorted(h.get('skills', []), key=lambda x: x['id'])
                    hers[hk] = {'key': key_by_name.get(nm, nm or None), 'gameId': h.get('hero_id'), 'level': h.get('level'),
                                'stars': h.get('star_lv'), 'skills': [x['lv'] for x in sk],
                                'widget': h.get('exclusive_lv'), 'gearLevel': (h.get('gear') or [{}])[0].get('lv'),
                                'gearRefine': (h.get('gear') or [{}])[0].get('refine')}
                hl.append(hk)
            teams.append([mid, hl])
        out_st[str(s['level_id'])] = [s['stage'], teams]
    missing = sorted({v['key'] for v in hers.values() if v['key'] not in key_by_name.values()}, key=str)
    json.dump({'v': 1, 'source': 'Kingshot client 1.14.27 config (climbtower_checkpoint/monster_team/monster/climbtower_monster_hero_1,6)',
               'format': {'stages': 'levelId -> [label, [[monsterId, [heroRef, ...]], ...]] (up to 3 enemy squads)',
                          'monsters': 'monsterId -> troops [[tier, tg, count] inf,cav,arc], stats = keys 10101..10116 in % '
                                      '(inf atk,def,leth,hp; cav x4; arc x4; all-types x4), power',
                          'heroes': 'npcId -> key (kingslop _data/heroes.json), gameId, level, stars (0-30 index, 30 = 5 stars), '
                                    'skills (levels in skill-id order), widget level, gear level/refine',
                          'levelId': 'room*10000 + n; Coliseum = room 1 (battletype 901), Radiant Spire = room 6 (906)'},
               'stages': out_st, 'monsters': mons, 'heroes': hers},
              open(site_out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('site', len(out_st), 'stages', len(mons), 'monsters', len(hers), 'heroes; keys not in heroes.json:', missing,
          os.path.getsize(site_out), 'bytes')

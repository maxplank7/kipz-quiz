"""Vult data/archief.json aan met de uitslagen van muziekquizzen.be.

- eindstanden 2017, 2018, 2019 en 2021 (totaal per ploeg, geen scores per ronde)
- de vier rondes van 2017 die in HISTORIEK ontbraken (Shuffle 1, Matthias van HR, Body, Shuffle 2)
- maximum 2019 (358, afgeleid uit de percentages op het forum)
- ploegnamen over de jaren gekoppeld: dezelfde ploeg krijgt overal dezelfde key

Gebruik: python3 tools/add_forum_history.py <map met forum-html> data/archief.json
De html-bestanden heten <jaar>_<start>.html (viewtopic.php?t=<id>&start=<start>).
Topics: 2017 t=4136, 2018 t=4508, 2019 t=4762, 2021 t=4997, 2022 t=5204, 2023 t=5459, 2024 t=5710, 2025 t=5958.
"""
import glob, html, json, os, re, sys

SRC, ARCH = sys.argv[1], sys.argv[2]
FORUM = 'https://www.muziekquizzen.be/phpBB3/viewtopic.php?t='
TOPICS = {'2017': 4136, '2018': 4508, '2019': 4762, '2021': 4997, '2022': 5204, '2023': 5459, '2024': 5710, '2025': 5958}


def key(n):
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9 ]', '', (n or '').lower().replace('&', 'and'))).strip()


def comp(n):
    return re.sub(r'^the ', '', key(n)).replace(' ', '')


# zelfde ploeg, andere schrijfwijze (alles in comp-vorm)
ALIAS = {
    'buisvaneustachius': 'debuisvaneustachius',
    'deweeviestonders': 'weeviestonders',
    'fedwiththepapsoon': 'fedwiththepapspoon',
    'boomerbandhismillenials': 'boomerbandhismillennials',
    'demeerwaardezoekers': 'meerwaardezoekers',
    'marthawainwrongaintright': 'marthawainwrongaintwright',
}


def ckey(n):
    c = comp(n)
    return ALIAS.get(c, c)


def posts(year):
    out = {}
    for f in sorted(glob.glob(f'{SRC}/{year}_*.html')):
        h = open(f, encoding='utf-8', errors='replace').read()
        for m in re.finditer(r'<div id="p(\d+)" class="post.*?<div class="content">(.*?)</div>\s*(?:<div id="sig|<div class="notice|</div>\s*<div class="back2top|<dl class="postprofile)', h, re.S):
            b = re.sub(r'<br\s*/?>', '\n', m.group(2))
            b = re.sub(r'</(li|p|div|tr)>', '\n', b)
            b = re.sub(r'<td[^>]*>', '\t', b)
            out[int(m.group(1))] = html.unescape(re.sub(r'<[^>]+>', '', b))
    return [out[k] for k in sorted(out)]


def ranking(year):
    for p in posts(year):  # de eerste post met de eindstand (latere posts citeren die soms)
        rows = ranking_rows(p, year)
        if len(rows) >= 10:
            return rows
    return []


def ranking_rows(text, year):
    rows = []
    for line in text.split('\n'):
        m = re.match(r'^\s*(.*?)\s+(\d{2,3})\s*\(?\s*\d+(?:[.,]\d+)?\s*%\)?', line)
        if not m:
            continue
        pre, tot = m.group(1).strip(), int(m.group(2))
        parts = [p.strip() for p in pre.split('\t') if p.strip()] if '\t' in pre else [pre]
        nr = None
        if len(parts) >= 2 and parts[-1].isdigit() and not parts[0].isdigit():  # 2021: naam, rang
            name = ' '.join(parts[:-1])
        else:
            mm = re.match(r'^(\d+)\)?\s+(?:(\d+)\s+)?(.*)$', ' '.join(parts))
            if year == '2018' and mm:  # rang, ploegnr, naam
                nr, name = int(mm.group(2)), mm.group(3)
            elif mm:
                name = ((mm.group(2) + ' ') if mm.group(2) else '') + mm.group(3)
            else:
                name = ' '.join(parts)
        name = re.sub(r'\s+', ' ', name).strip().rstrip('*').strip()
        if name.upper().startswith(('RANKING', 'PLOEG')):
            continue
        rows.append(dict(nr=nr, name=name, total=tot))
    rows.sort(key=lambda t: -t['total'])
    for i, t in enumerate(rows):
        t['rank'] = i + 1 if i == 0 or t['total'] != rows[i - 1]['total'] else rows[i - 1]['rank']
        t['scores'] = []
    return rows


def songs2017(n_teams):
    want = {'SHUFFLE 1': 'Shuffle 1', 'MATTHIAS VAN HR': 'Matthias van HR', 'BODY': 'Body', 'SHUFFLE 2': 'Shuffle 2'}
    pat = re.compile(r'^\s*\d+\s+(.+?)\s*\(\s*(\d+)\s*\)\s*[-–]?\s*(.+?)\s*\(\s*(\d+)\s*\)\s*$')
    out = []
    for p in posts('2017'):
        lines = [l for l in p.split('\n') if l.strip()]
        head = lines[0].split('\t')[0].strip() if lines else ''
        if head not in want:
            continue
        sub, prev = '', ''
        for l in lines[1:]:
            if prev.startswith('SUBTHEMA'):
                sub = l.strip()
            prev = l.strip()
            m = pat.match(l)
            if not m:
                continue
            a, oa, t, ot = m.group(1).strip(), int(m.group(2)), m.group(3).strip(), int(m.group(4))
            avg = (oa + ot) / 2 / n_teams
            lab = 'weggever' if avg >= .8 else 'makkelijk' if avg >= .55 else 'gemiddeld' if avg >= .3 else 'moeilijk' if avg >= .15 else 'kraker'
            out.append(dict(round=want[head], sub=sub, artist=a, title=t, okA=oa, okT=ot, label=lab))
    return out


d = json.load(open(ARCH, encoding='utf-8'))
E, R, S = d['editions'], d['rankings'], d['songs']

for y in ('2017', '2018', '2019', '2021'):
    rows = ranking(y)
    assert len(rows) == E[y]['teams'], (y, len(rows), E[y]['teams'])
    assert rows[0]['total'] == E[y]['winScore'], y
    R[y] = dict(rounds=[], teams=rows)
    E[y]['hasRanking'] = True
E['2019']['maxPoints'] = 358

if not any(s['round'] == 'Body' for s in S['2017']):
    extra = songs2017(E['2017']['teams'])
    assert len(extra) == 60, len(extra)
    S['2017'] += extra

for y, t in TOPICS.items():
    E[y]['forum'] = FORUM + str(t)

# één key per ploeg over alle jaren, naar de meest recente schrijfwijze
latest = {}
for y in sorted(R):
    for t in R[y]['teams']:
        latest[ckey(t['name'])] = t['name']
for y in R:
    for t in R[y]['teams']:
        t['key'] = key(latest[ckey(t['name'])])
for y, e in E.items():
    e['winnerKey'] = key(latest.get(ckey(e['winner']), e['winner']))
    e['source'] = 'muziekquizzen.be (forum), RANKING-bestanden, analyse 2026'
    e['songCount'] = len(S.get(y, []))

json.dump(d, open(ARCH, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
for y in sorted(R):
    print(y, len(R[y]['teams']), 'ploegen,', len(S[y]), 'nummers')

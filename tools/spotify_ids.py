#!/usr/bin/env python3
"""Zoek per archiefnummer de Spotify-track en schrijf data/spotify.json.

Gebruik (vanuit de repo):  python3 -I tools/spotify_ids.py [--limit N] [--year JAAR]

- Sleutels in ~/.config/kipz/spotify.env (SPOTIFY_ID=..., SPOTIFY_SECRET=...),
  een Spotify-ontwikkelaarsapp met de client credentials flow. Nooit in de repo.
- Tafelrondevragen (ronde bevat "tafel") en nummers zonder artiest of titel worden overgeslagen.
- Zekere treffers gaan naar data/spotify.json: { "<jaar>|<ronde>|<artiest>|<titel>": "<trackId>" }.
- Twijfelgevallen gaan met de kandidaat naar data/spotify_twijfel.csv om na te kijken.
  Wie een twijfelgeval goedkeurt, zet de trackId met de hand in data/spotify.json.
- Bestaande ID's in data/spotify.json blijven staan (handmatige correcties gaan niet verloren).
"""
import base64, csv, json, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from difflib import SequenceMatcher

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = os.path.expanduser('~/.config/kipz/spotify.env')
OUT = os.path.join(ROOT, 'data', 'spotify.json')
DOUBT = os.path.join(ROOT, 'data', 'spotify_twijfel.csv')
PAUSE = 1.0
MAXWAIT = 120


class RateLimited(Exception):
    pass


def keys():
    vals = {}
    with open(ENV) as f:
        for line in f:
            if '=' in line and not line.lstrip().startswith('#'):
                k, v = line.split('=', 1)
                vals[k.strip()] = v.strip().strip('"\'')
    return vals['SPOTIFY_ID'], vals['SPOTIFY_SECRET']


def token():
    cid, sec = keys()
    req = urllib.request.Request(
        'https://accounts.spotify.com/api/token',
        data=b'grant_type=client_credentials',
        headers={'Authorization': 'Basic ' + base64.b64encode(f'{cid}:{sec}'.encode()).decode(),
                 'Content-Type': 'application/x-www-form-urlencoded'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)['access_token']


class Api:
    def __init__(self):
        self.tok = token()

    def search(self, q):
        url = 'https://api.spotify.com/v1/search?' + urllib.parse.urlencode(
            {'type': 'track', 'market': 'BE', 'limit': 10, 'q': q})
        for attempt in range(6):
            req = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + self.tok})
            try:
                with urllib.request.urlopen(req, timeout=20) as r:
                    time.sleep(PAUSE)
                    return json.load(r)['tracks']['items']
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    wait = int(e.headers.get('Retry-After') or 5) + 1
                    if wait > MAXWAIT:  # Spotify blokkeert langer: bewaren en later opnieuw draaien
                        raise RateLimited(wait)
                    print(f'  429: {wait} s wachten', file=sys.stderr, flush=True)
                    time.sleep(wait)
                elif e.code == 401:
                    self.tok = token()
                elif e.code >= 500:
                    time.sleep(2 * (attempt + 1))
                else:
                    raise
        return []


def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'\s*[\(\[].*?[\)\]]', ' ', s)                 # (live), [remastered], ...
    s = re.sub(r'\s+-\s+.*$', '', s)                            # " - Remastered 2011", " - Radio Edit"
    s = re.sub(r'\s\b(feat|ft|featuring)\b\.?.*$', '', s)   # feat. X
    s = s.replace('&', ' and ')
    s = re.sub(r'\bremaster(ed)?\b', '', s)
    s = re.sub(r'^the\s+', '', s)
    s = re.sub(r'[^a-z0-9 ]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def artist_parts(a):
    return [norm(p) for p in re.split(r'\s*(?:,|&|\+|/|\band\b|\bx\b|\bvs\.?|\bfeat\.?|\bft\.?|\bmet\b|\bwith\b)\s*',
                                       a or '', flags=re.I) if norm(p)]


def sim(a, b):
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    if a.replace(' ', '') == b.replace(' ', ''):
        return 0.98
    return SequenceMatcher(None, a, b).ratio()


def score(song, tr):
    t = sim(norm(song['title']), norm(tr['name']))
    want = artist_parts(song['artist']) or [norm(song['artist'])]
    have = [norm(a['name']) for a in tr['artists']]
    full = norm(song['artist'])
    a = max([sim(full, h) for h in have] + [sim(w, h) for w in want for h in have] + [sim(full, ' '.join(have))])
    return a, t


def best(api, song):
    title, artist = song['title'], song['artist']
    clean_t = re.sub(r'[\"\']', '', title)
    cands = api.search(f'track:{clean_t} artist:{artist}')
    if not cands:
        cands = api.search(f'{artist} {clean_t}')
    top = None
    for i, tr in enumerate(cands):
        a, t = score(song, tr)
        # kleine voorkeur voor populaire en hogere resultaten (originele versie eerder dan een cover)
        s = a + t + tr.get('popularity', 0) / 1000 - i / 1000
        if not top or s > top[0]:
            top = (s, a, t, tr)
    return top


def main():
    args = sys.argv[1:]
    limit = int(args[args.index('--limit') + 1]) if '--limit' in args else None
    only = args[args.index('--year') + 1] if '--year' in args else None
    songs = json.load(open(os.path.join(ROOT, 'data', 'archief.json'), encoding='utf-8'))['songs']
    ids = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {}
    doubt = []
    todo = []
    for year in sorted(songs):
        if only and year != only:
            continue
        for s in songs[year]:
            if re.search('tafel', s.get('round', ''), re.I) or not s.get('artist') or not s.get('title'):
                continue
            k = f"{year}|{s['round']}|{s['artist']}|{s['title']}"
            if k not in ids:
                todo.append((k, year, s))
    if limit:
        todo = todo[:limit]
    print(f'{len(todo)} nummers te zoeken, {len(ids)} al gekend')
    api = Api()
    sure = 0
    stopped = None
    for n, (k, year, s) in enumerate(todo, 1):
        try:
            top = best(api, s)
        except RateLimited as e:
            stopped = f'Spotify vraagt {e.args[0]} s te wachten: gestopt na {n - 1} nummers, later opnieuw draaien'
            break
        if not top:
            doubt.append([year, s['round'], s['artist'], s['title'], '', '', '', 'geen resultaat'])
            continue
        _, a, t, tr = top
        cand = ', '.join(x['name'] for x in tr['artists'])
        if a >= 0.85 and t >= 0.85:
            ids[k] = tr['id']; sure += 1
        else:
            doubt.append([year, s['round'], s['artist'], s['title'], cand, tr['name'], tr['id'], f'artiest {a:.2f} titel {t:.2f}'])
        if n % 50 == 0:
            print(f'  {n}/{len(todo)}  zeker {sure}  twijfel {len(doubt)}', flush=True)
            json.dump(dict(sorted(ids.items())), open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    json.dump(dict(sorted(ids.items())), open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    with open(DOUBT, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['jaar', 'ronde', 'artiest', 'titel', 'kandidaat artiest', 'kandidaat titel', 'trackId', 'reden'])
        w.writerows(doubt)
    if stopped:
        print(stopped)
    print(f'klaar: {sure} nieuwe zekere treffers, {len(ids)} in totaal, {len(doubt)} twijfelgevallen')


if __name__ == '__main__':
    main()

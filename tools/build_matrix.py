import csv, json, sys
UP='/mnt/user-data/uploads/09274d8e-2026_-_Driving_home_for_KIPZmas'
L=open(UP,encoding='utf-8').read().split('\n')
def sheet(name):
    s=L.index('## Sheet name: '+name)+1; e=s
    while e<len(L) and not L[e].startswith('## Sheet name:'): e+=1
    return list(csv.reader(L[s:e]))
ov=sheet('OVERZICHT'); meta={}
for r in ov:
    if len(r)>14 and r[0].isdigit() and r[2]: meta[r[2]]=dict(nr=int(r[0]),title=r[1],type=r[3],owner=r[4],knipper=r[5],tipblad=r[6],status=r[14])
SC=['matt','maxim','brecht','ruslan','sander']
rounds=[]
for bl,m in sorted(meta.items(),key=lambda x:x[1]['nr']):
    rows=sheet(bl); explain=rows[1][1] if len(rows)>1 and len(rows[1])>1 else ''
    subs=[]; songs={}; cur=-1; prev=None; o=0
    for r in rows[2:]:
        r=r+['']*20
        if r[0]=='#':
            cur+=1; subs.append((prev or '').strip()); continue
        if r[0].strip().isdigit() and (r[1] or r[2]):
            o+=1; sc={}
            for i,k in enumerate(SC):
                v=r[9+i].strip().replace(',','.')
                try: sc[k]=float(v) if '.' in v else int(v)
                except: pass
            y=r[3].strip()
            songs[f's{o:02d}']=dict(o=o,sub=max(cur,0),artist=r[1].strip(),title=r[2].strip(),year=int(y) if y.isdigit() else None,
                youtube=r[7].strip(),comment=r[8].strip(),confirmed=r[6].strip().upper()=='JA',scores=sc)
        prev=r[1] if not r[0].strip() else None
    if m['type']!='3x5': subs=subs[:1]
    rounds.append(dict(id=f"r{m['nr']:02d}",nr=m['nr'],title=m['title'],explain=explain,type=m['type'],owner=m['owner'],knipper=m['knipper'],tipblad=m['tipblad'],
        status=m['status'] or 'bezig',subthemes=subs,songs=songs))
json.dump(rounds,open(sys.argv[1],'w'),ensure_ascii=False,separators=(',',':'))
for r in rounds: print(r['nr'],r['title'],r['type'],r['owner'],len(r['songs']),r['subthemes'])

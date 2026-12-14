import csv, json, re, sys, openpyxl
RAW='/home/claude/kipz/raw/'; UP='/mnt/user-data/uploads/09274d8e-2026_-_Driving_home_for_KIPZmas'
OUT=sys.argv[1]
def num(s):
    s=(s or '').strip().replace(',','.')
    try: v=float(s); return int(v) if v==int(v) else v
    except: return None
def key(n): return re.sub(r'\s+',' ',re.sub(r'[^a-z0-9 ]','',(n or '').lower().replace('&','and'))).strip()

EDS=[ # jaar, titel, datum, zaal, ploegen, max, winnaar, score
 (2017,'New KIPZ On The Block','2017-09-22','Zottegem',26,370,'Greatest Tits',341),
 (2018,"KIPZ Don't Lie",'2018-10-27','Zottegem',34,380,'The 4 sLEEpless Horsemen of the Apocalypse',336),
 (2019,'KIPZ Me Quick','2019-09-21','Zottegem',32,None,'Greatest Tits',320),
 (2021,'Pumped Up KIPZ','2021-10-23','Zottegem',25,360,'Greatest Tits',337),
 (2022,'Total eKIPZ Of The Heart','2022-11-05','Zottegem',31,378,'The 4 sLEEpless Horsemen of the Apocalypse',343),
 (2023,'Our KIPZ Are Sealed','2023-11-18','Zottegem',32,352,'Greatest Tits',333),
 (2024,'KIPZ They Move','2024-11-30','Zottegem',32,354,'Perfect Match',326),
 (2025,'KIPZ With Bunz','2025-12-13','OC Velzeke',32,354,'Greatest Tits',331),
 (2026,'Driving Home For KIPZmas','2026-12-12','OC Velzeke',35,352,'De Buis van Eustachius',324),
]
editions={}
for y,t,d,v,n,m,w,s in EDS:
    editions[str(y)]=dict(year=y,title=t,date=d,venue=v,teams=n,maxPoints=m,winner=w,winnerKey=key(w),winScore=s,status='archief',
        hasRanking=y>=2022,hasSongs=True,source='muziekquizzen.be (forum), RANKING-bestanden, matrix 2026')

rankings={}
for y in (2022,2023,2024,2025):
    rows=list(csv.reader(open(RAW+f'r{y}.csv',encoding='utf-8')))
    maxrow,hdr=rows[0],rows[1]
    nrcol=hdr.index('ploegnr'); rkcol=hdr.index('RANKING')
    last=[i for i,h in enumerate(hdr) if h=='TOTAAL'][-1]
    rounds=[dict(id=f'c{i}',name=hdr[i].strip(),max=num(maxrow[i])) for i in range(6,last)]
    teams=[]
    for r in rows[2:]:
        if len(r)<last or not r[3].strip(): continue
        nr=num(r[nrcol]); tot=num(r[4])
        if not tot: continue
        sc=[num(r[i]) for i in range(6,last)]
        teams.append(dict(nr=nr,name=r[3].strip(),key=key(r[3]),total=tot,scores=sc))
    teams.sort(key=lambda t:-t['total'])
    for i,t in enumerate(teams):  # rang met gelijke stand
        t['rank']= i+1 if i==0 or t['total']!=teams[i-1]['total'] else teams[i-1]['rank']
    rankings[str(y)]=dict(rounds=rounds,teams=teams)

wb=openpyxl.load_workbook(RAW+'analyse2026.xlsx',data_only=True)
ws=wb['Klassement']; hdr=[c.value for c in ws[4]]
names26=['R1 Portretrecht','R2 Sommen','R3 Uitdrukkingen','R4 Brandmerk','T1 Tafelronde 1','R5 Vreemd vertaald','R6 Skivakantie','R7 Aardrijkskunde','R8 SGIFFLE Xmas','T2 Tafelronde 2','R9 De slimste filmkenner','R10 Rear Window','R11 Dokter Bibber']
maxs=[30,30,30,30,10,30,30,30,30,10,32,30,30]
rounds=[dict(id=f'c{i}',name=n,max=m) for i,(n,m) in enumerate(zip(names26,maxs))]
teams=[]
for row in ws.iter_rows(min_row=5,values_only=True):
    if not row[1] or row[15] in (None,0): continue
    teams.append(dict(nr=int(row[0]),name=row[1],key=key(row[1]),total=row[15],scores=list(row[2:15]),schift=row[17],rank=row[19]))
teams.sort(key=lambda t:t['rank'])
rankings['2026']=dict(rounds=rounds,teams=teams)
editions['2026']['teams']=len(teams)

# songs
songs={}
lines=open(UP,encoding='utf-8').read().split('\n')
s=lines.index('## Sheet name: HISTORIEK')+2; e=lines.index('## Sheet name: EDITIES')
for r in csv.reader(lines[s:e]):
    if len(r)<12 or not r[1].isdigit(): continue
    y=r[1]; songs.setdefault(y,[]).append(dict(round=r[2],sub=r[3],artist=r[4],title=r[5],okA=num(r[6]),okT=num(r[7]),label=r[13] if len(r)>13 else ''))
ws=wb['Fragmenten']; cur=None
for row in ws.iter_rows(min_row=5,values_only=True):
    if not row[0] or row[2] is None: continue
    a,t=(row[2] or ''),(row[3] or '')
    if not t: a,t='',a
    pa,pt=row[5],row[7]
    p=[x for x in (pa,pt) if isinstance(x,(int,float))] if row[3] else [pt] if isinstance(pt,(int,float)) else []
    avg=sum(p)/len(p) if p else None
    lab='' if avg is None else 'weggever' if avg>=.8 else 'makkelijk' if avg>=.55 else 'gemiddeld' if avg>=.3 else 'moeilijk' if avg>=.15 else 'kraker'
    songs.setdefault('2026',[]).append(dict(round=row[0],sub='',artist=a,title=t,okA=row[4] if row[3] else None,okT=row[6],label=lab))
for y in songs: editions[y]['songCount']=len(songs[y])
json.dump(dict(editions=editions,rankings=rankings,songs=songs),open(OUT,'w'),ensure_ascii=False,separators=(',',':'))
print({y:len(v) for y,v in songs.items()}, {y:len(v['teams']) for y,v in rankings.items()})

import json, sys, math, numpy as np, pyarrow.parquet as pq
TYPES = {  # taxonomy -> (kind, group, max metres)
 'playground': ('playground','outdoor',2000), 'indoor_playcenter': ('indoor_play','indoor',5000),
 'laundromat': ('laundry','harbour',3000), 'laundry_service': ('laundry','harbour',3000),
 'grocery_store': ('grocery','shop',2000), 'pharmacy': ('pharmacy','shop',3000),
 'library': ('library','indoor',3000), 'museum': ('museum','indoor',3000), 'history_museum': ('museum','indoor',3000), 'art_museum': ('museum','indoor',3000),
 'aquarium': ('aquarium','indoor',10000), 'swimming_pool': ('swimming','indoor',4000), 'public_bath_house': ('swimming','indoor',4000),
 'beach': ('beach','outdoor',3000), 'park': ('park','outdoor',1500), 'zoo': ('zoo','outdoor',15000), 'petting_zoo': ('zoo','outdoor',10000),
}
t = pq.read_table(sys.argv[1]).to_pandas()
t = t[t['tax'].isin(TYPES.keys()) & t['name'].notna()]
t = t[(t['conf'] >= 0.55) | t['tax'].isin(['playground','beach','park'])]
import re
OKNAME = {'hospital': re.compile(r'sjukhus|hospital|sygehus|sairaala|haigla|szpital|ligonin|slimn|klinikum|lasarett|krankenhaus|akutmottagning|akutsygehus|emergency', re.I),
          'swimming': re.compile(r'bad|pool|sim|swim|uima|ujula|basen|basein|sv.m|spa|halle', re.I)}
BAD = re.compile(r'ikke aktiv|ej aktiv|closed|stängd', re.I)
hs = json.load(open(sys.argv[2]))
lat = t['y'].to_numpy(); lon = t['x'].to_numpy()
out = []
for h in hs:
    k = math.cos(math.radians(h['lat']))
    d = np.hypot((lat - h['lat']) * 111195, (lon - h['lon']) * 111195 * k)
    sel = t[d < 60000].assign(m=d[d < 60000]).sort_values('m')
    best = {}
    for _, r in sel.iterrows():
        kind, group, mx = TYPES[r['tax']]
        if r['m'] > mx or BAD.search(r['name']): continue
        if kind in OKNAME and not OKNAME[kind].search(r['name']): continue
        lst = best.setdefault(kind, [])
        if len(lst) < (1 if kind in ('hospital','grocery','pharmacy','laundry') else 2) and all(x['name'] != r['name'] for x in lst):
            lst.append({'kind': kind, 'group': group, 'name': r['name'], 'm': int(round(r['m'], -1)), 'lat': round(r['y'], 5), 'lon': round(r['x'], 5)})
    places = sorted([p for l in best.values() for p in l], key=lambda p: p['m'])
    out.append({'harbour': h['name'], 'lat': h['lat'], 'lon': h['lon'], 'places': places})
json.dump(out, open(sys.argv[3], 'w'), ensure_ascii=False)
print(len(out), sum(len(o['places']) for o in out))
for o in out[:3]: print(o['harbour'], [(p['kind'], p['name'], p['m']) for p in o['places']])
print('no places:', [o['harbour'] for o in out if len(o['places']) < 3])

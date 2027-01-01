#!/usr/bin/env python3
"""Ground layout of airports from OpenStreetMap: runways, taxiways, holding points, aprons, stands, jet bridges, terminals,
hangars, towers. Works for any airport in the world: add it to tools/airports.json and run

    python3 tools/bake_airport.py <cache-dir> [id ...]

Writes public/scenery/<region>/fields/<id>.json. Positions are whole 1e-7 degrees relative to the airport's own point, so two
ways that share a node share its numbers, and the file does not depend on the region's frame. © OpenStreetMap contributors, ODbL.
"""
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = sys.argv[1]
os.makedirs(CACHE, exist_ok=True)
SERVERS = ('https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter')


def download(name, a):
    path = os.path.join(CACHE, name + '.json')
    if os.path.exists(path):
        return json.load(open(path))
    around = f"(around:{a['radius']},{a['lat']},{a['lon']})"
    q = (f'[out:json][timeout:90];(nwr["aeroway"]{around};nwr["man_made"="tower"]{around};'
         f'nwr["building"~"hangar|terminal"]{around};);out geom tags;')
    for k in range(6):
        try:
            req = urllib.request.Request(SERVERS[k % 2], urllib.parse.urlencode({'data': q}).encode(),
                                         {'User-Agent': 'scenery-bake/1.0'})
            d = urllib.request.urlopen(req, timeout=120).read()
            json.loads(d)
            open(path, 'wb').write(d)
            return json.loads(d)
        except Exception as e:  # busy servers answer on the next try
            print(name, e, flush=True)
            time.sleep(6 * (k + 1))
    raise SystemExit('no answer for ' + name)


def number(v, default):
    m = re.match(r'\s*([\d.]+)', str(v or ''))
    return float(m.group(1)) if m else default


def runway_width(t):
    w = number(t.get('width'), 0)
    return round(w * 0.3048, 1) if w > 70 else w  # American ways are often tagged in feet


def bake(name, a):
    d = download(name, a)['elements']
    E7 = 1e7
    pt = lambda p: [round((p['lat'] - a['lat']) * E7), round((p['lon'] - a['lon']) * E7)]
    flat = lambda ps: [v for p in ps for v in pt(p)]
    out = {k: [] for k in ('runways', 'taxi', 'hold', 'apron', 'stands', 'bridges', 'terminals', 'hangars', 'towers', 'socks')}

    def rings(e):
        """outlines of an area: a closed way, or the outer members of a relation"""
        if e['type'] == 'way':
            g = e.get('geometry') or []
            return [g[:-1]] if len(g) > 3 and g[0] == g[-1] else []
        r = []
        for m in e.get('members', []):
            g = m.get('geometry') or []
            if m.get('role') == 'outer' and len(g) > 3 and g[0] == g[-1]:
                r.append(g[:-1])
        return r

    def height(t, default):
        if 'height' in t:
            return number(t['height'], default)
        if 'building:levels' in t:
            return number(t['building:levels'], 2) * 4.2 + 2
        return default

    for e in d:
        t = e.get('tags', {})
        kind = t.get('aeroway')
        g = e.get('geometry')
        concrete = 1 if 'concrete' in t.get('surface', '') else 0
        if kind == 'runway' and e['type'] == 'way' and g and g[0] != g[-1]:
            ref = t.get('ref', '').split('/')
            out['runways'].append([runway_width(t), ref[0], ref[-1], concrete] + flat([g[0], g[-1]]))
        elif kind in ('taxiway', 'taxilane') and e['type'] == 'way' and g and g[0] != g[-1]:
            out['taxi'].append([number(t.get('width'), 0), t.get('ref', ''), 1 if kind == 'taxilane' else 0, concrete] + flat(g))
        elif kind == 'holding_position':
            p = e if e['type'] == 'node' else (g[len(g) // 2] if g else None)
            if p:
                out['hold'].append([1 if t.get('holding_position:type', 'runway') == 'runway' else 0] + pt(p))
        elif kind == 'apron':
            out['apron'] += [[concrete] + flat(r) for r in rings(e)]
        elif kind == 'parking_position':
            out['stands'].append([t.get('ref', '')] + (pt(e) if e['type'] == 'node' else flat(g)))
        elif kind == 'jet_bridge' and g:
            out['bridges'].append(flat(g))
        elif kind == 'terminal' or t.get('building') == 'terminal':
            out['terminals'] += [[height(t, 13)] + flat(r) for r in rings(e)]
        elif kind == 'hangar' or t.get('building') == 'hangar':
            out['hangars'] += [[height(t, 0)] + flat(r) for r in rings(e)]
        elif t.get('tower:type') == 'airport_control' or kind == 'control_tower' or 'control' in t.get('name', '').lower():
            p = e if e['type'] == 'node' else None
            if e['type'] == 'way' and g:
                p = {'lat': sum(q['lat'] for q in g) / len(g), 'lon': sum(q['lon'] for q in g) / len(g)}
            if p:
                out['towers'].append([height(t, 0)] + pt(p))
        elif kind == 'windsock' and e['type'] == 'node':
            out['socks'].append(pt(e))
    out = {'lat': a['lat'], 'lon': a['lon'], **out}
    path = os.path.join(HERE, '..', 'public', 'scenery', a['region'], 'fields')
    os.makedirs(path, exist_ok=True)
    text = json.dumps(out, separators=(',', ':'), ensure_ascii=False).replace('.0,', ',')
    open(os.path.join(path, name + '.json'), 'w').write(text)
    print(name, len(text), {k: len(v) for k, v in out.items() if isinstance(v, list)})


if __name__ == '__main__':
    places = json.load(open(os.path.join(HERE, 'airports.json')))
    for n in sys.argv[2:] or places:
        bake(n, places[n])

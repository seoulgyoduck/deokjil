#!/usr/bin/env python3
"""코레일(과 서울교통공사가 아닌 운영사) 역 편의 정보 → data/korail-stinfo.json

서울 열린데이터광장 역 정보(station-info 함수)는 서울교통공사 1~8호선 역만 있어서,
코레일 역은 공공데이터포털에 국가철도공단이 올려 둔 '파일 데이터'(인증키 없이 받음)로 채워요.
  화장실 · 엘리베이터 · 빠른 환승(몇 호차 몇 번 문) · 출구별 주요 시설

다시 만들기:  python3 tools/korail_stinfo.py        (자료는 해마다 1~2번 바뀜)
"""
import csv, io, json, re, sys, time, urllib.request, urllib.parse, os, datetime

# 공공데이터포털 파일 데이터 번호 (data.go.kr/data/<번호>/fileData.do)
TOILET = [15041254, 15041256, 15041257, 15041253, 15041251, 15041252, 15041250]   # 수도권1·3·4호선, 경의중앙, 경춘, 수인분당, 분당
TOILET_WC = [15041217, 15041221, 15041218]                                          # 장애인 화장실: 코레일, 경의중앙, 수인분당
ELEV = [15041389, 15041391, 15041392]                                               # 수도권1·3·4호선 엘리베이터
ESC = [15041367, 15041369, 15041370]                                                # 수도권1·3·4호선 에스컬레이터 (빠른하차 문만 뽑음)
XFER = [15151816, 15041085]                                                         # 국토교통부 철도역 빠른 환승 정보, 코레일 환승정보
EXITS = [15073465, 15073464, 15073463, 15073462]                                    # 출구별 주요장소: 코레일지하철, 1·3·4호선
SKIP_OP = ('서울교통공사',)                                                          # 서울교통공사 역은 서울 열린데이터광장 자료를 씀


def get(u, data=None, hdr={}):
    for k in range(6):
        try:
            r = urllib.request.Request(u, data=data.encode() if data else None, headers={'User-Agent': 'Mozilla/5.0', **hdr})
            return urllib.request.urlopen(r, timeout=60).read()
        except Exception:
            if k == 5: raise
            time.sleep(3 * (k + 1))


def download(pk):
    h = get(f'https://www.data.go.kr/data/{pk}/fileData.do').decode('utf-8', 'ignore')
    det = re.search(r'id="publicDataDetailPk"[^>]*value="([^"]+)"', h).group(1)
    j = json.loads(get('https://www.data.go.kr/tcs/dss/selectFileDataDownload.do',
                       f'publicDataDetailPk={det}&publicDataPk={pk}&atchFileId=&fileDetailSn=1&publicDataTyCode=PR0051',
                       {'X-Requested-With': 'XMLHttpRequest'}))
    b = get(f"https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId={j['atchFileId']}&fileDetailSn={j['fileDetailSn']}")
    for enc in ('utf-8-sig', 'cp949'):
        try: t = b.decode(enc); break
        except UnicodeDecodeError: t = None
    t = t or b.decode('cp949', 'ignore')
    time.sleep(1.5)
    return list(csv.DictReader(io.StringIO(t)))


def key(name):  # 역 이름 → 찾기 키: 괄호·띄어쓰기·끝 '역' 뺌
    return re.sub(r'역$', '', re.sub(r'\(.*?\)|\s', '', name or ''))


def col(r, *names):
    for n in names:
        for k, v in r.items():
            if k and k.strip() == n: return (v or '').strip()
    return ''


def ln(s):  # 노선 이름 → 사이트 이름에 가깝게
    s = (s or '').strip()
    if re.fullmatch(r'\d+', s): return s + '호선'
    return {'경의중앙': '경의중앙선', '경춘': '경춘선', '수인분당': '수인분당선', '분당': '수인분당선', '수인': '수인분당선', '경강': '경강선', '서해': '서해선'}.get(s, s)


# 상세위치 글에서 "관악역방향승강장4-3출입문앞" · "(B2)대화행 방향 7-2" 같은 문 번호와 방면을 뽑음 → 빠른하차 문
DOOR_RE = re.compile(r'(?:([가-힣A-Za-z0-9·]+?)\s*(?:역)?\s*(?:행)?\s*방(?:향|면)\s*)?(?:승강장\s*)?(\d{1,2})\s*-\s*(\d)(?!\d)')


def doors_in(loc):
    out = []
    for m in DOOR_RE.finditer(loc or ''):
        d = (m.group(1) or '').strip()
        d = re.sub(r'(역|행)$', '', re.sub(r'^.*\)', '', d))
        out.append({'car': m.group(2), 'door': m.group(3), 'toward': d})
    return out


def main():
    out = {}
    st = lambda n: out.setdefault(key(n), {})
    add = lambda n, f, v: st(n).setdefault(f, []).append(v)
    seen = set()

    for pk in TOILET:
        for r in download(pk):
            if col(r, '철도운영기관명') in SKIP_OP: continue
            name, line = col(r, '역명'), ln(col(r, '선명', '노선명'))
            g = col(r, '게이트내외'); under = col(r, '지상지하구분') == '지하'; fl = col(r, '역층')
            item = {'ln': line, 'gate': '개찰구 안' if g == '내' else '개찰구 밖' if g == '외' else '',
                    'ground': '지하' if under else '지상', 'floor': (('B' if under else '') + fl + ('' if under else '층')) if fl else '',
                    'exit': ', '.join(col(r, '출구번호').split()), 'loc': col(r, '상세위치'),
                    'sex': col(r, '화장실구분').replace('자', '')}
            k = (key(name), line, item['loc'], item['floor'])
            hit = next((x for x in st(name).get('toilet', []) if (key(name), x['ln'], x['loc'], x['floor']) == k), None)
            if hit:
                if item['sex'] and item['sex'] not in hit['sex']: hit['sex'] = ','.join(filter(None, [hit['sex'], item['sex']]))
            else: add(name, 'toilet', item)
    for pk in TOILET_WC:
        for r in download(pk):
            if col(r, '철도운영기관명') in SKIP_OP: continue
            name = col(r, '역명')
            ts = st(name).get('toilet', [])
            loc = col(r, '상세위치')
            hit = next((x for x in ts if loc and (loc[:10] in x['loc'] or x['loc'][:10] in loc)), None)
            if hit: hit['wc'] = True
            elif ts: ts[0].setdefault('wcNote', loc)
    for pk in ELEV:
        for r in download(pk):
            if col(r, '철도운영기관명') in SKIP_OP: continue
            name = col(r, '역명'); e = col(r, '출입구번호')
            loc = col(r, '상세위치'); fl = re.findall(r'\((B?\d+)F\)([^()]*)', loc)
            fmt = lambda f: f if f.startswith('B') else f + '층'
            ev = {'ln': ln(col(r, '선명', '노선명')), 'exit': (e.replace(' ', ',') + '번 출구') if re.match(r'\d', e) else '', 'from': '', 'to': '', 'loc': loc}
            if len(fl) >= 2:
                ev.update({'from': fmt(fl[0][0]), 'to': fmt(fl[-1][0]), 'loc': ' → '.join(x[1].strip() for x in fl if x[1].strip())})
            add(name, 'elevator', ev)
            for x in doors_in(loc):
                add(name, 'elevCar', {'ln': ev['ln'], 'car': x['car'], 'door': x['door'], 'plf': '', 'kind': (x['toward'] + ' 방면' if x['toward'] else '')})
    for pk in ESC:
        for r in download(pk):
            if col(r, '철도운영기관명') in SKIP_OP: continue
            name = col(r, '역명')
            for x in doors_in(col(r, '상세위치')):
                add(name, 'stairCar', {'ln': ln(col(r, '선명', '노선명')), 'car': x['car'], 'door': x['door'], 'plf': '', 'kind': ' · '.join(filter(None, [x['toward'] + ' 방면' if x['toward'] else '', '에스컬레이터']))})
    for pk in XFER:
        for r in download(pk):
            if col(r, '철도운영기관명') in SKIP_OP: continue
            name = col(r, '역명')
            it = {'ln': ln(col(r, '노선명', '선명')), 'dir': col(r, '종착역명'), 'to': ln(col(r, '환승선명')), 'after': col(r, '환승이후역명'),
                  'car': col(r, '차량순서'), 'door': col(r, '차량출입문번호')}
            if not it['car']: continue
            k = (key(name), it['ln'], it['to'], it['after'], it['car'], it['door'])
            if k in seen: continue
            seen.add(k)
            add(name, 'xferCar', it)
    for pk in EXITS:
        for r in download(pk):
            if col(r, '철도운영기관', '철도운영기관명') in SKIP_OP: continue
            name, e, f = col(r, '역명'), col(r, '출구번호'), col(r, '출구별주요시설명', '주요장소')
            if not (e and f): continue
            gs = st(name).setdefault('gate', [])
            if not any(g['exit'] == e and g['fac'] == f for g in gs) and sum(g['exit'] == e for g in gs) < 10:
                gs.append({'ln': ln(col(r, '노선명', '선명')), 'exit': e, 'fac': f})

    for v in out.values():
        for f in ('elevCar', 'stairCar'):
            if f in v:
                seen = set(); v[f] = [x for x in v[f] if not ((x['car'], x['door'], x['kind']) in seen or seen.add((x['car'], x['door'], x['kind'])))]
    data = {'src': '국가철도공단(공공데이터포털 파일 데이터)', 'made': datetime.date.today().isoformat(), 'st': out}
    p = os.path.join(os.path.dirname(__file__), '..', 'data', 'korail-stinfo.json')
    with open(p, 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'stations ->', p, os.path.getsize(p), 'bytes')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""일본 교통계 IC(Suica·PASMO·はやかけん 등) 이용 이력의 역 코드 → 역 이름 표 만들기.

python3 tools/jp_ic_stations.py  →  data/jp-ic-stations.json

이력 한 줄(16바이트)의 6·7바이트 = 탄 역(선구·역 코드), 8·9 = 내린 역, 15바이트 위 2비트·다음 2비트 = 지역(0~3).
역 코드표는 'IC SFCard Fan' 표를 옮겨 둔 공개 CSV 여러 개를 합침(먼저 적은 것이 우선, 후쿠오카 지하철이 든 표가 맨 앞).
한글 읽기는 data/jp-rail.json(駅データ CC BY 4.0)의 같은 이름 역에서 가져옴.

출력: {"src": [...], "s": {"지역:선구:역": [일본어 이름, 한글 읽기, 회사]}, "c": [회사 이름 목록]}
"""
import csv, io, json, os, re, sys, unicodedata, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRCS = [
    'https://raw.githubusercontent.com/Kdroidwin/suicanfc-kd/HEAD/app/src/main/assets/StationCode.csv',
    'https://raw.githubusercontent.com/SolidX/SuicaTools/HEAD/Data%20Sources/StationCode.csv',
    'https://raw.githubusercontent.com/yasuohasegawa/SwiftSuicaReaderSample/HEAD/SuicaReader/SupportingFiles/StationCode.csv',
]


def norm(s):
    s = unicodedata.normalize('NFKC', s or '').strip()
    return re.sub(r'駅$', '', s)


def base(s):
    return re.sub(r'[（(].*?[)）]', '', s).strip()


def main():
    rail = json.load(open(os.path.join(ROOT, 'data/jp-rail.json'), encoding='utf-8'))
    ko = {}
    for st in rail['s']:
        ko.setdefault(st[0], st[1])
    out, comp, used = {}, [], []
    for url in SRCS:
        try:
            raw = urllib.request.urlopen(url, timeout=30).read().decode('utf-8-sig')
        except Exception as e:
            print('건너뜀', url, e, file=sys.stderr)
            continue
        used.append(url)
        n = 0
        for row in csv.reader(io.StringIO(raw)):
            if len(row) < 6 or not row[0].strip().isdigit():
                continue
            try:
                a, l, s = int(row[0]), int(row[1]), int(row[2])
            except ValueError:
                continue
            k = f'{a}:{l}:{s}'
            name = norm(row[5])
            if k in out or not name or '試験' in name:
                continue
            c = norm(row[3]).replace('旅客鉄道', '').replace('交通局', '交通局')
            c = {'東日本': 'JR東日本', '西日本': 'JR西日本', '東海': 'JR東海', '九州': 'JR九州', '北海道': 'JR北海道', '四国': 'JR四国'}.get(c, c)
            if c not in comp:
                comp.append(c)
            out[k] = [name, ko.get(name) or ko.get(base(name)) or '', comp.index(c)]
            n += 1
        print(url.split('/')[3], n, file=sys.stderr)
    res = {'src': ['IC SFCard Fan 역 코드표(공개 CSV 사본)', '한글 읽기: 駅データ (CC BY 4.0)'], 'c': comp, 's': out}
    p = os.path.join(ROOT, 'data/jp-ic-stations.json')
    json.dump(res, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    hit = sum(1 for v in out.values() if v[1])
    print(f'역 {len(out)}개 (한글 읽기 {hit}) → {p} {os.path.getsize(p)//1024}KB', file=sys.stderr)
    if len(sys.argv) > 1 and sys.argv[1] == 'test':
        for k in ['0:1:1', '3:231:21', '3:233:1', '0:231:15', '0:6:39', '2:130:26']:
            print(k, out.get(k))


if __name__ == '__main__':
    main()

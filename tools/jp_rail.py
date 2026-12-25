#!/usr/bin/env python3
"""덕질역 일본 길찾기용 철도 자료 data/jp-rail.json 만들기

자료: 駅データ (Seo-4d696b75/station_database, 「駅メモ！」 준거, CC BY 4.0)
      https://github.com/Seo-4d696b75/station_database
실행: python3 tools/jp_rail.py   (raw.githubusercontent.com 에서 노선 파일 약 600개를 받아요)

출력 모양
  { "src": 출처, "ver": 자료 버전,
    "s": [[일본어 이름, 한글 읽기, 위도×1e5, 경도×1e5], …],          # 역 (노선이 지나는 역만)
    "l": [[코드, 일본어 이름, 한글 이름, 색, 기호, 종류, [역 번호…], 고리?], …],   # 종류 0 일반 · 1 신칸센 · 2 지하철 · 3 노면·모노레일 등
    "e": [[노선 번호, 역 a, 역 b, 거리 m], …],                         # 노선 위 이웃 역 (갈림 고친 것)
    "w": [[역 a, 역 b, 거리 m], …] }                                   # 걸어서 갈아타기 (다른 역, 가까운 것)
"""
import json, math, os, sys, re, urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = 'https://raw.githubusercontent.com/Seo-4d696b75/station_database/main'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'jp-rail.json')


def get(path):
    with urllib.request.urlopen(BASE + path, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


# ---------- 가나 → 한글 (국립국어원 일본어 표기법: 어두 거센소리 없음, 장음 안 씀, ん=ㄴ, っ=ㅅ) ----------
CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
V = {'a': 'ㅏ', 'i': 'ㅣ', 'u': 'ㅜ', 'e': 'ㅔ', 'o': 'ㅗ'}
# 가나: (어두 자음, 어중 자음, 모음, 줄)  줄 = 요음 처리용
K = {}
def row(kana, c0, c1, vs, kind=''):
    for ch, v in zip(kana, vs):
        if ch != ' ':
            K[ch] = (c0, c1, v, kind)
row('あいうえお', 'ㅇ', 'ㅇ', 'aiueo')
row('かきくけこ', 'ㄱ', 'ㅋ', 'aiueo')
row('がぎぐげご', 'ㄱ', 'ㄱ', 'aiueo')
row('させそ', 'ㅅ', 'ㅅ', 'aeo'); K['す'] = ('ㅅ', 'ㅅ', 'ㅡ', ''); K['し'] = ('ㅅ', 'ㅅ', 'i', 'sh')
row('ざぜぞ', 'ㅈ', 'ㅈ', 'aeo'); K['ず'] = ('ㅈ', 'ㅈ', 'ㅡ', ''); K['づ'] = ('ㅈ', 'ㅈ', 'ㅡ', ''); K['じ'] = ('ㅈ', 'ㅈ', 'i', 'j'); K['ぢ'] = ('ㅈ', 'ㅈ', 'i', 'j')
row('たてと', 'ㄷ', 'ㅌ', 'aeo'); K['ち'] = ('ㅈ', 'ㅊ', 'i', 'j'); K['つ'] = ('ㅆ', 'ㅆ', 'ㅡ', '')
row('だでど', 'ㄷ', 'ㄷ', 'aeo')
row('なにぬねの', 'ㄴ', 'ㄴ', 'aiueo')
row('はひふへほ', 'ㅎ', 'ㅎ', 'aiueo')
row('ばびぶべぼ', 'ㅂ', 'ㅂ', 'aiueo')
row('ぱぴぷぺぽ', 'ㅍ', 'ㅍ', 'aiueo')
row('まみむめも', 'ㅁ', 'ㅁ', 'aiueo')
row('やゆよ', 'ㅇ', 'ㅇ', ['ㅑ', 'ㅠ', 'ㅛ'])
row('らりるれろ', 'ㄹ', 'ㄹ', 'aiueo')
K['わ'] = ('ㅇ', 'ㅇ', 'ㅘ', ''); K['を'] = ('ㅇ', 'ㅇ', 'o', ''); K['ゐ'] = ('ㅇ', 'ㅇ', 'i', ''); K['ゑ'] = ('ㅇ', 'ㅇ', 'e', '')
K['ゔ'] = ('ㅂ', 'ㅂ', 'u', '')
SMALL_Y = {'ゃ': ('ㅑ', 'ㅏ'), 'ゅ': ('ㅠ', 'ㅜ'), 'ょ': ('ㅛ', 'ㅗ')}
SMALL_V = {'ぁ': 'ㅏ', 'ぃ': 'ㅣ', 'ぅ': 'ㅜ', 'ぇ': 'ㅔ', 'ぉ': 'ㅗ'}
# 외래어 'ふぁ·てぃ·でぃ' 같은 것: 앞 글자 자음 + 작은 모음
FIX_CONS = {'て': 'ㅌ', 'で': 'ㄷ', 'ふ': 'ㅍ', 'う': 'ㅇ', 'ゔ': 'ㅂ', 'し': 'ㅅ', 'じ': 'ㅈ', 'ち': 'ㅊ', 'つ': 'ㅊ'}


def hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def compose(c, v, f=''):
    if v not in JUNG:
        v = V.get(v, 'ㅡ')
    if v == 'ㅡ' and c == 'ㅆ':
        pass
    j = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'.index(f) if f else 0
    return [CHO.index(c), JUNG.index(v), j]


def kana_ko(s):
    s = hira(s or '')
    out = []          # [cho, jung, jong] 또는 글자
    initial = True
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == 'ー':
            i += 1; continue
        if ch == 'ん':
            if out and isinstance(out[-1], list) and not out[-1][2]:
                out[-1][2] = 4
            else:
                out.append([CHO.index('ㅇ'), JUNG.index('ㅡ'), 4])
            i += 1; continue
        if ch == 'っ':
            if out and isinstance(out[-1], list) and not out[-1][2]:
                out[-1][2] = 19
            i += 1; continue
        if ch in K:
            c0, c1, v, kind = K[ch]
            c = c0 if initial else c1
            nx = s[i + 1] if i + 1 < len(s) else ''
            if nx in SMALL_Y:
                v = SMALL_Y[nx][1] if kind == 'j' else SMALL_Y[nx][0]
                i += 1
            elif nx in SMALL_V:
                c = FIX_CONS.get(ch, c)
                v = SMALL_V[nx]
                if ch == 'う' and nx == 'ぃ':
                    v = 'ㅟ'
                elif ch == 'う' and nx == 'ぇ':
                    v = 'ㅞ'
                elif ch == 'う' and nx == 'ぉ':
                    v = 'ㅝ'
                i += 1
            vv = V.get(v, v)
            # 장음 빼기: o·u 다음의 う, o 다음의 お
            prev = out[-1] if out and isinstance(out[-1], list) else None
            if ch in 'うお' and prev and not prev[2] and nx not in SMALL_V and nx not in SMALL_Y:
                pv = JUNG[prev[1]]
                if (ch == 'う' and pv in 'ㅗㅛㅜㅠ') or (ch == 'お' and pv in 'ㅗㅛ'):
                    i += 1; initial = False; continue
            out.append([CHO.index(c), JUNG.index(vv) if vv in JUNG else JUNG.index('ㅡ'), 0])
            initial = False
        else:
            out.append(ch)
            initial = ch in ' ・()（）-－·'
        i += 1
    r = ''
    for x in out:
        r += chr(0xAC00 + (x[0] * 21 + x[1]) * 28 + x[2]) if isinstance(x, list) else x
    return r


LINE_PREFIX = [
    ('じぇいあーる', 'JR '), ('とうきょうめとろ', '도쿄메트로 '), ('とえい', '도에이 '), ('おおさかめとろ', '오사카메트로 '),
    ('とうきゅう', '도큐 '), ('おだきゅう', '오다큐 '), ('けいおう', '게이오 '), ('せいぶ', '세이부 '), ('とうぶ', '도부 '),
    ('けいせい', '게이세이 '), ('けいきゅう', '게이큐 '), ('けいはん', '게이한 '), ('はんきゅう', '한큐 '), ('はんしん', '한신 '),
    ('きんてつ', '긴테쓰 '), ('なんかい', '난카이 '), ('めいてつ', '메이테쓰 '), ('にしてつ', '니시테쓰 '), ('そうてつ', '소테쓰 '),
    ('よこはましえいちかてつ', '요코하마시영지하철 '), ('なごやしえいちかてつ', '나고야시영지하철 '), ('こうべしえいちかてつ', '고베시영지하철 '),
    ('きょうとしえいちかてつ', '교토시영지하철 '), ('さっぽろしえいちかてつ', '삿포로시영지하철 '), ('ふくおかしちかてつ', '후쿠오카시지하철 '),
    ('せんだいしちかてつ', '센다이시지하철 '),
]


def line_ko(name, kana):
    k = hira(kana or '')
    pre = ''
    for p, ko in LINE_PREFIX:
        if k.startswith(p):
            pre, k = ko, k[len(p):]
            break
    body = kana_ko(k)
    body = re.sub(r'센(?=$|[)）])', '선', body)
    body = re.sub(r'신칸선$', '신칸센', body)
    return (pre + body).strip() or name


def kind_of(name):
    if '新幹線' in name:
        return 1
    if 'メトロ' in name or '地下鉄' in name or re.match(r'^都営(浅草|三田|新宿|大江戸)', name) or '市営地下' in name:
        return 2
    if re.search(r'モノレール|ライナー|トラム|電車|軌道|ゆりかもめ|ニュー|新交通|ケーブル|ロープウェイ|鋼索', name):
        return 3
    return 0


def dist(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a['lat'], a['lng'], b['lat'], b['lng']))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def main():
    info = get('/latest_info.json')
    lines = [l for l in get('/out/main/line.json') if not l.get('closed')]
    print('노선', len(lines), '받는 중…', file=sys.stderr)

    def one(l):
        try:
            return get(f"/out/main/line/{l['code']}.json")
        except Exception as e:
            print('실패', l['code'], e, file=sys.stderr)
            return None
    with ThreadPoolExecutor(12) as ex:
        details = [d for d in ex.map(one, lines) if d]

    st_idx, S = {}, []
    def sid(s):
        if s['code'] not in st_idx:
            st_idx[s['code']] = len(S)
            nm = s.get('original_name') or s['name']
            S.append({'n': nm, 'k': kana_ko(s.get('name_kana', '')), 'lat': s['lat'], 'lng': s['lng']})
        return st_idx[s['code']]

    L, E = [], []
    for d in details:
        sl = [s for s in d['station_list'] if not s.get('closed')]
        if len(sl) < 2:
            continue
        ids = [sid(s) for s in sl]
        kind = kind_of(d['name'])
        gaps = sorted(dist(sl[i], sl[i + 1]) for i in range(len(sl) - 1))
        med = gaps[len(gaps) // 2]
        jump = max(med * 4, 25000 if kind == 1 else 8000)
        li = len(L)
        ring_done = False
        # 6자 모양(대江戸線): 처음 역에 가장 가까이 돌아온 곳 다음에서 갈래로 나가요
        cand = [i for i in range(5, len(sl)) if dist(sl[i - 1], sl[0]) < med * 1.6 and dist(sl[0], sl[i]) < dist(sl[i - 1], sl[i])]
        six = min(cand, key=lambda i: dist(sl[i - 1], sl[0])) if cand else -1
        for i in range(1, len(sl)):
            g = dist(sl[i - 1], sl[i])
            # 6자 모양(대江戸線): 고리를 돌아 처음 역 옆으로 왔다가 갈래로 나가는 곳
            if i == six:
                E.append([li, ids[i - 1], ids[0], round(dist(sl[i - 1], sl[0]))])
                E.append([li, ids[0], ids[i], round(dist(sl[0], sl[i]))])
                ring_done = True
                continue
            if g <= jump:
                E.append([li, ids[i - 1], ids[i], round(g)])
            else:
                # 갈림: 앞쪽 역 중 가장 가까운 역에 이음
                j = min(range(i), key=lambda k: dist(sl[k], sl[i]))
                g2 = dist(sl[j], sl[i])
                if g2 < g:
                    E.append([li, ids[j], ids[i], round(g2)])
        ring = 0
        if len(sl) > 4 and not ring_done:
            g = dist(sl[0], sl[-1])
            if g < med * 2.2 and ('山手' in d['name'] or '環状' in d['name'] or '大江戸' in d['name'] or g < 3000 and kind in (2, 3)):
                E.append([li, ids[-1], ids[0], round(g)]); ring = 1
        L.append([d['code'], d['name'], line_ko(d['name'], d.get('name_kana')), d.get('color') or '', d.get('symbol') or '', kind, ids, ring])

    # 걸어서 갈아타기: 서로 다른 역인데 같은 이름 800m 안, 또는 이름 달라도 300m 안
    W = []
    grid = {}
    for i, s in enumerate(S):
        grid.setdefault((int(s['lat'] * 100), int(s['lng'] * 100)), []).append(i)
    for i, s in enumerate(S):
        gx, gy = int(s['lat'] * 100), int(s['lng'] * 100)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid.get((gx + dx, gy + dy), []):
                    if j <= i:
                        continue
                    g = dist(s, S[j])
                    same = re.sub(r'[（(].*', '', s['n']) == re.sub(r'[（(].*', '', S[j]['n'])
                    if g < 300 or (same and g < 800):
                        W.append([i, j, round(g)])

    out = {
        'src': '駅データ (Seo-4d696b75/station_database, CC BY 4.0)',
        'ver': info.get('version'),
        's': [[s['n'], s['k'], round(s['lat'] * 1e5), round(s['lng'] * 1e5)] for s in S],
        'l': L, 'e': E, 'w': W,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'역 {len(S)} · 노선 {len(L)} · 구간 {len(E)} · 걷기 {len(W)} → {OUT} ({os.path.getsize(OUT)//1024}KB)', file=sys.stderr)


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'test':
        for w in ['とうきょう', 'しんじゅく', 'おおさか', 'きょうと', 'しぶや', 'いけぶくろ', 'うえの', 'あきはばら', 'ちゃやまち', 'しんおおくぼ',
                  'なりた', 'はねだくうこう', 'しながわ', 'ぎんざ', 'つきじ', 'りょうごく', 'ひがしこうえんじ', 'えびす', 'じゅうじょう', 'ほっかいどう', 'さっぽろ', 'ふぁみりー']:
            print(w, kana_ko(w))
        print(line_ko('JR山手線', 'じぇいあーるやまのてせん'), line_ko('東海道新幹線', 'とうかいどうしんかんせん'), line_ko('東京メトロ銀座線', 'とうきょうめとろぎんざせん'))
    else:
        main()

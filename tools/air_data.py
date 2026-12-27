#!/usr/bin/env python3
"""덕질역 ✈️ 항공 — 공항·항공사 자료 만들기

    python3 tools/air_data.py  [OurAirports airports.csv] [OpenFlights airlines.dat]

받는 곳 (파일을 안 주면 내려받음):
  · 공항: OurAirports (Public Domain) https://github.com/davidmegginson/ourairports-data
  · 항공사: OpenFlights airlines.dat (ODbL) https://github.com/jpatokal/openflights
만드는 것:
  data/airports.json  {src, a:[[IATA, ICAO, 영어 이름, 한글 이름, 위도, 경도, 나라, 도시, 크기 L/M]]}
  data/airlines.json  {src, a:[[ICAO, IATA, 영어 이름, 한글 이름, 나라]]}
"""
import csv, io, json, os, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AP_URL = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv'
AL_URL = 'https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat'

# 많이 찾는 공항 한글 이름 (IATA → 이름)
AP_KO = {
    # 한국
    'ICN': '인천국제공항', 'GMP': '김포국제공항', 'PUS': '김해국제공항', 'CJU': '제주국제공항', 'TAE': '대구국제공항',
    'CJJ': '청주국제공항', 'KWJ': '광주공항', 'MWX': '무안국제공항', 'RSU': '여수공항', 'USN': '울산공항',
    'HIN': '사천공항', 'KPO': '포항경주공항', 'YNY': '양양국제공항', 'KUV': '군산공항', 'WJU': '원주공항',
    # 일본
    'NRT': '나리타국제공항', 'HND': '하네다공항', 'KIX': '간사이국제공항', 'ITM': '오사카 이타미공항', 'NGO': '주부국제공항',
    'FUK': '후쿠오카공항', 'CTS': '신치토세공항', 'OKA': '나하공항', 'KOJ': '가고시마공항', 'KMJ': '구마모토공항',
    'OIT': '오이타공항', 'KMI': '미야자키공항', 'NGS': '나가사키공항', 'HSG': '사가공항', 'KKJ': '기타큐슈공항',
    'HIJ': '히로시마공항', 'OKJ': '오카야마공항', 'TAK': '다카마쓰공항', 'MYJ': '마쓰야마공항', 'SDJ': '센다이공항',
    'KIJ': '니가타공항', 'KMQ': '고마쓰공항', 'FSZ': '시즈오카공항', 'UKB': '고베공항', 'AOJ': '아오모리공항',
    'HKD': '하코다테공항', 'AKJ': '아사히카와공항', 'ISG': '이시가키공항', 'MMY': '미야코공항', 'YGJ': '요나고공항',
    'TOY': '도야마공항', 'IBR': '이바라키공항', 'KCZ': '고치공항', 'TKS': '도쿠시마공항', 'SHM': '난키시라하마공항',
    # 중국·대만·홍콩·마카오
    'PEK': '베이징 서우두국제공항', 'PKX': '베이징 다싱국제공항', 'PVG': '상하이 푸둥국제공항', 'SHA': '상하이 훙차오국제공항',
    'CAN': '광저우 바이윈국제공항', 'SZX': '선전 바오안국제공항', 'CTU': '청두 솽류국제공항', 'TFU': '청두 톈푸국제공항',
    'CKG': '충칭 장베이국제공항', 'XIY': '시안 셴양국제공항', 'HGH': '항저우 샤오산국제공항', 'NKG': '난징 루커우국제공항',
    'TAO': '칭다오 자오둥국제공항', 'DLC': '다롄 저우수이쯔국제공항', 'SHE': '선양 타오셴국제공항', 'YNJ': '옌지 차오양촨국제공항',
    'TSN': '톈진 빈하이국제공항', 'WEH': '웨이하이 다수이보국제공항', 'YNT': '옌타이 펑라이국제공항', 'HRB': '하얼빈 타이핑국제공항',
    'CGQ': '창춘 룽자국제공항', 'SYX': '싼야 펑황국제공항', 'XMN': '샤먼 가오치국제공항', 'KMG': '쿤밍 창수이국제공항',
    'WUH': '우한 톈허국제공항', 'CSX': '창사 황화국제공항', 'TPE': '타이완 타오위안국제공항', 'TSA': '타이베이 쑹산공항',
    'KHH': '가오슝국제공항', 'RMQ': '타이중국제공항', 'HKG': '홍콩국제공항', 'MFM': '마카오국제공항',
    # 동남아·남아시아
    'BKK': '방콕 수완나품공항', 'DMK': '방콕 돈므앙공항', 'HKT': '푸껫국제공항', 'CNX': '치앙마이국제공항',
    'SGN': '호찌민 떤선녓국제공항', 'HAN': '하노이 노이바이국제공항', 'DAD': '다낭국제공항', 'CXR': '나트랑 깜라인국제공항',
    'PQC': '푸꾸옥국제공항', 'MNL': '마닐라 니노이아키노국제공항', 'CEB': '세부 막탄국제공항', 'CRK': '클라크국제공항',
    'SIN': '싱가포르 창이공항', 'KUL': '쿠알라룸푸르국제공항', 'BKI': '코타키나발루국제공항', 'CGK': '자카르타 수카르노하타국제공항',
    'DPS': '발리 응우라라이국제공항', 'PNH': '프놈펜국제공항', 'REP': '시엠레아프 앙코르국제공항', 'VTE': '비엔티안 왓따이국제공항',
    'RGN': '양곤국제공항', 'DEL': '델리 인디라간디국제공항', 'BOM': '뭄바이 차트라파티시바지국제공항', 'KTM': '카트만두 트리부반국제공항',
    'ULN': '울란바토르 부얀트오하공항(옛)', 'UBN': '울란바토르 칭기즈칸국제공항', 'ALA': '알마티국제공항', 'TAS': '타슈켄트국제공항',
    # 중동·유럽
    'DXB': '두바이국제공항', 'AUH': '아부다비국제공항', 'DOH': '도하 하마드국제공항', 'IST': '이스탄불공항',
    'LHR': '런던 히스로공항', 'LGW': '런던 개트윅공항', 'CDG': '파리 샤를드골공항', 'ORY': '파리 오를리공항',
    'FRA': '프랑크푸르트공항', 'MUC': '뮌헨공항', 'AMS': '암스테르담 스히폴공항', 'FCO': '로마 피우미치노공항',
    'MXP': '밀라노 말펜사공항', 'MAD': '마드리드 바라하스공항', 'BCN': '바르셀로나 엘프라트공항', 'ZRH': '취리히공항',
    'VIE': '빈 국제공항', 'PRG': '프라하 바츨라프하벨공항', 'BUD': '부다페스트 리스트페렌츠국제공항', 'HEL': '헬싱키 반타공항',
    'CPH': '코펜하겐공항', 'WAW': '바르샤바 쇼팽공항', 'LIS': '리스본공항', 'ATH': '아테네국제공항', 'SVO': '모스크바 셰레메티예보국제공항',
    'VVO': '블라디보스토크국제공항', 'ZAG': '자그레브국제공항',
    # 아메리카·오세아니아
    'JFK': '뉴욕 존 F. 케네디국제공항', 'EWR': '뉴어크 리버티국제공항', 'LAX': '로스앤젤레스국제공항', 'SFO': '샌프란시스코국제공항',
    'SEA': '시애틀 터코마국제공항', 'ORD': '시카고 오헤어국제공항', 'ATL': '애틀랜타국제공항', 'DFW': '댈러스 포트워스국제공항',
    'IAD': '워싱턴 덜레스국제공항', 'BOS': '보스턴 로건국제공항', 'LAS': '라스베이거스 해리리드국제공항', 'HNL': '호놀룰루 대니얼K이노우에국제공항',
    'GUM': '괌 안토니오B원팻국제공항', 'SPN': '사이판국제공항', 'ANC': '앵커리지국제공항', 'YVR': '밴쿠버국제공항', 'YYZ': '토론토 피어슨국제공항',
    'MEX': '멕시코시티국제공항', 'GRU': '상파울루 과룰류스국제공항', 'SYD': '시드니 킹스퍼드스미스공항', 'MEL': '멜버른공항',
    'BNE': '브리즈번공항', 'AKL': '오클랜드국제공항', 'ROR': '팔라우 로만트메타오국제공항',
}

AL_KO = {
    'KAL': '대한항공', 'AAR': '아시아나항공', 'JJA': '제주항공', 'JNA': '진에어', 'TWB': '티웨이항공', 'ABL': '에어부산',
    'ASV': '에어서울', 'ESR': '이스타항공', 'APZ': '에어프레미아', 'EOK': '에어로케이', 'HGG': '하이에어', 'KJA': '에어인천',
    'JAL': '일본항공', 'ANA': '전일본공수', 'APJ': '피치항공', 'JJP': '제트스타 재팬', 'SJO': '스프링재팬', 'SKY': '스카이마크',
    'ADO': '에어두', 'SFJ': '스타플라이어', 'SNJ': '솔라시드에어', 'IBX': '이벡스항공', 'JTA': '일본트랜스오션항공', 'ZIP': 'ZIPAIR',
    'CCA': '중국국제항공', 'CES': '중국동방항공', 'CSN': '중국남방항공', 'CHH': '하이난항공', 'CSZ': '선전항공', 'CQH': '춘추항공',
    'CSC': '쓰촨항공', 'CXA': '샤먼항공', 'CDG': '산둥항공', 'CPA': '캐세이퍼시픽', 'HKE': '홍콩익스프레스', 'CRK': '홍콩항공',
    'AMU': '에어마카오', 'CAL': '중화항공', 'EVA': '에바항공', 'SJX': '스타럭스항공', 'TTW': '타이거에어 타이완',
    'SIA': '싱가포르항공', 'TGW': '스쿠트', 'THA': '타이항공', 'AIQ': '타이 에어아시아', 'AXM': '에어아시아', 'XAX': '에어아시아 X',
    'HVN': '베트남항공', 'VJC': '비엣젯항공', 'BAV': '뱀부항공', 'PAL': '필리핀항공', 'CEB': '세부퍼시픽', 'GIA': '가루다인도네시아',
    'MAS': '말레이시아항공', 'MGL': '몽골항공', 'UAE': '에미레이트항공', 'QTR': '카타르항공', 'ETD': '에티하드항공', 'THY': '터키항공',
    'AFR': '에어프랑스', 'KLM': 'KLM 네덜란드항공', 'DLH': '루프트한자', 'BAW': '영국항공', 'FIN': '핀에어', 'LOT': 'LOT 폴란드항공',
    'AFL': '아에로플로트', 'SWR': '스위스항공', 'AUA': '오스트리아항공', 'ITY': 'ITA항공', 'UAL': '유나이티드항공', 'DAL': '델타항공',
    'AAL': '아메리칸항공', 'ACA': '에어캐나다', 'HAL': '하와이안항공', 'ASA': '알래스카항공', 'QFA': '콴타스항공', 'ANZ': '에어뉴질랜드',
    'FDX': '페덱스', 'UPS': 'UPS 항공', 'GTI': '아틀라스항공', 'CLX': '카고룩스', 'POE': '포터항공', 'NCA': '일본화물항공',
    'ROK': '대한민국 공군',
}


def get(src, url):
    if src:
        return open(src, encoding='utf-8').read()
    with urllib.request.urlopen(url, timeout=120) as r:
        return r.read().decode('utf-8')


def main():
    ap_txt = get(sys.argv[1] if len(sys.argv) > 1 else '', AP_URL)
    al_txt = get(sys.argv[2] if len(sys.argv) > 2 else '', AL_URL)
    out = []
    for r in csv.DictReader(io.StringIO(ap_txt)):
        iata = (r['iata_code'] or '').strip().upper()
        if r['type'] not in ('large_airport', 'medium_airport') or len(iata) != 3:
            continue
        if r['scheduled_service'] != 'yes' and iata not in AP_KO:
            continue
        icao = (r['icao_code'] or r['gps_code'] or r['ident'] or '').strip().upper()
        out.append([iata, icao, r['name'].strip(), AP_KO.get(iata, ''), round(float(r['latitude_deg']), 4),
                    round(float(r['longitude_deg']), 4), r['iso_country'], (r['municipality'] or '').strip(),
                    'L' if r['type'] == 'large_airport' else 'M'])
    out.sort(key=lambda x: (x[8], x[0]))
    json.dump({'src': 'OurAirports (Public Domain)', 'a': out}, open(os.path.join(ROOT, 'data/airports.json'), 'w'),
              ensure_ascii=False, separators=(',', ':'))
    al = []
    seen = set()
    for row in csv.reader(io.StringIO(al_txt)):
        if len(row) < 8:
            continue
        _, name, _, iata, icao, _, country, active = row[:8]
        icao = icao.strip().upper()
        iata = '' if iata in ('\\N', '-', '') else iata.strip().upper()
        if len(icao) != 3 or not icao.isalpha() or icao in seen:
            continue
        if active != 'Y' and icao not in AL_KO:
            continue
        seen.add(icao)
        al.append([icao, iata, name.strip(), AL_KO.get(icao, ''), '' if country == '\\N' else country])
    al.sort()
    json.dump({'src': 'OpenFlights airlines.dat (ODbL)', 'a': al}, open(os.path.join(ROOT, 'data/airlines.json'), 'w'),
              ensure_ascii=False, separators=(',', ':'))
    print('airports', len(out), 'airlines', len(al))


if __name__ == '__main__':
    main()

/* ============================================================
   트립메이트 · 여행 일정 플래너
   app.js — 상태 · 일정 생성 · 편집 · 예약 허브 · PWA
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- 기본 유틸 ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const pad2 = (n) => String(n).padStart(2, '0');
  const uid = () => 'x' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const EXT_LINK_ATTRS = ' target="_blank" rel="noopener noreferrer"';

  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const toISO = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const parseISO = (s) => {
    if (!s) return null;
    const p = String(s).split('-').map(Number);
    if (p.length !== 3 || p.some(isNaN)) return null;
    return new Date(p[0], p[1] - 1, p[2]);
  };
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000) + 1;
  const todayISO = () => toISO(new Date());

  const fmtDate = (iso) => {
    const d = parseISO(iso); if (!d) return '';
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
  };
  const fmtShort = (iso) => {
    const d = parseISO(iso); if (!d) return '';
    return `${d.getMonth() + 1}.${d.getDate()} (${WEEK[d.getDay()]})`;
  };
  const fmtTime = (mins) => `${Math.floor(mins / 60)}:${pad2(mins % 60)}`;
  const won = (n) => {
    const v = Number(String(n).replace(/[^\d]/g, ''));
    return v ? v.toLocaleString('ko-KR') + '원' : '';
  };

  const wonExact = (n) => '₩' + Math.max(0, Math.round(Number(n) || 0)).toLocaleString('ko-KR');
  const costNumber = (c) => Number(String(c == null ? '' : c).replace(/[^\d]/g, '')) || 0;
  const tripCostTotal = (trip) => (trip && Array.isArray(trip.bookings) ? trip.bookings : []).reduce((s, b) => s + costNumber(b && b.cost), 0);

  /* ---------------- 일자 시작 시각 · 정산 인원 ---------------- */
  const DEFAULT_DAY_START_DAY1 = 11 * 60;
  const DEFAULT_DAY_START = 9 * 60 + 30;
  const dayStartMin = (day, idx) => {
    const raw = day ? day.startMin : undefined;
    const n = Number(raw);
    if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(n) && n >= 0 && n <= 1439) return Math.round(n);
    return idx === 0 ? DEFAULT_DAY_START_DAY1 : DEFAULT_DAY_START;
  };
  const DAY_START_PRESETS = [510, 570, 630, 660, 780]; // 08:30, 09:30, 10:30, 11:00, 13:00
  const parseTimeMin = (s) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(s == null ? '' : s).trim());
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2]);
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return h * 60 + mi;
  };
  const partySizeOf = (trip) => {
    const raw = trip ? trip.partySize : undefined;
    const n = Math.round(Number(raw));
    if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(n) && n >= 1 && n <= 20) return n;
    return 2;
  };

  /* ---------------- 여행 준비물 체크리스트 ---------------- */
  const OVERSEAS_RE = /(오사카|도쿄|후쿠오카|교토|오키나와|삿포로|나고야|일본|중국|대만|타이베이|홍콩|마카오|태국|방콕|치앙마이|베트남|다낭|하노이|호치민|싱가포르|필리핀|세부|보라카이|말레이시아|쿠알라룸푸르|인도네시아|발리|괌|사이판|미국|뉴욕|로스앤젤레스|하와이|프랑스|파리|영국|런던|이탈리아|로마|스페인|바르셀로나|독일|체코|프라하|스위스|호주|시드니|뉴질랜드|튀르키예|두바이)/i;

  function isOverseasTrip(trip) {
    if (!trip) return false;
    const key = String(trip.destKey || '');
    if (key === 'osaka' || key === 'tokyo') return true;
    return OVERSEAS_RE.test(String(trip.destination || ''));
  }

  function defaultPacking(trip) {
    const items = [];
    const add = (label) => { if (!items.some((x) => x.label === label)) items.push({ id: uid(), label, checked: false }); };
    const t = trip || {};
    const overseas = isOverseasTrip(t);
    const tr = getTransit(t);
    const mode = tr && tr.mode ? tr.mode : '';
    add('여권/신분증');
    add('보조배터리·충전기');
    add('상비약');
    if (overseas) {
      add('항공권/예약 확인서');
      add('해외 유심·로밍');
      add('환전·해외결제 카드');
    } else {
      add('세면도구·칫솔');
    }
    if (mode === 'car') add('운전면허증');
    else if (mode === 'ktx' || mode === 'bus') add('교통 예매 확인서');
    else if (mode === 'flight' && !overseas) add('탑승권·신분증');
    if (t.style === 'family') { add('어린이 용품'); add('아이 간식·물'); add('물티슈·기저귀'); }
    if (t.style === 'solo') add('우비·작은 가방');
    if (t.style === 'friends') add('삼각대·셀카봉');
    if (t.style === 'food') add('위장약·소화제');
    const sm = t.startDate ? parseISO(t.startDate) : null;
    if (sm) {
      const m = sm.getMonth() + 1;
      if (m === 12 || m <= 2) add('핫팩·장갑');
      else if (m >= 6 && m <= 8) add('선크림·모자');
    }
    return items;
  }

  function getPacking(trip) {
    if (!trip) return [];
    if (!Array.isArray(trip.packing)) trip.packing = defaultPacking(trip);
    return trip.packing;
  }

  function normalizePacking(raw) {
    if (!Array.isArray(raw)) return null;
    const out = [];
    raw.forEach((it) => {
      if (typeof it === 'string') {
        const label = it.trim();
        if (label) out.push({ id: uid(), label, checked: false, custom: true });
        return;
      }
      if (!it || typeof it !== 'object') return;
      const label = String(it.label == null ? '' : it.label).trim();
      if (!label) return;
      out.push({ id: String(it.id || uid()), label, checked: !!it.checked, custom: !!it.custom });
    });
    return out;
  }

  const CAT_ICON = { 관광: '🏛️', 맛집: '🍽️', 카페: '☕', 해변: '🏖️', 야경: '🌃', 체험: '🎡', 시장: '🧺', 쇼핑: '🛍️', 숙소: '🏨' };
  const catIcon = (c) => CAT_ICON[c] || '📍';

  /* ---------------- 출발지 · 교통편 ---------------- */
  const TRANSIT_MODES = [
    { key: 'car', label: '자가용·렌터카', ico: '🚗' },
    { key: 'ktx', label: 'KTX·기차', ico: '🚄' },
    { key: 'flight', label: '항공', ico: '✈️' },
    { key: 'bus', label: '고속·시외버스', ico: '🚌' }
  ];
  const TRANSIT_TRAVELMODE = { car: 'driving', ktx: 'transit', bus: 'transit', flight: 'transit' };
  const transitMode = (key) => TRANSIT_MODES.find((m) => m.key === key) || null;
  const emptyTransit = () => ({ origin: '', mode: '', departTime: '', returnTime: '', ref: '', memo: '' });

  function normalizeTransit(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {
      origin: String(raw.origin == null ? '' : raw.origin).trim(),
      mode: transitMode(raw.mode) ? raw.mode : '',
      departTime: String(raw.departTime == null ? '' : raw.departTime).trim(),
      returnTime: String(raw.returnTime == null ? '' : raw.returnTime).trim(),
      ref: String(raw.ref == null ? '' : raw.ref).trim(),
      memo: String(raw.memo == null ? '' : raw.memo).trim()
    };
    const filled = out.origin || out.mode || out.departTime || out.returnTime || out.ref || out.memo;
    return filled ? out : null;
  }
  const getTransit = (trip) => (trip ? normalizeTransit(trip.transit) : null);

  const haversine = (a, b) => {
    if (!a || !b || a.lat == null || b.lat == null) return 0;
    const R = 6371000, rad = (x) => (x * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  };
  const travelMin = (a, b) => {
    const m = haversine(a, b);
    if (!m) return 15;
    if (m < 1300) return Math.max(4, Math.round(m / 72));
    return clamp(Math.round(12 + (m / 1000) * 1.1), 12, 55);
  };

  /* ---------------- 교통편 자동 추천 엔진 ----------------
     recommendTransit(originName, destKey, destName, days)
     — 출발지·목적지 특성(섬/해외/거리/직행 철도)과 일정 시간(1일차 11:00 시작,
       마지막 날 마지막 장소 종료)을 함께 보고 최적 수단·출발/귀가 시간을 제안합니다. */
  const TRANSIT_CITIES = {
    seoul:     { name: '서울', lat: 37.5665, lng: 126.9780, lines: ['gb', 'hn', 'jl', 'gw', 'gc', 'gj', 'jo'], airports: ['김포', '인천'], intl: '인천', aliases: ['서울', '강남', '홍대', '잠실', '여의도', '용산', '청량리', '영등포', '마포', '송파'] },
    incheon:   { name: '인천', lat: 37.4563, lng: 126.7052, lines: ['gb', 'hn', 'jl', 'gw', 'gc', 'gj', 'jo'], airports: ['인천', '김포'], intl: '인천', aliases: ['인천', '송도', '부평'] },
    suwon:     { name: '경기·수원', lat: 37.2636, lng: 127.0286, lines: ['gb', 'hn', 'jl', 'gw', 'gc', 'gj', 'jo'], airports: ['김포', '인천'], intl: '인천', aliases: ['수원', '경기', '분당', '판교', '성남', '용인', '고양', '일산', '안양', '부천', '평택', '화성', '남양주', '의정부', '안산', '시흥', '광명', '하남', '과천', '군포', '오산', '이천'] },
    daejeon:   { name: '대전', lat: 36.3504, lng: 127.3845, lines: ['gb'], airports: ['청주', '김포'], intl: '인천', aliases: ['대전', '유성', '대덕'] },
    sejong:    { name: '세종', lat: 36.4800, lng: 127.2890, lines: ['gb'], airports: ['청주', '김포'], intl: '인천', aliases: ['세종', '오송'] },
    daegu:     { name: '대구', lat: 35.8714, lng: 128.6014, lines: ['gb'], airports: ['대구', '김해'], intl: '김해·인천', aliases: ['대구', '동대구'] },
    busan:     { name: '부산', lat: 35.1796, lng: 129.0756, lines: ['gb'], airports: ['김해'], intl: '김해·인천', aliases: ['부산', '해운대', '서면', '광안리'] },
    gwangju:   { name: '광주', lat: 35.1595, lng: 126.8526, lines: ['hn'], airports: ['광주', '무안'], intl: '인천·무안', aliases: ['광주', '광주송정'] },
    ulsan:     { name: '울산', lat: 35.5384, lng: 129.3114, lines: ['gb'], airports: ['울산', '김해'], intl: '김해·인천', aliases: ['울산'] },
    cheongju:  { name: '청주', lat: 36.6424, lng: 127.4890, lines: ['gb'], airports: ['청주'], intl: '청주·인천', aliases: ['청주'] },
    jeonju:    { name: '전주', lat: 35.8242, lng: 127.1480, lines: ['jl'], airports: ['군산', '광주'], intl: '인천', aliases: ['전주', '전북', '익산', '군산'] },
    gangneung: { name: '강릉', lat: 37.7519, lng: 128.8761, lines: ['gw'], airports: ['양양', '김포'], intl: '인천', aliases: ['강릉', '동해', '속초'] },
    chuncheon: { name: '춘천', lat: 37.8813, lng: 127.7298, lines: ['gc'], airports: ['김포', '인천'], intl: '인천', aliases: ['춘천', '강촌', '가평', '남이섬'] },
    jeju:      { name: '제주', lat: 33.4996, lng: 126.5312, island: true, lines: [], airports: ['제주'], intl: '제주', aliases: ['제주', '서귀포'] },
    yeosu:     { name: '여수', lat: 34.7604, lng: 127.6622, lines: ['jl'], airports: ['여수', '광주'], intl: '인천', aliases: ['여수', '순천', '광양'] },
    gyeongju:  { name: '경주', lat: 35.8562, lng: 129.2247, lines: ['gb'], airports: ['김해', '울산'], intl: '김해·인천', aliases: ['경주', '보문'] },
    pohang:    { name: '포항', lat: 36.0190, lng: 129.3435, lines: ['gb'], airports: ['포항', '대구'], intl: '김해·인천', aliases: ['포항', '영덕', '울진'] },
    mokpo:     { name: '목포', lat: 34.8118, lng: 126.3922, lines: ['hn'], airports: ['무안'], intl: '무안·인천', aliases: ['목포', '무안', '영광', '함평'] },
    changwon:  { name: '창원', lat: 35.2280, lng: 128.6811, lines: ['gj'], airports: ['김해'], intl: '김해·인천', aliases: ['창원', '마산', '진해', '진주'] },
    gimhae:    { name: '김해', lat: 35.2285, lng: 128.8894, lines: [], airports: ['김해'], intl: '김해·인천', aliases: ['김해'] },
    wonju:     { name: '원주', lat: 37.3422, lng: 127.9202, lines: ['gw'], airports: ['원주', '김포'], intl: '인천', aliases: ['원주', '평창', '횡성'] },
    cheonan:   { name: '천안', lat: 36.8151, lng: 127.1139, lines: ['gb'], airports: ['청주', '김포'], intl: '인천', aliases: ['천안', '아산'] },
    andong:    { name: '안동', lat: 36.5684, lng: 128.7294, lines: ['jo'], airports: ['대구', '청주'], intl: '대구·인천', aliases: ['안동', '영주', '문경'] },
    tongyeong: { name: '통영', lat: 34.8544, lng: 128.4331, lines: [], airports: ['사천', '김해'], intl: '김해·인천', aliases: ['통영', '거제', '남해'] }
  };

  const TRANSIT_DESTS = {
    jeju:      { name: '제주도', lat: 33.4996, lng: 126.5312, island: true },
    gangneung: { name: '강릉', lat: 37.7519, lng: 128.8761, railFactor: 1.45 },
    busan:     { name: '부산', lat: 35.1796, lng: 129.0756 },
    gyeongju:  { name: '경주', lat: 35.8562, lng: 129.2247, railFactor: 1.05 },
    yeosu:     { name: '여수', lat: 34.7604, lng: 127.6622, railFactor: 1.2 },
    jeonju:    { name: '전주', lat: 35.8242, lng: 127.1480, railFactor: 1.12 },
    osaka:     { name: '오사카', lat: 34.6937, lng: 135.5023, international: true, flightMin: 95 },
    tokyo:     { name: '도쿄', lat: 35.6762, lng: 139.6503, international: true, flightMin: 140 }
  };

  const round5min = (m) => Math.round(m / 5) * 5;
  const padTime = (mins) => `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
  const durText = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : `${m}분`);
  const flightMinForKm = (km) => clamp(round5min(45 + km * 0.08), 65, 75);

  function lookupTransitCity(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return null;
    const norm = raw.toLowerCase().replace(/[\s,.\-()/]+/g, '');
    if (!norm) return null;
    let best = null, bestLen = -1;
    Object.keys(TRANSIT_CITIES).forEach((key) => {
      const c = TRANSIT_CITIES[key];
      [c.name].concat(c.aliases || []).forEach((al) => {
        const a = String(al).toLowerCase().replace(/\s+/g, '');
        if (!a) return;
        if (norm === a) { if (a.length + 100 > bestLen) { best = key; bestLen = a.length + 100; } }
        else if (norm.indexOf(a) !== -1 && a.length > bestLen) { best = key; bestLen = a.length; }
      });
    });
    return best ? { key: best, city: TRANSIT_CITIES[best] } : null;
  }

  function resolveTransitDest(destKey, destName) {
    if (destKey && TRANSIT_DESTS[destKey]) return { key: destKey, dest: TRANSIT_DESTS[destKey] };
    const name = String(destName == null ? '' : destName).trim();
    if (!name) return null;
    if (/오사카|osaka/i.test(name)) return { key: 'osaka', dest: TRANSIT_DESTS.osaka };
    if (/도쿄|tokyo/i.test(name)) return { key: 'tokyo', dest: TRANSIT_DESTS.tokyo };
    const hit = lookupTransitCity(name);
    if (!hit) return null;
    const c = hit.city;
    return { key: hit.key, dest: { name: c.name === '경기·수원' ? '수원' : c.name, lat: c.lat, lng: c.lng, island: !!c.island, railFactor: c.railFactor || 1 } };
  }

  /* ---------------- 위치 좌표 리졸버 (출발지·숙소·도착 허브) ---------------- */
  const ORIGIN_CITIES = (function () {
    const out = {};
    Object.keys(TRANSIT_CITIES).forEach((key) => {
      const c = TRANSIT_CITIES[key];
      out[key] = { name: c.name, lat: c.lat, lng: c.lng, aliases: [c.name].concat(c.aliases || []) };
    });
    return out;
  })();

  const LOCATION_HUBS = {
    jeju: [
      { keys: ['제주공항', '제주 국제공항', '공항', '제주시', '용담', '노형', '제주시청'], lat: 33.5104, lng: 126.4913, label: '제주공항·제주시' },
      { keys: ['애월', '한담', '곽지'], lat: 33.4622, lng: 126.3110, label: '애월' },
      { keys: ['한림', '협재', '금능'], lat: 33.3943, lng: 126.2396, label: '한림·협재' },
      { keys: ['중문', '베니키아', '히든클리프', '히든 클리프', '천제연', '색달', '대포'], lat: 33.2498, lng: 126.4167, label: '중문' },
      { keys: ['서귀포', '푸른호텔', '푸른 호텔', '매일올레', '천지연', '서호동'], lat: 33.2530, lng: 126.5596, label: '서귀포' },
      { keys: ['성산', '일출봉', '우도', '섭지코지'], lat: 33.4585, lng: 126.9425, label: '성산' },
      { keys: ['표선', '남원'], lat: 33.3265, lng: 126.8328, label: '표선' }
    ],
    gangneung: [
      { keys: ['강릉역', '강릉역사', 'ktx 강릉'], lat: 37.7638, lng: 128.8990, label: '강릉역' },
      { keys: ['경포', '강문', '사천'], lat: 37.7956, lng: 128.9078, label: '경포' },
      { keys: ['안목', '커피거리'], lat: 37.7720, lng: 128.9472, label: '안목' },
      { keys: ['주문진', '정동진'], lat: 37.8939, lng: 128.8235, label: '주문진' }
    ],
    busan: [
      { keys: ['부산역', 'ktx 부산'], lat: 35.1152, lng: 129.0422, label: '부산역' },
      { keys: ['해운대', '센텀'], lat: 35.1587, lng: 129.1604, label: '해운대' },
      { keys: ['광안리', '광안'], lat: 35.1532, lng: 129.1187, label: '광안리' },
      { keys: ['서면', '전포'], lat: 35.1578, lng: 129.0600, label: '서면' },
      { keys: ['남포', '자갈치', '국제시장', '원도심'], lat: 35.0975, lng: 129.0305, label: '남포·자갈치' },
      { keys: ['기장', '송정', '해동용궁사'], lat: 35.2446, lng: 129.2223, label: '기장' }
    ],
    gyeongju: [
      { keys: ['신경주역', '경주역', '신경주', 'ktx'], lat: 35.7981, lng: 129.1396, label: '신경주역' },
      { keys: ['황리단길', '첨성대', '대릉원', '동궁'], lat: 35.8377, lng: 129.2096, label: '황리단길·첨성대' },
      { keys: ['보문'], lat: 35.8390, lng: 129.2820, label: '보문' }
    ],
    yeosu: [
      { keys: ['여수엑스포역', '엑스포역', '여수역'], lat: 34.7530, lng: 127.7485, label: '여수엑스포역' },
      { keys: ['돌산', '해상케이블카', '케이블카'], lat: 34.7320, lng: 127.7448, label: '돌산·해상케이블카' }
    ],
    jeonju: [
      { keys: ['전주역'], lat: 35.8495, lng: 127.1618, label: '전주역' },
      { keys: ['한옥마을'], lat: 35.8150, lng: 127.1526, label: '한옥마을' }
    ],
    osaka: [
      { keys: ['간사이공항', '간사이', 'kansai', 'kix'], lat: 34.4320, lng: 135.2304, label: '간사이공항' },
      { keys: ['난바', '도톤보리', '신사이바시'], lat: 34.6687, lng: 135.5013, label: '난바·도톤보리' },
      { keys: ['우메다'], lat: 34.7025, lng: 135.4959, label: '우메다' }
    ],
    tokyo: [
      { keys: ['나리타공항', '나리타', 'narita', 'nrt'], lat: 35.7720, lng: 140.3929, label: '나리타공항' },
      { keys: ['하네다공항', '하네다', 'haneda', 'hnd'], lat: 35.5494, lng: 139.7798, label: '하네다공항' },
      { keys: ['신주쿠'], lat: 35.6896, lng: 139.7006, label: '신주쿠' },
      { keys: ['시부야'], lat: 35.6580, lng: 139.7016, label: '시부야' },
      { keys: ['우에노'], lat: 35.7141, lng: 139.7774, label: '우에노' },
      { keys: ['아사쿠사'], lat: 35.7148, lng: 139.7967, label: '아사쿠사' }
    ]
  };

  const ARRIVAL_HUBS = {
    jeju: { lat: 33.5104, lng: 126.4913, label: '제주공항' },
    gangneung: { lat: 37.7638, lng: 128.8990, label: '강릉역' },
    busan: { lat: 35.1152, lng: 129.0422, label: '부산역' },
    gyeongju: { lat: 35.7981, lng: 129.1396, label: '신경주역' },
    yeosu: { lat: 34.7530, lng: 127.7485, label: '여수엑스포역' },
    jeonju: { lat: 35.8495, lng: 127.1618, label: '전주역' },
    osaka: { lat: 34.4320, lng: 135.2304, label: '간사이공항' },
    tokyo: { lat: 35.5494, lng: 139.7798, label: '하네다공항' }
  };

  const normPlaceText = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '');

  /* resolveLocationCoords(text, destKey) -> { lat, lng, label } | null */
  function resolveLocationCoords(text, destKey) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    const norm = normPlaceText(raw);
    const matchEntries = (list) => {
      let best = null, bestScore = -1;
      (list || []).forEach((entry) => {
        (entry.keys || []).forEach((k) => {
          const kk = normPlaceText(k);
          if (!kk) return;
          let score = -1;
          if (norm === kk) score = 10000 + kk.length;
          else if (norm.indexOf(kk) !== -1) score = kk.length;
          if (score > bestScore) { bestScore = score; best = entry; }
        });
      });
      return best;
    };
    const lists = [];
    if (destKey && LOCATION_HUBS[destKey]) lists.push(LOCATION_HUBS[destKey]);
    Object.keys(LOCATION_HUBS).forEach((k) => { if (k !== destKey) lists.push(LOCATION_HUBS[k]); });
    for (let i = 0; i < lists.length; i++) {
      const hit = matchEntries(lists[i]);
      if (hit) return { lat: hit.lat, lng: hit.lng, label: hit.label };
    }
    let cityBest = null, cityScore = -1;
    Object.keys(ORIGIN_CITIES).forEach((key) => {
      const c = ORIGIN_CITIES[key];
      (c.aliases || [c.name]).forEach((al) => {
        const a = normPlaceText(al);
        if (!a) return;
        let score = -1;
        if (norm === a) score = 10000 + a.length;
        else if (norm.indexOf(a) !== -1) score = a.length;
        if (score > cityScore) { cityScore = score; cityBest = c; }
      });
    });
    if (cityBest) return { lat: cityBest.lat, lng: cityBest.lng, label: cityBest.name };
    return null;
  }

  function spotHasCoords(s) {
    if (!s) return false;
    if (s.lat == null || s.lng == null || s.lat === '' || s.lng === '') return false;
    const lat = Number(s.lat), lng = Number(s.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  }

  function ensureBaseCoords(trip) {
    if (!trip || !trip.base || !trip.base.name) return null;
    const b = trip.base;
    if (spotHasCoords(b)) return { lat: Number(b.lat), lng: Number(b.lng), name: b.name, label: b.label || '' };
    const res = resolveLocationCoords(`${b.name} ${b.addr || ''}`, trip.destKey);
    if (!res) return null;
    b.lat = res.lat;
    b.lng = res.lng;
    b.label = res.label;
    return { lat: res.lat, lng: res.lng, name: b.name, label: res.label };
  }

  function baseAnchor(trip) {
    const b = ensureBaseCoords(trip);
    return b ? { lat: b.lat, lng: b.lng, label: b.label || '', name: b.name } : null;
  }

  function migrateBaseCoords() {
    let changed = false;
    (state.trips || []).forEach((t) => {
      if (!t || !t.base || !t.base.name) return;
      if (spotHasCoords(t.base)) return;
      if (ensureBaseCoords(t)) changed = true;
    });
    if (changed) save();
  }

  function arrivalAnchorFor(trip) {
    const tr = trip ? getTransit(trip) : null;
    if (!tr || !tr.origin) return null;
    const oh = lookupTransitCity(tr.origin);
    if (!oh) return null;
    const destKey = trip.destKey || '';
    let hub = ARRIVAL_HUBS[destKey] ? { lat: ARRIVAL_HUBS[destKey].lat, lng: ARRIVAL_HUBS[destKey].lng, label: ARRIVAL_HUBS[destKey].label } : null;
    if (destKey === 'tokyo' && hub) {
      const txt = `${tr.ref || ''} ${tr.memo || ''}`;
      if (/나리타|narita|NRT/i.test(txt)) hub = { lat: 35.7720, lng: 140.3929, label: '나리타공항' };
    }
    const origin = { lat: oh.city.lat, lng: oh.city.lng, label: oh.city.name };
    if (!hub) return (oh.key === destKey) ? origin : null;
    const dist = haversine(origin, hub);
    if (oh.key === destKey || dist < 30000) return origin;
    if (tr.mode === 'car' && dist < 80000) return origin;
    return hub;
  }

  function nearestNeighborOrder(spots, start) {
    const list = Array.isArray(spots) ? spots.slice() : [];
    if (!spotHasCoords(start)) return list;
    const geo = list.filter(spotHasCoords);
    const noGeo = list.filter((s) => !spotHasCoords(s));
    if (geo.length < 2) return list;
    const remaining = geo.slice();
    const out = [];
    let cur = { lat: Number(start.lat), lng: Number(start.lng) };
    while (remaining.length) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = haversine(cur, remaining[i]);
        if (d < bd) { bd = d; bi = i; }
      }
      const pick = remaining.splice(bi, 1)[0];
      out.push(pick);
      cur = { lat: Number(pick.lat), lng: Number(pick.lng) };
    }
    return out.concat(noGeo);
  }

  function orderDay1WithCheckin(day, anchor, hotel, checkinMin) {
    const list = Array.isArray(day.spots) ? day.spots : [];
    const geo = list.filter(spotHasCoords);
    const noGeo = list.filter((s) => !spotHasCoords(s));
    if (!geo.length) return { spots: list, split: 0 };
    const startMin = dayStartMin(day, 0);
    const startPt = spotHasCoords(anchor) ? anchor : (spotHasCoords(hotel) ? hotel : geo[0]);
    const remaining = geo.slice();
    const pre = [];
    let curPt = startPt;
    let curEnd = startMin;
    let prevSpot = null;
    while (remaining.length) {
      const byDist = remaining.map((s, i) => ({ s, i, d: haversine(curPt, s) })).sort((a, b) => a.d - b.d || a.i - b.i);
      let picked = null;
      for (let k = 0; k < byDist.length; k++) {
        const cand = byDist[k].s;
        const arrive = prevSpot ? curEnd + travelMin(prevSpot, cand) : startMin;
        const end = arrive + (Number(cand.min) || 60);
        if (end + travelMin(cand, hotel) <= checkinMin) {
          picked = { s: cand, end };
          break;
        }
      }
      if (!picked) break;
      pre.push(picked.s);
      remaining.splice(remaining.indexOf(picked.s), 1);
      curEnd = picked.end;
      curPt = { lat: Number(picked.s.lat), lng: Number(picked.s.lng) };
      prevSpot = picked.s;
    }
    const post = nearestNeighborOrder(remaining, hotel);
    return { spots: pre.concat(post, noGeo), split: pre.length };
  }

  /* reoptimizeTripRoute(trip)
     IMPORTANT: call ONLY from explicit user actions (hotel modal save, transit modal save,
     or the 🔄 동선 다시 맞추기 button). Never from load / render / manual edit handlers. */
  function reoptimizeTripRoute(trip) {
    if (!trip || !Array.isArray(trip.days) || !trip.days.length) return trip;
    const hotel = baseAnchor(trip);
    const anchor = arrivalAnchorFor(trip);
    const checkinMin = trip.base && trip.base.name ? parseTimeMin(trip.base.checkin) : null;
    const d0 = trip.days[0];
    if (d0 && Array.isArray(d0.spots)) {
      if (hotel && checkinMin != null) {
        const startPt = anchor || (spotHasCoords(d0.spots[0]) ? d0.spots[0] : hotel);
        const out = orderDay1WithCheckin(d0, startPt, hotel, checkinMin);
        d0.spots = out.spots;
        trip.checkinSplit = out.split;
      } else if (anchor && d0.spots.length > 1) {
        d0.spots = nearestNeighborOrder(d0.spots, anchor);
        delete trip.checkinSplit;
      } else {
        delete trip.checkinSplit;
      }
    }
    if (hotel) {
      for (let i = 1; i < trip.days.length; i++) {
        const day = trip.days[i];
        if (day && Array.isArray(day.spots) && day.spots.length > 1) {
          day.spots = nearestNeighborOrder(day.spots, hotel);
        }
      }
    }
    return trip;
  }

  function transitDaySpan(days) {
    let day1Start = DEFAULT_DAY_START_DAY1;
    let lastEnd = 18 * 60;
    if (Array.isArray(days) && days.length) {
      const first = days[0] || {};
      const s0 = computeSchedule(first.spots || [], dayStartMin(first, 0));
      if (s0.length) day1Start = s0[0];
      const li = days.length - 1;
      const spots = (days[li] && days[li].spots) || [];
      if (spots.length) {
        const st = dayStartMin(days[li], li);
        const times = computeSchedule(spots, st);
        const lastSpot = spots[spots.length - 1];
        lastEnd = times[times.length - 1] + (Number(lastSpot.min) || 60);
      }
    }
    return { day1Start, lastEnd };
  }

  function recommendTransit(originName, destKey, destName, days) {
    const rawOrigin = String(originName == null ? '' : originName).trim();
    const dName = String(destName == null ? '' : destName).trim();
    const destHit = resolveTransitDest(destKey, dName);
    if (!destHit) {
      return { ok: false, reason: dName ? `'${dName}' 목적지는 아직 추천 데이터가 없어요. 이동 수단을 직접 골라 주세요.` : '목적지를 고르면 최적 교통편을 추천해 드려요.' };
    }
    const originHit = lookupTransitCity(rawOrigin);
    const origin = originHit ? originHit.city : null;
    const originKey = originHit ? originHit.key : null;
    const dest = destHit.dest;
    const destLabel = dest.name || dName || '목적지';
    const span = transitDaySpan(days);
    const day1Text = padTime(span.day1Start);
    const arrivalBuf = 30;
    const nonFlightReturnBuf = 40;
    const flightReturnBuf = 120;

    const finish = (o) => {
      const m = transitMode(o.mode) || { key: o.mode, label: o.mode, ico: '🧭' };
      const departMin = clamp(round5min(span.day1Start - o.arriveBefore - o.durationMin), 6 * 60, 10 * 60);
      const returnMin = clamp(round5min(span.lastEnd + o.returnBuffer), 6 * 60, 23 * 60 + 30);
      const departTime = padTime(departMin);
      const returnTime = padTime(returnMin);
      return {
        ok: true,
        originKey: originKey, originName: origin ? origin.name : rawOrigin,
        destKey: destHit.key, destName: destLabel,
        distanceKm: Math.round(o.distanceKm || 0),
        mode: m.key, modeLabel: m.label, ico: m.ico, durationMin: o.durationMin,
        departMin: departMin, returnMin: returnMin, departTime: departTime, returnTime: returnTime,
        day1StartMin: span.day1Start, lastDayEndMin: span.lastEnd,
        why: o.why,
        hint: `추천: ${m.ico} ${m.label} (${o.hintBody(departTime)})`,
        detail: `${o.why} · 추천 출발 ${departTime} · 귀가 편 ${returnTime}`,
        alternatives: o.alternatives || []
      };
    };

    /* 1) 해외 — 항상 항공 (1일차 시작 2.5~3시간 전 도착 기준) */
    if (dest.international) {
      const fMin = dest.flightMin || 120;
      const air = origin ? (origin.intl || '인천') : '인천';
      const why = `${destLabel}은(는) 해외라 항공으로 가야 해요 · ${air} 출발 약 ${durText(fMin)} · 국제선은 공항에 2시간 전 도착을 권장해요`;
      return finish({
        mode: 'flight', durationMin: fMin, arriveBefore: 150, returnBuffer: 180,
        distanceKm: origin ? haversine(origin, dest) / 1000 : 0,
        why: why,
        hintBody: (dep) => `${air} 출발 약 ${durText(fMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`
      });
    }

    /* 2) 섬(제주) — 항상 항공 */
    if (dest.island) {
      if (origin && origin.island) {
        return finish({
          mode: 'car', durationMin: 15, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf, distanceKm: 0,
          why: '같은 지역이에요 · 자가용이나 대중교통으로 약 15분이면 충분해요',
          hintBody: (dep) => `약 15분 · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`
        });
      }
      const km = origin ? haversine(origin, dest) / 1000 : 0;
      const fMin = km ? flightMinForKm(km) : 70;
      const air = origin ? origin.airports.join('/') : '가까운 공항';
      const why = `${destLabel}는 섬이라 항공이 가장 빠르고 편해요 · ${air} 출발 약 ${durText(fMin)} · 공항에서 시내까지 이동할 여유를 넉넉히 잡았어요`;
      return finish({
        mode: 'flight', durationMin: fMin, arriveBefore: 80, returnBuffer: flightReturnBuf,
        distanceKm: km, why: why,
        hintBody: (dep) => `${air} 출발 약 ${durText(fMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
        alternatives: km ? [{ mode: 'car', durationMin: round5min(12 + km * 0.79), note: '자가용·렌터카(배편 포함)' }] : []
      });
    }

    /* 3) 제주에서 본토로 — 항공 */
    if (origin && origin.island) {
      const km = haversine(origin, dest) / 1000;
      const fMin = flightMinForKm(km);
      const destCity = TRANSIT_CITIES[destHit.key];
      const air = destCity && destCity.airports ? destCity.airports.join('/') : '공항';
      const why = `제주에서 본토로 가는 길은 항공이 가장 빨라요 · 제주 출발 ${air} 도착 약 ${durText(fMin)}`;
      return finish({
        mode: 'flight', durationMin: fMin, arriveBefore: 80, returnBuffer: flightReturnBuf,
        distanceKm: km, why: why,
        hintBody: (dep) => `제주 출발 ${air} 도착 약 ${durText(fMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`
      });
    }

    /* 4) 본토 — 출발지 좌표가 필요 (표에 없는 출발지는 안내만) */
    if (!origin) {
      return { ok: false, reason: `'${rawOrigin}' 출발지는 자동 추천 목록에 없어요. 서울·대전처럼 도시 이름을 입력하거나 이동 수단을 직접 골라 주세요.` };
    }
    const km = haversine(origin, dest) / 1000;
    const kmLabel = Math.max(1, Math.round(km));
    const destCity = TRANSIT_CITIES[destHit.key] || {};
    const destLines = destCity.lines || [];
    const directRail = (origin.lines || []).some((l) => destLines.indexOf(l) !== -1);
    const carMin = round5min(Math.max(15, 12 + km * 0.79));
    const busMin = round5min(Math.max(15, 15 + km * 0.72));
    const railMin = round5min((15 + km * 0.37) * (dest.railFactor || 1));
    const flightMin = flightMinForKm(km);
    const flightNote = km >= 300 ? ` · ✈️ 항공(비행 약 ${durText(flightMin)})도 선택할 수 있어요` : '';

    /* 4-1) <70km 또는 같은 지역 — 자가용 / 시내·광역 */
    if (km < 70) {
      const same = km < 3 || originKey === destHit.key;
      const why = same
        ? `같은 지역이에요 · 자가용이나 시내·광역버스로 약 ${durText(carMin)}이면 충분해요`
        : `거리 약 ${kmLabel}km · 자가용(또는 시내·광역버스)으로 약 ${durText(carMin)}이면 가까워요`;
      return finish({
        mode: 'car', durationMin: carMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
        distanceKm: km, why: why,
        hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(carMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
        alternatives: [{ mode: 'bus', durationMin: busMin }]
      });
    }

    /* 4-2) 70~160km — KTX vs 자가용 (직행 철도가 없으면 버스 vs 자가용) */
    if (km <= 160) {
      if (directRail && railMin <= carMin + 10) {
        return finish({
          mode: 'ktx', durationMin: railMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
          distanceKm: km,
          why: `거리 약 ${kmLabel}km · KTX 이용 시 약 ${durText(railMin)}, 정체 없이 가장 빨라요 · 자가용은 약 ${durText(carMin)}`,
          hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(railMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
          alternatives: [{ mode: 'car', durationMin: carMin }, { mode: 'bus', durationMin: busMin }]
        });
      }
      if (!directRail && busMin <= carMin + 10) {
        return finish({
          mode: 'bus', durationMin: busMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
          distanceKm: km,
          why: `거리 약 ${kmLabel}km · 직접 가는 기차가 없어 고속버스가 편해요 (약 ${durText(busMin)} · 자가용 약 ${durText(carMin)})`,
          hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(busMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
          alternatives: [{ mode: 'car', durationMin: carMin }, { mode: 'ktx', durationMin: railMin, note: '환승 필요' }]
        });
      }
      return finish({
        mode: 'car', durationMin: carMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
        distanceKm: km,
        why: `거리 약 ${kmLabel}km · 자가용이 가장 빨라요 (약 ${durText(carMin)}${directRail ? ` · KTX 약 ${durText(railMin)}` : ''})`,
        hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(carMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
        alternatives: directRail ? [{ mode: 'ktx', durationMin: railMin }, { mode: 'bus', durationMin: busMin }] : [{ mode: 'bus', durationMin: busMin }]
      });
    }

    /* 4-3) 160km 초과 — KTX 우선 (직행 철도가 없으면 고속버스) */
    if (directRail) {
      return finish({
        mode: 'ktx', durationMin: railMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
        distanceKm: km,
        why: `거리 약 ${kmLabel}km · KTX 이용 시 약 ${durText(railMin)}, 정체 없이 가장 빨라요${flightNote}`,
        hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(railMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
        alternatives: (km >= 300 ? [{ mode: 'flight', durationMin: flightMin, note: '공항 이동·수속 별도' }] : []).concat([{ mode: 'car', durationMin: carMin }, { mode: 'bus', durationMin: busMin }])
      });
    }
    if (busMin <= carMin + 10) {
      return finish({
        mode: 'bus', durationMin: busMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
        distanceKm: km,
        why: `거리 약 ${kmLabel}km · 직행 기차가 없어 고속버스가 가장 편해요 (약 ${durText(busMin)} · 자가용 약 ${durText(carMin)})${flightNote}`,
        hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(busMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
        alternatives: [{ mode: 'car', durationMin: carMin }]
      });
    }
    return finish({
      mode: 'car', durationMin: carMin, arriveBefore: arrivalBuf, returnBuffer: nonFlightReturnBuf,
      distanceKm: km,
      why: `거리 약 ${kmLabel}km · 직행 기차가 없어 자가용이 가장 빨라요 (약 ${durText(carMin)})${flightNote}`,
      hintBody: (dep) => `거리 약 ${kmLabel}km · 약 ${durText(carMin)} · 1일차 ${day1Text} 시작 기준 ${dep} 출발 권장`,
      alternatives: [{ mode: 'bus', durationMin: busMin }]
    });
  }
  window.recommendTransit = recommendTransit;
  window.resolveLocationCoords = resolveLocationCoords;
  window.reoptimizeTripRoute = reoptimizeTripRoute;
  window.ORIGIN_CITIES = ORIGIN_CITIES;

  /* ---------------- 저장소 ---------------- */
  const STORE_KEY = 'tripmate.v1';
  const DEFAULT_STATE = { trips: [], activeTripId: null, draft: null, flags: {} };

  let state = loadState();
  let screen = 'home';
  let installPrompt = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
      const p = JSON.parse(raw);
      return {
        trips: Array.isArray(p.trips) ? p.trips : [],
        activeTripId: p.activeTripId || null,
        draft: p.draft || null,
        flags: p.flags || {}
      };
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { /* 저장 공간 부족/사생활 모드 — 조용히 무시 */ }
  }
  const getTrip = () => state.trips.find((t) => t.id === state.activeTripId) || null;

  /* ---------------- 토스트 ---------------- */
  let toastTimer = null;
  function toast(msg, action) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button" id="toast-act">${esc(action.label)}</button>` : '');
    el.classList.add('show');
    if (action) {
      const b = $('#toast-act');
      if (b) b.addEventListener('click', () => { hideToast(); action.fn(); });
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 5200 : 2600);
  }
  function hideToast() {
    const el = $('#toast');
    el.classList.remove('show');
    clearTimeout(toastTimer);
  }

  /* ---------------- 모달 · 시트 ---------------- */
  const modalRoot = $('#modal-root');
  const sheetRoot = $('#sheet-root');
  let lastFocus = null;

  function lockBody(on) {
    document.body.classList.toggle('is-locked', on);
    if (on && !lastFocus) lastFocus = document.activeElement;
    if (!on && lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} lastFocus = null; }
  }
  function openModal(html, onMount) {
    modalRoot.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    modalRoot.hidden = false;
    lockBody(true);
    const first = modalRoot.querySelector('input:not([type=hidden]),select,textarea,button.close-x');
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 60);
    if (onMount) onMount(modalRoot.querySelector('.modal'));
  }
  function openSheet(html, onMount) {
    sheetRoot.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-handle"></div>${html}</div>`;
    sheetRoot.hidden = false;
    lockBody(true);
    if (onMount) onMount(sheetRoot.querySelector('.sheet'));
  }
  function closeOverlays() {
    if (!modalRoot.hidden) { modalRoot.hidden = true; modalRoot.innerHTML = ''; }
    if (!sheetRoot.hidden) { sheetRoot.hidden = true; sheetRoot.innerHTML = ''; }
    lockBody(false);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOverlays(); });
  modalRoot.addEventListener('click', (e) => { if (e.target === modalRoot) closeOverlays(); });
  sheetRoot.addEventListener('click', (e) => { if (e.target === sheetRoot) closeOverlays(); });
  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) { e.preventDefault(); closeOverlays(); }
  });

  function confirmDialog({ title, message, confirmLabel = '확인', danger = false, onConfirm }) {
    openModal(`
      <div class="modal-head">
        <div><h2>${esc(title)}</h2><p class="modal-sub">${message}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="form-actions">
        <button type="button" class="btn-secondary" data-close>취소</button>
        <button type="button" class="btn-primary" id="confirm-ok" ${danger ? 'style="background:linear-gradient(135deg,#B8575F,#8E3B44)"' : ''}>${esc(confirmLabel)}</button>
      </div>`);
    $('#confirm-ok').addEventListener('click', () => { closeOverlays(); onConfirm && onConfirm(); });
  }

  /* ---------------- 화면 전환 ---------------- */
  const SCREENS = { home: '#screen-home', trip: '#screen-trip', bookings: '#screen-bookings' };
  function showScreen(name, opts) {
    if (!SCREENS[name]) name = 'home';
    screen = name;
    Object.keys(SCREENS).forEach((k) => { $(SCREENS[k]).hidden = k !== name; });
    $$('.tab').forEach((t) => {
      if (t.dataset.screen === name) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    if (name === 'home') renderHome();
    if (name === 'trip') renderTrip();
    if (name === 'bookings') renderBookings();
    if (!opts || opts.scroll !== false) window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function navigate(name) {
    if (('#' + '/' + name) === location.hash) { showScreen(name); return; }
    location.hash = '#/' + name;
  }
  window.addEventListener('hashchange', () => {
    const h = location.hash.replace(/^#\/?/, '') || 'home';
    showScreen(SCREENS[h] ? h : 'home');
  });
  $$('.tab').forEach((t) => t.addEventListener('click', () => navigate(t.dataset.screen)));

  /* ============================================================
     홈 — 여행 설정
     ============================================================ */
  function draft() {
    if (!state.draft) state.draft = { destKey: null, custom: '', style: 'couple', start: '', end: '', origin: '', mode: '', modeManual: false };
    const d = state.draft;
    if (d.origin == null) d.origin = '';
    if (d.mode == null) d.mode = '';
    if (typeof d.modeManual !== 'boolean') d.modeManual = false;
    if (!d.start || !d.end) {
      const s = addDays(new Date(), 7);
      d.start = toISO(s);
      d.end = toISO(addDays(s, 2));
      d.style = d.style || 'couple';
    }
    return d;
  }

  function renderDestChips() {
    const d = draft();
    const host = $('#dest-chips');
    host.innerHTML = Object.keys(window.TRIP_DATA).map((k) => {
      const dest = window.TRIP_DATA[k];
      return `<button type="button" class="dest-chip" data-dest="${k}" aria-pressed="${d.destKey === k && !d.custom ? 'true' : 'false'}">
        <span class="emoji" aria-hidden="true">${dest.emoji}</span>
        <span class="label">${esc(dest.name)}</span>
      </button>`;
    }).join('');
  }

  function renderStyleChips() {
    const d = draft();
    $('#style-chips').innerHTML = window.TRAVEL_STYLES.map((s) =>
      `<button type="button" class="style-chip" data-style="${s.key}" aria-pressed="${d.style === s.key ? 'true' : 'false'}">
        <span aria-hidden="true">${s.emoji}</span>${esc(s.label)}</button>`
    ).join('');
  }

  function renderDayCount() {
    const d = draft();
    const el = $('#day-count');
    const n = d.start && d.end ? daysBetween(d.start, d.end) : 0;
    if (!d.start || !d.end || n < 1) {
      el.textContent = '오는 날이 가는 날보다 빠르면 일정을 만들 수 없어요';
      el.classList.add('is-empty');
      return;
    }
    el.classList.remove('is-empty');
    el.textContent = n > 14
      ? `${n}일 — 최대 14일까지 만들 수 있어요 (14일로 생성)`
      : `${n}일 일정 · ${fmtShort(d.start)} ~ ${fmtShort(d.end)}`;
  }

  function draftDestName(d) {
    if (d.destKey && window.TRIP_DATA[d.destKey]) return window.TRIP_DATA[d.destKey].name;
    return (d.custom || '').trim();
  }

  function draftTransitReco(d) {
    const dd = d || draft();
    const destName = draftDestName(dd);
    if (!dd.origin || !destName) return null;
    return recommendTransit(dd.origin, dd.destKey, destName, null);
  }

  function refreshTransitSetup() {
    const d = draft();
    const rec = draftTransitReco(d);
    if (rec && rec.ok && !d.modeManual) d.mode = rec.mode;
    save();
    renderTransitModeChips();
    renderTransitReco();
    return rec;
  }

  function renderTransitModeChips() {
    const d = draft();
    const rec = draftTransitReco(d);
    const host = $('#transit-mode-chips');
    if (!host) return;
    host.innerHTML = TRANSIT_MODES.map((m) => {
      const isReco = !!(rec && rec.ok && rec.mode === m.key);
      return `<button type="button" class="style-chip mode-chip${isReco ? ' is-reco' : ''}" data-mode="${m.key}" aria-pressed="${d.mode === m.key}">
        <span aria-hidden="true">${m.ico}</span>${esc(m.label)}${isReco ? '<span class="reco-tag">추천</span>' : ''}</button>`;
    }).join('');
  }

  function renderTransitReco() {
    const el = $('#transit-reco');
    if (!el) return;
    const d = draft();
    const destName = draftDestName(d);
    if (!d.origin || !destName) {
      el.hidden = true; el.textContent = ''; el.classList.remove('is-muted');
      return;
    }
    const rec = draftTransitReco(d);
    el.hidden = false;
    if (rec && rec.ok) {
      el.classList.remove('is-muted');
      el.innerHTML = `💡 ${esc(rec.hint)}` + (d.mode !== rec.mode ? ' <button type="button" class="reco-apply" data-reco-apply>추천 적용</button>' : '');
    } else {
      el.classList.add('is-muted');
      el.textContent = `💡 ${rec ? rec.reason : '출발지와 목적지를 입력하면 최적 교통편을 추천해 드려요.'}`;
    }
  }

  function syncSetupUI() {
    const d = draft();
    const customEl = $('#custom-dest');
    if (customEl.value !== d.custom) customEl.value = d.custom;
    $('#btn-clear-custom').hidden = !d.custom;
    const originEl = $('#trip-origin');
    if (originEl && originEl.value !== d.origin) originEl.value = d.origin;
    $('#start-date').value = d.start || '';
    $('#end-date').value = d.end || '';
    renderDestChips();
    renderStyleChips();
    refreshTransitSetup();
    renderDayCount();
  }

  function renderHome() {
    syncSetupUI();
    const wrap = $('#trip-list-wrap');
    const list = $('#trip-list');
    const trips = state.trips.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!trips.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    $('#trip-count').textContent = `${trips.length}개`;
    list.innerHTML = trips.map((t) => {
      const dd = ddayInfo(t);
      const count = t.days.reduce((s, d) => s + d.spots.length, 0);
      return `<button type="button" class="trip-card" data-open-trip="${t.id}">
        <span class="tile" aria-hidden="true">${esc(t.emoji || '✈️')}</span>
        <span class="info">
          <span class="dest">${esc(t.destination)} <span class="dday ${dd.done ? 'done' : ''}">${esc(dd.label)}</span></span>
          <span class="meta">${fmtShort(t.startDate)} ~ ${fmtShort(t.endDate)} · ${t.days.length}일 · 장소 ${count}곳</span>
        </span>
        <span class="chev" aria-hidden="true">›</span>
      </button>`;
    }).join('');
  }

  function ddayInfo(trip) {
    const today = todayISO();
    const startDiff = Math.round((parseISO(trip.startDate) - parseISO(today)) / 86400000);
    const endDiff = Math.round((parseISO(trip.endDate) - parseISO(today)) / 86400000);
    if (startDiff > 0) return { label: `D-${startDiff}`, done: false };
    if (endDiff < 0) return { label: '다녀옴', done: true };
    if (startDiff === 0) return { label: 'D-DAY', done: false };
    const n = Math.abs(startDiff) + 1;
    return { label: `${n}일차`, done: false };
  }

  function setupEvents() {
    $('#dest-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-dest]');
      if (!b) return;
      const d = draft();
      d.destKey = b.dataset.dest;
      d.custom = '';
      d.modeManual = false;
      save();
      syncSetupUI();
    });

    const customEl = $('#custom-dest');
    customEl.addEventListener('input', () => {
      const d = draft();
      d.custom = customEl.value.trim();
      if (d.custom) d.destKey = null;
      d.modeManual = false;
      $('#btn-clear-custom').hidden = !d.custom;
      renderDestChips();
      refreshTransitSetup();
      $('#form-hint').textContent = d.custom
        ? `"${d.custom}" 일정은 SNS 인기 장소 찾기 버튼으로 채워요.`
        : '장소는 나중에 얼마든지 바꿀 수 있어요.';
    });
    $('#btn-clear-custom').addEventListener('click', () => {
      const d = draft();
      d.custom = '';
      d.modeManual = false;
      customEl.value = '';
      $('#btn-clear-custom').hidden = true;
      renderDestChips();
      refreshTransitSetup();
    });

    $('#style-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-style]');
      if (!b) return;
      draft().style = b.dataset.style;
      save();
      renderStyleChips();
    });

    $('#start-date').addEventListener('change', (e) => {
      const d = draft();
      d.start = e.target.value;
      if (d.end && daysBetween(d.start, d.end) < 1) d.end = d.start;
      save(); renderDayCount();
    });
    $('#end-date').addEventListener('change', (e) => {
      const d = draft();
      d.end = e.target.value;
      if (d.start && daysBetween(d.start, d.end) < 1) d.start = d.end;
      save(); renderDayCount();
    });

    $('#setup-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const d = draft();
      const customName = (d.custom || '').trim();
      if (!d.destKey && !customName) {
        toast('목적지를 골라 주세요');
        $('#dest-chips').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (!d.start || !d.end) { toast('여행 날짜를 선택해 주세요'); return; }
      if (daysBetween(d.start, d.end) < 1) { toast('오는 날을 다시 확인해 주세요'); return; }

      const trip = buildTrip(d.destKey, customName, d.start, d.end, d.style);
      const recFinal = d.origin ? recommendTransit(d.origin, trip.destKey, trip.destination, trip.days) : null;
      const finalMode = d.mode || (recFinal && recFinal.ok ? recFinal.mode : '');
      const useRecoTime = !!(recFinal && recFinal.ok && finalMode === recFinal.mode);
      trip.transit = normalizeTransit({
        origin: d.origin,
        mode: finalMode,
        departTime: useRecoTime ? recFinal.departTime : '',
        returnTime: useRecoTime ? recFinal.returnTime : ''
      });
      state.trips.unshift(trip);
      state.activeTripId = trip.id;
      save();
      toast(`${trip.destination} ${trip.days.length}일 코스를 만들었어요`);
      navigate('trip');
    });

    const originEl = $('#trip-origin');
    if (originEl) originEl.addEventListener('input', () => {
      const d = draft();
      d.origin = originEl.value.trim();
      d.modeManual = false;
      save();
      refreshTransitSetup();
    });
    const modeWrap = $('#transit-mode-chips');
    if (modeWrap) modeWrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b) return;
      const d = draft();
      const key = b.dataset.mode;
      d.mode = d.mode === key ? '' : key;
      const rec = draftTransitReco(d);
      d.modeManual = !(rec && rec.ok && rec.mode === d.mode);
      save();
      renderTransitModeChips();
      renderTransitReco();
      const label = transitMode(d.mode);
      $('#form-hint').textContent = label
        ? `${label.label} 기준으로 경로·예매 링크를 준비해 둘게요.`
        : '여행을 만든 뒤 일정 화면에서 교통편을 등록할 수 있어요.';
    });
    const recoEl = $('#transit-reco');
    if (recoEl) recoEl.addEventListener('click', (e) => {
      if (!e.target.closest('[data-reco-apply]')) return;
      const d = draft();
      d.modeManual = false;
      refreshTransitSetup();
    });

    $('#trip-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-open-trip]');
      if (!b) return;
      state.activeTripId = b.dataset.openTrip;
      save();
      navigate('trip');
    });

    const importBtn = $('#btn-import-trip');
    const importInput = $('#import-file');
    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => { importInput.value = ''; importInput.click(); });
      importInput.addEventListener('change', () => handleImportFile(importInput));
    }
    const exportBtn = $('#btn-export-trip');
    if (exportBtn) exportBtn.addEventListener('click', exportActiveTrip);

    $('#btn-install-top').addEventListener('click', () => openInstallModal());
    $('#btn-install-inline').addEventListener('click', () => openInstallModal());
    const dismiss = $('#install-hint-dismiss');
    if (dismiss) dismiss.addEventListener('click', () => {
      state.flags.installHintDismissed = true; save(); $('#install-hint').hidden = true;
    });
  }

  /* ============================================================
     일정 생성
     ============================================================ */
  function styleBoost(styleKey) {
    const s = window.TRAVEL_STYLES.find((x) => x.key === styleKey);
    return new Set(s ? s.boost : []);
  }

  function pickAreas(dest, nDays, styleKey) {
    const areas = dest.areas;
    const boost = styleBoost(styleKey);
    const scored = areas.map((a, i) => ({
      a, i,
      score: a.spots.reduce((sum, sp) => sum + (sp.tags || []).filter((t) => boost.has(t)).length, 0)
    }));
    if (nDays >= areas.length) {
      const top = scored.slice().sort((x, y) => y.score - x.score || x.i - y.i)[0];
      const offset = top ? top.i : 0;
      return Array.from({ length: nDays }, (_, d) => areas[(offset + d) % areas.length]);
    }
    const chosen = scored.slice().sort((x, y) => y.score - x.score || x.i - y.i).slice(0, nDays);
    chosen.sort((x, y) => x.i - y.i);
    return chosen.map((c) => c.a);
  }

  function buildTrip(destKey, customName, start, end, styleKey) {
    const nDays = clamp(daysBetween(start, end), 1, 14);
    const style = styleKey || 'couple';
    let destination, emoji, destData = null;

    if (destKey && window.TRIP_DATA[destKey]) {
      destData = window.TRIP_DATA[destKey];
      destination = destData.name;
      emoji = destData.emoji;
    } else {
      destination = customName;
      emoji = '📍';
    }

    const days = [];
    if (destData) {
      const areas = pickAreas(destData, nDays, style);
      for (let i = 0; i < nDays; i++) {
        const area = areas[i];
        const rotate = Math.floor(i / destData.areas.length);
        const pool = area.spots.slice();
        const rotated = rotate ? pool.slice(rotate).concat(pool.slice(0, rotate)) : pool;
        const picked = rotated.slice(0, 5);
        days.push({
          id: uid(),
          area: rotate ? `${area.name} · 다시` : area.name,
          date: toISO(addDays(parseISO(start), i)),
          spots: picked.map((sp) => ({
            id: uid(), name: sp.name, cat: sp.cat, tags: sp.tags || [], min: sp.min || 60,
            lat: sp.lat, lng: sp.lng, tip: sp.tip || '', memo: '', visited: false, source: 'curated'
          }))
        });
      }
    } else {
      for (let i = 0; i < nDays; i++) {
        const date = toISO(addDays(parseISO(start), i));
        const isFirst = i === 0;
        const isLast = i === nDays - 1 && nDays > 1;
        const base = [
          { name: isFirst ? '도착 · 숙소 체크인' : '오전 · 대표 관광지', cat: isFirst ? '숙소' : '관광', min: 70,
            tip: isFirst ? '짐을 풀고 주변을 둘러보세요' : 'SNS 인기 장소 찾기로 채워 보세요' },
          { name: '점심 · 로컬 맛집', cat: '맛집', min: 60, tip: '동선이 가까운 곳으로' },
          { name: '카페 · SNS 핫플', cat: '카페', min: 50, tip: '인스타 인기 카페를 검색해 보세요' },
          { name: '오후 · 산책 코스', cat: '관광', min: 80, tip: '지도에서 가까운 곳으로' },
          { name: isLast ? '마지막 · 기념품 & 출발' : '저녁 · 맛집 & 야경', cat: '맛집', min: 90, tip: '예약 가능한 곳으로' }
        ];
        days.push({
          id: uid(),
          area: isFirst ? `${destination} 도착` : isLast ? `${destination} 마지막 날` : `${destination} ${i + 1}일차`,
          date,
          spots: base.map((b) => ({
            id: uid(), name: b.name, cat: b.cat, tags: [], min: b.min, lat: null, lng: null,
            tip: b.tip, memo: '', visited: false, source: 'custom', placeholder: true
          }))
        });
      }
    }

    return {
      id: uid(),
      destKey: destData ? destData.key : null,
      destination, emoji,
      startDate: start, endDate: end,
      style,
      days,
      base: null,
      transit: null,
      transitCandidates: [],
      bookings: [],
      partySize: 2,
      packing: null,
      createdAt: Date.now()
    };
  }

  /* ============================================================
     지도 · 검색 링크
     ============================================================ */
  function mapLinks(spot, trip) {
    const q = encodeURIComponent(`${spot.name} ${trip ? trip.destination : ''}`.trim());
    const out = [];
    if (spot.lat != null && spot.lng != null) {
      out.push({ name: '카카오맵', ico: '🟡', desc: '장소 검색 · 길찾기', url: `https://map.kakao.com/?q=${q}` });
      out.push({ name: '네이버 지도', ico: '🟢', desc: '장소 검색 · 리뷰', url: `https://map.naver.com/p/search/${q}` });
      out.push({ name: '구글 지도', ico: '🔵', desc: '좌표로 바로 열기', url: `https://www.google.com/maps/search/?api=1&query=${spot.lat},${spot.lng}` });
    } else {
      out.push({ name: '카카오맵', ico: '🟡', desc: '장소 검색', url: `https://map.kakao.com/?q=${q}` });
      out.push({ name: '네이버 지도', ico: '🟢', desc: '장소 검색', url: `https://map.naver.com/p/search/${q}` });
      out.push({ name: '구글 지도', ico: '🔵', desc: '장소 검색', url: `https://www.google.com/maps/search/?api=1&query=${q}` });
    }
    return out;
  }

  const ROUTE_MODES = [
    { key: 'walking', google: 'walking', naver: 'walk', label: '도보', ico: '🚶', desc: '도보 길찾기' },
    { key: 'transit', google: 'transit', naver: 'transit', label: '대중교통', ico: '🚇', desc: '대중교통 길찾기' },
    { key: 'driving', google: 'driving', naver: 'car', label: '자동차', ico: '🚗', desc: '자동차 길찾기' }
  ];
  const routeModeInfo = (key) => ROUTE_MODES.find((m) => m.key === key) || ROUTE_MODES[1];

  function routeLinks(from, to, mode) {
    if (!from || !to) return [];
    const rm = routeModeInfo(mode);
    const hasGeo = from.lat != null && from.lng != null && to.lat != null && to.lng != null;
    const g = hasGeo
      ? `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=${rm.google}`
      : `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from.name)}&destination=${encodeURIComponent(to.name)}&travelmode=${rm.google}`;
    const nav = hasGeo
      ? `https://map.naver.com/p/directions/${from.lng},${from.lat},${encodeURIComponent(from.name)}/${to.lng},${to.lat},${encodeURIComponent(to.name)}/-/${rm.naver}`
      : `https://map.naver.com/p/search/${encodeURIComponent(from.name + ' ' + to.name)}`;
    const kakao = `https://map.kakao.com/?sName=${encodeURIComponent(from.name)}&eName=${encodeURIComponent(to.name)}`;
    return [
      { name: '카카오맵', ico: '🟡', desc: `${rm.label} 경로 검색`, url: kakao },
      { name: '네이버 지도', ico: '🟢', desc: rm.desc, url: nav },
      { name: '구글 지도', ico: '🔵', desc: rm.desc, url: g }
    ];
  }

  function snsLinks(destName, query) {
    const q = `${destName} ${query}`.trim();
    const e = encodeURIComponent(q);
    return [
      { name: '네이버', ico: '🟢', desc: '블로그 · 플레이스 후기', url: `https://search.naver.com/search.naver?where=view&query=${e}` },
      { name: '인스타그램', ico: '📸', desc: '해시태그 인기 게시물', url: `https://www.instagram.com/explore/tags/${encodeURIComponent(destName.replace(/\s/g, ''))}/` },
      { name: '유튜브', ico: '▶️', desc: '영상으로 미리 보기', url: `https://www.youtube.com/results?search_query=${e}` },
      { name: '카카오맵', ico: '🟡', desc: '주변 장소 · 리뷰', url: `https://map.kakao.com/?q=${e}` },
      { name: '구글', ico: '🔍', desc: '검색 결과 전체', url: `https://www.google.com/search?q=${e}` }
    ];
  }

  /* ============================================================
     일정 화면
     ============================================================ */
  let dayFilter = 'all';

  function renderTransitCard(trip) {
    const tr = getTransit(trip);
    const mode = tr ? transitMode(tr.mode) : null;
    const hasOrigin = !!(tr && tr.origin);
    const title = (hasOrigin || mode)
      ? `${hasOrigin ? tr.origin : '출발지'} → ${trip.destination}`
      : '출발지·교통편을 등록해 보세요';
    const parts = [];
    if (tr && tr.departTime) parts.push(`가는 편 ${tr.departTime}`);
    if (tr && tr.returnTime) parts.push(`오는 편 ${tr.returnTime}`);
    if (tr && tr.ref) parts.push(tr.ref);
    const sub = parts.length
      ? parts.join(' · ')
      : '경로·예매에서 길찾기와 예매처를 한 번에 열 수 있어요';
    const rec = hasOrigin ? recommendTransit(tr.origin, trip.destKey, trip.destination, trip.days) : null;
    let reason = '';
    let suggest = '';
    if (rec) {
      if (rec.ok) {
        reason = `💡 ${esc(rec.why)}`;
        const recoMode = transitMode(rec.mode);
        const differs = !tr || tr.mode !== rec.mode || tr.departTime !== rec.departTime || tr.returnTime !== rec.returnTime;
        suggest = `<div class="tc-suggest">추천 일정 · 가는 편 ${esc(rec.departTime)}${recoMode ? ' (' + esc(recoMode.ico + ' ' + recoMode.label) + ')' : ''} · 오는 편 ${esc(rec.returnTime)}${differs ? ' <button type="button" class="reco-apply" data-trip-act="transit-auto">추천 적용</button>' : ''}</div>`;
      } else {
        reason = `💡 ${esc(rec.reason)}`;
      }
    }
    const recoBadge = rec && rec.ok && tr && tr.mode !== rec.mode ? `<span class="tc-badge tc-badge-reco">✨ 추천 ${esc(rec.modeLabel)}</span>` : '';
    const actions = hasOrigin
      ? `<button type="button" class="bc-btn bc-btn-reopt" data-trip-act="reopt">🔄 동선 다시 맞추기</button>
         <button type="button" class="bc-btn" data-trip-act="transit">수정</button>
         <button type="button" class="bc-btn bc-btn-strong" data-trip-act="transit-route">경로·예매</button>`
      : `<button type="button" class="bc-btn bc-btn-reopt" data-trip-act="reopt">🔄 동선 다시 맞추기</button>
         <button type="button" class="bc-btn bc-btn-reco" data-trip-act="transit-auto">최적 교통편 추천</button>
         <button type="button" class="bc-btn" data-trip-act="transit">등록</button>
         <button type="button" class="bc-btn bc-btn-strong" data-trip-act="transit-route">경로·예매</button>`;
    const icon = mode ? mode.ico : (rec && rec.ok ? rec.ico : '🧭');
    return `<div class="transit-card${tr ? '' : ' is-empty'}">
        <div class="tc-icon" aria-hidden="true">${icon}</div>
        <div class="tc-body">
          <div class="tc-title">${esc(title)}${mode ? `<span class="tc-badge">${esc(mode.label)}</span>` : ''}${recoBadge}</div>
          <div class="tc-sub">${esc(sub)}</div>
          ${reason ? `<div class="tc-reason">${reason}</div>` : ''}
          ${suggest}
        </div>
        <div class="tc-actions">${actions}</div>
        ${renderTransitCandidates(trip)}
      </div>`;
  }

  function normalizeTransitCandidates(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    raw.forEach((c, i) => {
      if (!c || typeof c !== 'object') return;
      const title = String(c.title == null ? '' : c.title).trim();
      const schedule = String(c.schedule == null ? '' : c.schedule).trim();
      const price = String(c.price == null ? '' : c.price).trim();
      if (!title && !schedule && !price) return;
      out.push({
        id: String(c.id == null || c.id === '' ? ('cand-' + (i + 1)) : c.id),
        mode: String(c.mode == null ? '' : c.mode).trim(),
        title,
        badge: String(c.badge == null ? '' : c.badge).trim(),
        schedule,
        price,
        note: String(c.note == null ? '' : c.note).trim(),
        url: String(c.url == null ? '' : c.url).trim(),
        ref: String(c.ref == null ? '' : c.ref).trim(),
        memo: String(c.memo == null ? '' : c.memo).trim(),
        departTime: String(c.departTime == null ? '' : c.departTime).trim(),
        returnTime: String(c.returnTime == null ? '' : c.returnTime).trim(),
        origin: String(c.origin == null ? '' : c.origin).trim()
      });
    });
    return out;
  }

  function candidateModeKey(c, trip) {
    const raw = String((c && c.mode) || '').trim();
    if (transitMode(raw)) return raw;
    if (raw) {
      const byLabel = TRANSIT_MODES.find((m) => m.label === raw || m.label.split('·')[0] === raw);
      if (byLabel) return byLabel.key;
      const alias = { flight: 'flight', ktx: 'ktx', car: 'car', bus: 'bus', '항공': 'flight', '비행기': 'flight', '기차': 'ktx', 'KTX': 'ktx', '고속버스': 'bus', '버스': 'bus', '자가용': 'car', '렌터카': 'car', '자가용·렌터카': 'car' };
      if (alias[raw]) return alias[raw];
      if (alias[raw.toLowerCase()]) return alias[raw.toLowerCase()];
    }
    const cur = getTransit(trip);
    if (cur && cur.mode) return cur.mode;
    const rec = trip ? recommendTransit((c && c.origin) || (cur && cur.origin) || '', trip.destKey, trip.destination, trip.days) : null;
    return rec && rec.ok ? rec.mode : '';
  }

  function candidateTimes(c) {
    const times = [];
    const src = String((c && c.schedule) || '');
    const re = /(\d{1,2}):(\d{2})/g;
    let m;
    while ((m = re.exec(src)) && times.length < 4) {
      const h = Number(m[1]);
      if (h >= 0 && h <= 23) times.push(pad2(h) + ':' + m[2]);
    }
    return {
      departTime: c && c.departTime ? c.departTime : (times[0] || ''),
      returnTime: c && c.returnTime ? c.returnTime : (times.length >= 3 ? times[2] : (times[1] || ''))
    };
  }

  function isCandidateSelected(trip, c) {
    const cur = getTransit(trip);
    if (!cur) return false;
    const t = candidateTimes(c);
    const ref = c.ref || c.title;
    if (cur.ref && ref && cur.ref === ref) return true;
    return !!(cur.departTime && cur.returnTime && cur.departTime === t.departTime && cur.returnTime === t.returnTime);
  }

  function renderTransitCandidates(trip) {
    const list = normalizeTransitCandidates(trip && trip.transitCandidates);
    if (!list.length) return '';
    return `<div class="tc-candidates" aria-label="피클이 찾은 실시간 후보">
          <div class="tcc-head">
            <span class="tcc-head-title">✨ 피클이 찾은 실시간 후보</span>
            <span class="tcc-count">${list.length}개</span>
          </div>
          <ul class="tcc-list">
            ${list.map((c) => {
              const active = isCandidateSelected(trip, c);
              const mk = candidateModeKey(c, trip);
              const ico = mk && transitMode(mk) ? transitMode(mk).ico : '🎫';
              return `<li class="tcc-item${active ? ' is-active' : ''}" data-cand="${esc(c.id)}">
              <div class="tcc-item-inner">
                <span class="tcc-ico" aria-hidden="true">${ico}</span>
                <div class="tcc-main">
                  <div class="tcc-title"><b>${esc(c.title)}</b>${c.badge ? `<span class="tcc-badge">${esc(c.badge)}</span>` : ''}</div>
                  ${c.schedule ? `<div class="tcc-schedule">${esc(c.schedule)}</div>` : ''}
                  ${c.note ? `<div class="tcc-note">${esc(c.note)}</div>` : ''}
                  <div class="tcc-foot">
                    ${c.price && c.price !== c.badge ? `<span class="tcc-price">${esc(c.price)}</span>` : ''}
                    ${c.url ? `<a class="tcc-link" href="${esc(c.url)}"${EXT_LINK_ATTRS}>예매처 ↗</a>` : ''}
                    <button type="button" class="tcc-pick${active ? ' is-active' : ''}" data-trip-act="pick-candidate" data-cand-id="${esc(c.id)}" ${active ? 'disabled' : ''}>${active ? '✓ 선택됨' : '이 편 선택'}</button>
                  </div>
                </div>
              </div>
            </li>`;
            }).join('')}
          </ul>
        </div>`;
  }

  function applyTransitCandidate(trip, candId) {
    const list = normalizeTransitCandidates(trip.transitCandidates);
    const c = list.find((x) => x.id === candId);
    if (!c) { toast('선택한 후보를 찾을 수 없어요'); return; }
    const cur = getTransit(trip) || emptyTransit();
    const times = candidateTimes(c);
    const mode = candidateModeKey(c, trip) || cur.mode || '';
    const ref = c.ref || c.title;
    const memoParts = [];
    if (c.badge && c.badge !== '추천' && c.badge !== c.price) memoParts.push(c.badge);
    if (c.price && c.price !== c.badge) memoParts.push(c.price);
    if (c.schedule) memoParts.push(c.schedule);
    if (c.note) memoParts.push(c.note);
    const memo = c.memo || memoParts.filter(Boolean).join(' · ');
    const origin = cur.origin || c.origin || (state.draft && state.draft.origin) || '';
    trip.transit = normalizeTransit({
      origin,
      mode,
      departTime: times.departTime || cur.departTime || '',
      returnTime: times.returnTime || cur.returnTime || '',
      ref,
      memo
    }) || emptyTransit();
    if (!Array.isArray(trip.bookings)) trip.bookings = [];
    const priceDigits = costNumber(c.price) || costNumber(c.badge);
    const existing = trip.bookings.find((b) => b && b.type === 'transit' && b.candId === c.id)
      || trip.bookings.find((b) => b && b.type === 'transit' && b.candId)
      || trip.bookings.find((b) => b && b.type === 'transit' && b.title && c.title && b.title === c.title);
    const bookingPatch = {
      type: 'transit',
      title: c.title || '교통편',
      cost: priceDigits ? String(priceDigits) : (existing ? existing.cost || '' : ''),
      url: c.url || (existing ? existing.url || '' : ''),
      memo: c.note || c.memo || c.schedule || (existing ? existing.memo || '' : ''),
      candId: c.id
    };
    if (existing) Object.assign(existing, bookingPatch);
    else trip.bookings.push(Object.assign({ id: uid(), ref: c.ref || '', status: 'todo', createdAt: Date.now() }, bookingPatch));
    save(); renderTrip();
    toast('교통편을 적용했어요!');
  }

  function renderTrip() {
    const trip = getTrip();
    if (!trip) {
      $('#trip-hero').innerHTML = `
        <div class="empty-state">
          <div class="big">🧭</div>
          <h2>아직 만든 여행이 없어요</h2>
          <p>목적지를 고르면 동선까지 정리한<br>하루 코스를 바로 만들어 드릴게요.</p>
          <button type="button" class="btn-primary" style="max-width:240px;margin:0 auto" id="goto-home">여행 만들기</button>
        </div>`;
      $('#day-tabs').innerHTML = '';
      $('#trip-body').innerHTML = '';
      const go = $('#goto-home');
      if (go) go.addEventListener('click', () => navigate('home'));
      return;
    }

    const total = trip.days.reduce((s, d) => s + d.spots.length, 0);
    const visited = trip.days.reduce((s, d) => s + d.spots.filter((x) => x.visited).length, 0);
    const pct = total ? Math.round((visited / total) * 100) : 0;
    const totalCost = tripCostTotal(trip);
    const dd = ddayInfo(trip);
    const styleLabel = (window.TRAVEL_STYLES.find((s) => s.key === trip.style) || {}).label || '';
    ensureBaseCoords(trip);
    const baseB = trip.base && trip.base.name ? trip.base : null;
    const baseSubParts = [];
    if (baseB) {
      if (baseB.addr) baseSubParts.push(baseB.addr);
      if (baseB.checkin) baseSubParts.push(`체크인 ${baseB.checkin}`);
      if (baseB.label) baseSubParts.push(`📍 ${baseB.label}`);
      if (!baseSubParts.length) baseSubParts.push('숙소 기준으로 첫 코스 길찾기를 바로 열 수 있어요');
    } else baseSubParts.push('숙소를 기준으로 첫 코스 길찾기를 바로 열 수 있어요');
    const baseSub = baseSubParts.join(' · ');

    $('#trip-hero').innerHTML = `
      <div class="trip-hero">
        <div class="th-top">
          <div>
            <p class="th-eyebrow">${esc(trip.emoji)} ${trip.days.length} DAYS · ${esc(styleLabel)}</p>
            <h1>${esc(trip.destination)}</h1>
            <p class="th-dates">${fmtDate(trip.startDate)} → ${fmtDate(trip.endDate)}</p>
          </div>
          <div class="th-dday"><b>${esc(dd.label)}</b><span>${dd.done ? 'TRIP' : 'COUNTDOWN'}</span></div>
        </div>
        <div class="th-stats">
          <span><b>${total}</b>곳 코스</span>
          <span><b>${visited}</b>곳 방문</span>
          <span><b>${trip.bookings.filter((b) => b.status === 'done').length}</b>건 예약 체크</span>
        </div>
        <div class="th-progress-row">
          <span class="th-progress-label">${visited}/${total} 방문 완료</span>
          <div class="th-progress" role="progressbar" aria-label="방문 진행률" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
          <span class="th-progress-pct">${pct}%</span>
        </div>
        <div class="th-budget">💰 총 입력 경비 <b>${wonExact(totalCost)}</b></div>
        <div class="th-actions">
          <button type="button" class="th-btn" data-trip-act="regen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/></svg>
            일정 다시 짜기
          </button>
          <button type="button" class="th-btn" data-trip-act="share">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>
            일정 공유
          </button>
          <button type="button" class="th-btn" data-trip-act="delete">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
            삭제
          </button>
        </div>
      </div>
      ${renderTransitCard(trip)}
      <div class="base-card">
        <div class="bc-icon" aria-hidden="true">🏨</div>
        <div class="bc-body">
          <div class="bc-title">${trip.base && trip.base.name ? esc(trip.base.name) : '숙소를 등록해 보세요'}</div>
          <div class="bc-sub">${esc(baseSub)}</div>
        </div>
        <div class="bc-actions">
          <button type="button" class="bc-btn bc-btn-reopt" data-trip-act="reopt">🔄 동선 다시 맞추기</button>
          <button type="button" class="bc-btn" data-trip-act="base">${trip.base && trip.base.name ? '변경' : '등록'}</button>
        </div>
      </div>`;

    const tabs = [`<button type="button" class="day-tab" role="tab" data-day-tab="all" aria-selected="${dayFilter === 'all'}"><b>전체</b><span>${trip.days.length}일</span></button>`]
      .concat(trip.days.map((d, i) =>
        `<button type="button" class="day-tab" role="tab" data-day-tab="${d.id}" aria-selected="${dayFilter === d.id}">
          <b>D${i + 1}</b><span>${parseISO(d.date).getMonth() + 1}/${parseISO(d.date).getDate()}</span>
        </button>`));
    $('#day-tabs').innerHTML = tabs.join('');

    const days = dayFilter === 'all' ? trip.days : trip.days.filter((d) => d.id === dayFilter);
    $('#trip-body').innerHTML = days.map((d) => renderDay(trip, d)).join('') + renderTripFoot(trip);
  }

  function computeSchedule(spots, startMin) {
    let cur = startMin;
    return spots.map((s, i) => {
      const t = cur;
      cur += (Number(s.min) || 60);
      if (i < spots.length - 1) cur += travelMin(s, spots[i + 1]);
      return t;
    });
  }

  /* 일자별 시간표 — 1일차 체크인 시간은 표시상 대기 시간만 반영하고 순서는 절대 바꾸지 않음 */
  function computeDayTimes(trip, day, idx) {
    const spots = (day && Array.isArray(day.spots)) ? day.spots : [];
    const startMin = dayStartMin(day, idx);
    const normal = computeSchedule(spots, startMin);
    const base = trip && trip.base ? trip.base : null;
    const checkinMin = (idx === 0 && base && base.name) ? parseTimeMin(base.checkin) : null;
    const hotel = checkinMin != null ? baseAnchor(trip) : null;
    if (checkinMin == null || !hotel) return { times: normal, startMin, checkinMin: null, checkinAt: null };
    let k;
    const raw = trip.checkinSplit;
    if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
      k = clamp(Math.round(Number(raw)), 0, spots.length);
    } else {
      k = 0;
      spots.forEach((s, i) => { if (normal[i] + (Number(s.min) || 60) <= checkinMin) k = i + 1; });
    }
    const times = [];
    let cur = startMin;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (i > 0) cur += travelMin(spots[i - 1], s);
      if (i === k) cur = Math.max(cur, checkinMin + travelMin(hotel, s));
      times.push(cur);
      cur += (Number(s.min) || 60);
    }
    return { times, startMin, checkinMin, checkinAt: k, hotel };
  }

  function renderDay(trip, day) {
    const idx = trip.days.indexOf(day);
    const startMin = dayStartMin(day, idx);
    const sched = computeDayTimes(trip, day, idx);
    const times = sched.times;
    const baseFirst = trip.base && trip.base.name ? day.spots[0] : null;
    const dayTotal = day.spots.length;
    const dayVisited = day.spots.filter((s) => s.visited).length;
    const dayPct = dayTotal ? Math.round((dayVisited / dayTotal) * 100) : 0;

    const spotCards = day.spots.map((spot, i) => {
      const next = day.spots[i + 1] || null;
      const dist = next ? haversine(spot, next) : 0;
      const mins = next ? travelMin(spot, next) : 0;
      const farModeLabel = (trip.transit && trip.transit.mode === 'car') || trip.destKey === 'jeju' ? '차량' : '차·대중교통';
      const moveLabel = next
        ? (dist && dist < 1300
          ? `도보 ${mins}분 · 약 ${dist < 1000 ? Math.round(dist / 10) * 10 + 'm' : (dist / 1000).toFixed(1) + 'km'}`
          : `${farModeLabel} ${mins}분${dist ? ` · 약 ${(dist / 1000).toFixed(1)}km` : ''}`)
        : '';
      const tags = (spot.tags || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join('')
        + (spot.placeholder ? '<span class="tag tag-muted">찾아서 채우기</span>' : '');
      return `<div class="spot" data-spot="${spot.id}" data-day="${day.id}">
        <span class="spot-time">${fmtTime(times[i])}</span>
        <span class="spot-dot" aria-hidden="true"></span>
        <article class="spot-card ${spot.visited ? 'is-visited' : ''}">
          <div class="spot-top">
            <span class="spot-cat" data-cat="${esc(spot.cat)}" aria-hidden="true">${catIcon(spot.cat)}</span>
            <div class="spot-title">
              <h3><button type="button" class="spot-name-btn" data-act="detail" style="border:0;background:none;padding:0;text-align:left;font:inherit;color:inherit">${esc(spot.name)}</button></h3>
              <p class="spot-meta">${esc(spot.cat)} · ${spot.min || 60}분${next ? ' · 다음 ' + esc(moveLabel) : ''}</p>
            </div>
            <button type="button" class="spot-more" data-act="more" aria-label="${esc(spot.name)} 더보기">⋯</button>
            <div class="spot-reorder" role="group" aria-label="${esc(spot.name)} 순서 변경">
              <button type="button" class="spot-move-btn" data-act="move-up" aria-label="${esc(spot.name)} 위로 이동" title="위로 이동" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="spot-move-btn" data-act="move-down" aria-label="${esc(spot.name)} 아래로 이동" title="아래로 이동" ${i === day.spots.length - 1 ? 'disabled' : ''}>↓</button>
            </div>
          </div>
          ${tags ? `<div class="spot-tags">${tags}</div>` : ''}
          ${spot.tip ? `<p class="spot-tip">${esc(spot.tip)}</p>` : ''}
          ${spot.memo ? `<p class="spot-memo">${esc(spot.memo)}</p>` : ''}
          <div class="spot-actions">
            <button type="button" class="act" data-act="map">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>
              지도
            </button>
            ${next ? `<button type="button" class="act" data-act="route">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19h5a4 4 0 0 0 0-8h-3a4 4 0 0 1 0-8H15"/></svg>
              길찾기
            </button>` : `<button type="button" class="act" data-act="map">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12h16M13 5l7 7-7 7"/></svg>
              주변
            </button>`}
            <button type="button" class="act ${spot.visited ? 'is-on' : ''}" data-act="visit">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>
              ${spot.visited ? '방문함' : '방문'}
            </button>
            <button type="button" class="act" data-act="memo">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8M8 12h5"/></svg>
              메모
            </button>
          </div>
        </article>
      </div>`;
    });
    const checkinMarker = sched.checkinMin != null && trip.base ? `
      <div class="checkin-marker" data-checkin-marker="1">
        <span class="spot-time checkin-time">${fmtTime(sched.checkinMin)}</span>
        <span class="checkin-dot" aria-hidden="true">🏨</span>
        <div class="checkin-card">
          <b>🏨 체크인 예정 (${esc(trip.base.checkin)})</b>
          <span>${esc(trip.base.name || '숙소')}${trip.base.addr ? ' · ' + esc(trip.base.addr) : ''}</span>
        </div>
      </div>` : '';
    if (checkinMarker) spotCards.splice(clamp(sched.checkinAt == null ? day.spots.length : sched.checkinAt, 0, day.spots.length), 0, checkinMarker);
    const spots = spotCards.join('');

    const baseRoute = baseFirst ? `
      <div class="base-route" style="margin-bottom:9px;padding-left:2px">
        <button type="button" class="act solid" data-act="base-route" data-day="${day.id}" style="width:100%;justify-content:flex-start;gap:6px">
          <span aria-hidden="true">🏨</span> 숙소 → ${esc(baseFirst.name)} 길찾기
        </button>
      </div>` : '';

    return `<section class="day-block" data-day-block="${day.id}">
      <div class="day-head">
        <div class="day-head-main">
          <span class="num">Day ${idx + 1}</span>
          <span class="date">${fmtDate(day.date)}</span>
          <button type="button" class="day-start-pill" data-act="day-start" data-day="${day.id}" aria-label="Day ${idx + 1} 시작 시각 변경, 현재 ${padTime(startMin)} 시작">🕒 ${padTime(startMin)} 시작</button>
          <button type="button" class="day-map-btn" data-act="day-map" data-day="${day.id}" aria-label="Day ${idx + 1} ${esc(day.area)} 코스 지도 보기">🗺️ 코스 지도</button>
          <span class="area">${esc(day.area)}</span>
        </div>
        <div class="day-progress${dayTotal && dayVisited === dayTotal ? ' is-complete' : ''}" role="progressbar" aria-label="Day ${idx + 1} 방문 진행률" aria-valuenow="${dayPct}" aria-valuemin="0" aria-valuemax="100">
          <span class="dp-text">${dayVisited}/${dayTotal} 방문 완료</span>
          <span class="dp-bar" aria-hidden="true"><i style="width:${dayPct}%"></i></span>
          <span class="dp-pct">${dayPct}%</span>
        </div>
      </div>
      <div class="timeline">
        ${baseRoute}
        ${spots || '<p class="book-empty">아직 장소가 없어요. 아래에서 추가해 보세요.</p>'}
        <div class="day-foot">
          <button type="button" class="act solid" data-act="add-spot" data-day="${day.id}">＋ 장소 추가</button>
          <button type="button" class="act" data-act="sns" data-day="${day.id}">🔎 SNS 인기 장소 찾기</button>
        </div>
      </div>
    </section>`;
  }

  /* ---------------- 일자별 코스 지도 ---------------- */
  let dayMapSvgSeq = 0;
  function dayMapData(trip, day) {
    const idx = trip.days.indexOf(day);
    const sched = computeDayTimes(trip, day, idx);
    const startMin = sched.startMin;
    const times = sched.times;
    const pts = [];
    day.spots.forEach((spot, i) => {
      if (!spotHasCoords(spot)) return;
      const lat = Number(spot.lat), lng = Number(spot.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
      pts.push({
        spot, spotIndex: i, num: pts.length + 1, lat, lng,
        time: fmtTime(times[i] == null ? startMin : times[i]),
        name: spot.name || '이름 없는 장소', cat: spot.cat || '장소'
      });
    });
    const hb = baseAnchor(trip);
    let hotel = null, hotelTarget = null;
    if (hb) {
      hotel = { lat: hb.lat, lng: hb.lng, name: (trip.base && trip.base.name) || hb.name || '숙소', label: hb.label || '' };
      if (pts.length) {
        if (idx === 0) {
          const at = sched.checkinAt == null ? pts.length : sched.checkinAt;
          hotelTarget = pts.find((p) => p.spotIndex >= at) || null;
        } else {
          hotelTarget = pts[0];
        }
      }
    }
    return { idx, dayNum: idx + 1, startMin, times, pts, hotel, hotelTarget, checkinAt: sched.checkinAt, checkinMin: sched.checkinMin };
  }

  function dayMapGoogleUrl(pts) {
    return 'https://www.google.com/maps/dir/' + pts.map((p) => `${p.lat},${p.lng}`).join('/');
  }

  function dayMapSvg(pts, label, hotel, hotelTarget) {
    const W = 340, H = 226, PAD = 34;
    const gid = `dm-grid-${++dayMapSvgSeq}`;
    const allGeo = hotel ? pts.concat([hotel]) : pts;
    const lats = allGeo.map((p) => p.lat), lngs = allGeo.map((p) => p.lng);
    const minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
    const minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
    const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180) || 1;
    const spanX = Math.abs((maxLng - minLng) * kx), spanY = Math.abs(maxLat - minLat);
    const innerW = W - PAD * 2, innerH = H - PAD * 2;
    const scales = [];
    if (spanX > 1e-9) scales.push(innerW / spanX);
    if (spanY > 1e-9) scales.push(innerH / spanY);
    const sc = scales.length ? Math.min.apply(null, scales) : 1;
    const cLng = (minLng + maxLng) / 2, cLat = (minLat + maxLat) / 2;
    const toXY = (p) => ({
      x: W / 2 + (p.lng - cLng) * kx * sc,
      y: H / 2 - (p.lat - cLat) * sc
    });
    const xy = pts.map((p) => Object.assign({ p }, toXY(p)));
    const px = (n) => Math.round(n * 10) / 10;
    const linePts = xy.map((q) => `${px(q.x)},${px(q.y)}`).join(' ');
    const route = xy.length > 1
      ? `<polyline class="dm-route-under" points="${linePts}" fill="none" stroke="#FBF5EA" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/>`
        + `<polyline class="dm-route-line" points="${linePts}" fill="none" stroke="#C05F3C" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 5" opacity=".9"/>`
      : '';
    const pins = xy.map((q, i) => {
      const p = q.p;
      return `<g class="dm-pin" data-day-map-stop="${i}" tabindex="0" role="button" aria-label="${p.num}. ${esc(p.name)} · ${esc(p.time)} · ${esc(p.cat)}">
          <circle class="dm-pin-halo" cx="${px(q.x)}" cy="${px(q.y)}" r="16" fill="transparent"/>
          <circle class="dm-pin-dot" cx="${px(q.x)}" cy="${px(q.y)}" r="12" fill="#C05F3C" stroke="#FFF8EE" stroke-width="2.5"/>
          <text class="dm-pin-num" x="${px(q.x)}" y="${px(q.y)}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="800" fill="#FFF8EE">${p.num}</text>
          <title>${p.num}. ${esc(p.name)} · ${esc(p.time)} · ${esc(p.cat)}</title>
        </g>`;
    }).join('');
    let hotelLink = '', hotelPin = '';
    if (hotel) {
      const h = toXY(hotel);
      const hx = px(h.x), hy = px(h.y);
      if (hotelTarget && !(Math.abs(hotelTarget.lat - hotel.lat) < 1e-9 && Math.abs(hotelTarget.lng - hotel.lng) < 1e-9)) {
        const t = toXY(hotelTarget);
        hotelLink = `<line class="dm-hotel-link" x1="${hx}" y1="${hy}" x2="${px(t.x)}" y2="${px(t.y)}" stroke="#5B7F8C" stroke-width="1.7" stroke-dasharray="3 4" stroke-linecap="round" opacity=".7"/>`;
      }
      const lx = px(clamp(h.x, 66, W - 66));
      const ly = px(clamp(h.y - 20, 14, H - 14));
      hotelPin = `<g class="dm-hotel-pin" aria-label="🏨 ${esc(hotel.name)}">
          <title>🏨 ${esc(hotel.name)}</title>
          <rect x="${px(h.x - 12)}" y="${px(h.y - 12)}" width="24" height="24" rx="8" fill="#5B7F8C" stroke="#FFF8EE" stroke-width="2.5"/>
          <text x="${hx}" y="${hy}" text-anchor="middle" dominant-baseline="central" font-size="12.5">🏨</text>
          <text class="dm-hotel-label" x="${lx}" y="${ly}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#3F5560">🏨 ${esc(hotel.name)}</text>
        </g>`;
    }
    return `<svg class="day-map-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
        <defs>
          <pattern id="${gid}" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M 28 0 L 0 0 0 28" fill="none" stroke="rgba(42,33,28,.07)" stroke-width="1"/>
          </pattern>
        </defs>
        <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="#FBF5EA"/>
        <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="url(#${gid})" stroke="rgba(192,95,60,.18)" stroke-width="1.5"/>
        <g class="dm-compass" transform="translate(${W - 26}, 26)" aria-hidden="true">
          <circle r="14" fill="#FFFDF8" stroke="rgba(42,33,28,.14)" stroke-width="1"/>
          <path d="M0 -9 L4.2 2.5 L0 -0.4 L-4.2 2.5 Z" fill="#2A211C"/>
          <text y="10.5" text-anchor="middle" font-size="6.5" font-weight="800" fill="#6C5A4E">N</text>
        </g>
        ${route}
        ${hotelLink}
        ${pins}
        ${hotelPin}
      </svg>`;
  }

  function dayMapChips(pts) {
    return pts.map((p, i) => `<button type="button" class="day-map-chip" data-day-map-stop="${i}" aria-pressed="${i === 0}"><span class="dm-chip-n">${p.num}.</span> ${esc(p.name)}</button>`).join('');
  }

  function dayMapEmptyHtml(title, closeBtn) {
    return `
      <div class="modal-head">
        <div><h2>${esc(title)}</h2><p class="modal-sub">좌표가 있는 장소가 아직 없어요.<br>장소를 추가하거나 위치를 확인하면 이 날의 코스 지도를 보여드릴게요.</p></div>
        ${closeBtn}
      </div>
      <div class="day-map-empty"><span aria-hidden="true">🗺️</span><p>지도에 표시할 수 있는 장소가 없습니다.</p></div>
      <div class="form-actions"><button type="button" class="btn-secondary" data-close style="flex:1">닫기</button></div>`;
  }

  let leafletLoadPromise = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletLoadPromise) return leafletLoadPromise;
    leafletLoadPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-daymap-leaflet]')) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        css.setAttribute('data-daymap-leaflet', '1');
        document.head.appendChild(css);
      }
      let settled = false;
      let timer = null;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ok && window.L) resolve(window.L);
        else {
          leafletLoadPromise = null;
          const bad = document.querySelector('script[data-daymap-leaflet]');
          if (bad) bad.remove();
          reject(new Error('leaflet-unavailable'));
        }
      };
      timer = setTimeout(() => done(false), 5000);
      const existing = document.querySelector('script[data-daymap-leaflet]');
      if (existing) {
        existing.addEventListener('load', () => done(true));
        existing.addEventListener('error', () => done(false));
      } else {
        const s = document.createElement('script');
        s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        s.async = true;
        s.setAttribute('data-daymap-leaflet', '1');
        s.addEventListener('load', () => done(true));
        s.addEventListener('error', () => done(false));
        document.head.appendChild(s);
      }
    });
    return leafletLoadPromise;
  }

  function openDayMapModal(trip, day) {
    const info = dayMapData(trip, day);
    const dayNum = info.dayNum, pts = info.pts, hotel = info.hotel, hotelTarget = info.hotelTarget;
    const title = `Day ${dayNum} · ${day.area} 코스 지도`;
    const closeBtn = '<button type="button" class="close-x" data-close aria-label="닫기">✕</button>';
    if (!pts.length) { openModal(dayMapEmptyHtml(title, closeBtn)); return; }
    const url = dayMapGoogleUrl(pts);
    const sub = `방문 순서대로 ${pts.length}곳을 이었어요 · 번호를 누르면 장소 정보가 보여요` + (hotel ? ` · 🏨 ${esc(hotel.name)} 숙소 위치 포함` : '');
    const note = pts.length > 10 ? '<p class="day-map-note">구글 지도는 한 번에 약 10곳까지 순서대로 이어 줘요.</p>' : '';
    const first = pts[0];
    openModal(`
      <div class="modal-head">
        <div><h2>${esc(title)}</h2><p class="modal-sub">${esc(sub)}</p></div>
        ${closeBtn}
      </div>
      <div class="day-map-body">
        <div class="day-map-leaflet" id="day-map-leaflet" hidden></div>
        <div class="day-map-svgwrap" id="day-map-fallback">${dayMapSvg(pts, title + ' 경로 도식도', hotel, hotelTarget)}</div>
        <p class="day-map-status" id="day-map-status" role="status">온라인 지도를 불러오는 중이에요…</p>
        ${hotel ? `<p class="day-map-hotel-line" id="day-map-hotel-line">🏨 ${esc(hotel.name)}${trip.base && trip.base.checkin ? ' · 체크인 ' + esc(trip.base.checkin) : ''} 숙소 위치도 함께 표시했어요</p>` : ''}
        <p class="day-map-selected" id="day-map-selected" aria-live="polite">${first.num}. ${esc(first.name)} · ${esc(first.time)} · ${esc(first.cat)}</p>
        <div class="day-map-stops" id="day-map-stops" role="group" aria-label="방문 순서">${dayMapChips(pts)}</div>
        <a class="btn-primary day-map-google" id="day-map-google" href="${esc(url)}"${EXT_LINK_ATTRS}>구글 지도로 전체 경로 열기 ↗</a>
        ${note}
      </div>`, (root) => {
      root.classList.add('modal-daymap');
      const fallbackBox = $('#day-map-fallback', root);
      const leafletEl = $('#day-map-leaflet', root);
      const statusEl = $('#day-map-status', root);
      const selectedEl = $('#day-map-selected', root);
      const stopsEl = $('#day-map-stops', root);
      const chips = $$('.day-map-chip', root);
      const pins = $$('.dm-pin', root);
      let map = null;
      let markers = [];
      let active = 0;
      const setActive = (i, opts) => {
        if (!(i >= 0 && i < pts.length)) return;
        active = i;
        chips.forEach((c, j) => c.setAttribute('aria-pressed', String(j === i)));
        pins.forEach((pn, j) => pn.classList.toggle('is-active', j === i));
        markers.forEach((m, j) => {
          const el = m.getElement && m.getElement();
          const dot = el ? el.querySelector('.day-map-marker') : null;
          if (dot) dot.classList.toggle('is-active', j === i);
        });
        const p = pts[i];
        if (selectedEl) selectedEl.textContent = `${p.num}. ${p.name} · ${p.time} · ${p.cat}`;
        if (map && markers[i]) {
          if (opts && opts.popup) markers[i].openPopup();
          if (opts && opts.pan) map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15), { animate: true });
        }
      };
      if (stopsEl) stopsEl.addEventListener('click', (e) => {
        const b = e.target.closest('[data-day-map-stop]');
        if (!b) return;
        setActive(Number(b.dataset.dayMapStop), { pan: true, popup: true });
      });
      if (fallbackBox) {
        fallbackBox.addEventListener('click', (e) => {
          const g = e.target.closest('[data-day-map-stop]');
          if (g) setActive(Number(g.dataset.dayMapStop));
        });
        fallbackBox.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          const g = e.target.closest('[data-day-map-stop]');
          if (!g) return;
          e.preventDefault();
          setActive(Number(g.dataset.dayMapStop));
        });
      }
      setActive(0);

      loadLeaflet().then((L) => {
        if (!document.body.contains(leafletEl)) return;
        leafletEl.hidden = false;
        if (fallbackBox) fallbackBox.hidden = true;
        if (statusEl) statusEl.hidden = true;
        map = L.map(leafletEl, { scrollWheelZoom: false, zoomControl: true, attributionControl: true });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
        }).addTo(map);
        const latlngs = pts.map((p) => [p.lat, p.lng]);
        if (latlngs.length > 1) {
          L.polyline(latlngs, { color: '#FFF8EE', weight: 7, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(map);
          L.polyline(latlngs, { color: '#C05F3C', weight: 4, opacity: 0.92, dashArray: '9 8', lineCap: 'round', lineJoin: 'round' }).addTo(map);
        }
        markers = pts.map((p, i) => {
          const icon = L.divIcon({
            className: 'day-map-leaflet-icon',
            html: `<span class="day-map-marker${i === active ? ' is-active' : ''}">${p.num}</span>`,
            iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -16]
          });
          const marker = L.marker([p.lat, p.lng], { icon, title: `${p.num}. ${p.name}`, keyboard: true }).addTo(map);
          marker.bindPopup(`<div class="day-map-pop"><b>${p.num}. ${esc(p.name)}</b><span>${esc(p.time)} · ${esc(p.cat)}</span></div>`);
          marker.on('click', () => setActive(i));
          return marker;
        });
        if (hotel) {
          if (hotelTarget) {
            L.polyline([[hotel.lat, hotel.lng], [hotelTarget.lat, hotelTarget.lng]], {
              className: 'day-map-leaflet-hotel-link',
              color: '#5B7F8C', weight: 2, opacity: 0.7, dashArray: '3 6', lineCap: 'round'
            }).addTo(map);
          }
          const hIcon = L.divIcon({
            className: 'day-map-leaflet-hotel-icon',
            html: `<span class="day-map-hotel-marker" aria-hidden="true">🏨</span>`,
            iconSize: [32, 32], iconAnchor: [16, 16], popupAnchor: [0, -17]
          });
          const hMarker = L.marker([hotel.lat, hotel.lng], { icon: hIcon, title: `🏨 ${hotel.name}`, keyboard: true }).addTo(map);
          hMarker.bindPopup(`<div class="day-map-pop"><b>🏨 ${esc(hotel.name)}</b><span>${esc(trip.base && trip.base.checkin ? '체크인 ' + trip.base.checkin : (hotel.label || '숙소'))}</span></div>`);
        }
        const boundsPts = hotel ? latlngs.concat([[hotel.lat, hotel.lng]]) : latlngs;
        if (boundsPts.length > 1) map.fitBounds(L.latLngBounds(boundsPts), { padding: [38, 38], maxZoom: 16 });
        else map.setView(boundsPts[0], 15);
        setTimeout(() => { try { map.invalidateSize(); } catch (e) {} }, 80);
      }).catch(() => {
        if (!document.body.contains(leafletEl)) return;
        leafletEl.hidden = true;
        if (fallbackBox) fallbackBox.hidden = false;
        if (statusEl) { statusEl.hidden = false; statusEl.textContent = '온라인 지도를 불러오지 못해 경로 도식으로 보여드려요.'; }
      });
    });
  }

  function openDayStartModal(trip, day) {
    const idx = trip.days.indexOf(day);
    const cur = dayStartMin(day, idx);
    const dayNum = idx + 1;
    openModal(`
      <div class="modal-head">
        <div><h2>Day ${dayNum} 시작 시각</h2><p class="modal-sub">${esc(fmtDate(day.date))} · ${esc(day.area)}<br>시작 시각을 바꾸면 이 날의 모든 장소 시간이 다시 계산돼요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="day-start-form" autocomplete="off">
        <div class="field">
          <label for="day-start-input">시작 시각</label>
          <input type="time" id="day-start-input" value="${padTime(cur)}" step="300">
        </div>
        <div class="field">
          <label>빠른 선택</label>
          <div class="chip-row day-start-presets" id="day-start-presets" role="group" aria-label="빠른 시각 선택">
            ${DAY_START_PRESETS.map((m) => `<button type="button" class="style-chip" data-start-preset="${m}" aria-pressed="${m === cur}">${padTime(m)}</button>`).join('')}
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">적용</button>
        </div>
      </form>`, (root) => {
      const input = $('#day-start-input', root);
      const paintPresets = () => {
        const val = input ? parseTimeMin(input.value) : null;
        $$('[data-start-preset]', root).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.startPreset) === val)));
      };
      const presets = $('#day-start-presets', root);
      if (presets) presets.addEventListener('click', (e) => {
        const b = e.target.closest('[data-start-preset]');
        if (!b || !input) return;
        input.value = padTime(Number(b.dataset.startPreset));
        paintPresets();
      });
      if (input) input.addEventListener('input', paintPresets);
      $('#day-start-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const mins = parseTimeMin(input ? input.value : '');
        if (mins == null) { toast('시작 시각을 선택해 주세요'); return; }
        applyDayStart(trip, day, mins);
      });
    });
  }

  function applyDayStart(trip, day, mins) {
    const idx = trip.days.indexOf(day);
    const oldTr = getTransit(trip);
    const oldRec = oldTr && oldTr.origin ? recommendTransit(oldTr.origin, trip.destKey, trip.destination, trip.days) : null;
    day.startMin = Math.round(mins);
    if (oldTr && oldTr.origin) {
      const newRec = recommendTransit(oldTr.origin, trip.destKey, trip.destination, trip.days);
      if (oldRec && oldRec.ok && newRec && newRec.ok) {
        if (oldTr.returnTime && oldTr.returnTime === oldRec.returnTime && newRec.returnTime !== oldRec.returnTime) oldTr.returnTime = newRec.returnTime;
        if (oldTr.departTime && oldTr.departTime === oldRec.departTime && newRec.departTime !== oldRec.departTime) oldTr.departTime = newRec.departTime;
        trip.transit = normalizeTransit(oldTr);
      }
    }
    save(); closeOverlays(); renderTrip();
    toast(`Day ${idx + 1} 시작 시각을 ${padTime(mins)}로 바꿨어요`);
  }

  function renderTripFoot(trip) {
    return `<div class="book-cta">
      <button type="button" class="btn-secondary" style="width:100%" data-trip-act="bookings">숙소 · 교통 · 식당 예약 관리하기 →</button>
    </div>`;
  }

  /* ---------------- 일정 이벤트 ---------------- */
  function findSpot(dayId, spotId) {
    const trip = getTrip(); if (!trip) return {};
    const day = trip.days.find((d) => d.id === dayId);
    if (!day) return {};
    return { trip, day, spot: day.spots.find((s) => s.id === spotId) };
  }

  function tripBodyClick(e) {
    const trip = getTrip();
    if (!trip) return;
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    const dayId = actEl.dataset.day;
    const spotEl = e.target.closest('[data-spot]');
    const spotId = spotEl ? spotEl.dataset.spot : null;
    const ctx = spotId ? findSpot(dayId || (spotEl && spotEl.dataset.day), spotId) : {};

    if (act === 'add-spot') return openSpotForm(dayId);
    if (act === 'day-map') {
      const day = trip.days.find((d) => d.id === dayId);
      if (day) return openDayMapModal(trip, day);
      return;
    }
    if (act === 'day-start') {
      const day = trip.days.find((d) => d.id === dayId);
      if (day) return openDayStartModal(trip, day);
      return;
    }
    if (act === 'sns') {
      const day = trip.days.find((d) => d.id === dayId);
      return openSnsSheet(trip, day);
    }
    if (act === 'base-route') {
      const day = trip.days.find((d) => d.id === dayId);
      if (!day || !day.spots.length) return;
      return openRouteSheet({ name: trip.base.name, lat: null, lng: null }, day.spots[0], trip);
    }
    if (act === 'move-up' || act === 'move-down') {
      if (!ctx.spot) return;
      return moveSpot(ctx.day, ctx.spot, act === 'move-up' ? -1 : 1);
    }
    if (!ctx.spot) return;

    if (act === 'detail' || act === 'more') return openSpotActions(ctx.day, ctx.spot);
    if (act === 'visit') {
      ctx.spot.visited = !ctx.spot.visited;
      save(); renderTrip();
      toast(ctx.spot.visited ? `방문 완료 · ${ctx.spot.name}` : '방문 표시를 해제했어요');
      return;
    }
    if (act === 'memo') return openMemoForm(ctx.day, ctx.spot);
    if (act === 'map') return openMapSheet(ctx.spot, trip);
    if (act === 'route') {
      const next = ctx.day.spots[ctx.day.spots.indexOf(ctx.spot) + 1];
      if (!next) return toast('다음 장소가 없어요');
      return openRouteSheet(ctx.spot, next, trip);
    }
  }

  function renderTripEvents() {
    const body = $('#trip-body');
    body.addEventListener('click', tripBodyClick);
    body.addEventListener('click', tripActClick);
    $('#day-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-day-tab]');
      if (!b) return;
      dayFilter = b.dataset.dayTab;
      renderTrip();
      const active = $('.day-tab[aria-selected="true"]');
      if (active) active.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'auto' });
    });
    $('#trip-hero').addEventListener('click', tripActClick);
  }

  function tripActClick(e) {
    const b = e.target.closest('[data-trip-act]');
    if (!b) return;
    const trip = getTrip(); if (!trip) return;
    const act = b.dataset.tripAct;
    if (act === 'regen') {
      confirmDialog({
        title: '일정을 다시 짤까요?',
        message: '지금 편집한 장소와 메모는 사라지고, 같은 조건으로 새 코스를 만들어요. 예약 정보는 그대로 남아요.',
        confirmLabel: '다시 짜기',
        onConfirm: () => {
          const fresh = buildTrip(trip.destKey, trip.destination, trip.startDate, trip.endDate, trip.style);
          fresh.id = trip.id; fresh.bookings = trip.bookings; fresh.base = trip.base; fresh.transit = trip.transit; fresh.packing = trip.packing || null; fresh.transitCandidates = Array.isArray(trip.transitCandidates) ? trip.transitCandidates.slice() : []; fresh.partySize = partySizeOf(trip); fresh.createdAt = trip.createdAt;
          state.trips = state.trips.map((t) => (t.id === trip.id ? fresh : t));
          save(); dayFilter = 'all'; renderTrip(); toast('새 코스를 만들었어요');
        }
      });
      return;
    }
    if (act === 'share') return openShareSheet(trip);
    if (act === 'delete') {
      confirmDialog({
        title: `${trip.destination} 여행을 삭제할까요?`,
        message: '코스와 예약 기록이 함께 지워지고 되돌릴 수 없어요.',
        confirmLabel: '삭제',
        danger: true,
        onConfirm: () => {
          state.trips = state.trips.filter((t) => t.id !== trip.id);
          state.activeTripId = state.trips[0] ? state.trips[0].id : null;
          save(); navigate('home'); toast('여행을 삭제했어요');
        }
      });
      return;
    }
    if (act === 'base') return openBaseForm(trip);
    if (act === 'reopt') {
      reoptimizeTripRoute(trip); // explicit quick action only
      save(); renderTrip();
      const msg = (trip.base && trip.base.name && trip.base.checkin)
        ? '숙소 위치와 체크인 시간에 맞춰 동선을 다시 짰어요!'
        : (trip.base && trip.base.name ? '숙소 위치에 맞춰 동선을 다시 짰어요!' : '출발지에 맞춰 동선을 다시 짰어요!');
      toast(msg);
      return;
    }
    if (act === 'transit') return openTransitForm(trip);
    if (act === 'transit-auto') return autoRecommendTransit(trip);
    if (act === 'pick-candidate') return applyTransitCandidate(trip, b.dataset.candId);
    if (act === 'transit-route') return openTransitRouteSheet(trip);
    if (act === 'bookings') return navigate('bookings');
  }

  /* ---------------- 장소 편집 시트 ---------------- */
  function openSpotActions(day, spot) {
    const trip = getTrip();
    const idx = day.spots.indexOf(spot);
    const rows = [
      { ico: '✏️', label: '이름·정보 수정', fn: () => openSpotForm(day.id, spot.id) },
      { ico: '📝', label: spot.memo ? '메모 수정' : '메모 추가', fn: () => openMemoForm(day, spot) },
      { ico: '⬆️', label: '위로 이동', disabled: idx === 0, fn: () => moveSpot(day, spot, -1) },
      { ico: '⬇️', label: '아래로 이동', disabled: idx === day.spots.length - 1, fn: () => moveSpot(day, spot, 1) },
      { ico: '📅', label: '다른 날로 이동', fn: () => openMoveDaySheet(day, spot) },
      { ico: spot.visited ? '↩️' : '✅', label: spot.visited ? '방문 표시 해제' : '방문 완료로 표시', fn: () => { spot.visited = !spot.visited; save(); closeOverlays(); renderTrip(); } },
      { ico: '🗺️', label: '지도에서 보기', fn: () => openMapSheet(spot, trip) },
      { ico: '🗑️', label: '장소 삭제', danger: true, fn: () => deleteSpot(day, spot) }
    ];
    openSheet(`
      <div class="sheet-head">
        <div>
          <h2>${esc(spot.name)}</h2>
          <p class="sheet-sub">${esc(spot.cat)} · ${spot.min || 60}분 · ${esc(day.area)}</p>
        </div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="action-list">
        ${rows.map((r, i) => `<button type="button" class="action-row ${r.danger ? 'danger' : ''}" data-row="${i}" ${r.disabled ? 'disabled' : ''}>
          <span class="ar-ico" aria-hidden="true">${r.ico}</span><span>${esc(r.label)}</span><span class="chev">›</span>
        </button>`).join('')}
      </div>`, (root) => {
      $$('[data-row]', root).forEach((b) => b.addEventListener('click', () => {
        const r = rows[Number(b.dataset.row)];
        closeOverlays();
        setTimeout(() => r.fn(), 60);
      }));
    });
  }

  function moveSpot(day, spot, dir) {
    const i = day.spots.indexOf(spot);
    const j = i + dir;
    if (j < 0 || j >= day.spots.length) return;
    day.spots.splice(i, 1);
    day.spots.splice(j, 0, spot);
    save(); renderTrip();
    toast(dir < 0 ? '위로 옮겼어요 · 일정 시간을 다시 계산했어요' : '아래로 옮겼어요 · 일정 시간을 다시 계산했어요');
    const btn = document.querySelector(`[data-spot="${spot.id}"] [data-act="${dir < 0 ? 'move-up' : 'move-down'}"]`);
    if (btn && !btn.disabled) btn.focus({ preventScroll: true });
    else {
      const other = document.querySelector(`[data-spot="${spot.id}"] [data-act="${dir < 0 ? 'move-down' : 'move-up'}"]`);
      if (other && !other.disabled) other.focus({ preventScroll: true });
    }
  }

  function deleteSpot(day, spot) {
    const i = day.spots.indexOf(spot);
    const removed = day.spots.splice(i, 1)[0];
    save(); renderTrip();
    toast(`${removed.name} 삭제`, {
      label: '실행취소',
      fn: () => { day.spots.splice(i, 0, removed); save(); renderTrip(); }
    });
  }

  function openMoveDaySheet(day, spot) {
    const trip = getTrip();
    openSheet(`
      <div class="sheet-head">
        <div><h2>다른 날로 이동</h2><p class="sheet-sub">${esc(spot.name)}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="action-list">
        ${trip.days.map((d, i) => `<button type="button" class="action-row" data-move-day="${d.id}" ${d.id === day.id ? 'disabled' : ''}>
          <span class="ar-ico" aria-hidden="true">${d.id === day.id ? '📍' : '📅'}</span>
          <span>Day ${i + 1} · ${fmtShort(d.date)}</span>
          <span class="chev">${d.id === day.id ? '현재' : '›'}</span>
        </button>`).join('')}
      </div>`, (root) => {
      $$('[data-move-day]', root).forEach((b) => b.addEventListener('click', () => {
        const target = trip.days.find((d) => d.id === b.dataset.moveDay);
        if (!target) return;
        day.spots = day.spots.filter((s) => s.id !== spot.id);
        target.spots.push(spot);
        save(); closeOverlays(); renderTrip();
        toast(`Day ${trip.days.indexOf(target) + 1}로 옮겼어요`);
      }));
    });
  }

  function openSpotForm(dayId, spotId) {
    const trip = getTrip(); if (!trip) return;
    const day = trip.days.find((d) => d.id === dayId) || trip.days[0];
    const spot = spotId ? day.spots.find((s) => s.id === spotId) : null;
    const isEdit = !!spot;
    openModal(`
      <div class="modal-head">
        <div><h2>${isEdit ? '장소 수정' : '장소 추가'}</h2><p class="modal-sub">${fmtShort(day.date)} · ${esc(day.area)}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="spot-form" autocomplete="off">
        <div class="field">
          <label for="sp-name">장소 이름</label>
          <input id="sp-name" type="text" required placeholder="예: 협재해변" value="${esc(spot ? spot.name : '')}">
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sp-cat">분류</label>
            <select id="sp-cat">
              ${['관광', '맛집', '카페', '해변', '야경', '체험', '시장', '쇼핑', '숙소'].map((c) => `<option value="${c}" ${spot && spot.cat === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="sp-min">예상 소요(분)</label>
            <input id="sp-min" type="number" min="5" max="480" step="5" inputmode="numeric" value="${spot ? spot.min || 60 : 60}">
          </div>
        </div>
        <div class="field">
          <label for="sp-memo">메모 (선택)</label>
          <textarea id="sp-memo" placeholder="예약 시간, 주차, 함께 갈 사람…">${esc(spot ? spot.memo || '' : '')}</textarea>
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">${isEdit ? '저장' : '추가'}</button>
        </div>
      </form>`, (root) => {
      $('#spot-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const name = $('#sp-name', root).value.trim();
        if (!name) return;
        const cat = $('#sp-cat', root).value;
        const min = clamp(Number($('#sp-min', root).value) || 60, 10, 480);
        const memo = $('#sp-memo', root).value.trim();
        if (isEdit) {
          spot.name = name; spot.cat = cat; spot.min = min; spot.memo = memo;
          if (memo) spot.tip = spot.tip || '';
        } else {
          day.spots.push({ id: uid(), name, cat, tags: [], min, lat: null, lng: null, tip: '', memo, visited: false, source: 'custom' });
        }
        save(); closeOverlays(); renderTrip();
        toast(isEdit ? '저장했어요' : `${name} 추가`);
      });
    });
  }

  function openMemoForm(day, spot) {
    openModal(`
      <div class="modal-head">
        <div><h2>메모</h2><p class="modal-sub">${esc(spot.name)}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="memo-form">
        <div class="field">
          <textarea id="memo-text" placeholder="예약 시간, 입장료, 함께 갈 사람, 준비물…" style="min-height:120px">${esc(spot.memo || '')}</textarea>
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">저장</button>
        </div>
      </form>`, (root) => {
      $('#memo-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        spot.memo = $('#memo-text', root).value.trim();
        save(); closeOverlays(); renderTrip();
        toast(spot.memo ? '메모를 저장했어요' : '메모를 지웠어요');
      });
    });
  }

  function openBaseForm(trip) {
    const base = trip.base || {};
    openModal(`
      <div class="modal-head">
        <div><h2>숙소 등록</h2><p class="modal-sub">숙소 위치와 체크인 시간으로 동선을 다시 맞춰 드려요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="base-form" autocomplete="off">
        <div class="field">
          <label for="base-name">숙소 이름</label>
          <input id="base-name" type="text" placeholder="예: 제주 오션뷰 호텔" value="${esc(base.name || '')}">
        </div>
        <div class="field">
          <label for="base-addr">주소 (선택)</label>
          <input id="base-addr" type="text" placeholder="예: 제주 제주시 중문관광로 00" value="${esc(base.addr || '')}">
        </div>
        <div class="reco-hint" id="base-geo-hint" role="status" aria-live="polite" hidden></div>
        <div class="field">
          <label for="base-checkin">체크인 (선택)</label>
          <input id="base-checkin" type="text" placeholder="예: 15:00" value="${esc(base.checkin || '')}">
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">저장</button>
        </div>
      </form>`, (root) => {
      const paintGeo = () => {
        const el = $('#base-geo-hint', root);
        if (!el) return;
        const name = $('#base-name', root).value.trim();
        const addr = $('#base-addr', root).value.trim();
        const hit = resolveLocationCoords(`${name} ${addr}`, trip.destKey);
        if (hit) { el.hidden = false; el.textContent = `📍 ${hit.label} 근처로 좌표를 잡아요`; }
        else { el.hidden = true; el.textContent = ''; }
      };
      paintGeo();
      $('#base-name', root).addEventListener('input', paintGeo);
      $('#base-addr', root).addEventListener('input', paintGeo);
      $('#base-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const name = $('#base-name', root).value.trim();
        if (!name) { toast('숙소 이름을 입력해 주세요'); return; }
        const addr = $('#base-addr', root).value.trim();
        const checkinRaw = $('#base-checkin', root).value.trim();
        const cm = parseTimeMin(checkinRaw);
        const checkin = cm != null ? fmtTime(cm) : checkinRaw;
        const prev = trip.base || {};
        const next = { name, addr, checkin };
        const hit = resolveLocationCoords(`${name} ${addr}`, trip.destKey);
        if (hit) { next.lat = hit.lat; next.lng = hit.lng; next.label = hit.label; }
        else if (spotHasCoords(prev)) {
          next.lat = Number(prev.lat); next.lng = Number(prev.lng); if (prev.label) next.label = prev.label;
        }
        trip.base = next;
        reoptimizeTripRoute(trip); // explicit hotel save only
        save(); closeOverlays(); renderTrip();
        toast('숙소 위치와 체크인 시간에 맞춰 동선을 다시 짰어요!');
      });
    });
  }

  /* ---------------- 출발지 · 교통편 등록 · 자동 추천 · 경로·예매 ---------------- */
  function autoRecommendTransit(trip) {
    const tr = getTransit(trip);
    const d = state.draft || {};
    const origin = ((tr && tr.origin) || d.origin || '').trim();
    if (!origin) {
      toast('출발지를 입력하면 최적 교통편을 추천해 드려요');
      return openTransitForm(trip, { focusOrigin: true });
    }
    const rec = recommendTransit(origin, trip.destKey, trip.destination, trip.days);
    if (!rec || !rec.ok) {
      toast(rec && rec.reason ? rec.reason : '추천할 수 없는 출발지예요');
      return openTransitForm(trip, { prefillOrigin: origin });
    }
    trip.transit = normalizeTransit({
      origin: origin,
      mode: rec.mode,
      departTime: rec.departTime,
      returnTime: rec.returnTime,
      ref: tr ? tr.ref : '',
      memo: tr ? tr.memo : ''
    });
    save(); renderTrip();
    toast(`최적 교통편은 ${rec.ico} ${rec.modeLabel} · ${rec.departTime} 출발이에요`);
  }

  function openTransitForm(trip, opts) {
    opts = opts || {};
    const tr = getTransit(trip) || emptyTransit();
    const draftOrigin = state.draft && state.draft.origin ? String(state.draft.origin).trim() : '';
    const initialOrigin = tr.origin || opts.prefillOrigin || draftOrigin || '';
    const initialRec = initialOrigin ? recommendTransit(initialOrigin, trip.destKey, trip.destination, trip.days) : null;
    const initialMode = tr.mode || (initialRec && initialRec.ok ? initialRec.mode : '');
    const initialDepart = tr.departTime || (initialRec && initialRec.ok ? initialRec.departTime : '');
    const initialReturn = tr.returnTime || (initialRec && initialRec.ok ? initialRec.returnTime : '');
    openModal(`
      <div class="modal-head">
        <div><h2>출발지 · 교통편</h2><p class="modal-sub">${esc(trip.destination)}까지 어떻게 갈지 정리해 둘게요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="tr-form" autocomplete="off">
        <div class="field">
          <label for="tr-origin">출발지</label>
          <input id="tr-origin" type="text" placeholder="예: 서울, 대전, 부산" value="${esc(initialOrigin)}">
        </div>
        <div class="reco-hint" id="tr-reco" role="status" aria-live="polite" hidden></div>
        <p class="field-label">이동 수단</p>
        <div class="chip-row" id="tr-modes" role="group" aria-label="이동 수단 선택">
          ${TRANSIT_MODES.map((m) => `<button type="button" class="style-chip mode-chip" data-tr-mode="${m.key}" aria-pressed="${initialMode === m.key}">
            <span aria-hidden="true">${m.ico}</span>${esc(m.label)}</button>`).join('')}
        </div>
        <div class="date-row" style="margin-top:14px">
          <label class="date-field"><span>가는 편 시간</span><input type="time" id="tr-depart" value="${esc(initialDepart)}"></label>
          <span class="date-arrow" aria-hidden="true">→</span>
          <label class="date-field"><span>오는 편 시간</span><input type="time" id="tr-return" value="${esc(initialReturn)}"></label>
        </div>
        <div class="field">
          <label for="tr-ref">편명 · 차량 (선택)</label>
          <input id="tr-ref" type="text" placeholder="예: KE1201 / KTX 101호 4호차" value="${esc(tr.ref)}">
        </div>
        <div class="field">
          <label for="tr-memo">메모 (선택)</label>
          <input id="tr-memo" type="text" placeholder="예: 공항 리무진 05:10 탑승" value="${esc(tr.memo)}">
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">저장</button>
        </div>
      </form>`, (root) => {
      let mode = initialMode;
      const paintModes = () => $$('[data-tr-mode]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.trMode === mode)));
      const currentReco = () => {
        const o = $('#tr-origin', root).value.trim();
        return o ? recommendTransit(o, trip.destKey, trip.destination, trip.days) : null;
      };
      const updateReco = () => {
        const el = $('#tr-reco', root);
        if (!el) return;
        const rec = currentReco();
        if (!rec) { el.hidden = true; el.innerHTML = ''; el.classList.remove('is-muted'); return; }
        el.hidden = false;
        if (rec.ok) {
          el.classList.remove('is-muted');
          el.innerHTML = `💡 ${esc(rec.why)}<br>추천 출발 ${esc(rec.departTime)} · 귀가 편 ${esc(rec.returnTime)} <button type="button" class="reco-apply" data-tr-apply>추천값 채우기</button>`;
        } else {
          el.classList.add('is-muted');
          el.textContent = `💡 ${rec.reason}`;
        }
      };
      $('#tr-origin', root).addEventListener('input', updateReco);
      $('#tr-reco', root).addEventListener('click', (e) => {
        if (!e.target.closest('[data-tr-apply]')) return;
        const rec = currentReco();
        if (!rec || !rec.ok) return;
        mode = rec.mode; paintModes();
        $('#tr-depart', root).value = rec.departTime;
        $('#tr-return', root).value = rec.returnTime;
        updateReco();
        toast(`추천값을 채웠어요 · ${rec.ico} ${rec.modeLabel}`);
      });
      $('#tr-modes', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-tr-mode]');
        if (!b) return;
        mode = mode === b.dataset.trMode ? '' : b.dataset.trMode;
        paintModes();
      });
      $('#tr-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const next = normalizeTransit({
          origin: $('#tr-origin', root).value,
          mode: mode,
          departTime: $('#tr-depart', root).value,
          returnTime: $('#tr-return', root).value,
          ref: $('#tr-ref', root).value,
          memo: $('#tr-memo', root).value
        });
        trip.transit = next;
        reoptimizeTripRoute(trip); // explicit transit modal save only
        save(); closeOverlays(); renderTrip();
        toast(next ? '출발지에 맞춰 동선을 다시 짰어요!' : '출발지·교통편을 비웠어요');
      });
      updateReco();
      if (opts.focusOrigin) { const el = $('#tr-origin', root); if (el && el.focus) { el.focus(); if (el.select) el.select(); } }
    });
  }

  function transitBookingLinks(origin, dest, mode) {
    const o = origin || '서울';
    if (mode === 'ktx') return [
      { name: '코레일 KTX', ico: '🚄', desc: 'KTX · ITX 승차권 예매', url: 'https://www.letskorail.com/' },
      { name: 'SRT', ico: '🚅', desc: 'SRT 승차권 예매', url: 'https://etk.srail.kr/' },
      { name: '네이버 기차', ico: '🟢', desc: `${o} → ${dest} 시간표`, url: `https://search.naver.com/search.naver?query=${encodeURIComponent(`${o} ${dest} 기차 시간표`)}` }
    ];
    if (mode === 'flight') return [
      { name: '네이버 항공권', ico: '✈️', desc: '국내선 · 국제선 최저가', url: 'https://flight.naver.com/' },
      { name: '스카이스캐너', ico: '🛫', desc: '항공권 가격 비교', url: 'https://www.skyscanner.co.kr/' },
      { name: '구글 항공권', ico: '🔵', desc: `${o} → ${dest} 항공편`, url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${o} to ${dest}`)}` }
    ];
    if (mode === 'bus') return [
      { name: '티머니GO', ico: '🚌', desc: '고속 · 시외버스 예매', url: 'https://www.tmoneygo.com/' },
      { name: '코버스', ico: '🎫', desc: '고속버스 예매', url: 'https://www.kobus.co.kr/' },
      { name: '네이버 버스', ico: '🟢', desc: `${o} → ${dest} 시간표`, url: `https://search.naver.com/search.naver?query=${encodeURIComponent(`${o} ${dest} 버스 시간표`)}` }
    ];
    return [
      { name: '쏘카', ico: '🚗', desc: '카셰어링 · 렌터카 예약', url: 'https://www.socar.kr/' },
      { name: '롯데렌터카', ico: '🔑', desc: '제주 · 전국 렌터카', url: 'https://www.lotterentacar.net/' },
      { name: '네이버 지도', ico: '🟢', desc: `${o} → ${dest} 자동차 경로`, url: `https://map.naver.com/p/search/${encodeURIComponent(`${o} ${dest}`)}` }
    ];
  }

  function openTransitRouteSheet(trip) {
    const tr = getTransit(trip) || emptyTransit();
    const origin = tr.origin || '출발지';
    const mode = transitMode(tr.mode);
    const travel = mode ? TRANSIT_TRAVELMODE[mode.key] : 'transit';
    const routes = routeLinks({ name: tr.origin || '출발지', lat: null, lng: null }, { name: trip.destination, lat: null, lng: null }, travel);
    const bookings = transitBookingLinks(tr.origin, trip.destination, tr.mode);
    const timeLine = [
      tr.departTime ? `가는 편 ${tr.departTime}` : '',
      tr.returnTime ? `오는 편 ${tr.returnTime}` : '',
      tr.ref || ''
    ].filter(Boolean).join(' · ');
    const rec = tr.origin ? recommendTransit(tr.origin, trip.destKey, trip.destination, trip.days) : null;
    openSheet(`
      <div class="sheet-head">
        <div>
          <h2>경로 · 예매</h2>
          <p class="sheet-sub">${esc(`${origin} → ${trip.destination}`)}${mode ? ' · ' + esc(mode.label) : ''}${timeLine ? '<br>' + esc(timeLine) : ''}</p>
        </div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <p class="sheet-group">길찾기</p>
      ${routes.map(linkRow).join('')}
      <p class="sheet-group">${esc(mode ? `${mode.label} 예매` : '예매 · 시간표')}</p>
      ${bookings.map(linkRow).join('')}
      ${rec && rec.ok ? `<div class="reco-hint" style="margin-top:12px">💡 ${esc(rec.detail)}</div>` : ''}
      ${tr.memo ? `<p class="install-note">📝 ${esc(tr.memo)}</p>` : ''}
      <p class="install-note">요금과 좌석은 예매처에서 확인해 주세요. 출발지·교통편을 등록하면 시간과 예매처가 함께 정리돼요.</p>
      <div class="form-actions">
        <button type="button" class="btn-secondary" data-close>닫기</button>
        <button type="button" class="btn-primary" id="tr-edit">출발지·교통편 수정</button>
      </div>`, (root) => {
      const edit = $('#tr-edit', root);
      if (edit) edit.addEventListener('click', () => { closeOverlays(); setTimeout(() => openTransitForm(trip), 60); });
    });
  }

  /* ---------------- 지도 / 길찾기 / SNS 시트 ---------------- */
  function linkRow(l, onClick) {
    return `<a class="map-option" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
      <span class="mo-ico" aria-hidden="true">${l.ico}</span>
      <span><b>${esc(l.name)}</b><span>${esc(l.desc)}</span></span>
      <span class="chev" aria-hidden="true">↗</span>
    </a>`;
  }

  function openMapSheet(spot, trip) {
    const links = mapLinks(spot, trip);
    openSheet(`
      <div class="sheet-head">
        <div><h2>${esc(spot.name)}</h2><p class="sheet-sub">지도 앱에서 열기</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      ${links.map(linkRow).join('')}
      <p class="install-note">앱이 설치돼 있으면 해당 지도 앱으로 바로 열려요.</p>
    `);
  }

  function openRouteSheet(from, to, trip) {
    const dist = haversine(from, to);
    const walk = travelMin(from, to);
    const desc = dist
      ? (dist < 1300 ? `약 ${dist < 1000 ? Math.round(dist / 10) * 10 + 'm' : (dist / 1000).toFixed(1) + 'km'} · 도보 ${walk}분` : `약 ${(dist / 1000).toFixed(1)}km · 차/대중교통 ${walk}분`)
      : '두 장소 사이 길찾기';
    const tr = trip && trip.transit ? trip.transit : null;
    let defMode = 'transit';
    if (dist > 0 && dist < 1300) defMode = 'walking';
    else if ((tr && tr.mode === 'car') || (trip && trip.destKey === 'jeju')) defMode = 'driving';
    const noteText = (m) => `${routeModeInfo(m).label} 기준 경로예요. 위에서 이동 수단을 바꾸면 지도 앱 길찾기 링크가 바로 바뀌어요.`;
    openSheet(`
      <div class="sheet-head">
        <div><h2>길찾기</h2><p class="sheet-sub">${esc(from.name)} → ${esc(to.name)}<br>${esc(desc)}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="chip-row route-mode-chips" id="route-modes" role="group" aria-label="이동 수단 선택">
        ${ROUTE_MODES.map((m) => `<button type="button" class="style-chip route-mode-chip" data-route-mode="${m.key}" aria-pressed="${m.key === defMode}"><span aria-hidden="true">${m.ico}</span> ${esc(m.label)}</button>`).join('')}
      </div>
      <div id="route-links">${routeLinks(from, to, defMode).map(linkRow).join('')}</div>
      <p class="install-note" id="route-note">${esc(noteText(defMode))}</p>
    `, (root) => {
      let mode = defMode;
      const paint = () => {
        $$('[data-route-mode]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.routeMode === mode)));
        const box = $('#route-links', root);
        if (box) box.innerHTML = routeLinks(from, to, mode).map(linkRow).join('');
        const note = $('#route-note', root);
        if (note) note.textContent = noteText(mode);
      };
      const chips = $('#route-modes', root);
      if (chips) chips.addEventListener('click', (e) => {
        const b = e.target.closest('[data-route-mode]');
        if (!b || b.dataset.routeMode === mode) return;
        mode = b.dataset.routeMode;
        paint();
      });
    });
  }

  function openSnsSheet(trip, day) {
    const dest = trip.destination;
    const queries = ['맛집', '가볼만한곳', '카페', '야경', '시장', '숙소'];
    openSheet(`
      <div class="sheet-head">
        <div>
          <h2>SNS 인기 장소 찾기</h2>
          <p class="sheet-sub">${day ? esc(day.area) + ' 기준으로' : esc(dest) + ' 기준으로'} 검색어를 만들어 열어 드려요.<br>찾은 곳은 "장소 추가"로 바로 넣을 수 있어요.</p>
        </div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="query-chips" id="q-chips">
        ${queries.map((q, i) => `<button type="button" class="query-chip" data-q="${esc(q)}" aria-pressed="${i === 0}">${esc(dest)} ${esc(q)}</button>`).join('')}
      </div>
      <div class="search-btn-grid" id="sns-links"></div>
      <div class="form-actions">
        <button type="button" class="btn-secondary" data-close>닫기</button>
        <button type="button" class="btn-primary" id="sns-add">직접 장소 추가</button>
      </div>`, (root) => {
      let current = queries[0];
      const paint = () => {
        $('#sns-links', root).innerHTML = snsLinks(dest, current).map((l) =>
          `<a class="search-btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
            <b>${l.ico} ${esc(l.name)}</b><span>${esc(l.desc)}</span></a>`).join('');
      };
      paint();
      $('#q-chips', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-q]');
        if (!b) return;
        current = b.dataset.q;
        $$('[data-q]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        paint();
      });
      $('#sns-add', root).addEventListener('click', () => {
        closeOverlays();
        setTimeout(() => {
          const trip2 = getTrip();
          const dayId = day ? day.id : trip2.days[0].id;
          openSpotForm(dayId);
        }, 60);
      });
    });
  }

  function openShareSheet(trip) {
    const lines = [];
    trip.days.forEach((d, i) => {
      lines.push(`Day ${i + 1} · ${fmtDate(d.date)} · ${d.area}`);
      d.spots.forEach((s, j) => lines.push(`  ${j + 1}. ${s.name} (${s.cat}, ${s.min}분)`));
      lines.push('');
    });
    const text = `[${trip.destination} ${trip.days.length}일 코스]\n${fmtDate(trip.startDate)} ~ ${fmtDate(trip.endDate)}\n\n${lines.join('\n')}`;
    openSheet(`
      <div class="sheet-head">
        <div><h2>일정 공유</h2><p class="sheet-sub">복사하기를 누르거나, 아래 텍스트를 길게 눌러 전체 선택 후 복사해 카카오톡·메시지로 보내세요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <p class="share-hint" id="share-hint">길게 눌러 전체 선택 후 복사해 주세요</p>
      <div class="field">
        <textarea id="share-text" class="share-text" style="min-height:190px;font-size:13px" readonly>${esc(text)}</textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn-secondary" data-close>닫기</button>
        <button type="button" class="btn-primary" id="copy-share">복사하기</button>
      </div>`, (root) => {
      const ta = $('#share-text', root);
      if (ta) ta.addEventListener('focus', () => { try { ta.select(); } catch (e) {} });
      $('#copy-share', root).addEventListener('click', async () => {
        const selectText = () => {
          if (!ta) return false;
          try { ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length); return true; } catch (e) { return false; }
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            toast('일정을 복사했어요');
            return;
          }
        } catch (err) { /* 클립보드 API가 막힌 환경 — 아래 선택 복사로 이어서 안내 */ }
        try {
          const selected = selectText();
          const copied = selected ? document.execCommand('copy') : false;
          if (copied) toast('일정을 복사했어요');
          else toast('길게 눌러 전체 선택 후 복사해 주세요');
        } catch (e2) {
          selectText();
          toast('길게 눌러 전체 선택 후 복사해 주세요');
        }
      });
    });
  }

  /* ============================================================
     예약 허브
     ============================================================ */
  const BOOK_TYPES = [
    { key: 'stay', label: '숙소', ico: '🏨', empty: '숙소 예약을 기록해 두면 체크인 정보를 한 번에 볼 수 있어요.' },
    { key: 'transit', label: '교통', ico: '🚄', empty: 'KTX·항공·렌터카 예약을 한 곳에 모아 두세요.' },
    { key: 'food', label: '식당', ico: '🍽️', empty: '웨이팅 맛집은 미리 예약하고 예약번호를 저장해 두세요.' }
  ];

  function providerUrl(l, trip) {
    if (l.name === '에어비앤비') return `https://www.airbnb.co.kr/s/${encodeURIComponent(trip.destination)}/homes`;
    if (l.name === '카카오맵') return `https://map.kakao.com/?q=${encodeURIComponent(trip.destination + ' 맛집')}`;
    return l.url;
  }

  let packingOpen = false;
  function renderPackingCard(trip) {
    const items = getPacking(trip);
    const done = items.filter((x) => x.checked).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    return `<section class="packing-card" id="packing-card" aria-label="여행 준비물 체크">
      <details id="packing-details" ${packingOpen ? 'open' : ''}>
        <summary class="packing-summary">
          <span class="pack-ico" aria-hidden="true">🎒</span>
          <span class="pack-title"><b>여행 준비물 체크</b><span class="pack-sub">${items.length}개 중 ${done}개 준비 완료</span></span>
          <span class="pack-count">${done}/${items.length}</span>
          <span class="pack-chev" aria-hidden="true">⌄</span>
        </summary>
        <div class="packing-body">
          <div class="pack-progress" role="progressbar" aria-label="준비물 준비율" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
          <ul class="packing-list">
            ${items.map((it) => `<li class="pack-item ${it.checked ? 'is-checked' : ''}">
              <label class="pack-label">
                <input type="checkbox" class="pack-check" data-pack-toggle="${esc(it.id)}" ${it.checked ? 'checked' : ''}>
                <span class="pack-box" aria-hidden="true"></span>
                <span class="pack-text">${esc(it.label)}</span>
              </label>
              ${it.custom ? `<button type="button" class="pack-del" data-pack-del="${esc(it.id)}" aria-label="${esc(it.label)} 삭제">✕</button>` : ''}
            </li>`).join('')}
          </ul>
          <form class="pack-add-form" id="pack-add-form" autocomplete="off">
            <input type="text" id="pack-add-input" placeholder="준비물 추가 (예: 수영복, 어댑터)" aria-label="준비물 추가" maxlength="40">
            <button type="submit" class="pack-add-btn">＋ 추가</button>
          </form>
        </div>
      </details>
    </section>`;
  }

  function bindPackingDetails() {
    const det = $('#packing-details');
    if (det) det.addEventListener('toggle', () => { packingOpen = det.open; });
  }

  function refreshPackingCard(trip) {
    const cur = $('#packing-card');
    if (!cur) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = renderPackingCard(trip);
    const fresh = tmp.firstElementChild;
    if (fresh) cur.replaceWith(fresh);
    bindPackingDetails();
  }

  function renderBookings() {
    const trip = getTrip();
    const head = $('#bookings-head');
    const body = $('#bookings-body');
    if (!trip) {
      head.innerHTML = `<div class="empty-state">
        <div class="big">🧾</div>
        <h2>여행을 먼저 만들어 주세요</h2>
        <p>예약 허브는 여행별로 숙소·교통·식당을<br>모아 관리해요.</p>
        <button type="button" class="btn-primary" style="max-width:240px;margin:0 auto" id="goto-home2">여행 만들기</button>
      </div>`;
      body.innerHTML = '';
      const g = $('#goto-home2'); if (g) g.addEventListener('click', () => navigate('home'));
      return;
    }

    const all = trip.bookings;
    const done = all.filter((b) => b.status === 'done').length;
    const cost = tripCostTotal(trip);
    const costCount = all.filter((b) => costNumber(b.cost) > 0).length;
    const partySize = partySizeOf(trip);
    const perPerson = cost > 0 && partySize >= 2 ? Math.round(cost / partySize) : 0;

    head.innerHTML = `
      <div class="bookings-head">
        <p class="eyebrow">${esc(trip.emoji)} ${esc(trip.destination)} · ${fmtShort(trip.startDate)} ~ ${fmtShort(trip.endDate)}</p>
        <h1>예약 허브</h1>
        <p>숙소 · 교통 · 식당을 한 곳에서 확인하고, 예약 사이트로 바로 이동하세요.</p>
        <div class="book-note">📝 실제 예약은 아래 사이트에서 진행한 뒤, 완료 여부만 직접 체크해 두는 메모예요. 여기서 누르는 버튼은 예약이 아니라 내 체크 표시예요.</div>
        <div class="book-summary">
          <div class="bs"><b>${done}/${all.length}</b><span>예약 체크</span></div>
          <div class="bs"><b>${trip.days.reduce((s, d) => s + d.spots.length, 0)}</b><span>코스 장소</span></div>
          <div class="bs bs-cost"><b>${cost ? wonExact(cost) : '-'}</b><span>총 입력 경비</span></div>
        </div>
        <div class="book-budget" role="status" aria-label="총 입력 경비 ${wonExact(cost)}">
          <div class="bb-left">
            <span class="bb-label">💰 총 입력 경비</span>
            <span class="bb-sub">${costCount ? `예약 ${costCount}건의 비용 자동 합계` : '예약 항목에 비용을 입력하면 자동으로 합산돼요'}</span>
            <div class="party-step" role="group" aria-label="정산 인원">
              <span class="ps-label">인원</span>
              <button type="button" class="ps-btn" data-party-act="minus" aria-label="인원 줄이기" ${partySize <= 1 ? 'disabled' : ''}>−</button>
              <b class="ps-count" aria-live="polite">${partySize}명</b>
              <button type="button" class="ps-btn" data-party-act="plus" aria-label="인원 늘리기" ${partySize >= 20 ? 'disabled' : ''}>+</button>
            </div>
          </div>
          <div class="bb-right">
            <b class="bb-value">${wonExact(cost)}</b>
            ${perPerson ? `<span class="bb-per">· 1인당 ${wonExact(perPerson)}</span>` : ''}
          </div>
        </div>
      </div>`;

    body.innerHTML = BOOK_TYPES.map((t) => {
      const items = all.filter((b) => b.type === t.key);
      const doneN = items.filter((b) => b.status === 'done').length;
      return `<section class="book-section">
        <div class="book-section-head">
          <span class="ico" aria-hidden="true">${t.ico}</span>
          <h2>${t.label}</h2>
          <span class="count">${doneN}/${items.length}</span>
          <button type="button" class="add-btn" data-add-booking="${t.key}">＋ 추가</button>
        </div>
        <div class="provider-row">
          ${window.BOOKING_LINKS[t.key].map((l) => `
            <a class="provider" href="${esc(providerUrl(l, trip))}" target="_blank" rel="noopener noreferrer">
              <b>${esc(l.name)} <span class="ext" aria-hidden="true">↗</span></b>
              <span>${esc(l.desc)}</span>
            </a>`).join('')}
        </div>
        ${items.length ? items.map((b) => bookingCard(b)).join('') : `<div class="book-empty">${t.empty}</div>`}
      </section>`;
    }).join('') + renderPackingCard(trip) + `<div class="book-cta"><button type="button" class="btn-secondary" style="width:100%" id="go-course">일정으로 돌아가기</button></div>`;

    const go = $('#go-course'); if (go) go.addEventListener('click', () => navigate('trip'));
    bindPackingDetails();
  }

  function bookingCard(b) {
    const meta = [];
    if (b.ref) meta.push(`예약번호 ${esc(b.ref)}`);
    if (b.cost) meta.push(esc(won(b.cost)));
    return `<div class="booking-item ${b.status === 'done' ? 'is-done' : ''}" data-booking="${b.id}">
      <div class="bi-main">
        <div class="bi-title">${esc(b.title)}
          ${b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" style="font-size:10.5px;color:var(--terracotta-deep);font-weight:700">바로가기 ↗</a>` : ''}
        </div>
        ${meta.length ? `<div class="bi-sub">${meta.join(' · ')}</div>` : ''}
        ${b.memo ? `<div class="bi-memo">${esc(b.memo)}</div>` : ''}
        <div class="bi-actions">
          <button type="button" class="bi-mini" data-book-act="edit">수정</button>
          <button type="button" class="bi-mini danger" data-book-act="del">삭제</button>
        </div>
      </div>
      <button type="button" class="status-chip ${b.status === 'done' ? 'done' : ''}" data-book-act="toggle" aria-label="예약 체크 상태 바꾸기">
        ${b.status === 'done' ? '체크: 예약함 ✓' : '체크: 예약 전'}
      </button>
    </div>`;
  }

  function renderBookingEvents() {
    $('#bookings-head').onclick = (e) => {
      const btn = e.target.closest('[data-party-act]');
      if (!btn) return;
      const trip = getTrip(); if (!trip) return;
      const cur = partySizeOf(trip);
      const next = clamp(cur + (btn.dataset.partyAct === 'plus' ? 1 : -1), 1, 20);
      if (next === cur) return;
      trip.partySize = next;
      save(); renderBookings();
      const tc = tripCostTotal(trip);
      toast(`정산 인원 ${next}명${next >= 2 && tc > 0 ? ` · 1인당 ${wonExact(Math.round(tc / next))}` : ''}`);
    };
    $('#bookings-body').addEventListener('click', (e) => {
      const delPack = e.target.closest('[data-pack-del]');
      if (delPack) {
        const trip = getTrip(); if (!trip) return;
        const items = getPacking(trip);
        const idx = items.findIndex((x) => x.id === delPack.dataset.packDel);
        if (idx < 0) return;
        const removed = items.splice(idx, 1)[0];
        save(); refreshPackingCard(trip);
        toast(`${removed.label} 삭제`, {
          label: '실행취소',
          fn: () => {
            const t2 = getTrip(); if (!t2) return;
            const arr = getPacking(t2);
            arr.splice(idx, 0, removed);
            save(); refreshPackingCard(t2);
          }
        });
        return;
      }
      const add = e.target.closest('[data-add-booking]');
      if (add) return openBookingForm(add.dataset.addBooking);
      const item = e.target.closest('[data-booking]');
      if (!item) return;
      const trip = getTrip(); if (!trip) return;
      const b = trip.bookings.find((x) => x.id === item.dataset.booking);
      if (!b) return;
      const act = e.target.closest('[data-book-act]');
      if (!act) return;
      if (act.dataset.bookAct === 'toggle') {
        b.status = b.status === 'done' ? 'todo' : 'done';
        save(); renderBookings();
        toast(b.status === 'done' ? `${b.title} · 예약함 ✓ (체크)` : `${b.title} · 예약 전 (체크)`);
      }
      if (act.dataset.bookAct === 'edit') return openBookingForm(b.type, b.id);
      if (act.dataset.bookAct === 'del') {
        const i = trip.bookings.indexOf(b);
        trip.bookings.splice(i, 1);
        save(); renderBookings();
        toast(`${b.title} 삭제`, {
          label: '실행취소',
          fn: () => { trip.bookings.splice(i, 0, b); save(); renderBookings(); }
        });
      }
    });
    $('#bookings-body').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-pack-toggle]');
      if (!cb) return;
      const trip = getTrip(); if (!trip) return;
      const it = getPacking(trip).find((x) => x.id === cb.dataset.packToggle);
      if (!it) return;
      it.checked = !!cb.checked;
      save();
      refreshPackingCard(trip);
      const again = document.querySelector(`[data-pack-toggle="${cb.dataset.packToggle}"]`);
      if (again) again.focus({ preventScroll: true });
      toast(it.checked ? `준비 완료 · ${it.label}` : `${it.label} 체크 해제`);
    });
    $('#bookings-body').addEventListener('submit', (e) => {
      if (!e.target || e.target.id !== 'pack-add-form') return;
      e.preventDefault();
      const trip = getTrip(); if (!trip) return;
      const input = $('#pack-add-input', e.target);
      const label = input ? input.value.trim() : '';
      if (!label) { toast('준비물 이름을 입력해 주세요'); return; }
      const items = getPacking(trip);
      if (items.some((x) => String(x.label).toLowerCase() === label.toLowerCase())) { toast('이미 목록에 있어요'); return; }
      items.push({ id: uid(), label, checked: false, custom: true });
      save(); refreshPackingCard(trip);
      const nextInput = $('#pack-add-input'); if (nextInput) nextInput.focus({ preventScroll: true });
      toast(`${label} 추가`);
    });
  }

  function openBookingForm(type, bookingId) {
    const trip = getTrip(); if (!trip) return;
    const editing = bookingId ? trip.bookings.find((b) => b.id === bookingId) : null;
    const t = BOOK_TYPES.find((x) => x.key === (editing ? editing.type : type)) || BOOK_TYPES[0];
    const suggestions = [];
    if (t.key === 'food') {
      trip.days.forEach((d) => d.spots.forEach((s) => { if (s.cat === '맛집') suggestions.push(s.name); }));
      if (trip.base && trip.base.name) suggestions.push(trip.base.name);
    } else if (t.key === 'stay') {
      if (trip.base && trip.base.name) suggestions.push(trip.base.name);
      suggestions.push(`${trip.destination} 숙소`);
    } else {
      suggestions.push(`서울 → ${trip.destination} KTX`, `${trip.destination} 렌터카`);
    }

    openModal(`
      <div class="modal-head">
        <div><h2>${editing ? '예약 수정' : t.label + ' 예약 추가'}</h2><p class="modal-sub">확인한 정보를 적어두면 여행 중에 바로 꺼내 볼 수 있어요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="book-form" autocomplete="off">
        <div class="field">
          <label>종류</label>
          <div class="chip-row" id="bt-chips">
            ${BOOK_TYPES.map((x) => `<button type="button" class="style-chip" data-bt="${x.key}" aria-pressed="${x.key === t.key}">${x.ico} ${x.label}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="bk-title">이름</label>
          <input id="bk-title" type="text" required placeholder="예: 제주 오션뷰 호텔 / KTX 101호" value="${esc(editing ? editing.title : '')}">
        </div>
        ${suggestions.length ? `<div class="query-chips" id="bk-suggest">${[...new Set(suggestions)].slice(0, 5).map((s) => `<button type="button" class="query-chip" data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
        <div class="field-row">
          <div class="field">
            <label for="bk-ref">예약번호</label>
            <input id="bk-ref" type="text" inputmode="text" placeholder="예: 1234-5678" value="${esc(editing ? editing.ref || '' : '')}">
          </div>
          <div class="field">
            <label for="bk-cost">비용(원)</label>
            <input id="bk-cost" type="text" inputmode="numeric" placeholder="예: 180000" value="${esc(editing ? editing.cost || '' : '')}">
          </div>
        </div>
        <div class="field">
          <label for="bk-url">예약 링크 (선택)</label>
          <input id="bk-url" type="url" inputmode="url" placeholder="https://" value="${esc(editing ? editing.url || '' : '')}">
        </div>
        <div class="field">
          <label for="bk-memo">메모</label>
          <textarea id="bk-memo" placeholder="체크인 15시, 조식 포함, 취소 마감일…">${esc(editing ? editing.memo || '' : '')}</textarea>
        </div>
        <div class="field">
          <label>예약 체크 (직접 확인용)</label>
          <div class="chip-row" id="bs-chips">
            <button type="button" class="style-chip" data-bs="todo" aria-pressed="${!editing || editing.status !== 'done'}">체크: 예약 전</button>
            <button type="button" class="style-chip" data-bs="done" aria-pressed="${!!editing && editing.status === 'done'}">체크: 예약함 ✓</button>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">${editing ? '저장' : '추가'}</button>
        </div>
      </form>`, (root) => {
      let chosenType = t.key;
      let chosenStatus = editing && editing.status === 'done' ? 'done' : 'todo';
      $('#bt-chips', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-bt]'); if (!b) return;
        chosenType = b.dataset.bt;
        $$('[data-bt]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      });
      $('#bs-chips', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-bs]'); if (!b) return;
        chosenStatus = b.dataset.bs;
        $$('[data-bs]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      });
      const sug = $('#bk-suggest', root);
      if (sug) sug.addEventListener('click', (e) => {
        const b = e.target.closest('[data-suggest]'); if (!b) return;
        $('#bk-title', root).value = b.dataset.suggest;
      });
      $('#book-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const title = $('#bk-title', root).value.trim();
        if (!title) return;
        const payload = {
          type: chosenType,
          title,
          ref: $('#bk-ref', root).value.trim(),
          cost: $('#bk-cost', root).value.trim(),
          url: $('#bk-url', root).value.trim(),
          memo: $('#bk-memo', root).value.trim(),
          status: chosenStatus
        };
        if (editing) Object.assign(editing, payload);
        else trip.bookings.push(Object.assign({ id: uid(), createdAt: Date.now() }, payload));
        save(); closeOverlays(); renderBookings();
        toast(editing ? '예약 정보를 저장했어요' : `${title} 추가`);
      });
    });
  }

  /* ============================================================
     일정 파일 가져오기 · 내보내기 (JSON)
     ============================================================ */
  function normalizeImportedTrip(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const destination = String(raw.destination == null ? '' : raw.destination).trim();
    if (!destination) return null;
    if (!Array.isArray(raw.days) || !raw.days.length) return null;
    const startRaw = parseISO(raw.startDate) ? raw.startDate : null;
    const days = raw.days.map((d, i) => {
      const dd = d && typeof d === 'object' ? d : {};
      const date = parseISO(dd.date) ? dd.date
        : (startRaw ? toISO(addDays(parseISO(startRaw), i)) : todayISO());
      const spots = (Array.isArray(dd.spots) ? dd.spots : [])
        .filter((s) => s && typeof s === 'object' && String(s.name == null ? '' : s.name).trim())
        .map((s) => {
          const lat = s.lat != null && s.lat !== '' && !Number.isNaN(Number(s.lat)) ? Number(s.lat) : null;
          const lng = s.lng != null && s.lng !== '' && !Number.isNaN(Number(s.lng)) ? Number(s.lng) : null;
          return {
            id: String(s.id || uid()),
            name: String(s.name).trim(),
            cat: String(s.cat || '관광'),
            tags: Array.isArray(s.tags) ? s.tags.map((x) => String(x)) : [],
            min: Number(s.min) > 0 ? Number(s.min) : 60,
            lat, lng,
            tip: String(s.tip == null ? '' : s.tip),
            memo: String(s.memo == null ? '' : s.memo),
            visited: !!s.visited,
            source: String(s.source || 'curated')
          };
        });
      const smRaw = dd.startMin;
      const smNum = Number(smRaw);
      const smOk = smRaw !== undefined && smRaw !== null && smRaw !== '' && Number.isFinite(smNum) && smNum >= 0 && smNum <= 1439;
      return Object.assign({
        id: String(dd.id || uid()),
        area: String(dd.area == null ? '' : dd.area).trim() || `${destination} ${i + 1}일차`,
        date
      }, smOk ? { startMin: Math.round(smNum) } : {}, { spots });
    });
    const startDate = startRaw || days[0].date;
    const lastDayDate = parseISO(days[days.length - 1].date) ? days[days.length - 1].date : startDate;
    const endDate = parseISO(raw.endDate) ? raw.endDate : lastDayDate;
    const style = (window.TRAVEL_STYLES || []).some((s) => s.key === raw.style) ? raw.style : 'couple';
    const rawBase = raw.base && typeof raw.base === 'object' ? raw.base : null;
    const base = rawBase && String(rawBase.name == null ? '' : rawBase.name).trim()
      ? {
          name: String(rawBase.name).trim(),
          addr: String(rawBase.addr == null ? '' : rawBase.addr).trim(),
          checkin: String(rawBase.checkin == null ? '' : rawBase.checkin).trim()
        }
      : null;
    if (base) {
      const bLat = rawBase.lat != null && rawBase.lat !== '' ? Number(rawBase.lat) : NaN;
      const bLng = rawBase.lng != null && rawBase.lng !== '' ? Number(rawBase.lng) : NaN;
      if (Number.isFinite(bLat) && Number.isFinite(bLng)) {
        base.lat = bLat; base.lng = bLng; if (rawBase.label) base.label = String(rawBase.label);
      } else {
        const bHit = resolveLocationCoords(`${base.name} ${base.addr || ''}`, raw.destKey);
        if (bHit) { base.lat = bHit.lat; base.lng = bHit.lng; base.label = bHit.label; }
      }
    }
    const transit = normalizeTransit(raw.transit);
    const bookings = (Array.isArray(raw.bookings) ? raw.bookings : [])
      .filter((b) => b && typeof b === 'object' && String(b.title == null ? '' : b.title).trim())
      .map((b) => ({
        id: String(b.id || uid()),
        type: ['stay', 'transit', 'food'].includes(b.type) ? b.type : 'stay',
        title: String(b.title).trim(),
        ref: String(b.ref == null ? '' : b.ref),
        cost: String(b.cost == null ? '' : b.cost),
        url: String(b.url == null ? '' : b.url),
        memo: String(b.memo == null ? '' : b.memo),
        status: b.status === 'done' ? 'done' : 'todo',
        createdAt: Number(b.createdAt) || Date.now()
      }));
    return {
      id: String(raw.id || uid()),
      destKey: raw.destKey && window.TRIP_DATA && window.TRIP_DATA[raw.destKey] ? raw.destKey : null,
      destination,
      emoji: String(raw.emoji || '✈️'),
      startDate,
      endDate,
      style,
      days,
      base,
      transit,
      bookings,
      partySize: partySizeOf(raw),
      packing: normalizePacking(raw.packing),
      transitCandidates: normalizeTransitCandidates(raw.transitCandidates),
      createdAt: Number(raw.createdAt) || Date.now()
    };
  }

  function parseImportedTrips(text) {
    let data;
    try { data = JSON.parse(String(text || '').replace(/^\uFEFF/, '')); }
    catch (e) { return { error: 'JSON 파일을 읽을 수 없어요. 트립메이트에서 내보낸 .json 파일을 골라 주세요.' }; }
    let list = null;
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.trips)) list = data.trips;
    else if (data && typeof data === 'object') list = [data];
    if (!list || !list.length) return { error: '가져올 여행 일정이 없어요.' };
    const trips = list.map(normalizeImportedTrip).filter(Boolean);
    if (!trips.length) return { error: '가져올 수 있는 일정이 없어요. 목적지(destination)와 일자(days)가 들어 있는지 확인해 주세요.' };
    return { trips };
  }

  function readFileText(file) {
    if (file && typeof file.text === 'function') return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsText(file, 'utf-8');
    });
  }

  function downloadTripJson(fileName, trips) {
    const payload = {
      app: 'tripmate',
      version: 1,
      exportedAt: new Date().toISOString(),
      trips
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { a.remove(); } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e) {}
    }, 2000);
  }

  function exportActiveTrip() {
    const trips = state.trips.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!trips.length) { toast('내보낼 일정이 없어요'); return; }
    const active = getTrip() || trips[0];
    if (trips.length === 1) {
      downloadTripJson('tripmate-trip.json', [active]);
      toast('일정 파일을 내보냈어요');
      return;
    }
    openSheet(`
      <div class="sheet-head">
        <div><h2>일정 내보내기</h2><p class="sheet-sub">JSON 파일로 저장해 두고 다른 기기에서 불러올 수 있어요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="action-list">
        <button type="button" class="action-row" data-export="active">
          <span class="ar-ico" aria-hidden="true">📤</span>
          <span>현재 여행 · ${esc(active.destination)} (${fmtShort(active.startDate)} ~ ${fmtShort(active.endDate)})</span>
          <span class="chev">›</span>
        </button>
        <button type="button" class="action-row" data-export="all">
          <span class="ar-ico" aria-hidden="true">🗂️</span>
          <span>모든 여행 · ${trips.length}개</span>
          <span class="chev">›</span>
        </button>
      </div>`, (root) => {
      $$('[data-export]', root).forEach((b) => b.addEventListener('click', () => {
        const which = b.dataset.export;
        closeOverlays();
        if (which === 'all') {
          downloadTripJson('tripmate-all-trips.json', trips);
          toast(`${trips.length}개 여행을 내보냈어요`);
        } else {
          downloadTripJson('tripmate-trip.json', [active]);
          toast('일정 파일을 내보냈어요');
        }
      }));
    });
  }

  function applyImportedTrips(trips, mode) {
    let firstId = null;
    trips.forEach((incoming) => {
      const idx = state.trips.findIndex((t) => t.id === incoming.id);
      let saved;
      if (idx >= 0 && mode === 'replace') {
        saved = incoming;
        state.trips[idx] = saved;
      } else {
        saved = idx >= 0 ? Object.assign({}, incoming, { id: uid(), createdAt: Date.now() }) : incoming;
        state.trips.unshift(saved);
      }
      if (!firstId) firstId = saved.id;
    });
    if (firstId) state.activeTripId = firstId;
    save();
    dayFilter = 'all';
    toast('코스를 불러왔어요!');
    navigate('trip');
  }

  function requestImportDialog(trips) {
    const ids = new Set(state.trips.map((t) => t.id));
    const conflicts = trips.filter((t) => ids.has(t.id));
    if (!conflicts.length) { applyImportedTrips(trips, 'add'); return; }
    const msg = trips.length === 1
      ? `"${esc(conflicts[0].destination)}" (${fmtShort(conflicts[0].startDate)} ~ ${fmtShort(conflicts[0].endDate)}) 일정이 이미 저장돼 있어요. 어떻게 할까요?`
      : `가져온 일정 ${trips.length}개 중 ${conflicts.length}개가 이미 저장된 여행과 같아요. 어떻게 할까요?`;
    openModal(`
      <div class="modal-head">
        <div><h2>이미 있는 여행이에요</h2><p class="modal-sub">${msg}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="action-list">
        <button type="button" class="action-row" id="imp-replace">
          <span class="ar-ico" aria-hidden="true">♻️</span><span>같은 여행 덮어쓰기</span><span class="chev">›</span>
        </button>
        <button type="button" class="action-row" id="imp-new">
          <span class="ar-ico" aria-hidden="true">➕</span><span>새 여행으로 추가</span><span class="chev">›</span>
        </button>
      </div>
      <div class="form-actions">
        <button type="button" class="btn-secondary" data-close>취소</button>
      </div>`, (root) => {
      $('#imp-replace', root).addEventListener('click', () => { closeOverlays(); applyImportedTrips(trips, 'replace'); });
      $('#imp-new', root).addEventListener('click', () => { closeOverlays(); applyImportedTrips(trips, 'add'); });
    });
  }

  async function handleImportFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const text = await readFileText(file);
      input.value = '';
      const result = parseImportedTrips(text);
      if (result.error) { toast(result.error); return; }
      requestImportDialog(result.trips);
    } catch (e) {
      input.value = '';
      toast('일정 파일을 읽지 못했어요');
    }
  }

  /* ============================================================
     설치 안내 (Android · iPhone)
     ============================================================ */
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  function openInstallModal(platform) {
    const iosNow = platform ? platform === 'ios' : isIOS();
    const html = `
      <div class="modal-head">
        <div>
          <h2>홈 화면에 앱으로 설치</h2>
          <p class="modal-sub">한 번 설치하면 주소창 없이 앱처럼 열리고, 비행기 모드에서도 일정이 열려요.</p>
        </div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="platform-tabs" role="tablist">
        <button type="button" class="platform-tab" role="tab" data-plat="android" aria-selected="${!iosNow}">🤖 Android</button>
        <button type="button" class="platform-tab" role="tab" data-plat="ios" aria-selected="${iosNow}">🍎 iPhone</button>
      </div>
      <div id="install-body"></div>
      ${installPrompt ? `<button type="button" class="btn-primary" id="do-install" style="margin-top:14px">지금 바로 설치하기</button>` : ''}
    `;
    openModal(html, (root) => {
      const body = $('#install-body', root);
      const paint = (plat) => {
        if (plat === 'android') {
          body.innerHTML = `
            <div class="install-steps">
              <div class="step"><span class="n">1</span><p><b>Chrome</b>에서 이 페이지를 열어 주세요. (삼성 인터넷도 동일)</p></div>
              <div class="step"><span class="n">2</span><p>오른쪽 위 <span class="key">⋮</span> 메뉴를 누르세요.</p></div>
              <div class="step"><span class="n">3</span><p><b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 선택하세요.</p></div>
              <div class="step"><span class="n">4</span><p><b>추가</b>를 누르면 홈 화면에 트립메이트 아이콘이 생겨요.</p></div>
            </div>
            <p class="install-note">Galaxy S24 기준: Chrome <b>⋮</b> → <b>홈 화면에 추가</b>. 설치 후엔 인터넷 없이도 일정이 열려요.</p>`;
        } else {
          body.innerHTML = `
            <div class="install-steps">
              <div class="step"><span class="n">1</span><p><b>Safari</b>에서 이 페이지를 열어 주세요. (iPhone은 Safari에서만 설치돼요)</p></div>
              <div class="step"><span class="n">2</span><p>하단 가운데 <b>공유</b> 아이콘 <span class="ios-share">□↑</span> 을 누르세요.</p></div>
              <div class="step"><span class="n">3</span><p>목록을 내려 <b>홈 화면에 추가</b>를 선택하세요.</p></div>
              <div class="step"><span class="n">4</span><p>오른쪽 위 <b>추가</b>를 누르면 설치가 끝나요.</p></div>
            </div>
            <p class="install-note">iOS는 Chrome·네이버앱에서 설치 메뉴가 보이지 않아요. 꼭 <b>Safari</b>로 열어 주세요.</p>`;
        }
      };
      paint(iosNow);
      $$('[data-plat]', root).forEach((b) => b.addEventListener('click', () => {
        $$('[data-plat]', root).forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        paint(b.dataset.plat);
      }));
      const inst = $('#do-install', root);
      if (inst) inst.addEventListener('click', async () => {
        if (!installPrompt) return;
        closeOverlays();
        installPrompt.prompt();
        try { await installPrompt.userChoice; } catch (e) {}
        installPrompt = null;
      });
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    state.flags.installHintDismissed = true; save();
    toast('트립메이트를 설치했어요 🎉');
  });

  /* ============================================================
     초기화
     ============================================================ */
  function init() {
    draft();
    migrateBaseCoords();
    setupEvents();
    renderTripEvents();
    renderBookingEvents();

    if (state.flags.installHintDismissed) {
      const h = $('#install-hint'); if (h) h.hidden = true;
    }

    const hash = location.hash.replace(/^#\/?/, '');
    showScreen(SCREENS[hash] ? hash : 'home');

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
    // 날짜가 지나면 D-day만 가볍게 갱신 (화면 재렌더 없이)
    setInterval(() => {
      if (screen !== 'trip') return;
      const t = getTrip(); if (!t) return;
      const el = $('.th-dday b');
      if (el) el.textContent = ddayInfo(t).label;
    }, 60000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

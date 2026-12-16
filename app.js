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

  function transitDaySpan(days) {
    let day1Start = 11 * 60;
    let lastEnd = 18 * 60;
    if (Array.isArray(days) && days.length) {
      const first = days[0] || {};
      const s0 = computeSchedule(first.spots || [], 11 * 60);
      if (s0.length) day1Start = s0[0];
      const li = days.length - 1;
      const spots = (days[li] && days[li].spots) || [];
      if (spots.length) {
        const st = li === 0 ? 11 * 60 : 9 * 60 + 30;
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
      bookings: [],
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

  function routeLinks(from, to, mode) {
    if (!from || !to) return [];
    const hasGeo = from.lat != null && from.lng != null && to.lat != null && to.lng != null;
    const g = hasGeo
      ? `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=${mode}`
      : `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from.name)}&destination=${encodeURIComponent(to.name)}&travelmode=${mode}`;
    const nav = hasGeo
      ? `https://map.naver.com/p/directions/${from.lng},${from.lat},${encodeURIComponent(from.name)}/${to.lng},${to.lat},${encodeURIComponent(to.name)}/-/transit`
      : `https://map.naver.com/p/search/${encodeURIComponent(from.name + ' ' + to.name)}`;
    const kakao = `https://map.kakao.com/?sName=${encodeURIComponent(from.name)}&eName=${encodeURIComponent(to.name)}`;
    return [
      { name: '카카오맵', ico: '🟡', desc: '출발·도착 검색', url: kakao },
      { name: '네이버 지도', ico: '🟢', desc: mode === 'transit' ? '대중교통 길찾기' : '자동차 길찾기', url: nav },
      { name: '구글 지도', ico: '🔵', desc: mode === 'transit' ? '대중교통 길찾기' : '자동차 길찾기', url: g }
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
      ? `<button type="button" class="bc-btn" data-trip-act="transit">수정</button>
         <button type="button" class="bc-btn bc-btn-strong" data-trip-act="transit-route">경로·예매</button>`
      : `<button type="button" class="bc-btn bc-btn-reco" data-trip-act="transit-auto">최적 교통편 추천</button>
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
        
      </div>`;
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
    const dd = ddayInfo(trip);
    const styleLabel = (window.TRAVEL_STYLES.find((s) => s.key === trip.style) || {}).label || '';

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
        <div class="th-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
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
          <div class="bc-sub">${trip.base && trip.base.addr ? esc(trip.base.addr) : '숙소를 기준으로 첫 코스 길찾기를 바로 열 수 있어요'}</div>
        </div>
        <button type="button" class="bc-btn" data-trip-act="base">${trip.base && trip.base.name ? '변경' : '등록'}</button>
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

  function renderDay(trip, day) {
    const idx = trip.days.indexOf(day);
    const startMin = idx === 0 ? 11 * 60 : 9 * 60 + 30;
    const times = computeSchedule(day.spots, startMin);
    const baseFirst = trip.base && trip.base.name ? day.spots[0] : null;

    const spots = day.spots.map((spot, i) => {
      const next = day.spots[i + 1] || null;
      const dist = next ? haversine(spot, next) : 0;
      const mins = next ? travelMin(spot, next) : 0;
      const moveLabel = next
        ? (dist && dist < 1300 ? `도보 ${mins}분 · 약 ${dist < 1000 ? Math.round(dist / 10) * 10 + 'm' : (dist / 1000).toFixed(1) + 'km'}` : `이동 ${mins}분`)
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
    }).join('');

    const baseRoute = baseFirst ? `
      <div class="base-route" style="margin-bottom:9px;padding-left:2px">
        <button type="button" class="act solid" data-act="base-route" data-day="${day.id}" style="width:100%;justify-content:flex-start;gap:6px">
          <span aria-hidden="true">🏨</span> 숙소 → ${esc(baseFirst.name)} 길찾기
        </button>
      </div>` : '';

    return `<section class="day-block" data-day-block="${day.id}">
      <div class="day-head">
        <span class="num">Day ${idx + 1}</span>
        <span class="date">${fmtDate(day.date)}</span>
        <span class="area">${esc(day.area)}</span>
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
    if (act === 'sns') {
      const day = trip.days.find((d) => d.id === dayId);
      return openSnsSheet(trip, day);
    }
    if (act === 'base-route') {
      const day = trip.days.find((d) => d.id === dayId);
      if (!day || !day.spots.length) return;
      return openRouteSheet({ name: trip.base.name, lat: null, lng: null }, day.spots[0], trip);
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
          fresh.id = trip.id; fresh.bookings = trip.bookings; fresh.base = trip.base; fresh.transit = trip.transit; fresh.createdAt = trip.createdAt;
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
    if (act === 'transit') return openTransitForm(trip);
    if (act === 'transit-auto') return autoRecommendTransit(trip);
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
    save(); renderTrip(); toast('순서를 바꿨어요');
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
        <div><h2>숙소 등록</h2><p class="modal-sub">숙소를 기준으로 첫 코스까지 길찾기를 열 수 있어요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <form id="base-form">
        <div class="field">
          <label for="base-name">숙소 이름</label>
          <input id="base-name" type="text" placeholder="예: 제주 오션뷰 호텔" value="${esc(base.name || '')}">
        </div>
        <div class="field">
          <label for="base-addr">주소 (선택)</label>
          <input id="base-addr" type="text" placeholder="예: 제주 제주시 중문관광로 00" value="${esc(base.addr || '')}">
        </div>
        <div class="field">
          <label for="base-checkin">체크인 (선택)</label>
          <input id="base-checkin" type="text" placeholder="예: 15:00" value="${esc(base.checkin || '')}">
        </div>
        <div class="form-actions">
          <button type="button" class="btn-secondary" data-close>취소</button>
          <button type="submit" class="btn-primary">저장</button>
        </div>
      </form>`, (root) => {
      $('#base-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const name = $('#base-name', root).value.trim();
        if (!name) { toast('숙소 이름을 입력해 주세요'); return; }
        trip.base = { name, addr: $('#base-addr', root).value.trim(), checkin: $('#base-checkin', root).value.trim() };
        save(); closeOverlays(); renderTrip(); toast('숙소를 등록했어요');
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
      <form id="transit-form" autocomplete="off">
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
      $('#transit-form', root).addEventListener('submit', (ev) => {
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
        save(); closeOverlays(); renderTrip();
        toast(next ? '출발지·교통편을 저장했어요' : '출발지·교통편을 비웠어요');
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
    openSheet(`
      <div class="sheet-head">
        <div><h2>길찾기</h2><p class="sheet-sub">${esc(from.name)} → ${esc(to.name)}<br>${esc(desc)}</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      ${routeLinks(from, to, 'transit').map(linkRow).join('')}
      <p class="install-note">대중교통 기준이에요. 구글 지도에서 자동차·도보로 바꿀 수 있어요.</p>
    `);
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
        <div><h2>일정 공유</h2><p class="sheet-sub">텍스트로 복사해 카카오톡·메시지로 보내세요.</p></div>
        <button type="button" class="close-x" data-close aria-label="닫기">✕</button>
      </div>
      <div class="field">
        <textarea id="share-text" style="min-height:190px;font-size:13px" readonly>${esc(text)}</textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn-secondary" data-close>닫기</button>
        <button type="button" class="btn-primary" id="copy-share">복사하기</button>
      </div>`, (root) => {
      $('#copy-share', root).addEventListener('click', async () => {
        const ta = $('#share-text', root);
        try {
          if (navigator.share && /Mobi|Android|iPhone|iPad/.test(navigator.userAgent)) {
            await navigator.share({ title: `${trip.destination} 여행 일정`, text });
            closeOverlays();
            return;
          }
          ta.select(); ta.setSelectionRange(0, 99999);
          await navigator.clipboard.writeText(text);
          toast('일정을 복사했어요');
        } catch (err) {
          ta.select();
          try { document.execCommand('copy'); toast('일정을 복사했어요'); }
          catch (e2) { toast('길게 눌러 복사해 주세요'); }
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
    const cost = all.reduce((s, b) => s + (Number(String(b.cost || '').replace(/[^\d]/g, '')) || 0), 0);

    head.innerHTML = `
      <div class="bookings-head">
        <p class="eyebrow">${esc(trip.emoji)} ${esc(trip.destination)} · ${fmtShort(trip.startDate)} ~ ${fmtShort(trip.endDate)}</p>
        <h1>예약 허브</h1>
        <p>숙소 · 교통 · 식당을 한 곳에서 확인하고, 예약 사이트로 바로 이동하세요.</p>
        <div class="book-note">📝 실제 예약은 아래 사이트에서 진행한 뒤, 완료 여부만 직접 체크해 두는 메모예요. 여기서 누르는 버튼은 예약이 아니라 내 체크 표시예요.</div>
        <div class="book-summary">
          <div class="bs"><b>${done}/${all.length}</b><span>예약 체크</span></div>
          <div class="bs"><b>${trip.days.reduce((s, d) => s + d.spots.length, 0)}</b><span>코스 장소</span></div>
          <div class="bs"><b>${cost ? (cost >= 10000 ? Math.round(cost / 10000).toLocaleString('ko-KR') + '만' : cost.toLocaleString('ko-KR') + '원') : '-'}</b><span>예상 비용</span></div>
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
    }).join('') + `<div class="book-cta"><button type="button" class="btn-secondary" style="width:100%" id="go-course">일정으로 돌아가기</button></div>`;

    const go = $('#go-course'); if (go) go.addEventListener('click', () => navigate('trip'));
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
    $('#bookings-body').addEventListener('click', (e) => {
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
      return {
        id: String(dd.id || uid()),
        area: String(dd.area == null ? '' : dd.area).trim() || `${destination} ${i + 1}일차`,
        date,
        spots
      };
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

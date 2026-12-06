const SERVICE = 'SPOP_FORN_TEMP_RESD_DONG';
const BASE = 'http://openapi.seoul.go.kr:8088';

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

async function readRows(apiKey, start, end, date = '') {
  const datePath = date ? `${date}/` : '';
  const response = await fetch(`${BASE}/${apiKey}/json/${SERVICE}/${start}/${end}/${datePath}`);
  if (!response.ok) throw new Error('Seoul hourly API request failed');
  const payload = await response.json();
  const result = payload[SERVICE];
  if (!result || result.RESULT?.CODE !== 'INFO-000') throw new Error('Seoul hourly API returned an error');
  return result;
}

async function loadLatestPeriods(apiKey) {
  const index = await readRows(apiKey, 1, 5);
  const lastIndex = Number(index.list_total_count);
  if (!Number.isSafeInteger(lastIndex) || lastIndex < 1) throw new Error('No hourly records are available');

  const last = await readRows(apiKey, lastIndex, lastIndex);
  const date = last.row?.[0]?.STDR_DE_ID;
  if (!date) throw new Error('Could not find the latest hourly data date');

  const firstPage = await readRows(apiKey, 1, 1000, date);
  const total = Number(firstPage.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('No hourly rows exist for the latest date');
  const rows = [...(firstPage.row ?? [])];
  for (let start = 1001; start <= total; start += 1000) {
    const page = await readRows(apiKey, start, Math.min(start + 999, total), date);
    rows.push(...(page.row ?? []));
  }

  const districts = {};
  for (const row of rows) {
    const code = row.ADSTRD_CODE_SE?.slice(0, 5);
    const hour = Number(row.TMZON_PD_SE);
    const population = Number(row.TOT_LVPOP_CO);
    if (!code || !Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isFinite(population)) continue;
    districts[code] ??= { day: 0, night: 0 };
    if (hour >= 9 && hour <= 18) districts[code].day += population;
    else if (hour >= 19 || hour <= 8) districts[code].night += population;
  }

  if (Object.keys(districts).length !== 25) throw new Error('Latest hourly data does not cover all 25 districts');
  for (const district of Object.values(districts)) {
    district.day = Math.round(district.day * 100) / 100;
    district.night = Math.round(district.night * 100) / 100;
  }
  return { date, districts, source: '서울특별시·KT, 서울시 통신데이터' };
}

export async function onRequestGet({ request, env }) {
  if (!env.SEOUL_API_KEY) return jsonResponse({ error: 'Population service is not configured.' }, 503);

  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/periods?schema=1', request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const payload = await loadLatestPeriods(env.SEOUL_API_KEY);
    const response = jsonResponse(payload, 200, { 'cache-control': 'public, max-age=3600, s-maxage=21600' });
    await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    return jsonResponse({ error: '시간대별 단기체류외국인 자료를 불러오지 못했습니다.' }, 502, { 'cache-control': 'no-store' });
  }
}

const SERVICE = 'aiSe250MSpopLocalResd';
const BASE = 'http://openapi.seoul.go.kr:8088';
const CITY_CODE = '11000';

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

async function readRows(apiKey, start, end, date = '') {
  const datePath = date ? `${date}/` : '';
  const url = `${BASE}/${apiKey}/json/${SERVICE}/${start}/${end}/${datePath}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Seoul Open API request failed');
  const payload = await response.json();
  const result = payload[SERVICE];
  if (!result || result.RESULT?.CODE !== 'INFO-000') throw new Error('Seoul Open API returned an error');
  return result;
}

async function loadLatest(apiKey) {
  const index = await readRows(apiKey, 1, 5);
  const date = index.row?.[0]?.STDR_DE_ID;
  if (!date) throw new Error('Could not find the latest data date');

  const firstPage = await readRows(apiKey, 1, 1000, date);
  const total = Number(firstPage.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('No records exist for the latest date');
  const rows = [...(firstPage.row ?? [])];

  for (let start = 1001; start <= total; start += 1000) {
    const page = await readRows(apiKey, start, Math.min(start + 999, total), date);
    rows.push(...(page.row ?? []));
  }

  const districts = {};
  let cityTotal = null;
  for (const row of rows) {
    const value = Number(row.SRTPD_STAY_FRGNR_CO);
    if (!Number.isFinite(value)) continue;
    if (row.SIGNGU_CODE_SE === CITY_CODE) {
      cityTotal = value;
    } else {
      districts[row.SIGNGU_CODE_SE] = {
        name: row.SIGNGU_NM,
        population: Math.round(value * 100) / 100,
      };
    }
  }

  if (Object.keys(districts).length !== 25) throw new Error('Latest daily data does not contain all 25 districts');

  return {
    date,
    cityTotal: cityTotal == null ? null : Math.round(cityTotal * 100) / 100,
    districts,
    source: '서울특별시·KT, 서울시 통신데이터',
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.SEOUL_API_KEY) return jsonResponse({ error: 'Population service is not configured.' }, 503);

  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/population?schema=2', request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const payload = await loadLatest(env.SEOUL_API_KEY);
    const response = jsonResponse(payload, 200, { 'cache-control': 'public, max-age=3600, s-maxage=21600' });
    await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    return jsonResponse({ error: '최신 자치구별 단기체류 외국인 자료를 불러오지 못했습니다.' }, 502, { 'cache-control': 'no-store' });
  }
}

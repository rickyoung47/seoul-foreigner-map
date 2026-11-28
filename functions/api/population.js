const SERVICE = 'SPOP_FORN_TEMP_RESD_DONG';
const BASE = 'http://openapi.seoul.go.kr:8088';
const LEGACY_CODE_MAP = {
  '11305590': '11305595',
  '11305600': '11305603',
  '11305606': '11305608',
  '11305610': '11305615',
  '11305620': '11305625',
  '11305630': '11305635',
};

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

async function readRows(apiKey, start, end, date = '') {
  const path = `${apiKey}/json/${SERVICE}/${start}/${end}/${date}`;
  const response = await fetch(`${BASE}/${path}`);
  if (!response.ok) throw new Error('Seoul Open API request failed');
  const payload = await response.json();
  const result = payload[SERVICE];
  if (!result || result.RESULT?.CODE !== 'INFO-000') throw new Error('Seoul Open API returned an error');
  return result;
}

async function loadLatest(apiKey) {
  const index = await readRows(apiKey, 1, 5);
  const count = Number(index.list_total_count);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('No Seoul population records are available');

  const last = await readRows(apiKey, count, count);
  const date = last.row?.[0]?.STDR_DE_ID;
  if (!date) throw new Error('Could not find the latest data date');

  const firstPage = await readRows(apiKey, 1, 1000, date);
  const total = Number(firstPage.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('No records exist for the latest date');
  const rows = [...(firstPage.row ?? [])];

  for (let start = 1001; start <= total; start += 1000) {
    const page = await readRows(apiKey, start, Math.min(start + 999, total), date);
    rows.push(...(page.row ?? []));
  }

  const population = {};
  for (const row of rows) {
    const code = LEGACY_CODE_MAP[row.ADSTRD_CODE_SE] ?? row.ADSTRD_CODE_SE;
    const value = Number(row.TOT_LVPOP_CO);
    if (!Number.isFinite(value)) continue;
    population[code] ??= {};
    population[code][row.TMZON_PD_SE.padStart(2, '0')] = Math.round(value * 10) / 10;
  }

  return {
    date,
    hours: Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0')),
    population,
    source: '서울특별시·KT, 서울시 통신데이터',
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.SEOUL_API_KEY) return jsonResponse({ error: 'Population service is not configured.' }, 503);

  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/population', request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const payload = await loadLatest(env.SEOUL_API_KEY);
    const response = jsonResponse(payload, 200, { 'cache-control': 'public, max-age=3600, s-maxage=21600' });
    await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    return jsonResponse({ error: '최신 생활인구 데이터를 불러오지 못했습니다.' }, 502, { 'cache-control': 'no-store' });
  }
}

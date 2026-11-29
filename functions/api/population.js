const SERVICE = 'Spop250mFornTempDong';
const BASE = 'http://openapi.seoul.go.kr:8088';
const PAGE_SIZE = 1000;
const PAGE_CONCURRENCY = 8;

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

async function readRows(apiKey, start, end, date = '') {
  const datePath = date ? `${encodeURIComponent(date)}/` : '';
  const url = `${BASE}/${encodeURIComponent(apiKey)}/json/${SERVICE}/${start}/${end}/${datePath}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Seoul Open API request failed');
  const payload = await response.json();
  const result = payload[SERVICE];
  if (!result || result.RESULT?.CODE !== 'INFO-000') throw new Error('Seoul Open API returned an error');
  return result;
}

function rowDate(row) {
  return String(row.STDR_DE_ID ?? row.STDR_DE ?? row.STD_DATE ?? row.DATE ?? row.YMD ?? '').replace(/\D/g, '').slice(0, 8);
}

function normalizeDongCode(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 8) return digits;
  if (digits.length > 8) return digits.slice(0, 8);
  return digits.padStart(8, '0');
}

function numericValue(value) {
  if (value == null || String(value).trim() === '' || String(value).trim() === '*') return null;
  const parsed = Number(String(value).replaceAll(',', '').trim());
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

async function readAllRows(apiKey, date) {
  const firstPage = await readRows(apiKey, 1, PAGE_SIZE, date);
  const total = Number(firstPage.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('No rows exist for the latest date');
  const rows = [...(firstPage.row ?? [])];
  const starts = [];
  for (let start = PAGE_SIZE + 1; start <= total; start += PAGE_SIZE) starts.push(start);

  for (let index = 0; index < starts.length; index += PAGE_CONCURRENCY) {
    const batch = starts.slice(index, index + PAGE_CONCURRENCY);
    const pages = await Promise.all(batch.map((start) => readRows(apiKey, start, Math.min(start + PAGE_SIZE - 1, total), date)));
    for (const page of pages) rows.push(...(page.row ?? []));
  }
  return rows;
}

async function loadLatestDay(apiKey) {
  const latestRows = await readRows(apiKey, 1, 5);
  const totalRows = Number(latestRows.list_total_count);
  if (!Number.isSafeInteger(totalRows) || totalRows < 1) throw new Error('No rows are available');
  const lastRowPage = await readRows(apiKey, totalRows, totalRows);
  const date = [...(latestRows.row ?? []), ...(lastRowPage.row ?? [])]
    .map(rowDate)
    .filter((value) => /^\d{8}$/.test(value))
    .sort()
    .at(-1);
  if (!date) throw new Error('Could not find the latest data date');

  const rows = await readAllRows(apiKey, date);
  // This service omits the hour column, but publishes 24 hour-major row groups
  // with the same dong order. Confirm the grouping before mapping index to hour.
  const firstHourCodes = [];
  const seenCodes = new Set();
  for (const row of rows) {
    const code = normalizeDongCode(row.H_DNG_CD ?? row.ADSTRD_CODE_SE ?? row.ADSTRD_CD ?? row.ADSTRD_CODE ?? row.DONG_CODE);
    if (seenCodes.has(code)) break;
    seenCodes.add(code);
    firstHourCodes.push(code);
  }
  if (!firstHourCodes.length || rows.length !== firstHourCodes.length * 24) {
    throw new Error('Latest date does not contain 24 ordered hourly groups');
  }

  const districts = {};
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const code = normalizeDongCode(row.H_DNG_CD ?? row.ADSTRD_CODE_SE ?? row.ADSTRD_CD ?? row.ADSTRD_CODE ?? row.DONG_CODE);
    const hour = Math.floor(index / firstHourCodes.length);
    const expectedCode = firstHourCodes[index % firstHourCodes.length];
    const population = numericValue(row.SPOP ?? row.TOT_LVPOP_CO ?? row.TOT_POP_CO ?? row.TOTAL_POPULATION ?? row.LVPOP_CO);
    if (code !== expectedCode) throw new Error('Hourly API row order changed');
    if (!/^\d{8}$/.test(code) || population == null) continue;

    districts[code] ??= { values: Array(24).fill(null) };
    districts[code].values[hour] = Math.round(population * 100) / 100;
  }

  if (!Object.keys(districts).length) throw new Error('No administrative dong population rows were found');
  for (const district of Object.values(districts)) {
    district.values = district.values.map((value) => value == null ? null : Math.round(value * 100) / 100);
  }
  return { date, districts, source: '서울특별시·KT, 서울시 통신데이터' };
}

export async function onRequestGet({ request, env }) {
  const apiKey = env.SEOUL_API_KEY || env.seoul_api_key;
  if (!apiKey) {
    return jsonResponse({ error: 'SEOUL_API_KEY is not configured.' }, 503, { 'cache-control': 'no-store' });
  }

  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/population?schema=4', request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const payload = await loadLatestDay(apiKey);
    const response = jsonResponse(payload, 200, { 'cache-control': 'public, max-age=3600, s-maxage=21600' });
    await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    return jsonResponse({ error: '최신 행정동별 단기외국인 생활인구를 불러오지 못했습니다.' }, 502, { 'cache-control': 'no-store' });
  }
}

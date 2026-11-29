const SERVICE = 'Spop250mFornTempDong';
const BASE = 'http://openapi.seoul.go.kr:8088';
const PAGE_SIZE = 1000;
const HOURS = { dawn: 4, daytime: 14 };
const REQUIRED_DAYS = 7;
const MAX_LOOKBACK_DAYS = 14;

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
  if (!result) {
    if (payload.RESULT?.CODE === 'INFO-200') return null;
    throw new Error('Seoul Open API returned an unexpected response');
  }
  if (result.RESULT?.CODE === 'INFO-200' || Number(result.list_total_count) === 0) return null;
  if (result.RESULT?.CODE !== 'INFO-000') throw new Error('Seoul Open API returned an error');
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

async function findLatestDate(apiKey) {
  const firstPage = await readRows(apiKey, 1, 5);
  const total = Number(firstPage?.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('No population rows are available');
  const lastPage = await readRows(apiKey, total, total);
  const date = [...(firstPage.row ?? []), ...(lastPage?.row ?? [])]
    .map(rowDate)
    .filter((value) => /^\d{8}$/.test(value))
    .sort()
    .at(-1);
  if (!date) throw new Error('Could not find the latest data date');
  return date;
}

function shiftDate(date, dayOffset) {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6)) - 1;
  const day = Number(date.slice(6, 8));
  const shifted = new Date(Date.UTC(year, month, day + dayOffset));
  return `${shifted.getUTCFullYear()}${String(shifted.getUTCMonth() + 1).padStart(2, '0')}${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

function getCode(row) {
  return normalizeDongCode(row.H_DNG_CD ?? row.ADSTRD_CODE_SE ?? row.ADSTRD_CD ?? row.ADSTRD_CODE ?? row.DONG_CODE);
}

function readHourValues(rows, date, expectedCodes) {
  if (!rows || rows.length !== expectedCodes.length) throw new Error('Hourly population block is incomplete');
  const values = {};
  rows.forEach((row, index) => {
    const code = getCode(row);
    const rowDay = rowDate(row);
    if (code !== expectedCodes[index] || (rowDay && rowDay !== date)) {
      throw new Error('Hourly API row order changed');
    }
    values[code] = numericValue(row.SPOP ?? row.TOT_LVPOP_CO ?? row.TOT_POP_CO ?? row.TOTAL_POPULATION ?? row.LVPOP_CO);
  });
  return values;
}

async function loadDay(apiKey, date) {
  const firstPage = await readRows(apiKey, 1, PAGE_SIZE, date);
  if (!firstPage) return null;
  const total = Number(firstPage.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1 || total % 24 !== 0) {
    throw new Error('Daily population rows do not contain 24 complete hourly groups');
  }

  const dongCount = total / 24;
  const firstHourRows = (firstPage.row ?? []).slice(0, dongCount);
  if (firstHourRows.length !== dongCount) throw new Error('The first hourly population block is incomplete');
  const codes = firstHourRows.map(getCode);
  if (new Set(codes).size !== dongCount || codes.some((code) => !/^\d{8}$/.test(code))) {
    throw new Error('Could not identify the hourly administrative dong order');
  }

  const fetchHour = (hour) => {
    const start = hour * dongCount + 1;
    return readRows(apiKey, start, start + dongCount - 1, date);
  };
  const [dawnRows, daytimeRows] = await Promise.all([
    fetchHour(HOURS.dawn),
    fetchHour(HOURS.daytime),
  ]);

  return {
    date,
    dawn: readHourValues(dawnRows?.row, date, codes),
    daytime: readHourValues(daytimeRows?.row, date, codes),
  };
}

function averageAvailable(values) {
  const available = values.filter(Number.isFinite);
  if (!available.length) return null;
  return Math.round((available.reduce((sum, value) => sum + value, 0) / available.length) * 100) / 100;
}

async function loadComparison(apiKey) {
  const latestDate = await findLatestDate(apiKey);
  const days = [];
  for (let offset = 0; offset < MAX_LOOKBACK_DAYS && days.length < REQUIRED_DAYS; offset += 1) {
    const date = shiftDate(latestDate, -offset);
    const day = await loadDay(apiKey, date);
    if (day) days.push(day);
  }
  if (days.length !== REQUIRED_DAYS) throw new Error('Could not find seven available population dates');

  const codes = new Set(days.flatMap((day) => [...Object.keys(day.dawn), ...Object.keys(day.daytime)]));
  const districts = {};
  for (const code of codes) {
    const dawnAverage = averageAvailable(days.map((day) => day.dawn[code]));
    const daytimeAverage = averageAvailable(days.map((day) => day.daytime[code]));
    if (dawnAverage == null || daytimeAverage == null) continue;
    districts[code] = {
      dawnAverage,
      daytimeAverage,
      ratio: dawnAverage > 0 ? Math.round((daytimeAverage / dawnAverage) * 10000) / 10000 : null,
    };
  }

  const dates = days.map((day) => day.date).sort();
  return {
    dates,
    latestDate: dates.at(-1),
    requiredDays: REQUIRED_DAYS,
    districts,
    source: '서울특별시·KT, 서울시 통신데이터',
  };
}

export async function onRequestGet({ request, env }) {
  const apiKey = env.SEOUL_API_KEY || env.seoul_api_key;
  if (!apiKey) {
    return jsonResponse({ error: 'SEOUL_API_KEY is not configured.' }, 503, { 'cache-control': 'no-store' });
  }

  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/population-comparison?schema=1', request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const payload = await loadComparison(apiKey);
    const response = jsonResponse(payload, 200, { 'cache-control': 'public, max-age=3600, s-maxage=21600' });
    await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    return jsonResponse({ error: '최근 일주일의 행정동별 단기외국인 생활인구를 불러오지 못했습니다.' }, 502, { 'cache-control': 'no-store' });
  }
}

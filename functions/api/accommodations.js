import {
  epsg5174ToWgs84,
  geometryAreaKm2,
  getDongShapes,
  parseCoordinate,
  pointInGeometry,
} from '../_shared/geospatial.js';

const SEOUL_BASE = 'http://openapi.seoul.go.kr:8088';
const CITY_HOMESTAY_BASE = 'https://apis.data.go.kr/1741000/foreigner_city_homestays/info';
const SEOUL_SERVICE = 'LOCALDATA_031106';
const PAGE_SIZE = 1000;
const CITY_PAGE_SIZE = 100;
const PAGE_CONCURRENCY = 6;
const CITY_AUTHORITY_GROUPS = [
  Array.from({ length: 8 }, (_, index) => String(3000000 + index * 10000)),
  Array.from({ length: 8 }, (_, index) => String(3080000 + index * 10000)),
  Array.from({ length: 9 }, (_, index) => String(3160000 + index * 10000)),
];

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function canonical(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function fieldValues(row, names) {
  if (!row || typeof row !== 'object') return [];
  const targets = new Set(names.map(canonical));
  return Object.entries(row)
    .filter(([name]) => targets.has(canonical(name)))
    .map(([, value]) => value)
    .filter((value) => value != null && String(value).trim() !== '');
}

function fieldValue(row, names) {
  return fieldValues(row, names)[0];
}

function numericField(row, names) {
  for (const value of fieldValues(row, names)) {
    const number = parseCoordinate(value);
    if (number != null) return number;
  }
  return null;
}

function hasAnyField(row, names) {
  if (!row || typeof row !== 'object') return false;
  const targets = new Set(names.map(canonical));
  return Object.keys(row).some((name) => targets.has(canonical(name)));
}

function isDataRow(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && (hasAnyField(value, ['CRD_INFO_X', 'CRD_INFO_Y', 'X', 'Y', 'BPLC_NM', 'LOTNO_ADDR', 'SITEWHLADDR']));
}

function findRows(value, depth = 0) {
  if (depth > 8 || value == null) return null;
  if (Array.isArray(value)) {
    const rows = value.filter(isDataRow);
    return rows.length ? rows : null;
  }
  if (typeof value !== 'object') return null;
  const preferred = ['item', 'row', 'record', 'records', 'list', 'items', 'data', 'body', 'response', 'result', 'foreigner_city_homestays'];
  for (const name of preferred) {
    const key = Object.keys(value).find((candidate) => canonical(candidate) === canonical(name));
    if (key == null) continue;
    const rows = findRows(value[key], depth + 1);
    if (rows) return rows;
  }
  if (isDataRow(value)) return [value];
  for (const child of Object.values(value)) {
    const rows = findRows(child, depth + 1);
    if (rows) return rows;
  }
  return null;
}

function findTotalCount(value, depth = 0) {
  if (depth > 8 || value == null || typeof value !== 'object') return null;
  const totalNames = new Set(['totalcount', 'listtotalcount', 'totalcountnumber', 'total_count', 'total']);
  for (const [name, raw] of Object.entries(value)) {
    if (!totalNames.has(canonical(name))) continue;
    const number = Number(String(raw).replaceAll(',', '').trim());
    if (Number.isSafeInteger(number) && number >= 0) return number;
  }
  for (const child of Object.values(value)) {
    const total = findTotalCount(child, depth + 1);
    if (total != null) return total;
  }
  return null;
}

function findResultCode(value, depth = 0) {
  if (depth > 8 || value == null || typeof value !== 'object') return null;
  for (const [name, child] of Object.entries(value)) {
    if (['resultcode', 'returncode'].includes(canonical(name)) && child != null) return String(child).trim();
  }
  for (const child of Object.values(value)) {
    const code = findResultCode(child, depth + 1);
    if (code != null) return code;
  }
  return null;
}

function checkCityResponse(payload) {
  const resultCode = findResultCode(payload);
  if (resultCode && !['00', '0', '000', 'INFO-000', 'INFO-200'].includes(resultCode.toUpperCase())) {
    throw new Error('The city homestay API returned an error.');
  }
}

async function readCityPage(apiKey, pageNo, authorityCode) {
  const url = new URL(CITY_HOMESTAY_BASE);
  url.searchParams.set('serviceKey', apiKey);
  url.searchParams.set('pageNo', String(pageNo));
  url.searchParams.set('numOfRows', String(CITY_PAGE_SIZE));
  url.searchParams.set('returnType', 'json');
  url.searchParams.set('cond[OPN_ATMY_GRP_CD::EQ]', authorityCode);
  url.searchParams.set('cond[SALS_STTS_CD::EQ]', '01');
  url.searchParams.set('cond[DTL_SALS_STTS_CD::EQ]', '13');
  const response = await fetch(url);
  if (!response.ok) throw new Error('The city homestay API request failed.');
  const payload = await response.json();
  checkCityResponse(payload);
  const rows = findRows(payload) ?? [];
  const total = findTotalCount(payload);
  if (!rows.length && total == null) throw new Error('The city homestay API response did not contain records.');
  return { rows, total };
}

async function readAllCityRows(apiKey, groupNumber) {
  const authorityCodes = CITY_AUTHORITY_GROUPS[groupNumber - 1];
  const firstPages = [];
  for (let index = 0; index < authorityCodes.length; index += PAGE_CONCURRENCY) {
    const batch = authorityCodes.slice(index, index + PAGE_CONCURRENCY);
    const pages = await Promise.all(batch.map((authorityCode) => readCityPage(apiKey, 1, authorityCode)));
    firstPages.push(...pages);
  }
  const rows = [];
  const remainingPages = [];
  for (let index = 0; index < authorityCodes.length; index += 1) {
    const authorityCode = authorityCodes[index];
    const firstPage = firstPages[index];
    if (firstPage.total == null) throw new Error('The city homestay API omitted its row count.');
    rows.push(...firstPage.rows);
    for (let pageNo = 2; pageNo <= Math.ceil(firstPage.total / CITY_PAGE_SIZE); pageNo += 1) {
      remainingPages.push({ authorityCode, pageNo });
    }
  }
  if (authorityCodes.length + remainingPages.length >= 50) throw new Error('The city homestay page group is too large to fetch safely.');
  for (let index = 0; index < remainingPages.length; index += PAGE_CONCURRENCY) {
    const batch = remainingPages.slice(index, index + PAGE_CONCURRENCY);
    const pages = await Promise.all(batch.map(({ pageNo, authorityCode }) => readCityPage(apiKey, pageNo, authorityCode)));
    for (const page of pages) rows.push(...page.rows);
  }
  const expectedRows = firstPages.reduce((sum, page) => sum + (page.total ?? 0), 0);
  if (rows.length < expectedRows) throw new Error('The city homestay API pages were incomplete.');
  return rows;
}

function rowsInSeoulResponse(result) {
  if (Array.isArray(result?.row)) return result.row;
  return result?.row ? [result.row] : [];
}

async function readSeoulPage(apiKey, start, end) {
  const url = `${SEOUL_BASE}/${encodeURIComponent(apiKey)}/json/${SEOUL_SERVICE}/${start}/${end}/`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('The Seoul Open API request failed.');
  const payload = await response.json();
  const result = payload[SEOUL_SERVICE];
  if (!result && payload.RESULT?.CODE === 'INFO-200') return { rows: [], total: 0 };
  if (!result || !['INFO-000', 'INFO-200'].includes(result.RESULT?.CODE)) {
    throw new Error('The Seoul Open API returned an error.');
  }
  return { rows: rowsInSeoulResponse(result), total: Number(result.list_total_count ?? 0) };
}

async function readAllSeoulRows(apiKey) {
  const firstPage = await readSeoulPage(apiKey, 1, PAGE_SIZE);
  if (firstPage.total === 0) return [];
  if (!Number.isSafeInteger(firstPage.total) || firstPage.total < 0) throw new Error('The Seoul Open API returned an invalid row count.');
  const rows = [...firstPage.rows];
  const starts = [];
  for (let start = PAGE_SIZE + 1; start <= firstPage.total; start += PAGE_SIZE) starts.push(start);
  for (let index = 0; index < starts.length; index += PAGE_CONCURRENCY) {
    const batch = starts.slice(index, index + PAGE_CONCURRENCY);
    const pages = await Promise.all(batch.map((start) => readSeoulPage(apiKey, start, Math.min(start + PAGE_SIZE - 1, firstPage.total))));
    for (const page of pages) rows.push(...page.rows);
  }
  if (rows.length < firstPage.total) throw new Error('The Seoul Open API pages were incomplete.');
  return rows;
}

function isOpenRecord(row) {
  const status = String(fieldValue(row, ['TRDSTATEGBN', 'SALS_STTS_CD', 'TRD_STATE_GBN']) ?? '').trim();
  const detail = String(fieldValue(row, ['DTLSTATEGBN', 'DTL_SALS_STTS_CD', 'DTL_SALS_STATE_CD']) ?? '').trim();
  const statusName = String(fieldValue(row, ['TRDSTATENM', 'SALS_STTS_NM', 'TRD_STATE_NM']) ?? '').trim();
  const detailName = String(fieldValue(row, ['DTLSTATENM', 'DTL_SALS_STTS_NM', 'DTL_SALS_STATE_NM']) ?? '').trim();
  const activeCodes = ['01', '1'];
  const openCodes = ['13', '1'];
  if (status && !activeCodes.includes(status) && !['영업/정상', '영업', '정상'].includes(statusName)) return false;
  if (detail && !openCodes.includes(detail) && !['영업중', '영업', '정상'].includes(detailName)) return false;
  const cancelled = fieldValue(row, ['APVCANCELYMD', 'LCPMT_RTRCN_YMD', 'LCPMT_CANCL_YMD', 'APV_CANCEL_YMD']);
  const closed = fieldValue(row, ['DCBYMD', 'CBIZ_CLSR_YMD', 'CLOSE_YMD', 'CLSBIZ_YMD']);
  return !cancelled && !closed;
}

function isSeoulAddress(row) {
  const addresses = fieldValues(row, [
    'ROAD_NM_ADDR', 'LOTNO_ADDR', 'RDNWHLADDR', 'SITEWHLADDR', 'LOC_ADDR', 'ADDR', 'ADDRESS',
  ]).map((value) => String(value).trim());
  return addresses.some((address) => address.startsWith('서울특별시') || address.startsWith('서울시') || address.startsWith('서울 '));
}

function coordinate(row, axis) {
  const names = axis === 'x'
    ? ['CRD_INFO_X', 'X', 'COORD_X', 'X_COORD', 'COORDINATE_X']
    : ['CRD_INFO_Y', 'Y', 'COORD_Y', 'Y_COORD', 'COORDINATE_Y'];
  return numericField(row, names);
}

function summarizeLocations(rows, dongShapes, source, seoulOnly) {
  const countsByDong = Object.fromEntries(dongShapes.map((dong) => [dong.code, 0]));
  const areaKm2ByDong = Object.fromEntries(dongShapes.map((dong) => [
    dong.code,
    Math.round(geometryAreaKm2(dong.geometry) * 10000) / 10000,
  ]));
  const eligibleRows = rows.filter((row) => isOpenRecord(row) && (!seoulOnly || isSeoulAddress(row)));
  let mappedLocations = 0;
  let missingCoordinateLocations = 0;

  for (const row of eligibleRows) {
    const easting = coordinate(row, 'x');
    const northing = coordinate(row, 'y');
    if (easting == null || northing == null) {
      missingCoordinateLocations += 1;
      continue;
    }
    const [longitude, latitude] = epsg5174ToWgs84(easting, northing);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) continue;
    const dong = dongShapes.find((feature) => longitude >= feature.minLon && longitude <= feature.maxLon
      && latitude >= feature.minLat && latitude <= feature.maxLat
      && pointInGeometry(longitude, latitude, feature.geometry));
    if (dong) {
      countsByDong[dong.code] += 1;
      mappedLocations += 1;
    }
  }

  return {
    countsByDong,
    areaKm2ByDong,
    source,
    activeRecords: eligibleRows.length,
    mappedLocations,
    missingCoordinateLocations,
  };
}

async function loadAccommodationData(type, env, groupNumber) {
  const [rows, dongShapes] = await Promise.all(type === 'homestay'
    ? [readAllCityRows(env.FOREIGNER_HOMESTAY_API_KEY || env.DATA_GO_KR_SERVICE_KEY, groupNumber), getDongShapes(env)]
    : [readAllSeoulRows(env.SEOUL_API_KEY || env.seoul_api_key), getDongShapes(env)]);
  return type === 'homestay'
    ? summarizeLocations(rows, dongShapes, '행정안전부 외국인관광도시민박업 인허가 정보', true)
    : summarizeLocations(rows, dongShapes, '서울시 한옥체험업 인허가 정보', false);
}

export async function onRequestGet({ request, env }) {
  const searchParams = new URL(request.url).searchParams;
  const type = searchParams.get('type') || 'homestay';
  const groupNumber = Number(searchParams.get('group'));
  if (!['homestay', 'hanok'].includes(type)) {
    return jsonResponse({ error: '지원하지 않는 업종입니다.' }, 400, { 'cache-control': 'no-store' });
  }
  if (type === 'homestay' && (!Number.isInteger(groupNumber) || groupNumber < 1 || groupNumber > CITY_AUTHORITY_GROUPS.length)) {
    return jsonResponse({ error: '도시민박 자료 그룹은 1, 2, 3 중 하나여야 합니다.' }, 400, { 'cache-control': 'no-store' });
  }
  if (type === 'homestay' && !(env.FOREIGNER_HOMESTAY_API_KEY || env.DATA_GO_KR_SERVICE_KEY)) {
    return jsonResponse({ error: 'FOREIGNER_HOMESTAY_API_KEY is not configured.' }, 503, { 'cache-control': 'no-store' });
  }
  if (type === 'hanok' && !(env.SEOUL_API_KEY || env.seoul_api_key)) {
    return jsonResponse({ error: 'SEOUL_API_KEY is not configured.' }, 503, { 'cache-control': 'no-store' });
  }

  const cache = caches.default;
  const cacheKey = new Request(new URL(`/api/accommodations?type=${type}&group=${type === 'homestay' ? groupNumber : 'all'}&schema=2`, request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const payload = await loadAccommodationData(type, env, groupNumber);
    const response = jsonResponse(payload, 200, { 'cache-control': 'public, max-age=3600, s-maxage=21600' });
    await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    const label = type === 'homestay' ? '외국인관광도시민박업' : '한옥체험업';
    return jsonResponse({ error: `${label} 자료를 불러오지 못했습니다.` }, 502, { 'cache-control': 'no-store' });
  }
}

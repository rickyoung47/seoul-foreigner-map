import { readFile, writeFile } from 'node:fs/promises';
import { epsg5174ToWgs84, parseCoordinate } from '../functions/_shared/geospatial.js';

const API_URL = 'https://apis.data.go.kr/1741000/foreigner_city_homestays/info';
const PAGE_SIZE = 100;
const CONCURRENCY = 6;
const GROUPS = [
  Array.from({ length: 8 }, (_, index) => String(3000000 + index * 10000)),
  Array.from({ length: 8 }, (_, index) => String(3080000 + index * 10000)),
  Array.from({ length: 9 }, (_, index) => String(3160000 + index * 10000)),
].flat();
const SEOUL_EASTING_ORIGIN = 900000;
const SEOUL_NORTHING_ORIGIN = 1900000;
const CELL_SIZE_METERS = 250;

function envValue(text, name) {
  const line = text.split(/\r?\n/).find((item) => item.trim().startsWith(name + '='));
  if (!line) return '';
  return line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '');
}

async function loadApiKey() {
  if (process.env.FOREIGNER_HOMESTAY_API_KEY) return process.env.FOREIGNER_HOMESTAY_API_KEY.trim();
  if (process.env.DATA_GO_KR_SERVICE_KEY) return process.env.DATA_GO_KR_SERVICE_KEY.trim();
  const envText = await readFile(new URL('../.env', import.meta.url), 'utf8').catch(() => '');
  const key = envValue(envText, 'FOREIGNER_HOMESTAY_API_KEY') || envValue(envText, 'DATA_GO_KR_SERVICE_KEY');
  if (!key) throw new Error('FOREIGNER_HOMESTAY_API_KEY가 환경 변수 또는 .env에 필요합니다.');
  return key;
}

function canonical(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findRows(value, depth = 0) {
  if (depth > 8 || value == null) return null;
  if (Array.isArray(value)) {
    const rows = value.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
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
  for (const child of Object.values(value)) {
    const rows = findRows(child, depth + 1);
    if (rows) return rows;
  }
  return null;
}

function findNumber(value, names, depth = 0) {
  if (depth > 8 || value == null || typeof value !== 'object') return null;
  const targets = new Set(names.map(canonical));
  for (const [name, raw] of Object.entries(value)) {
    if (!targets.has(canonical(name))) continue;
    const number = Number(String(raw).replaceAll(',', '').trim());
    if (Number.isSafeInteger(number) && number >= 0) return number;
  }
  for (const child of Object.values(value)) {
    const number = findNumber(child, names, depth + 1);
    if (number != null) return number;
  }
  return null;
}

function findResultCode(value, depth = 0) {
  if (depth > 8 || value == null || typeof value !== 'object') return null;
  for (const [name, raw] of Object.entries(value)) {
    if (['resultcode', 'returncode'].includes(canonical(name)) && raw != null) return String(raw).trim();
  }
  for (const child of Object.values(value)) {
    const code = findResultCode(child, depth + 1);
    if (code != null) return code;
  }
  return null;
}

async function readPage(apiKey, authorityCode, pageNo) {
  const url = new URL(API_URL);
  url.searchParams.set('serviceKey', apiKey);
  url.searchParams.set('pageNo', String(pageNo));
  url.searchParams.set('numOfRows', String(PAGE_SIZE));
  url.searchParams.set('returnType', 'json');
  url.searchParams.set('cond[OPN_ATMY_GRP_CD::EQ]', authorityCode);
  url.searchParams.set('cond[SALS_STTS_CD::EQ]', '01');
  url.searchParams.set('cond[DTL_SALS_STTS_CD::EQ]', '13');
  const response = await fetch(url);
  if (!response.ok) throw new Error('외국인관광도시민박업 API 요청에 실패했습니다.');
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('외국인관광도시민박업 API 응답을 JSON으로 읽지 못했습니다.');
  }
  const resultCode = findResultCode(payload);
  if (resultCode && !['00', '0', '000', 'INFO-000', 'INFO-200'].includes(resultCode.toUpperCase())) {
    throw new Error('외국인관광도시민박업 API가 오류를 반환했습니다.');
  }
  const rows = findRows(payload) || [];
  const total = findNumber(payload, ['totalCount', 'listTotalCount', 'total']);
  if (!rows.length && total == null) throw new Error('API 응답에 업소 자료가 없습니다.');
  return { rows, total: total == null ? rows.length : total };
}

async function readAllRows(apiKey) {
  const firstPages = [];
  for (let start = 0; start < GROUPS.length; start += CONCURRENCY) {
    const batch = GROUPS.slice(start, start + CONCURRENCY);
    firstPages.push(...await Promise.all(batch.map((code) => readPage(apiKey, code, 1))));
  }
  const rows = [];
  const remaining = [];
  for (let index = 0; index < GROUPS.length; index += 1) {
    const firstPage = firstPages[index];
    rows.push(...firstPage.rows);
    for (let pageNo = 2; pageNo <= Math.ceil(firstPage.total / PAGE_SIZE); pageNo += 1) {
      remaining.push({ authorityCode: GROUPS[index], pageNo });
    }
  }
  for (let start = 0; start < remaining.length; start += CONCURRENCY) {
    const batch = remaining.slice(start, start + CONCURRENCY);
    const pages = await Promise.all(batch.map(({ authorityCode, pageNo }) => readPage(apiKey, authorityCode, pageNo)));
    pages.forEach((page) => rows.push(...page.rows));
  }
  const expected = firstPages.reduce((sum, page) => sum + page.total, 0);
  if (rows.length < expected) throw new Error('API 자료를 모두 가져오지 못했습니다.');
  return rows;
}

function getField(row, names) {
  const targets = new Set(names.map(canonical));
  for (const [name, value] of Object.entries(row || {})) {
    if (targets.has(canonical(name)) && value != null && String(value).trim() !== '') return value;
  }
  return null;
}

function isSeoulRow(row) {
  const address = String(getField(row, ['ROAD_NM_ADDR', 'LOTNO_ADDR', 'RDNWHLADDR', 'SITEWHLADDR', 'LOC_ADDR', 'ADDRESS']) || '').trim();
  return address.startsWith('서울특별시') || address.startsWith('서울시') || address.startsWith('서울 ');
}

function isActiveRow(row) {
  const status = String(getField(row, ['SALS_STTS_CD', 'TRDSTATEGBN', 'TRD_STATE_GBN']) || '').trim();
  const detail = String(getField(row, ['DTL_SALS_STTS_CD', 'DTLSTATEGBN', 'DTL_SALS_STATE_CD']) || '').trim();
  const closed = getField(row, ['LCPMT_RTRCN_YMD', 'APVCANCELYMD', 'CBIZ_CLSR_YMD', 'DCBYMD', 'CLOSE_YMD']);
  return (!status || ['01', '1'].includes(status))
    && (!detail || ['13', '1'].includes(detail))
    && !closed;
}

function wgs84ToUtmK(longitude, latitude) {
  const a = 6378137;
  const flattening = 1 / 298.257222101;
  const eccentricitySquared = flattening * (2 - flattening);
  const secondEccentricitySquared = eccentricitySquared / (1 - eccentricitySquared);
  const scale = 0.9996;
  const latitudeRadians = latitude * Math.PI / 180;
  const longitudeRadians = longitude * Math.PI / 180;
  const latitudeOrigin = 38 * Math.PI / 180;
  const longitudeOrigin = 127.5 * Math.PI / 180;
  const sinLatitude = Math.sin(latitudeRadians);
  const cosLatitude = Math.cos(latitudeRadians);
  const tanLatitude = Math.tan(latitudeRadians);
  const n = a / Math.sqrt(1 - eccentricitySquared * sinLatitude * sinLatitude);
  const t = tanLatitude * tanLatitude;
  const c = secondEccentricitySquared * cosLatitude * cosLatitude;
  const A = cosLatitude * (longitudeRadians - longitudeOrigin);
  const meridionalArc = (latitudeValue) => a * (
    (1 - eccentricitySquared / 4 - 3 * eccentricitySquared ** 2 / 64 - 5 * eccentricitySquared ** 3 / 256) * latitudeValue
    - (3 * eccentricitySquared / 8 + 3 * eccentricitySquared ** 2 / 32 + 45 * eccentricitySquared ** 3 / 1024) * Math.sin(2 * latitudeValue)
    + (15 * eccentricitySquared ** 2 / 256 + 45 * eccentricitySquared ** 3 / 1024) * Math.sin(4 * latitudeValue)
    - 35 * eccentricitySquared ** 3 / 3072 * Math.sin(6 * latitudeValue)
  );
  const easting = 1000000 + scale * n * (
    A + (1 - t + c) * A ** 3 / 6
    + (5 - 18 * t + t ** 2 + 72 * c - 58 * secondEccentricitySquared) * A ** 5 / 120
  );
  const northing = 2000000 + scale * (
    meridionalArc(latitudeRadians) - meridionalArc(latitudeOrigin)
    + n * tanLatitude * (
      A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24
      + (61 - 58 * t + t ** 2 + 600 * c - 330 * secondEccentricitySquared) * A ** 6 / 720
    )
  );
  return [easting, northing];
}

function gridId(easting, northing) {
  if (easting < SEOUL_EASTING_ORIGIN || easting >= SEOUL_EASTING_ORIGIN + 100000
    || northing < SEOUL_NORTHING_ORIGIN || northing >= SEOUL_NORTHING_ORIGIN + 100000) return null;
  const west = SEOUL_EASTING_ORIGIN + Math.floor((easting - SEOUL_EASTING_ORIGIN) / CELL_SIZE_METERS) * CELL_SIZE_METERS;
  const south = SEOUL_NORTHING_ORIGIN + Math.floor((northing - SEOUL_NORTHING_ORIGIN) / CELL_SIZE_METERS) * CELL_SIZE_METERS;
  const xCode = String(Math.round((west - SEOUL_EASTING_ORIGIN) / 10)).padStart(4, '0');
  const yCode = String(Math.round((south - SEOUL_NORTHING_ORIGIN) / 10)).padStart(4, '0');
  return '다사' + xCode + yCode;
}

async function main() {
  const rows = await readAllRows(await loadApiKey());
  const cells = new Map();
  let activeSeoulRecords = 0;
  let mappedLocations = 0;
  let missingCoordinates = 0;
  let outsideSeoulGrid = 0;

  for (const row of rows) {
    if (!isActiveRow(row) || !isSeoulRow(row)) continue;
    activeSeoulRecords += 1;
    const x = parseCoordinate(getField(row, ['CRD_INFO_X', 'X', 'COORD_X', 'X_COORD', 'COORDINATE_X']));
    const y = parseCoordinate(getField(row, ['CRD_INFO_Y', 'Y', 'COORD_Y', 'Y_COORD', 'COORDINATE_Y']));
    if (x == null || y == null) {
      missingCoordinates += 1;
      continue;
    }
    const [longitude, latitude] = epsg5174ToWgs84(x, y);
    const [easting, northing] = wgs84ToUtmK(longitude, latitude);
    const id = gridId(easting, northing);
    if (!id) {
      outsideSeoulGrid += 1;
      continue;
    }
    cells.set(id, (cells.get(id) || 0) + 1);
    mappedLocations += 1;
  }

  if (!mappedLocations) throw new Error('서울시 업소 위치를 250m 격자에 연결하지 못했습니다.');
  const payload = {
    source: '행정안전부 외국인관광도시민박업 조회서비스',
    generatedAt: new Date().toISOString(),
    coordinateTransform: 'EPSG:5174 → EPSG:4326 → EPSG:5179',
    cellSizeMeters: CELL_SIZE_METERS,
    activeSeoulRecords,
    mappedLocations,
    missingCoordinates,
    outsideSeoulGrid,
    cells: Object.fromEntries([...cells.entries()].sort(([a], [b]) => a.localeCompare(b, 'ko'))),
  };
  const destination = new URL('../data/homestay-grid.json', import.meta.url);
  const json = JSON.stringify(payload) + '\n';
  await writeFile(destination, json, 'utf8');
  console.log('서울 영업 중 업소: ' + activeSeoulRecords.toLocaleString('ko-KR') + '곳');
  console.log('격자에 연결: ' + mappedLocations.toLocaleString('ko-KR') + '곳 / ' + cells.size.toLocaleString('ko-KR') + '개 격자');
  console.log('좌표 없음: ' + missingCoordinates.toLocaleString('ko-KR') + '곳 · 서울 격자 밖: ' + outsideSeoulGrid.toLocaleString('ko-KR') + '곳');
  console.log('저장: data/homestay-grid.json (' + (Buffer.byteLength(json) / 1000).toFixed(1) + ' KB)');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

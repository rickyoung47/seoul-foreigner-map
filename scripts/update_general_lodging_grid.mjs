import { readFile, writeFile } from 'node:fs/promises';
import { epsg5174ToWgs84, parseCoordinate } from '../functions/_shared/geospatial.js';

const API_BASE = 'http://openapi.seoul.go.kr:8088';
const SERVICE = 'LOCALDATA_031103';
const PAGE_SIZE = 1000;
const PAGE_CONCURRENCY = 8;
const CELL_SIZE_METERS = 250;
const EASTING_ORIGIN = 900000;
const NORTHING_ORIGIN = 1900000;
const TARGET_SUBTYPES = [
  '여관업',
  '여인숙업',
  '숙박업(생활)',
  '일반호텔',
  '숙박업 기타',
];
const TARGET_SUBTYPE_KEYS = new Set(TARGET_SUBTYPES.map((value) => value.replace(/\s+/g, '')));

function envValue(text, name) {
  const line = text.split(/\r?\n/).find((item) => item.trim().startsWith(name + '='));
  if (!line) return '';
  return line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '');
}

async function loadApiKey() {
  if (process.env.SEOUL_API_KEY?.trim()) return process.env.SEOUL_API_KEY.trim();
  const envText = await readFile(new URL('../.env', import.meta.url), 'utf8').catch(() => '');
  const key = envValue(envText, 'SEOUL_API_KEY') || envValue(envText, 'seoul_api_key');
  if (!key) throw new Error('SEOUL_API_KEY가 환경 변수 또는 .env에 필요합니다.');
  return key;
}

function rowsIn(result) {
  if (Array.isArray(result?.row)) return result.row;
  return result?.row ? [result.row] : [];
}

async function readPage(apiKey, start, end) {
  const url = API_BASE + '/' + encodeURIComponent(apiKey) + '/json/' + SERVICE + '/' + start + '/' + end + '/';
  const response = await fetch(url);
  if (!response.ok) throw new Error('서울시 숙박업 API 요청에 실패했습니다.');
  const payload = await response.json();
  const result = payload[SERVICE];
  if (!result || result.RESULT?.CODE !== 'INFO-000') {
    throw new Error('서울시 숙박업 API 응답을 확인하지 못했습니다.');
  }
  return result;
}

async function readAllRows(apiKey) {
  const firstPage = await readPage(apiKey, 1, PAGE_SIZE);
  const total = Number(firstPage.list_total_count);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('숙박업 자료가 없습니다.');
  const rows = rowsIn(firstPage);
  const starts = [];
  for (let start = PAGE_SIZE + 1; start <= total; start += PAGE_SIZE) starts.push(start);

  for (let index = 0; index < starts.length; index += PAGE_CONCURRENCY) {
    const batch = starts.slice(index, index + PAGE_CONCURRENCY);
    const pages = await Promise.all(batch.map((start) => readPage(apiKey, start, Math.min(start + PAGE_SIZE - 1, total))));
    for (const page of pages) rows.push(...rowsIn(page));
  }
  if (rows.length !== total) throw new Error('서울시 숙박업 API 자료를 모두 가져오지 못했습니다.');
  return { rows, total };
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
  if (easting < EASTING_ORIGIN || easting >= EASTING_ORIGIN + 100000
    || northing < NORTHING_ORIGIN || northing >= NORTHING_ORIGIN + 100000) return null;
  const west = EASTING_ORIGIN + Math.floor((easting - EASTING_ORIGIN) / CELL_SIZE_METERS) * CELL_SIZE_METERS;
  const south = NORTHING_ORIGIN + Math.floor((northing - NORTHING_ORIGIN) / CELL_SIZE_METERS) * CELL_SIZE_METERS;
  const xCode = String(Math.round((west - EASTING_ORIGIN) / 10)).padStart(4, '0');
  const yCode = String(Math.round((south - NORTHING_ORIGIN) / 10)).padStart(4, '0');
  return '다사' + xCode + yCode;
}

async function main() {
  const { rows, total } = await readAllRows(await loadApiKey());
  const cells = new Map();
  const subtypeTotals = Object.fromEntries(TARGET_SUBTYPES.map((subtype) => [subtype, 0]));
  let activeRecords = 0;
  let selectedRecords = 0;
  let mappedLocations = 0;
  let missingCoordinates = 0;
  let outsideSeoulGrid = 0;

  for (const row of rows) {
    if (String(row.TRDSTATEGBN ?? '').trim() !== '01'
      || String(row.DTLSTATEGBN ?? '').trim() !== '01') continue;
    activeRecords += 1;
    const subtype = String(row.SNTUPTAENM ?? '').normalize('NFKC').trim();
    const subtypeKey = subtype.replace(/\s+/g, '');
    if (!TARGET_SUBTYPE_KEYS.has(subtypeKey)) continue;
    const canonicalSubtype = TARGET_SUBTYPES.find((item) => item.replace(/\s+/g, '') === subtypeKey);
    subtypeTotals[canonicalSubtype] += 1;
    selectedRecords += 1;

    const x = parseCoordinate(row.X);
    const y = parseCoordinate(row.Y);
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

  if (!selectedRecords) throw new Error('선택한 숙박업 위생업태 자료가 없습니다.');
  const [population, tourism, cityHomestay] = await Promise.all([
    readFile(new URL('../data/population-grid.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../data/lodging-grid.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../data/homestay-grid.json', import.meta.url), 'utf8').then(JSON.parse),
  ]);
  const gridIds = new Set([
    ...Object.keys(population.cells || {}),
    ...Object.keys(tourism.cells || {}),
    ...Object.keys(cityHomestay.cells || {}),
    ...cells.keys(),
  ]);
  const cellsByGrid = Object.fromEntries([...gridIds].sort((a, b) => a.localeCompare(b, 'ko'))
    .map((id) => [id, cells.get(id) || 0]));
  const payload = {
    source: '서울특별시 숙박업 인허가 정보',
    service: SERVICE,
    generatedAt: new Date().toISOString(),
    coordinateTransform: 'EPSG:5174 → EPSG:4326 → EPSG:5179',
    cellSizeMeters: CELL_SIZE_METERS,
    selectedSubtypes: TARGET_SUBTYPES,
    apiRows: total,
    activeRecords,
    selectedRecords,
    mappedLocations,
    missingCoordinates,
    outsideSeoulGrid,
    subtypeTotals,
    cellCount: Object.keys(cellsByGrid).length,
    cells: cellsByGrid,
  };
  const destination = new URL('../data/general-lodging-grid.json', import.meta.url);
  const json = JSON.stringify(payload) + '\n';
  await writeFile(destination, json, 'utf8');
  console.log('서울시 숙박업 API 행: ' + total.toLocaleString('ko-KR'));
  console.log('영업 중 숙소: ' + activeRecords.toLocaleString('ko-KR') + '곳');
  console.log('선택한 위생업태 숙소: ' + selectedRecords.toLocaleString('ko-KR') + '곳');
  console.log('격자에 연결: ' + mappedLocations.toLocaleString('ko-KR') + '곳 / ' + cells.size.toLocaleString('ko-KR') + '개 격자');
  console.log('좌표 없음: ' + missingCoordinates.toLocaleString('ko-KR') + '곳 · 서울 격자 밖: ' + outsideSeoulGrid.toLocaleString('ko-KR') + '곳');
  console.log('저장: data/general-lodging-grid.json (' + (Buffer.byteLength(json) / 1000).toFixed(1) + ' KB)');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

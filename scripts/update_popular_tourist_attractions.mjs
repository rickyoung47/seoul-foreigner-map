import { readFile, writeFile } from 'node:fs/promises';

const SOURCE_FILE = '../data/popular-tourist-attractions.csv';
const DESTINATION_FILE = '../data/popular_tourist_attractions.json';
const CELL_SIZE_METERS = 250;
const EASTING_ORIGIN = 900000;
const NORTHING_ORIGIN = 1900000;

const LOCATION_BY_RANK = {
  1: { lat: 37.5118733, lon: 127.0591105, source: 'OpenStreetMap' },
  2: { lat: 37.5110774, lon: 127.0981905, source: 'OpenStreetMap' },
  3: { lat: 37.5256731, lon: 126.9360586, source: 'OpenStreetMap' },
  4: { lat: 37.5239642, lon: 126.9803144, source: 'OpenStreetMap' },
  5: { lat: 37.4797475, lon: 127.0133947, source: 'OpenStreetMap' },
  6: { lat: 37.5296337, lon: 126.9658127, source: 'OpenStreetMap · I’Park Mall' },
  7: { lat: 37.5088730, lon: 126.9939435, source: 'OpenStreetMap' },
  8: { lat: 37.5192729, lon: 127.1217229, source: 'OpenStreetMap' },
  9: { lat: 37.5298288, lon: 127.0681098, source: 'OpenStreetMap' },
  10: { lat: 37.5488862, lon: 127.0804753, source: 'OpenStreetMap' },
  11: { lat: 37.5659080, lon: 126.8256652, source: 'OpenStreetMap' },
  12: { lat: 37.5528577, lon: 126.9999139, source: 'OpenStreetMap' },
  13: { lat: 37.6014180, lon: 126.9802890, source: 'OpenStreetMap · 북악산로 267' },
  14: { lat: 37.4653692, lon: 127.0820682, source: 'OpenStreetMap' },
  15: { lat: 37.5121831, lon: 127.0726803, source: 'OpenStreetMap' },
  16: { lat: 37.5710656, lon: 126.8346641, source: 'OpenStreetMap' },
  17: { lat: 37.5683021, lon: 126.8972477, source: 'OpenStreetMap' },
  18: { lat: 37.5788651, lon: 126.9806797, source: 'OpenStreetMap' },
  19: { lat: 37.5359715, lon: 126.9772916, source: 'OpenStreetMap' },
  20: { lat: 37.5250679, lon: 127.0159854, source: 'OpenStreetMap' },
  21: { lat: 37.5151321, lon: 127.0567944, source: 'OpenStreetMap' },
  22: { lat: 37.5307847, lon: 126.8792558, source: 'OpenStreetMap' },
  23: { lat: 37.5136468, lon: 127.1051485, source: 'OpenStreetMap' },
  24: { lat: 37.5175725, lon: 127.0843282, source: 'OpenStreetMap' },
  25: { lat: 37.5433175, lon: 127.0332118, source: 'OpenStreetMap' },
  26: { lat: 37.4981936, lon: 126.8670731, source: 'OpenStreetMap' },
  27: { lat: 37.5131846, lon: 127.0586092, source: 'OpenStreetMap' },
  28: { lat: 37.5653629860767, lon: 126.829388763217, source: 'LG아트센터 서울 도로명주소 좌표' },
  29: { lat: 37.6382028, lon: 126.9465455, source: 'OpenStreetMap' },
  30: { lat: 37.5797540, lon: 126.9766818, source: 'OpenStreetMap' },
};

function parseCsvLine(line) {
  const fields = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) {
      fields.push(value);
      value = '';
    } else value += character;
  }
  fields.push(value);
  return fields;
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
  const csv = (await readFile(new URL(SOURCE_FILE, import.meta.url), 'utf8')).replace(/^\uFEFF/, '');
  const rows = csv.trim().split(/\r?\n/).slice(1).map(parseCsvLine);
  const attractions = rows.map((fields) => {
    const rank = Number(fields[0]);
    if (!Number.isInteger(rank) || rank < 1 || rank > 30) return null;
    const location = LOCATION_BY_RANK[rank];
    if (!location) throw new Error('순위 ' + rank + ' 관광지의 위치 좌표가 없습니다.');
    const [easting, northing] = wgs84ToUtmK(location.lon, location.lat);
    const cellId = gridId(easting, northing);
    if (!cellId) throw new Error('순위 ' + rank + ' 관광지가 서울 격자 범위 밖입니다.');
    return {
      rank,
      name: fields[1].trim(),
      category: fields[2].trim(),
      ageGroup: fields[3].trim(),
      sharePercent: Number(fields[4].replace(/[^\d.\-]/g, '')),
      tourismId: fields[5].trim(),
      latitude: location.lat,
      longitude: location.lon,
      gridId: cellId,
      coordinateSource: location.source,
    };
  }).filter(Boolean).sort((a, b) => a.rank - b.rank);
  if (attractions.length !== 30) throw new Error('CSV에서 인기관광지 1~30위 전체를 읽지 못했습니다.');

  const payload = {
    source: '한국관광 데이터랩 세대별 인기관광지(전체) CSV',
    sourceFile: 'data/popular-tourist-attractions.csv',
    generatedAt: new Date().toISOString(),
    cellSizeMeters: CELL_SIZE_METERS,
    coordinateSystem: 'WGS84 → EPSG:5179 → 250m grid',
    coordinatesAttribution: 'OpenStreetMap contributors; LG아트센터 서울 주소 좌표',
    attractions,
  };
  await writeFile(new URL(DESTINATION_FILE, import.meta.url), JSON.stringify(payload) + '\n', 'utf8');
  console.log('인기관광지: ' + attractions.length + '곳');
  console.log('표시 대상 격자: ' + new Set(attractions.map((attraction) => attraction.gridId)).size + '개');
  console.log('저장: data/popular_tourist_attractions.json');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

import { readFile, writeFile } from 'node:fs/promises';

const CELL_SIZE = 250;
const EASTING_ORIGIN = 900000;
const NORTHING_ORIGIN = 1900000;

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'));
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

function polygonsOf(geometry) {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function projectGeometry(geometry) {
  return polygonsOf(geometry).map((polygon) => polygon.map((ring) => ring.map(([longitude, latitude]) =>
    wgs84ToUtmK(longitude, latitude))));
}

function boundsOf(polygons) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const polygon of polygons) {
    for (const [x, y] of polygon[0]) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, minY, maxX, maxY };
}

function isInside([x, y], edge, value) {
  if (edge === 'left') return x >= value;
  if (edge === 'right') return x <= value;
  if (edge === 'bottom') return y >= value;
  return y <= value;
}

function intersection(start, end, edge, value) {
  if (edge === 'left' || edge === 'right') {
    const ratio = (value - start[0]) / (end[0] - start[0]);
    return [value, start[1] + ratio * (end[1] - start[1])];
  }
  const ratio = (value - start[1]) / (end[1] - start[1]);
  return [start[0] + ratio * (end[0] - start[0]), value];
}

function clipRing(ring, box) {
  let points = ring.slice(0, -1);
  for (const [edge, value] of [
    ['left', box.minX], ['right', box.maxX], ['bottom', box.minY], ['top', box.maxY],
  ]) {
    if (!points.length) return [];
    const output = [];
    let previous = points.at(-1);
    let previousInside = isInside(previous, edge, value);
    for (const current of points) {
      const currentInside = isInside(current, edge, value);
      if (currentInside !== previousInside) output.push(intersection(previous, current, edge, value));
      if (currentInside) output.push(current);
      previous = current;
      previousInside = currentInside;
    }
    points = output;
  }
  return points;
}

function ringArea(ring, box) {
  const points = clipRing(ring, box);
  if (points.length < 3) return 0;
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(area) / 2;
}

function intersectionArea(polygons, box) {
  let area = 0;
  for (const polygon of polygons) {
    area += ringArea(polygon[0], box);
    for (const hole of polygon.slice(1)) area -= ringArea(hole, box);
  }
  return Math.max(0, area);
}

function parseGridPosition(id) {
  const match = String(id).match(/^다사(\d{4})(\d{4})$/u);
  if (!match) return null;
  return {
    x: EASTING_ORIGIN + Number(match[1]) * 10,
    y: NORTHING_ORIGIN + Number(match[2]) * 10,
  };
}

async function main() {
  const [boundaries, population, lodging, homestay, generalLodging, hanok] = await Promise.all([
    readJson('../data/boundaries.json'),
    readJson('../data/population-grid.json'),
    readJson('../data/lodging-grid.json'),
    readJson('../data/homestay-grid.json'),
    readJson('../data/general-lodging-grid.json'),
    readJson('../data/hanok-grid.json'),
  ]);
  const ids = new Set([
    ...Object.keys(population.cells || {}),
    ...Object.keys(lodging.cells || {}),
    ...Object.keys(homestay.cells || {}),
    ...Object.keys(generalLodging.cells || {}),
    ...Object.keys(hanok.cells || {}),
  ]);
  const densityByGrid = Object.fromEntries([...ids].sort((a, b) => a.localeCompare(b, 'ko'))
    .map((id) => [id, Number(lodging.cells?.[id]) || 0]));
  const features = boundaries.features.map((feature) => {
    const polygons = projectGeometry(feature.geometry);
    return { code: String(feature.properties.code), name: feature.properties.name, polygons, bounds: boundsOf(polygons) };
  });
  const cells = {};

  for (const id of ids) {
    const position = parseGridPosition(id);
    if (!position) continue;
    const box = { minX: position.x, minY: position.y, maxX: position.x + CELL_SIZE, maxY: position.y + CELL_SIZE };
    const overlaps = [];
    for (const feature of features) {
      const bounds = feature.bounds;
      if (bounds.minX >= box.maxX || bounds.maxX <= box.minX || bounds.minY >= box.maxY || bounds.maxY <= box.minY) continue;
      const area = intersectionArea(feature.polygons, box);
      if (area < 1) continue;
      overlaps.push({
        name: feature.name,
        sharePercent: Math.round(area / (CELL_SIZE ** 2) * 1000) / 10,
        overlapAreaM2: Math.round(area),
      });
    }
    overlaps.sort((a, b) => b.overlapAreaM2 - a.overlapAreaM2 || a.name.localeCompare(b.name, 'ko'));
    if (overlaps.length) cells[id] = overlaps.map(({ name, sharePercent }) => [name, sharePercent]);
  }

  const payload = {
    source: 'data/boundaries.json · EPSG:5179 250m 격자와 행정동 경계의 면적 교차',
    cellValueFormat: '[행정동 이름, 격자와 겹친 면적 비율(%)]',
    generatedAt: new Date().toISOString(),
    cellSizeMeters: CELL_SIZE,
    gridCount: ids.size,
    mappedGridCount: Object.keys(cells).length,
    cells,
  };
  const destination = new URL('../data/grid-districts.json', import.meta.url);
  const json = JSON.stringify(payload) + '\n';
  const lodgingDestination = new URL('../data/lodging-grid.json', import.meta.url);
  const lodgingJson = JSON.stringify({ ...lodging, cells: densityByGrid }) + '\n';
  await Promise.all([
    writeFile(destination, json, 'utf8'),
    writeFile(lodgingDestination, lodgingJson, 'utf8'),
  ]);
  console.log('대상 격자: ' + ids.size.toLocaleString('ko-KR') + '개');
  console.log('행정동 겹침 계산 격자: ' + Object.keys(cells).length.toLocaleString('ko-KR') + '개');
  console.log('관광숙박업 격자 수: ' + Object.keys(densityByGrid).length.toLocaleString('ko-KR') + '개 (영업 중 업소별 좌표 없이 격자별 개수만 저장)');
  console.log('저장: data/grid-districts.json (' + (Buffer.byteLength(json) / 1000).toFixed(1) + ' KB)');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

const target = document.querySelector('#lodging-map');
const ns = 'http://www.w3.org/2000/svg';
const rateFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });

function collectPoints(value, output) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') output.push(value);
  else value.forEach((child) => collectPoints(child, output));
}

function projector(features) {
  const points = [];
  features.forEach((feature) => collectPoints(feature.geometry.coordinates, points));
  const centerLat = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  const cosine = Math.cos(centerLat * Math.PI / 180);
  const xs = points.map(([longitude]) => longitude * cosine);
  const ys = points.map(([, latitude]) => latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const width = 900, height = 610, paddingX = 54, paddingY = 58;
  const scale = Math.min((width - paddingX * 2) / (maxX - minX), (height - paddingY * 2) / (maxY - minY));
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  return ([longitude, latitude]) => [offsetX + (longitude * cosine - minX) * scale, height - offsetY - (latitude - minY) * scale];
}

function geometryPath(geometry, project) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ring.map((point, index) => {
    const [x, y] = project(point);
    return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ') + ' Z').join(' ')).join(' ');
}

function densityColor(value, maximum) {
  const stops = [[249,251,254],[183,204,228],[34,75,126]];
  const strength = maximum > 0 ? Math.sqrt(Math.max(0, Math.min(1, value / maximum))) : 0;
  const scaled = strength * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const fraction = scaled - index;
  const rgb = stops[index].map((channel, i) => Math.round(channel + (stops[index + 1][i] - channel) * fraction));
  return `rgb(${rgb.join(',')})`;
}

function drawMap(features, lodgingData) {
  const project = projector(features);
  const densities = new Map();
  let maximum = 0;
  for (const feature of features) {
    const code = String(feature.properties.code);
    const count = Number(lodgingData?.countsByDong?.[code] ?? 0);
    const area = Number(lodgingData?.areaKm2ByDong?.[code] ?? 0);
    const density = area > 0 ? count / area * 100 : 0;
    densities.set(code, { count, area, density });
    maximum = Math.max(maximum, density);
  }

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('aria-label', '서울시 행정동별 관광숙박업 밀도');
  for (const feature of features) {
    const code = String(feature.properties.code);
    const metric = densities.get(code);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', 'dong-shape');
    path.setAttribute('d', geometryPath(feature.geometry, project));
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('fill', densityColor(metric.density, maximum));
    path.dataset.dongCode = code;
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${feature.properties.name} · 관광숙박업 ${countFormat.format(metric.count)}개 · 면적 ${rateFormat.format(metric.area)}km² · 밀도 ${rateFormat.format(metric.density)}개/100km²`;
    path.append(title);
    svg.append(path);
  }
  target.replaceChildren(svg);
  document.querySelector('#lodging-dong-count').textContent = `${features.length}개 행정동`;
  if (lodgingData) {
    const status = `최대 ${rateFormat.format(maximum)}개/100km²`;
    document.body.dataset.lodgingAdminStatus = status;
    if (document.body.dataset.lodgingGridMode !== 'true') {
      document.querySelector('#lodging-status').textContent = status;
    }
  }
}

async function start() {
  try {
    const boundaryResponse = await fetch('data/boundaries.json');
    if (!boundaryResponse.ok) throw new Error('행정동 경계 자료를 불러오지 못했습니다.');
    const boundaries = await boundaryResponse.json();
    drawMap(boundaries.features, null);
    document.querySelector('#lodging-status').textContent = '업소 수 불러오는 중';
    const lodgingResponse = await fetch('/api/lodging');
    if (!lodgingResponse.ok) throw new Error('관광숙박업 자료를 불러오지 못했습니다.');
    const lodgingData = await lodgingResponse.json();
    drawMap(boundaries.features, lodgingData);
  } catch (error) {
    console.error(error);
    if (document.body.dataset.lodgingGridMode !== 'true') {
      document.querySelector('#lodging-status').textContent = '자료 연결 실패';
    }
  }
}

start();

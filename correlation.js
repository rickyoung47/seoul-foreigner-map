const mapTarget = document.querySelector('#correlation-map');
const ns = 'http://www.w3.org/2000/svg';
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });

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
  const width = 900, height = 610, paddingX = 30, paddingY = 24;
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

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentileRank(value, values) {
  if (values.length < 2) return 0.5;
  let below = 0, equal = 0;
  for (const candidate of values) {
    if (candidate < value) below += 1;
    else if (candidate === value) equal += 1;
  }
  return (below + Math.max(0, equal - 1) / 2) / (values.length - 1);
}

function pearson(records) {
  if (records.length < 2) return null;
  const meanNight = records.reduce((sum, row) => sum + row.night, 0) / records.length;
  const meanDensity = records.reduce((sum, row) => sum + row.density, 0) / records.length;
  let covariance = 0, nightVariance = 0, densityVariance = 0;
  for (const row of records) {
    const nightDelta = row.night - meanNight;
    const densityDelta = row.density - meanDensity;
    covariance += nightDelta * densityDelta;
    nightVariance += nightDelta ** 2;
    densityVariance += densityDelta ** 2;
  }
  const denominator = Math.sqrt(nightVariance * densityVariance);
  return denominator ? covariance / denominator : null;
}

function interpolateColor(start, end, strength) {
  const mix = start.map((channel, index) => Math.round(channel + (end[index] - channel) * strength));
  return `rgb(${mix.join(',')})`;
}

function doubleHighColor(strength) {
  return interpolateColor([195, 178, 210], [77, 42, 101], strength);
}

function draw(features, population, lodging) {
  const records = [];
  for (const feature of features) {
    const code = String(feature.properties.code);
    const nightValue = population.districts?.[code]?.values?.[4];
    const countValue = lodging.countsByDong?.[code];
    const areaValue = lodging.areaKm2ByDong?.[code];
    if (nightValue == null || countValue == null || areaValue == null) continue;
    const night = Number(nightValue);
    const count = Number(countValue);
    const area = Number(areaValue);
    if (!Number.isFinite(night) || !Number.isFinite(count) || !Number.isFinite(area) || area <= 0) continue;
    records.push({ code, night, count, area, density: count / area * 100 });
  }
  if (!records.length) throw new Error('두 지표가 모두 있는 행정동 자료가 없습니다.');

  const nightMedian = median(records.map((row) => row.night));
  const densityMedian = median(records.map((row) => row.density));
  const nightValues = records.map((row) => row.night);
  const densityValues = records.map((row) => row.density);
  const byCode = new Map(records.map((row) => [row.code, row]));
  const r = pearson(records);
  const project = projector(features);
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('aria-label', '서울시 행정동별 04시 인구와 관광숙박업 밀도가 모두 높은 지역 지도');

  for (const feature of features) {
    const code = String(feature.properties.code);
    const row = byCode.get(code);
    const bothHigh = Boolean(row && row.night > nightMedian && row.density > densityMedian);
    const combinedRank = row ? Math.min(percentileRank(row.night, nightValues), percentileRank(row.density, densityValues)) : 0;
    const strength = bothHigh ? Math.max(0, Math.min(1, (combinedRank - 0.5) * 2)) : 0;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', 'dong-shape');
    path.setAttribute('d', geometryPath(feature.geometry, project));
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('fill', bothHigh ? doubleHighColor(strength) : '#000000');
    const title = document.createElementNS(ns, 'title');
    title.textContent = row
      ? `${feature.properties.name} · 04시 인구 ${countFormat.format(row.night)}명 · 관광숙박업 ${countFormat.format(row.count)}개 · 밀도 ${decimalFormat.format(row.density)}개/100km² · ${bothHigh ? `두 지표 모두 중앙값 초과, 두 값의 상대 순위 ${Math.round(strength * 100)}%` : '두 지표 중 하나 이상 중앙값 이하'}`
      : `${feature.properties.name} · 분석 자료 없음`;
    path.append(title);
    svg.append(path);
  }

  mapTarget.replaceChildren(svg);
  document.querySelector('#pearson-r').textContent = Number.isFinite(r) ? r.toFixed(3) : '계산 불가';
  document.querySelector('#correlation-sample').textContent = `${records.length}개 행정동`;
  document.querySelector('#correlation-dong-count').textContent = `${records.length}개 분석`;
  document.querySelector('#correlation-date').textContent = population.date
    ? `${population.date.slice(0, 4)}.${population.date.slice(4, 6)}.${population.date.slice(6, 8)}`
    : '최신 제공 자료';
  document.querySelector('#correlation-period').textContent = '두 지표 모두 중앙값을 초과한 동만 표시';
}

async function start() {
  try {
    const boundaryResponse = await fetch('data/boundaries.json');
    if (!boundaryResponse.ok) throw new Error('행정동 경계 자료를 불러오지 못했습니다.');
    const boundaries = await boundaryResponse.json();
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 900 610');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const project = projector(boundaries.features);
    for (const feature of boundaries.features) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('class', 'dong-shape');
      path.setAttribute('d', geometryPath(feature.geometry, project));
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('fill', '#000000');
      svg.append(path);
    }
    mapTarget.replaceChildren(svg);
    document.querySelector('#correlation-dong-count').textContent = `${boundaries.features.length}개 행정동`;
    document.querySelector('#correlation-period').textContent = '인구·숙박업 자료 불러오는 중';
    const [populationResponse, lodgingResponse] = await Promise.all([fetch('/api/population'), fetch('/api/lodging')]);
    if (!populationResponse.ok || !lodgingResponse.ok) throw new Error('인구 또는 관광숙박업 자료를 불러오지 못했습니다.');
    const [population, lodging] = await Promise.all([populationResponse.json(), lodgingResponse.json()]);
    draw(boundaries.features, population, lodging);
  } catch (error) {
    console.error(error);
    document.querySelector('#pearson-r').textContent = '자료 연결 실패';
    document.querySelector('#correlation-sample').textContent = '분석을 완료하지 못했습니다.';
    document.querySelector('#correlation-period').textContent = '자료 연결을 확인해 주세요.';
  }
}

start();

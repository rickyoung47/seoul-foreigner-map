const SVG_NS = 'http://www.w3.org/2000/svg';
const populationFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const mapElement = document.querySelector('#comparison-map');

let comparisonData = null;
let comparisonFeatures = [];
let comparisonShapes = new Map();
let selectedCode = null;
let mapGroup = null;
let mapScale = 1;
let mapOffsetX = 0;
let mapOffsetY = 0;
let activePan = null;
let suppressMapClickUntil = 0;

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date ?? ''))) return '날짜 정보 없음';
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function formatAverage(value) {
  return Number.isFinite(value) ? `${populationFormat.format(value)}명` : '자료 없음';
}

function getMetrics(code) {
  const item = comparisonData?.districts?.[code];
  if (!item || !Number.isFinite(item.dawnAverage) || !Number.isFinite(item.daytimeAverage)) return null;
  const ratio = item.dawnAverage > 0
    ? item.daytimeAverage / item.dawnAverage
    : item.daytimeAverage > 0 ? Infinity : null;
  return { dawnAverage: item.dawnAverage, daytimeAverage: item.daytimeAverage, ratio };
}

function formatRatio(value) {
  if (value === Infinity) return '∞배';
  return Number.isFinite(value) ? `${value.toFixed(2)}배` : '계산 불가';
}

function categoryLabel(ratio) {
  if (!Number.isFinite(ratio) && ratio !== Infinity) return '배율 계산 불가';
  if (ratio < 1) return '숙박하는 동네';
  if (ratio > 1) return '관광하는 동네';
  return '낮·새벽 배율 동일';
}

function collectPositions(value, result) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') {
    result.push(value);
    return;
  }
  for (const child of value) collectPositions(child, result);
}

function makeProjector(features) {
  const positions = [];
  for (const feature of features) collectPositions(feature.geometry.coordinates, positions);
  const centerLat = positions.reduce((sum, point) => sum + point[1], 0) / positions.length;
  const cosine = Math.cos(centerLat * Math.PI / 180);
  const xs = positions.map(([longitude]) => longitude * cosine);
  const ys = positions.map(([, latitude]) => latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const viewWidth = 900, viewHeight = 610, paddingX = 54, paddingY = 58;
  const scale = Math.min((viewWidth - paddingX * 2) / (maxX - minX), (viewHeight - paddingY * 2) / (maxY - minY));
  const offsetX = (viewWidth - (maxX - minX) * scale) / 2;
  const offsetY = (viewHeight - (maxY - minY) * scale) / 2;
  return ([longitude, latitude]) => [
    offsetX + (longitude * cosine - minX) * scale,
    viewHeight - offsetY - (latitude - minY) * scale,
  ];
}

function ringPath(ring, project) {
  return ring.map((point, index) => {
    const [x, y] = project(point);
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ') + ' Z';
}

function geometryPath(geometry, project) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ringPath(ring, project)).join(' ')).join(' ');
}

function applyMapTransform() {
  if (!mapGroup) return;
  const edge = 900;
  const margin = 45;
  const minOffset = edge * (1 - mapScale) - margin;
  mapOffsetX = Math.min(margin, Math.max(minOffset, mapOffsetX));
  mapOffsetY = Math.min(margin, Math.max(minOffset, mapOffsetY));
  mapGroup.setAttribute('transform', `matrix(${mapScale} 0 0 ${mapScale} ${mapOffsetX} ${mapOffsetY})`);
}

function pointInSvg(event, svg) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  return point.matrixTransform(svg.getScreenCTM().inverse());
}

function enableMapGestures(svg) {
  svg.addEventListener('contextmenu', (event) => event.preventDefault());
  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 2) return;
    event.preventDefault();
    const point = pointInSvg(event, svg);
    activePan = {
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y,
      offsetX: mapOffsetX,
      offsetY: mapOffsetY,
      moved: false,
    };
    svg.classList.add('is-panning');
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!activePan || event.pointerId !== activePan.pointerId) return;
    const point = pointInSvg(event, svg);
    const deltaX = point.x - activePan.startX;
    const deltaY = point.y - activePan.startY;
    if (Math.hypot(deltaX, deltaY) > 2) activePan.moved = true;
    mapOffsetX = activePan.offsetX + deltaX;
    mapOffsetY = activePan.offsetY + deltaY;
    applyMapTransform();
  });
  const finishPan = (event) => {
    if (!activePan || event.pointerId !== activePan.pointerId) return;
    if (activePan.moved) suppressMapClickUntil = Date.now() + 300;
    activePan = null;
    svg.classList.remove('is-panning');
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
  };
  svg.addEventListener('pointerup', finishPan);
  svg.addEventListener('pointercancel', finishPan);
  svg.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const anchor = pointInSvg(event, svg);
    const nextScale = Math.min(6, Math.max(1, mapScale * Math.exp(-event.deltaY * 0.0015)));
    const factor = nextScale / mapScale;
    mapOffsetX = anchor.x - (anchor.x - mapOffsetX) * factor;
    mapOffsetY = anchor.y - (anchor.y - mapOffsetY) * factor;
    mapScale = nextScale;
    applyMapTransform();
  }, { passive: false });
}

function resetMapView() {
  mapScale = 1;
  mapOffsetX = 0;
  mapOffsetY = 0;
  applyMapTransform();
}

function buildMap(features) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 행정동별 낮/새벽 배율 지도');
  const project = makeProjector(features);
  mapGroup = document.createElementNS(SVG_NS, 'g');
  mapGroup.setAttribute('class', 'map-viewport');
  const mapContent = document.createElementNS(SVG_NS, 'g');
  mapContent.setAttribute('class', 'map-content');

  for (const feature of features) {
    const code = String(feature.properties.code);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'dong-shape');
    path.setAttribute('d', geometryPath(feature.geometry, project));
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('fill', '#f5f8fc');
    path.setAttribute('tabindex', '0');
    path.setAttribute('role', 'button');
    path.setAttribute('aria-label', feature.properties.name);
    path.dataset.dongCode = code;
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = feature.properties.name;
    path.append(title);
    path.addEventListener('click', () => {
      if (Date.now() >= suppressMapClickUntil) selectDong(code);
    });
    path.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectDong(code);
      }
    });
    mapContent.append(path);
    comparisonShapes.set(code, path);
  }
  mapGroup.append(mapContent);
  svg.append(mapGroup);
  mapElement.replaceChildren(svg);
  enableMapGestures(svg);
  resetMapView();
}

function getMaxFiniteDeviation(rows) {
  return Math.max(...rows.map((item) => Number.isFinite(item.ratio) ? Math.abs(item.ratio - 1) : 0), 0);
}

function rankColor(rank, count, category) {
  const strength = count <= 1 ? 1 : 1 - rank / (count - 1);
  const palettes = {
    sleep: { light: [218, 231, 245], dark: [23, 62, 107] },
    tour: { light: [255, 231, 207], dark: [190, 78, 19] },
  };
  const { light, dark } = palettes[category];
  return `rgb(${light.map((channel, index) => Math.round(channel + (dark[index] - channel) * strength)).join(',')})`;
}

function getCategoryRankings() {
  const rows = comparisonFeatures.map((feature) => {
    const code = String(feature.properties.code);
    const metrics = getMetrics(code);
    return metrics ? { code, name: feature.properties.name, ...metrics } : null;
  }).filter(Boolean);
  const sleeping = rows.filter((item) => Number.isFinite(item.ratio) && item.ratio < 1)
    .sort((a, b) => a.ratio - b.ratio || a.name.localeCompare(b.name, 'ko'));
  const touring = rows.filter((item) => item.ratio === Infinity || (Number.isFinite(item.ratio) && item.ratio > 1))
    .sort((a, b) => (a.ratio === Infinity ? -1 : b.ratio === Infinity ? 1 : b.ratio - a.ratio) || a.name.localeCompare(b.name, 'ko'));
  return { sleeping, touring };
}

function updateMapColors() {
  const { sleeping, touring } = getCategoryRankings();
  const sleepingRanks = new Map(sleeping.map((item, index) => [item.code, index]));
  const touringRanks = new Map(touring.map((item, index) => [item.code, index]));
  for (const feature of comparisonFeatures) {
    const code = String(feature.properties.code);
    const ratio = getMetrics(code)?.ratio ?? null;
    const path = comparisonShapes.get(code);
    if (!path) continue;
    const metrics = getMetrics(code);
    const category = metrics ? categoryLabel(metrics.ratio) : '자료 없음';
    const sleepRank = sleepingRanks.get(code);
    const tourRank = touringRanks.get(code);
    const fill = metrics?.ratio === 1
      ? '#dbe3ed'
      : sleepRank != null ? rankColor(sleepRank, sleeping.length, 'sleep')
        : tourRank != null ? rankColor(tourRank, touring.length, 'tour')
          : '#f5f8fc';
    path.setAttribute('fill', fill);
    path.classList.toggle('is-selected', selectedCode === code);
    path.setAttribute('aria-pressed', String(selectedCode === code));
    path.setAttribute('aria-label', `${feature.properties.name} · ${category} · 배율 ${formatRatio(ratio)}`);
    const title = path.querySelector('title');
    title.textContent = metrics
      ? `${feature.properties.name} · ${category} · ${sleepRank != null ? `숙박 순위 ${sleepRank + 1}/${sleeping.length}` : tourRank != null ? `관광 순위 ${tourRank + 1}/${touring.length}` : '순위 없음'} · 새벽 평균 ${formatAverage(metrics.dawnAverage)} · 낮 평균 ${formatAverage(metrics.daytimeAverage)} · 배율 ${formatRatio(metrics.ratio)}`
      : `${feature.properties.name} · 생활인구 자료 없음`;
  }
}

function selectDong(code) {
  selectedCode = code;
  for (const [featureCode, path] of comparisonShapes) {
    path.classList.toggle('is-selected', featureCode === selectedCode);
    path.setAttribute('aria-pressed', String(featureCode === selectedCode));
  }
  updateSelection();
  renderRankings();
}

function updateSelection() {
  const feature = comparisonFeatures.find((item) => String(item.properties.code) === selectedCode);
  const metrics = selectedCode ? getMetrics(selectedCode) : null;
  document.querySelector('#comparison-selected-name').textContent = feature?.properties.name ?? '행정동을 선택하세요';
  document.querySelector('#comparison-dawn-average').textContent = formatAverage(metrics?.dawnAverage);
  document.querySelector('#comparison-day-average').textContent = formatAverage(metrics?.daytimeAverage);
  document.querySelector('#comparison-ratio').textContent = metrics ? formatRatio(metrics.ratio) : '—';
}

function renderRankingRows(containerId, ranking, category) {
  const container = document.querySelector(`#${containerId}`);
  container.replaceChildren();
  const maxDeviation = getMaxFiniteDeviation(ranking);
  if (!comparisonData) {
    const status = document.createElement('li');
    status.className = 'aggregate-empty';
    status.textContent = '비교 데이터를 불러오지 못했습니다.';
    container.append(status);
    return;
  }
  if (!ranking.length) {
    const status = document.createElement('li');
    status.className = 'aggregate-empty';
    status.textContent = '해당하는 행정동이 없습니다.';
    container.append(status);
    return;
  }

  ranking.forEach((item, index) => {
    const listItem = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `aggregate-row aggregate-row--${category}${selectedCode === item.code ? ' is-selected' : ''}`;
    button.setAttribute('aria-pressed', String(selectedCode === item.code));
    button.setAttribute('aria-label', `${item.name}, ${categoryLabel(item.ratio)}, 낮/새벽 배율 ${formatRatio(item.ratio)}`);

    const rank = document.createElement('span');
    rank.className = 'aggregate-rank';
    rank.textContent = String(index + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.className = 'aggregate-name';
    name.textContent = item.name;
    const track = document.createElement('span');
    track.className = 'aggregate-track';
    const bar = document.createElement('span');
    bar.className = 'aggregate-bar';
    const strength = item.ratio === Infinity
      ? 1
      : maxDeviation > 0 ? Math.abs(item.ratio - 1) / maxDeviation : 0;
    bar.style.width = `${Math.max(2, strength * 100)}%`;
    track.append(bar);
    const output = document.createElement('span');
    output.className = 'aggregate-value';
    output.textContent = formatRatio(item.ratio);
    button.append(rank, name, track, output);
    button.addEventListener('click', () => selectDong(item.code));
    listItem.append(button);
    container.append(listItem);
  });
}

function renderRankings() {
  const { sleeping, touring } = getCategoryRankings();

  document.querySelector('#sleeping-count').textContent = `${countFormat.format(sleeping.length)}개 행정동`;
  document.querySelector('#touring-count').textContent = `${countFormat.format(touring.length)}개 행정동`;
  renderRankingRows('sleeping-ranking', sleeping, 'sleep');
  renderRankingRows('touring-ranking', touring, 'tour');
  updateSelection();
}

async function start() {
  const boundariesResponse = await fetch('data/boundaries.json');
  if (!boundariesResponse.ok) throw new Error('서울시 행정동 경계를 불러오지 못했습니다.');
  const boundaries = await boundariesResponse.json();
  comparisonFeatures = boundaries.features;
  document.querySelector('#comparison-dong-count').textContent = String(comparisonFeatures.length);
  buildMap(comparisonFeatures);

  const response = await fetch('/api/population-comparison');
  if (!response.ok) throw new Error('최근 일주일의 생활인구 자료를 불러오지 못했습니다.');
  comparisonData = await response.json();
  const dates = comparisonData.dates ?? [];
  const period = dates.length
    ? `${formatDate(dates[0])}~${formatDate(dates.at(-1))} · ${dates.length}개 제공일 평균`
    : '최근 7개 제공일 평균';
  document.querySelector('#comparison-period').textContent = period;
  document.querySelector('#comparison-date').textContent = formatDate(comparisonData.latestDate);
  updateMapColors();
  renderRankings();
}

document.querySelector('#comparison-map-reset').addEventListener('click', resetMapView);
start().catch((error) => {
  console.error(error);
  document.querySelector('#comparison-date').textContent = '자료 연결 실패';
  document.querySelector('#comparison-period').textContent = '최근 일주일의 생활인구 자료를 불러오지 못했습니다.';
  document.querySelector('#sleeping-count').textContent = '자료 없음';
  document.querySelector('#touring-count').textContent = '자료 없음';
  renderRankingRows('sleeping-ranking', [], 'sleep');
  renderRankingRows('touring-ranking', [], 'tour');
});

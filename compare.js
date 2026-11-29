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
  const viewSize = 900, padding = 75;
  const scale = Math.min((viewSize - padding * 2) / (maxX - minX), (viewSize - padding * 2) / (maxY - minY));
  const offsetX = (viewSize - (maxX - minX) * scale) / 2;
  const offsetY = (viewSize - (maxY - minY) * scale) / 2;
  return ([longitude, latitude]) => [
    offsetX + (longitude * cosine - minX) * scale,
    viewSize - offsetY - (latitude - minY) * scale,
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
  svg.setAttribute('viewBox', '0 0 900 900');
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
    path.setAttribute('fill', '#e8eef5');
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
  const bounds = mapContent.getBBox();
  const fitPadding = 75;
  const available = 900 - fitPadding * 2;
  if (bounds.width > 0 && bounds.height > 0) {
    const fitScale = Math.min(available / bounds.width, available / bounds.height);
    const fitX = 450 - (bounds.x + bounds.width / 2) * fitScale;
    const fitY = 450 - (bounds.y + bounds.height / 2) * fitScale;
    mapContent.setAttribute('transform', `matrix(${fitScale} 0 0 ${fitScale} ${fitX} ${fitY})`);
  }
  enableMapGestures(svg);
  resetMapView();
}

function getMaxFiniteDeviation(rows) {
  return Math.max(...rows.map((item) => Number.isFinite(item.ratio) ? Math.abs(item.ratio - 1) : 0), 0);
}

function colorForRatio(ratio, maxDeviation, hasInfiniteRatio) {
  if (!Number.isFinite(ratio) && ratio !== Infinity) return '#e8eef5';
  if (ratio === 1) return '#dbe3eb';
  let strength = ratio === Infinity
    ? 1
    : maxDeviation > 0 ? Math.abs(ratio - 1) / maxDeviation : 0;
  if (hasInfiniteRatio && ratio !== Infinity) strength *= 0.82;
  const palette = ratio < 1
    ? ['#fff7ed', '#ffedd5', '#fed7aa', '#fb923c', '#c2410c']
    : ['#f0fdf4', '#dcfce7', '#bbf7d0', '#4ade80', '#15803d'];
  const shade = Math.min(palette.length - 1, Math.floor(strength * palette.length));
  return palette[shade];
}

function updateMapColors() {
  const rows = comparisonFeatures.map((feature) => ({
    code: String(feature.properties.code),
    ratio: getMetrics(String(feature.properties.code))?.ratio ?? null,
  }));
  const maxDeviation = getMaxFiniteDeviation(rows);
  const hasInfiniteRatio = rows.some((item) => item.ratio === Infinity);
  for (const row of rows) {
    const path = comparisonShapes.get(row.code);
    if (!path) continue;
    const metrics = getMetrics(row.code);
    const category = metrics ? categoryLabel(metrics.ratio) : '자료 없음';
    path.setAttribute('fill', colorForRatio(row.ratio, maxDeviation, hasInfiniteRatio));
    path.classList.toggle('is-selected', selectedCode === row.code);
    path.setAttribute('aria-pressed', String(selectedCode === row.code));
    path.setAttribute('aria-label', `${comparisonFeatures.find((feature) => String(feature.properties.code) === row.code)?.properties.name ?? row.code} · ${category} · 배율 ${formatRatio(row.ratio)}`);
    const title = path.querySelector('title');
    const feature = comparisonFeatures.find((item) => String(item.properties.code) === row.code);
    title.textContent = metrics
      ? `${feature?.properties.name ?? row.code} · 새벽 평균 ${formatAverage(metrics.dawnAverage)} · 낮 평균 ${formatAverage(metrics.daytimeAverage)} · 배율 ${formatRatio(metrics.ratio)}`
      : `${feature?.properties.name ?? row.code} · 생활인구 자료 없음`;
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
  const rows = comparisonFeatures.map((feature) => {
    const code = String(feature.properties.code);
    const metrics = getMetrics(code);
    return metrics ? { code, name: feature.properties.name, ...metrics } : null;
  }).filter(Boolean);
  const sleeping = rows.filter((item) => Number.isFinite(item.ratio) && item.ratio < 1)
    .sort((a, b) => a.ratio - b.ratio || a.name.localeCompare(b.name, 'ko'));
  const touring = rows.filter((item) => item.ratio === Infinity || (Number.isFinite(item.ratio) && item.ratio > 1))
    .sort((a, b) => (a.ratio === Infinity ? -1 : b.ratio === Infinity ? 1 : b.ratio - a.ratio) || a.name.localeCompare(b.name, 'ko'));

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

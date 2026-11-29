const SVG_NS = 'http://www.w3.org/2000/svg';
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const mapElement = document.querySelector('#map');
const hourSlider = document.querySelector('#hour-slider');

let populationData = null;
let lodgingData = null;
let lodgingLoadError = false;
let selectedCode = null;
let dongShapes = new Map();
let dongFeatures = [];
let mapGroup = null;
let mapScale = 1;
let mapOffsetX = 0;
let mapOffsetY = 0;
let activePan = null;
let suppressMapClickUntil = 0;

function applyMapTransform() {
  if (!mapGroup) return;
  const edge = 900;
  const margin = 45;
  const minOffset = edge * (1 - mapScale) - margin;
  mapOffsetX = Math.min(margin, Math.max(minOffset, mapOffsetX));
  mapOffsetY = Math.min(margin, Math.max(minOffset, mapOffsetY));
  mapGroup.setAttribute('transform', `matrix(${mapScale} 0 0 ${mapScale} ${mapOffsetX} ${mapOffsetY})`);
}

function resetMapView() {
  mapScale = 1;
  mapOffsetX = 0;
  mapOffsetY = 0;
  applyMapTransform();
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

function formatPopulation(value) {
  return Number.isFinite(value) ? `${numberFormat.format(Math.round(value))}명` : '자료 없음';
}

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date ?? ''))) return '날짜 정보 없음';
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function currentHour() {
  return Number(hourSlider.value);
}

function getPopulation(code, hour = currentHour()) {
  const values = populationData?.districts?.[code]?.values;
  const value = values?.[hour];
  return Number.isFinite(value) ? value : null;
}

function colorFor(value, maximum) {
  if (!Number.isFinite(value)) return '#e8eef5';
  const ratio = maximum > 0 ? value / maximum : 0;
  if (ratio >= 0.8) return '#174b82';
  if (ratio >= 0.6) return '#286ca7';
  if (ratio >= 0.4) return '#3987c7';
  if (ratio >= 0.23) return '#78b2e2';
  if (ratio >= 0.1) return '#b8d7f2';
  return '#e6f1fb';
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

function selectDong(code) {
  selectedCode = code;
  refreshView();
}

function buildMap(features) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-map');
  svg.setAttribute('viewBox', '0 0 900 900');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 행정동 경계 지도');
  const project = makeProjector(features);
  mapScale = 1;
  mapOffsetX = 0;
  mapOffsetY = 0;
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
    dongShapes.set(code, path);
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
  document.querySelector('#map-reset').addEventListener('click', resetMapView);
  resetMapView();
}

function updateSelectedDong() {
  const feature = dongFeatures.find((item) => String(item.properties.code) === selectedCode);
  const value = selectedCode ? getPopulation(selectedCode) : null;
  const selectedHour = String(currentHour()).padStart(2, '0');
  document.querySelector('#selection-state').textContent = feature ? 'SELECTED ADMINISTRATIVE DONG' : 'ADMINISTRATIVE DONG';
  document.querySelector('#district-name').textContent = feature?.properties.name ?? '행정동을 선택하세요';
  document.querySelector('#district-population').textContent = formatPopulation(value);
  const lodgingCount = document.querySelector('#lodging-count');
  if (!feature) lodgingCount.textContent = '행정동 선택';
  else if (lodgingData) lodgingCount.textContent = `${numberFormat.format(lodgingData.countsByDong?.[selectedCode] ?? 0)}개 업소`;
  else if (lodgingLoadError) lodgingCount.textContent = '조회 실패';
  else lodgingCount.textContent = '불러오는 중';
  document.querySelector('#district-time').textContent = `${selectedHour}:00 기준`;
  document.querySelector('#selection-message').textContent = feature
    ? `${formatDate(populationData?.date)} · 선택한 시간대의 단기외국인 생활인구`
    : '지도에서 행정동을 선택하면 해당 시간대의 인구를 보여드립니다.';
}

function renderRankingRows(containerId, ranking, emptyMessage) {
  const container = document.querySelector(`#${containerId}`);
  container.replaceChildren();
  if (!populationData || !ranking.length) {
    const status = document.createElement('p');
    status.className = 'ranking-loading';
    status.textContent = populationData ? emptyMessage : '인구 데이터를 불러오지 못했습니다. API 키와 연결 상태를 확인해 주세요.';
    container.append(status);
    return;
  }

  const maximum = ranking[0].population || 1;
  ranking.forEach((item, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ranking-row${selectedCode === item.code ? ' is-selected' : ''}`;
    button.setAttribute('aria-pressed', String(selectedCode === item.code));
    const rank = document.createElement('span');
    rank.className = 'ranking-number';
    rank.textContent = String(index + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.className = 'ranking-name';
    name.textContent = item.name;
    const track = document.createElement('span');
    track.className = 'ranking-track';
    const bar = document.createElement('span');
    bar.className = 'ranking-bar';
    bar.style.width = `${Math.max(2, item.population / maximum * 100)}%`;
    track.append(bar);
    const value = document.createElement('span');
    value.className = 'ranking-value';
    value.textContent = formatPopulation(item.population);
    button.append(rank, name, track, value);
    button.addEventListener('click', () => selectDong(item.code));
    container.append(button);
  });
}

function renderRanking() {
  const ranking = dongFeatures.map((feature) => {
    const code = String(feature.properties.code);
    return { code, name: feature.properties.name, population: getPopulation(code) };
  }).filter((item) => Number.isFinite(item.population))
    .sort((a, b) => b.population - a.population)
    .slice(0, 20);
  renderRankingRows('ranking-list', ranking, '선택한 시간대에 표시할 인구 데이터가 없습니다.');
  document.querySelector('#ranking-period').textContent = `${String(currentHour()).padStart(2, '0')}:00 · ${formatDate(populationData?.date)}`;
}

function renderDailyRanking() {
  const allHours = Array.from({ length: 24 }, (_, hour) => hour);
  const ranking = dongFeatures.map((feature) => {
    const code = String(feature.properties.code);
    return { code, name: feature.properties.name, population: sumPopulationForHours(code, allHours) };
  }).filter((item) => Number.isFinite(item.population))
    .sort((a, b) => b.population - a.population)
    .slice(0, 20);
  renderRankingRows('daily-ranking-list', ranking, '하루 전체 인구 데이터를 집계할 수 없습니다.');
  document.querySelector('#daily-ranking-period').textContent = populationData ? `${formatDate(populationData.date)} · 24시간 합계` : '날짜 · 24시간 합계';
}

function sumPopulationForHours(code, hours) {
  const values = populationData?.districts?.[code]?.values;
  if (!Array.isArray(values) || hours.some((hour) => !Number.isFinite(values[hour]))) return null;
  return hours.reduce((sum, hour) => sum + values[hour], 0);
}

function formatSignedPopulation(value) {
  if (!Number.isFinite(value)) return '자료 없음';
  const rounded = Math.round(value);
  if (rounded === 0) return '0명';
  return `${rounded > 0 ? '+' : '−'}${numberFormat.format(Math.abs(rounded))}명`;
}

function renderAggregateList(containerId, ranking, metric, maximum, difference = false) {
  const container = document.querySelector(`#${containerId}`);
  container.replaceChildren();
  if (!ranking.length) {
    const status = document.createElement('li');
    status.className = 'aggregate-empty';
    status.textContent = metric === 'lodging'
      ? (lodgingLoadError ? '관광숙박업 데이터를 불러오지 못했습니다.' : '관광숙박업 데이터를 불러오는 중입니다.')
      : (populationData ? '집계할 데이터가 없습니다.' : '인구 데이터를 불러오지 못했습니다.');
    container.append(status);
    return;
  }

  ranking.forEach((item, index) => {
    const listItem = document.createElement('li');
    const button = document.createElement('button');
    const value = difference ? item.difference : item[metric];
    const barValue = Math.abs(value);
    const ratio = maximum > 0 ? barValue / maximum : 0;
    button.type = 'button';
    button.className = `aggregate-row aggregate-row--${metric}${difference && value < 0 ? ' is-negative' : ''}${selectedCode === item.code ? ' is-selected' : ''}`;
    button.setAttribute('aria-pressed', String(selectedCode === item.code));
    const metricLabel = metric === 'day' ? '주간인구' : metric === 'night' ? '야간인구' : '현재 영업중 관광숙박업';
    const formattedValue = metric === 'lodging' ? `${numberFormat.format(value)}개` : formatPopulation(value);
    const accessibleValue = metric === 'lodging' ? `${formattedValue} 업소` : formattedValue;
    button.setAttribute('aria-label', `${item.name}, ${difference ? `야간에서 주간을 뺀 차이 ${formatSignedPopulation(value)}` : `${metricLabel} ${accessibleValue}`}`);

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
    bar.style.width = `${Math.max(2, ratio * 100)}%`;
    track.append(bar);
    const output = document.createElement('span');
    output.className = 'aggregate-value';
    output.textContent = difference ? formatSignedPopulation(value) : formattedValue;
    button.append(rank, name, track, output);
    button.addEventListener('click', () => selectDong(item.code));
    listItem.append(button);
    container.append(listItem);
  });
}

function renderAggregateCharts() {
  const dayHours = Array.from({ length: 10 }, (_, index) => index + 9);
  const nightHours = [...Array.from({ length: 9 }, (_, index) => index), ...Array.from({ length: 5 }, (_, index) => index + 19)];
  const rows = dongFeatures.map((feature) => {
    const code = String(feature.properties.code);
    const day = sumPopulationForHours(code, dayHours);
    const night = sumPopulationForHours(code, nightHours);
    return { code, name: feature.properties.name, day, night, difference: Number.isFinite(day) && Number.isFinite(night) ? night - day : null };
  });
  const day = rows.filter((item) => Number.isFinite(item.day)).sort((a, b) => b.day - a.day).slice(0, 5);
  const night = rows.filter((item) => Number.isFinite(item.night)).sort((a, b) => b.night - a.night).slice(0, 5);
  const difference = rows.filter((item) => Number.isFinite(item.difference))
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference)).slice(0, 5);
  const lodging = lodgingData ? dongFeatures.map((feature) => {
    const code = String(feature.properties.code);
    return { code, name: feature.properties.name, lodging: Number(lodgingData.countsByDong?.[code] ?? 0) };
  }).filter((item) => Number.isFinite(item.lodging))
    .sort((a, b) => b.lodging - a.lodging).slice(0, 5) : [];
  const maxDay = Math.max(...day.map((item) => item.day), 0);
  const maxNight = Math.max(...night.map((item) => item.night), 0);
  const maxDifference = Math.max(...difference.map((item) => Math.abs(item.difference)), 0);
  const maxLodging = Math.max(...lodging.map((item) => item.lodging), 0);

  renderAggregateList('day-ranking', day, 'day', maxDay);
  renderAggregateList('night-ranking', night, 'night', maxNight);
  renderAggregateList('lodging-ranking', lodging, 'lodging', maxLodging);
  renderAggregateList('difference-ranking', difference, 'difference', maxDifference, true);
  document.querySelector('#aggregate-date').textContent = populationData ? `${formatDate(populationData.date)} 기준` : '데이터 불러오는 중';
}

function refreshView() {
  const hour = currentHour();
  const hourLabel = `${String(hour).padStart(2, '0')}:00`;
  const values = dongFeatures.map((feature) => getPopulation(String(feature.properties.code), hour))
    .filter(Number.isFinite);
  const maximum = Math.max(...values, 0);
  const progress = hour / 23 * 100;
  hourSlider.style.setProperty('--slider-progress', `${progress}%`);
  document.querySelector('#selected-hour').textContent = hourLabel;
  document.querySelector('#hour-date').textContent = populationData ? `${formatDate(populationData.date)} 기준` : '데이터 연결 대기 중';
  document.querySelector('#data-date').textContent = populationData ? formatDate(populationData.date) : '데이터 불러오는 중';
  document.querySelector('#legend-max').textContent = values.length ? formatPopulation(maximum) : '—';

  for (const [code, path] of dongShapes) {
    const value = getPopulation(code, hour);
    path.setAttribute('fill', colorFor(value, maximum));
    path.classList.toggle('is-selected', selectedCode === code);
    path.setAttribute('aria-pressed', String(selectedCode === code));
    const feature = dongFeatures.find((item) => String(item.properties.code) === code);
    path.querySelector('title').textContent = `${feature?.properties.name ?? code} · ${formatPopulation(value)}`;
  }
  updateSelectedDong();
  renderRanking();
  renderDailyRanking();
  renderAggregateCharts();
  document.querySelector('#ranking-period').textContent = `${hourLabel} · ${formatDate(populationData?.date)}`;
}

async function start() {
  const boundariesResponse = await fetch('data/boundaries.json');
  if (!boundariesResponse.ok) throw new Error('서울시 행정동 경계를 불러오지 못했습니다.');
  const boundaries = await boundariesResponse.json();
  dongFeatures = boundaries.features;
  buildMap(dongFeatures);
  document.querySelector('#dong-count').textContent = String(dongFeatures.length);

  const populationRequest = fetch('/api/population').then(async (response) => {
    if (!response.ok) throw new Error('서울시 생활인구 API에서 자료를 받지 못했습니다.');
    populationData = await response.json();
  }).catch((error) => {
    console.error(error);
    document.querySelector('#data-date').textContent = '데이터 연결 실패';
    document.querySelector('#api-status').textContent = 'API 키 또는 데이터 연결을 확인해 주세요.';
  });
  const lodgingRequest = fetch('/api/lodging').then(async (response) => {
    if (!response.ok) throw new Error('서울시 관광숙박업 API에서 자료를 받지 못했습니다.');
    lodgingData = await response.json();
  }).catch((error) => {
    console.error(error);
    lodgingLoadError = true;
  });
  await Promise.all([populationRequest, lodgingRequest]);
  refreshView();
}

hourSlider.addEventListener('input', refreshView);
start().catch((error) => {
  console.error(error);
  document.querySelector('#data-date').textContent = '경계 데이터 오류';
  mapElement.innerHTML = '<div class="load-error">서울시 행정동 경계를 불러오지 못했습니다.<br />페이지를 새로고침해 주세요.</div>';
});

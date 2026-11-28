const SVG_NS = 'http://www.w3.org/2000/svg';
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const mapElement = document.querySelector('#map');

let dailyData;
let periodData = null;
let selectedCode = null;
let districtShapes = new Map();

function formatPopulation(value) {
  return value == null ? '—' : numberFormat.format(Math.round(value));
}

function colorFor(value, maxValue) {
  if (value == null) return '#e6ebef';
  const ratio = maxValue > 0 ? value / maxValue : 0;
  if (ratio >= 0.78) return '#174b82';
  if (ratio >= 0.56) return '#286ca7';
  if (ratio >= 0.38) return '#3987c7';
  if (ratio >= 0.22) return '#78b2e2';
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
  const viewSize = 900, padding = 42;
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

function selectDistrict(code) {
  selectedCode = code;
  refreshView();
}

function buildMap(features) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-map');
  svg.setAttribute('viewBox', '0 0 900 900');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 25개 자치구 경계 지도');
  const project = makeProjector(features);

  for (const feature of features) {
    const code = feature.properties.code;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'district-shape');
    path.setAttribute('d', geometryPath(feature.geometry, project));
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('tabindex', '0');
    path.setAttribute('role', 'button');
    path.setAttribute('aria-label', feature.properties.name);
    path.dataset.districtCode = code;
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = feature.properties.name;
    path.append(title);
    path.addEventListener('click', () => selectDistrict(code));
    path.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectDistrict(code);
      }
    });
    svg.append(path);
    districtShapes.set(code, path);
  }
  mapElement.replaceChildren(svg);
}

function updateSelectedDistrict() {
  const item = selectedCode ? dailyData.districts[selectedCode] : null;
  const periods = selectedCode ? periodData?.districts[selectedCode] : null;
  document.querySelector('#selection-state').textContent = item ? 'SELECTED DISTRICT' : 'DISTRICT SELECTION';
  document.querySelector('#district-name').textContent = item?.name ?? '자치구를 선택하세요';
  document.querySelector('#district-population').textContent = item ? formatPopulation(item.population) : '—';
  document.querySelector('#district-share').textContent = item && dailyData.cityTotal
    ? `${(item.population / dailyData.cityTotal * 100).toFixed(1)}%`
    : '—';
  document.querySelector('#district-day').textContent = periods ? `${formatPopulation(periods.day)}명` : '—';
  document.querySelector('#district-night').textContent = periods ? `${formatPopulation(periods.night)}명` : '—';
  document.querySelector('#selection-message').textContent = item
    ? `일별 ${dailyData.date.slice(0, 4)}.${dailyData.date.slice(4, 6)}.${dailyData.date.slice(6, 8)} · 주야간 ${periodData?.date ?? '집계 중'}`
    : '지도나 순위에서 자치구를 선택하면 인구를 보여드립니다.';
}

function renderDailyRanking() {
  const ranking = Object.entries(dailyData.districts)
    .map(([code, item]) => ({ code, ...item }))
    .sort((a, b) => b.population - a.population)
    .slice(0, 5);
  const maximum = ranking[0]?.population ?? 1;
  const container = document.querySelector('#ranking-list');
  container.replaceChildren();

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
    value.textContent = `${formatPopulation(item.population)}명`;
    button.append(rank, name, track, value);
    button.addEventListener('click', () => selectDistrict(item.code));
    container.append(button);
  });
  document.querySelector('#ranking-date').textContent = `${formatDate(dailyData.date)} 기준`;
}

function renderPeriodTable() {
  const body = document.querySelector('#daypart-rows');
  if (!periodData) {
    body.innerHTML = '<tr><td colspan="3" class="table-status">시간대별 자료를 불러오지 못했습니다.</td></tr>';
    return;
  }
  const rows = Object.entries(periodData.districts)
    .map(([code, values]) => ({ code, name: dailyData.districts[code]?.name ?? code, ...values }))
    .sort((a, b) => b.day - a.day);
  body.replaceChildren();
  for (const item of rows) {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = item.name;
    const day = document.createElement('td');
    day.textContent = formatPopulation(item.day);
    const night = document.createElement('td');
    night.textContent = formatPopulation(item.night);
    row.append(name, day, night);
    body.append(row);
  }
  document.querySelector('#period-date').textContent = `${formatDate(periodData.date)} 기준`;
}

function formatDate(date) {
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function refreshView() {
  const values = Object.values(dailyData.districts).map((item) => item.population);
  const maximum = Math.max(...values, 0);
  document.querySelector('#city-total').textContent = formatPopulation(dailyData.cityTotal);
  document.querySelector('#data-date').textContent = formatDate(dailyData.date);
  document.querySelector('#summary-date').textContent = formatDate(dailyData.date);
  document.querySelector('#legend-max').textContent = `${formatPopulation(maximum)}명`;
  for (const [code, path] of districtShapes) {
    const item = dailyData.districts[code];
    path.setAttribute('fill', colorFor(item?.population ?? null, maximum));
    path.classList.toggle('is-selected', selectedCode === code);
    path.setAttribute('aria-pressed', String(selectedCode === code));
    const title = path.querySelector('title');
    title.textContent = item ? `${item.name} · ${formatPopulation(item.population)}명` : code;
  }
  updateSelectedDistrict();
  renderDailyRanking();
}

async function start() {
  const [boundariesResponse, dailyResponse] = await Promise.all([
    fetch('data/districts.json'),
    fetch('/api/population'),
  ]);
  if (!boundariesResponse.ok || !dailyResponse.ok) throw new Error('최신 자치구 데이터를 불러오지 못했습니다.');
  const [boundaries, daily] = await Promise.all([boundariesResponse.json(), dailyResponse.json()]);
  dailyData = daily;
  buildMap(boundaries.features);
  document.querySelector('#district-count').textContent = String(boundaries.features.length);
  refreshView();

  try {
    const response = await fetch('/api/periods');
    if (!response.ok) throw new Error('시간대별 자료 오류');
    periodData = await response.json();
    renderPeriodTable();
    updateSelectedDistrict();
  } catch (error) {
    console.error(error);
    document.querySelector('#period-date').textContent = '시간대별 자료 없음';
    renderPeriodTable();
  }
}

start().catch((error) => {
  console.error(error);
  document.querySelector('#data-date').textContent = '데이터 오류';
  document.querySelector('#ranking-list').textContent = '최신 자료를 불러오지 못했습니다.';
  mapElement.innerHTML = '<div class="load-error">지도를 불러오지 못했습니다.<br />페이지를 새로고침해 주세요.</div>';
});

const mapElement = document.querySelector('#lodging-comparison-grid-map');
const mapWrap = document.querySelector('#lodging-comparison-grid-map')?.closest('.map-wrap');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const valueFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const CELL_SIZE = 25;

let populationData = null;
let accommodationData = null;
let showTourism = true;
let showCityHomestay = true;
let showGeneralLodging = true;
let showHanok = true;
let currentView = 'density';

function parseGridPosition(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function formatDate(value) {
  if (!value) return '기준일 정보 없음';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function percentileRanks(rows, property) {
  const ordered = [...rows].sort((a, b) => a[property] - b[property] || a.id.localeCompare(b.id, 'ko'));
  const ranks = new Map();
  if (ordered.length < 2) return new Map(ordered.map((row) => [row.id, 0.5]));
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && ordered[end][property] === ordered[start][property]) end += 1;
    const rank = ((start + end - 1) / 2) / (ordered.length - 1);
    for (let index = start; index < end; index += 1) ranks.set(ordered[index].id, rank);
    start = end;
  }
  return ranks;
}

function selectedCounts(row) {
  const tourism = showTourism ? row.tourism : 0;
  const cityHomestay = showCityHomestay ? row.cityHomestay : 0;
  const generalLodging = showGeneralLodging ? row.generalLodging : 0;
  const hanok = showHanok ? row.hanok : 0;
  return { tourism, cityHomestay, generalLodging, hanok, total: tourism + cityHomestay + generalLodging + hanok };
}

function selectedTypeNames() {
  return [
    showTourism ? '관광숙박업' : null,
    showCityHomestay ? '도시민박업' : null,
    showGeneralLodging ? '일반 및 생활 숙박업' : null,
    showHanok ? '한옥체험업' : null,
  ].filter(Boolean);
}

function densityFill(value, maximum) {
  const strength = maximum > 0 ? Math.log1p(value) / Math.log1p(maximum) : 0;
  const light = [239, 246, 255];
  const dark = [23, 62, 107];
  return 'rgb(' + light.map((channel, index) => Math.round(channel + (dark[index] - channel) * strength)).join(',') + ')';
}

function activationFill(relativeLevel) {
  const low = [211, 229, 248];
  const high = [10, 47, 94];
  const strength = Math.max(0, Math.min(1, (relativeLevel - 0.5) / 0.5));
  return 'rgb(' + low.map((channel, index) => Math.round(channel + (high[index] - channel) * strength)).join(',') + ')';
}

function allRows() {
  const ids = new Set([
    ...Object.keys(populationData.cells || {}),
    ...Object.keys(accommodationData.cells || {}),
  ]);
  return [...ids].map((id) => {
    const position = parseGridPosition(id);
    if (!position) return null;
    const values = populationData.cells?.[id];
    const accommodation = accommodationData.cells?.[id] || {};
    return {
      id,
      x: position[0],
      y: position[1],
      night: Array.isArray(values) && Number.isFinite(Number(values[4])) ? Number(values[4]) : 0,
      tourism: Number(accommodation.tourism) || 0,
      cityHomestay: Number(accommodation.cityHomestay) || 0,
      generalLodging: Number(accommodation.generalLodging) || 0,
      hanok: Number(accommodation.hanok) || 0,
    };
  }).filter(Boolean);
}

function mapLayout(rows) {
  const minX = Math.min(...rows.map((row) => row.x));
  const maxX = Math.max(...rows.map((row) => row.x + CELL_SIZE));
  const minY = Math.min(...rows.map((row) => row.y));
  const maxY = Math.max(...rows.map((row) => row.y + CELL_SIZE));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  return { minX, maxY, scale, left: (900 - (maxX - minX) * scale) / 2, top: (610 - (maxY - minY) * scale) / 2 };
}

function metricTitle(row, count) {
  const types = [];
  if (showTourism) types.push('관광숙박업 ' + numberFormat.format(count.tourism) + '곳');
  if (showCityHomestay) types.push('도시민박업 ' + numberFormat.format(count.cityHomestay) + '곳');
  if (showGeneralLodging) types.push('일반 및 생활 숙박업 ' + numberFormat.format(count.generalLodging) + '곳');
  if (showHanok) types.push('한옥체험업 ' + numberFormat.format(count.hanok) + '곳');
  if (currentView === 'night') types.push('야간인구 ' + valueFormat.format(row.night) + '명');
  if (!types.length) return '';
  if (currentView === 'density' && selectedTypeNames().length > 1) {
    types.push('합계 ' + numberFormat.format(count.total) + '곳');
  }
  return types.join(' · ');
}

function setCellGeometry(shape, row, layout) {
  shape.setAttribute('x', (layout.left + (row.x - layout.minX) * layout.scale).toFixed(2));
  shape.setAttribute('y', (layout.top + (layout.maxY - row.y - CELL_SIZE) * layout.scale).toFixed(2));
  shape.setAttribute('width', (CELL_SIZE * layout.scale).toFixed(2));
  shape.setAttribute('height', (CELL_SIZE * layout.scale).toFixed(2));
}

function buildDensityMap(rows, svg, layout, fragment) {
  const counts = rows.map((row) => selectedCounts(row));
  const maximum = Math.max(0, ...counts.map((count) => count.total));
  rows.forEach((row, index) => {
    const count = counts[index];
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', 'grid-cell');
    const anyTypeSelected = showTourism || showCityHomestay || showGeneralLodging || showHanok;
    shape.setAttribute('fill', anyTypeSelected ? densityFill(count.total, maximum) : '#f3f4f6');
    shape.dataset.cell = row.id;
    setCellGeometry(shape, row, layout);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = metricTitle(row, count);
    shape.dataset.popupMetric = title.textContent;
    shape.append(title);
    fragment.append(shape);
  });
  const anyTypeSelected = showTourism || showCityHomestay || showGeneralLodging || showHanok;
  document.querySelector('#lodging-map-unit').textContent = anyTypeSelected
    ? '선택한 업종 합계 ' + numberFormat.format(counts.reduce((sum, item) => sum + item.total, 0)) + '곳 · 한 변 250m'
    : '표시된 업종 없음 · 한 변 250m 격자';
  document.querySelector('#lodging-map-note').textContent = anyTypeSelected
    ? '더 진한 파랑일수록 격자별 숙박업소가 많습니다.'
    : '업종 스위치를 켜면 격자별 숙박업 밀도를 표시합니다.';
}

function buildActivationMap(rows, svg, layout, fragment) {
  const values = rows.map((row) => ({ ...row, density: selectedCounts(row).total }));
  const nightAverage = mean(values.map((row) => row.night));
  const selectedLodgingTotal = values.reduce((sum, row) => sum + row.density, 0);
  const densityAverage = values.length ? selectedLodgingTotal / values.length : 0;
  const tourismAverage = mean(values.map((row) => row.tourism));
  const cityHomestayAverage = mean(values.map((row) => row.cityHomestay));
  const generalLodgingAverage = mean(values.map((row) => row.generalLodging));
  const hanokAverage = mean(values.map((row) => row.hanok));
  const nightRanks = percentileRanks(values, 'night');
  const densityRanks = percentileRanks(values, 'density');
  const activeCount = values.filter((row) => {
    const selectedLodgingAboveAverage = row.density > densityAverage;
    return row.night > nightAverage && selectedLodgingAboveAverage;
  }).length;
  for (const row of values) {
    const selectedLodgingAboveAverage = row.density > densityAverage;
    const active = row.night > nightAverage && selectedLodgingAboveAverage;
    const count = selectedCounts(row);
    const relativeLevel = Math.sqrt((nightRanks.get(row.id) || 0) * (densityRanks.get(row.id) || 0));
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', active ? 'grid-cell grid-cell--correlation-high' : 'grid-cell');
    shape.setAttribute('fill', active ? activationFill(relativeLevel) : '#f3f4f6');
    shape.dataset.cell = row.id;
    setCellGeometry(shape, row, layout);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = metricTitle(row, count);
    shape.dataset.popupMetric = title.textContent;
    shape.append(title);
    fragment.append(shape);
  }
  document.querySelector('#lodging-average-summary').textContent = [
    '전체 격자 평균',
    '야간인구 ' + valueFormat.format(nightAverage) + '명',
    '선택 업종 합계 ' + valueFormat.format(densityAverage) + '곳',
    '관광숙박업 ' + valueFormat.format(tourismAverage) + '곳',
    '도시민박업 ' + valueFormat.format(cityHomestayAverage) + '곳',
    '일반 및 생활 숙박업 ' + valueFormat.format(generalLodgingAverage) + '곳',
    '한옥체험업 ' + valueFormat.format(hanokAverage) + '곳',
  ].join(' · ');
  document.querySelector('#lodging-map-unit').textContent =
    numberFormat.format(activeCount) + '개 격자에서 야간인구와 선택 업종 합계 평균을 모두 초과합니다.';
  document.querySelector('#lodging-map-note').textContent =
    '파랑이 진할수록 두 지표의 상대 수준이 높습니다.';
}

function updateMap() {
  if (!populationData || !accommodationData) return;
  const rows = allRows();
  if (!rows.length) throw new Error('250m 격자 지도를 만들 자료가 없습니다.');
  const layout = mapLayout(rows);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', currentView === 'density'
    ? '관광숙박업, 도시민박업, 일반 및 생활 숙박업, 한옥체험업의 격자별 밀도 지도'
    : '야간인구와 숙박업 밀도가 모두 전체 격자 평균을 넘는 250m 격자 지도');
  const fragment = document.createDocumentFragment();
  if (currentView === 'density') buildDensityMap(rows, svg, layout, fragment);
  else buildActivationMap(rows, svg, layout, fragment);
  svg.append(fragment);
  mapElement.replaceChildren(svg);
  document.querySelector('#lodging-grid-count').textContent = numberFormat.format(rows.length) + '개 격자';
  document.querySelector('#lodging-status').textContent = formatDate(accommodationData.generatedAt) + ' 기준';
  document.querySelector('#lodging-density-legend').hidden = currentView !== 'density';
  document.querySelector('#lodging-activation-legend').hidden = currentView !== 'night';
  document.querySelector('#lodging-average-summary').hidden = currentView !== 'night';
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
}

function setView(view) {
  currentView = view;
  const tab = document.querySelector(view === 'density' ? '#lodging-density-tab' : '#lodging-night-tab');
  mapElement.setAttribute('aria-labelledby', tab.id);
  mapElement.setAttribute('aria-label', view === 'density'
    ? '선택한 숙박업종을 합산한 서울시 격자별 업소 밀도 지도'
    : '야간인구와 선택 업종 합계가 각각 전체 격자 평균을 넘는 250m 격자 지도');
  for (const tab of document.querySelectorAll('[data-lodging-view]')) {
    tab.setAttribute('aria-selected', String(tab.dataset.lodgingView === view));
  }
  updateMap();
}

for (const tab of document.querySelectorAll('[data-lodging-view]')) {
  tab.addEventListener('click', () => setView(tab.dataset.lodgingView));
}

for (const [selector, property] of [
  ['#tourism-toggle', 'tourism'],
  ['#city-homestay-toggle', 'cityHomestay'],
  ['#general-lodging-toggle', 'generalLodging'],
  ['#hanok-toggle', 'hanok'],
]) {
  const toggle = document.querySelector(selector);
  toggle.addEventListener('click', () => {
    const enabled = toggle.getAttribute('aria-checked') !== 'true';
    toggle.setAttribute('aria-checked', String(enabled));
    if (property === 'tourism') showTourism = enabled;
    else if (property === 'cityHomestay') showCityHomestay = enabled;
    else if (property === 'generalLodging') showGeneralLodging = enabled;
    else showHanok = enabled;
    updateMap();
  });
}

async function start() {
  try {
    const [populationResponse, accommodationResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/accommodation-density-grid.json', { cache: 'no-store' }),
    ]);
    if (!populationResponse.ok || !accommodationResponse.ok) throw new Error('격자 자료를 불러오지 못했습니다.');
    [populationData, accommodationData] = await Promise.all([
      populationResponse.json(), accommodationResponse.json(),
    ]);
    updateMap();
  } catch (error) {
    console.error(error);
    mapElement.innerHTML = '<p class="load-error">숙박업 격자 자료를 불러오지 못했습니다.</p>';
    document.querySelector('#lodging-grid-count').textContent = '격자 자료 없음';
    document.querySelector('#lodging-status').textContent = '자료 연결 실패';
  }
}

start();

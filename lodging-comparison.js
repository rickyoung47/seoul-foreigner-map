const mapElement = document.querySelector('#lodging-comparison-grid-map');
const mapWrap = document.querySelector('#lodging-comparison-grid-map')?.closest('.map-wrap');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const valueFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const ratioFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });
const CELL_SIZE = 25;

let populationData = null;
let accommodationData = null;
let gridDistrictData = null;
let showTourism = true;
let showCityHomestay = true;
let showGeneralLodging = true;
let showHanok = true;
let allLodgingTypesSelected = true;
let currentView = 'density';
let selectedRankingType = 'tourism';
let gridShapes = new Map();
let currentMapSvg = null;
let focusedGridId = null;
let originalMapViewBox = null;
let focusedGridButton = null;

const CATEGORY_PROPERTIES = [
  ['#tourism-toggle', 'tourism'],
  ['#city-homestay-toggle', 'cityHomestay'],
  ['#general-lodging-toggle', 'generalLodging'],
  ['#hanok-toggle', 'hanok'],
];
const CATEGORY_LABELS = {
  tourism: '관광숙박업',
  cityHomestay: '도시민박업',
  generalLodging: '일반 및 생활 숙박업',
  hanok: '한옥체험업',
  all: '모든 숙박업 종류',
};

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

function activationFill(ratio, average, maximum) {
  const low = [211, 229, 248];
  const high = [10, 47, 94];
  const range = maximum - average;
  const strength = range > 0
    ? Math.max(0, Math.min(1, Math.log1p(ratio - average) / Math.log1p(range)))
    : 1;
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
  if (currentView === 'night') {
    types.push('야간인구 ' + valueFormat.format(row.night) + '명');
    if (row.night > 0 && selectedTypeNames().length) {
      types.push('숙박업/야간인구 ' + ratioFormat.format(count.total / row.night) + '곳/명');
    }
  }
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
  gridShapes = new Map();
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
    gridShapes.set(row.id, shape);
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
  const densityAverage = mean(values.map((row) => row.density));
  const tourismAverage = mean(values.map((row) => row.tourism));
  const cityHomestayAverage = mean(values.map((row) => row.cityHomestay));
  const generalLodgingAverage = mean(values.map((row) => row.generalLodging));
  const hanokAverage = mean(values.map((row) => row.hanok));
  const hasSelectedType = selectedTypeNames().length > 0;
  const validRatios = hasSelectedType
    ? values.filter((row) => row.night > 0).map((row) => ({ ...row, lodgingNightRatio: row.density / row.night }))
    : [];
  const ratioAverage = validRatios.length ? mean(validRatios.map((row) => row.lodgingNightRatio)) : null;
  const averageNightPopulation = mean(values.map((row) => row.night));
  const qualifyingRatios = ratioAverage == null ? [] : validRatios.filter((row) =>
    row.night > averageNightPopulation && row.lodgingNightRatio >= ratioAverage);
  const qualifyingIds = new Set(qualifyingRatios.map((row) => row.id));
  const qualifyingMaximum = qualifyingRatios.length
    ? Math.max(...qualifyingRatios.map((row) => row.lodgingNightRatio))
    : 0;
  const activeCount = qualifyingRatios.length;
  gridShapes = new Map();
  for (const row of values) {
    const lodgingNightRatio = row.night > 0 ? row.density / row.night : null;
    const active = qualifyingIds.has(row.id);
    const count = selectedCounts(row);
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', active ? 'grid-cell grid-cell--correlation-high' : 'grid-cell');
    shape.setAttribute('fill', active ? activationFill(lodgingNightRatio, ratioAverage, qualifyingMaximum) : '#f3f4f6');
    shape.dataset.cell = row.id;
    setCellGeometry(shape, row, layout);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = metricTitle(row, count);
    shape.dataset.popupMetric = title.textContent;
    shape.append(title);
    fragment.append(shape);
    gridShapes.set(row.id, shape);
  }
  const ratioAverageLabel = ratioAverage == null ? '자료 없음' : ratioFormat.format(ratioAverage) + '곳/명';
  document.querySelector('#lodging-average-summary').textContent = [
    '전체 격자 평균',
    '야간인구 ' + valueFormat.format(nightAverage) + '명',
    '선택 업종 합계 ' + valueFormat.format(densityAverage) + '곳',
    '숙박업/야간인구 ' + ratioAverageLabel,
    '관광숙박업 ' + valueFormat.format(tourismAverage) + '곳',
    '도시민박업 ' + valueFormat.format(cityHomestayAverage) + '곳',
    '일반 및 생활 숙박업 ' + valueFormat.format(generalLodgingAverage) + '곳',
    '한옥체험업 ' + valueFormat.format(hanokAverage) + '곳',
  ].join(' · ');
  document.querySelector('#lodging-map-unit').textContent =
    numberFormat.format(activeCount) + '개 격자에서 야간인구와 숙박업/야간인구 비율이 각각 평균 초과·이상입니다.';
  document.querySelector('#lodging-map-note').textContent =
    '두 조건을 만족하는 격자 중 숙박업/야간인구 비율이 높을수록 진합니다. 야간인구 0인 격자는 제외합니다.';
}

function primaryDistrictName(gridId) {
  const overlaps = gridDistrictData?.cells?.[gridId] ?? [];
  const first = overlaps[0];
  const name = Array.isArray(first) ? first[0] : first?.name;
  return name || '행정동 정보 없음';
}

function appendEmptyListMessage(list, message) {
  const item = document.createElement('li');
  item.className = 'lodging-ranking-empty';
  item.textContent = message;
  list.replaceChildren(item);
}

function makeGridRankingButton(row, rank, detail) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lodging-grid-focus-button';
  button.setAttribute('aria-pressed', 'false');
  const rankLabel = document.createElement('span');
  rankLabel.className = 'lodging-grid-focus-rank';
  rankLabel.textContent = String(rank).padStart(2, '0');
  const district = document.createElement('strong');
  district.className = 'lodging-grid-focus-district';
  district.textContent = primaryDistrictName(row.id);
  const metric = document.createElement('span');
  metric.className = 'lodging-grid-focus-metric';
  metric.textContent = detail;
  button.setAttribute('aria-label', `${rank}위 ${district.textContent}, ${detail}. 지도에서 격자 보기`);
  button.append(rankLabel, district, metric);
  button.addEventListener('click', () => focusGridCell(row.id, button));
  item.append(button);
  return item;
}

function renderNightRankings(rows) {
  const rankings = document.querySelector('#lodging-night-rankings');
  if (currentView !== 'night') {
    rankings.hidden = true;
    return;
  }
  rankings.hidden = false;
  const categoryLabel = CATEGORY_LABELS[selectedRankingType];
  const rankedLodgingCount = (row) => selectedRankingType === 'all'
    ? ['tourism', 'cityHomestay', 'generalLodging', 'hanok'].reduce((sum, key) => sum + (Number(row[key]) || 0), 0)
    : Number(row[selectedRankingType]) || 0;
  document.querySelector('#lodging-ratio-title').textContent = `야간인구 대비 ${categoryLabel} 비율 상위 10개 격자`;
  document.querySelector('#lodging-ratio-subtitle').textContent =
    `${categoryLabel} 개수 ÷ 야간인구 · 야간인구가 전체 평균을 초과한 격자만 · 야간인구 0인 격자는 제외`;
  document.querySelector('#lodging-night-high-low-title').textContent =
    `야간인구는 평균 이상, ${categoryLabel} 개수는 평균 이하인 격자`;
  document.querySelector('#lodging-night-high-low-note').textContent = `${categoryLabel} 격자 평균 이하`;

  const ratioList = document.querySelector('#lodging-ratio-list');
  const nightAverage = mean(rows.map((row) => row.night));
  const ratioRows = rows.filter((row) => row.night > nightAverage && row.night > 0)
    .map((row) => ({ ...row, rankedLodgingCount: rankedLodgingCount(row), ratio: rankedLodgingCount(row) / row.night }))
    .sort((a, b) => b.ratio - a.ratio || a.id.localeCompare(b.id, 'ko'))
    .slice(0, 10);
  if (!ratioRows.length) appendEmptyListMessage(ratioList, '비율을 계산할 격자 자료가 없습니다.');
  else {
    ratioList.replaceChildren(...ratioRows.map((row, index) => makeGridRankingButton(
      row,
      index + 1,
      `${ratioFormat.format(row.ratio)}곳/명 · ${numberFormat.format(row.rankedLodgingCount)}곳 / 야간인구 ${valueFormat.format(row.night)}명`,
    )));
  }

  const lodgingAverage = mean(rows.map((row) => rankedLodgingCount(row)));
  const matchingRows = rows.filter((row) => row.night >= nightAverage
    && rankedLodgingCount(row) <= lodgingAverage)
    .sort((a, b) => b.night - a.night || a.id.localeCompare(b.id, 'ko'));
  document.querySelector('#lodging-night-high-low-count').textContent =
    `조건에 맞는 격자 총 ${numberFormat.format(matchingRows.length)}개`;
  const nightHighLowList = document.querySelector('#lodging-night-high-low-list');
  const lowLodgingRows = matchingRows.slice(0, 10);
  if (!lowLodgingRows.length) appendEmptyListMessage(nightHighLowList, '조건에 맞는 격자가 없습니다.');
  else {
    nightHighLowList.replaceChildren(...lowLodgingRows.map((row, index) => makeGridRankingButton(
      row,
      index + 1,
      `야간인구 ${valueFormat.format(row.night)}명 · ${numberFormat.format(rankedLodgingCount(row))}곳`,
    )));
  }
}

function clearGridFocus({ returnFocus = false } = {}) {
  if (!focusedGridId) return;
  const returnTarget = focusedGridButton;
  for (const shape of gridShapes.values()) shape.classList.remove('grid-cell--rank-focus');
  document.querySelectorAll('.lodging-grid-focus-button').forEach((button) => button.setAttribute('aria-pressed', 'false'));
  if (currentMapSvg && originalMapViewBox) currentMapSvg.setAttribute('viewBox', originalMapViewBox);
  focusedGridId = null;
  originalMapViewBox = null;
  focusedGridButton = null;
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
  if (returnFocus && returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

function focusGridCell(gridId, button) {
  const shape = gridShapes.get(gridId);
  if (!shape || !currentMapSvg) return;
  if (!focusedGridId) originalMapViewBox = currentMapSvg.getAttribute('viewBox');
  for (const cell of gridShapes.values()) cell.classList.remove('grid-cell--rank-focus');
  shape.classList.add('grid-cell--rank-focus');
  focusedGridId = gridId;
  focusedGridButton = button;
  document.querySelectorAll('.lodging-grid-focus-button').forEach((candidate) => {
    candidate.setAttribute('aria-pressed', String(candidate === button));
  });

  const x = Number(shape.getAttribute('x'));
  const y = Number(shape.getAttribute('y'));
  const width = Number(shape.getAttribute('width'));
  const height = Number(shape.getAttribute('height'));
  const viewWidth = 90;
  const viewHeight = viewWidth * 610 / 900;
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  currentMapSvg.setAttribute('viewBox', `${centerX - viewWidth / 2} ${centerY - viewHeight / 2} ${viewWidth} ${viewHeight}`);
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
}

function updateMap() {
  if (!populationData || !accommodationData) return;
  clearGridFocus();
  const rows = allRows();
  if (!rows.length) throw new Error('250m 격자 지도를 만들 자료가 없습니다.');
  const layout = mapLayout(rows);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', currentView === 'density'
    ? '선택한 숙박업 종류의 격자별 밀도 지도'
    : '야간인구가 전체 평균을 초과하고 선택 숙박업 개수 대비 야간인구 비율이 평균 이상인 격자 지도');
  const fragment = document.createDocumentFragment();
  if (currentView === 'density') buildDensityMap(rows, svg, layout, fragment);
  else buildActivationMap(rows, svg, layout, fragment);
  svg.append(fragment);
  mapElement.replaceChildren(svg);
  currentMapSvg = svg;
  document.querySelector('#lodging-grid-count').textContent = numberFormat.format(rows.length) + '개 격자';
  document.querySelector('#lodging-status').textContent = formatDate(accommodationData.generatedAt) + ' 기준';
  document.querySelector('#lodging-density-legend').hidden = currentView !== 'density';
  document.querySelector('#lodging-activation-legend').hidden = currentView !== 'night';
  document.querySelector('#lodging-average-summary').hidden = currentView !== 'night';
  renderNightRankings(rows);
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
}

function setView(view) {
  clearGridFocus();
  currentView = view;
  const tab = document.querySelector(view === 'density' ? '#lodging-density-tab' : '#lodging-night-tab');
  mapElement.setAttribute('aria-labelledby', tab.id);
  mapElement.setAttribute('aria-label', view === 'density'
    ? '선택한 숙박업 종류를 표시하는 서울시 격자별 밀도 지도'
    : '야간인구가 평균 초과이며 선택 숙박업 개수 대비 야간인구 비율이 평균 이상인 격자 지도');
  for (const viewTab of document.querySelectorAll('[data-lodging-view]')) {
    viewTab.setAttribute('aria-selected', String(viewTab.dataset.lodgingView === view));
  }
  updateMap();
}

function syncAccommodationSwitches() {
  const allToggle = document.querySelector('#all-lodging-toggle');
  allToggle.setAttribute('aria-checked', String(allLodgingTypesSelected));
  for (const [selector, property] of CATEGORY_PROPERTIES) {
    const toggle = document.querySelector(selector);
    const isSelected = property === 'tourism' ? showTourism
      : property === 'cityHomestay' ? showCityHomestay
        : property === 'generalLodging' ? showGeneralLodging : showHanok;
    toggle.setAttribute('aria-checked', String(isSelected));
    toggle.disabled = allLodgingTypesSelected;
  }
}

function setCategorySelection(property, enabled) {
  showTourism = enabled && property === 'tourism';
  showCityHomestay = enabled && property === 'cityHomestay';
  showGeneralLodging = enabled && property === 'generalLodging';
  showHanok = enabled && property === 'hanok';
  allLodgingTypesSelected = false;
  syncAccommodationSwitches();
  updateMap();
}

for (const tab of document.querySelectorAll('[data-lodging-view]')) {
  tab.addEventListener('click', () => setView(tab.dataset.lodgingView));
}

document.querySelector('#all-lodging-toggle').addEventListener('click', (event) => {
  allLodgingTypesSelected = event.currentTarget.getAttribute('aria-checked') !== 'true';
  showTourism = allLodgingTypesSelected;
  showCityHomestay = allLodgingTypesSelected;
  showGeneralLodging = allLodgingTypesSelected;
  showHanok = allLodgingTypesSelected;
  syncAccommodationSwitches();
  updateMap();
});

for (const [selector, property] of CATEGORY_PROPERTIES) {
  const toggle = document.querySelector(selector);
  toggle.addEventListener('click', () => {
    if (allLodgingTypesSelected) return;
    const enabled = toggle.getAttribute('aria-checked') !== 'true';
    setCategorySelection(property, enabled);
  });
}

document.querySelectorAll('[data-ranking-type]').forEach((tab) => {
  tab.addEventListener('click', () => {
    clearGridFocus();
    selectedRankingType = tab.dataset.rankingType;
    document.querySelectorAll('[data-ranking-type]').forEach((candidate) => {
      candidate.setAttribute('aria-pressed', String(candidate === tab));
    });
    if (populationData && accommodationData) renderNightRankings(allRows());
  });
});

document.addEventListener('click', (event) => {
  if (!focusedGridId) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.lodging-grid-focus-button, .lodging-ranking-tabs')) return;
  const clickedCell = target?.closest('.grid-cell');
  if (clickedCell?.dataset.cell === focusedGridId) return;
  clearGridFocus();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !focusedGridId) return;
  event.preventDefault();
  clearGridFocus({ returnFocus: true });
});

syncAccommodationSwitches();

async function start() {
  try {
    const [populationResponse, accommodationResponse, districtData] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/accommodation-density-grid.json', { cache: 'no-store' }),
      fetch('data/grid-districts.json', { cache: 'no-store' })
        .then((response) => response.ok ? response.json() : null)
        .catch(() => null),
    ]);
    if (!populationResponse.ok || !accommodationResponse.ok) throw new Error('격자 자료를 불러오지 못했습니다.');
    [populationData, accommodationData] = await Promise.all([
      populationResponse.json(), accommodationResponse.json(),
    ]);
    gridDistrictData = districtData;
    updateMap();
  } catch (error) {
    console.error(error);
    mapElement.innerHTML = '<p class="load-error">숙박업 격자 자료를 불러오지 못했습니다.</p>';
    document.querySelector('#lodging-grid-count').textContent = '격자 자료 없음';
    document.querySelector('#lodging-status').textContent = '자료 연결 실패';
  }
}

start();

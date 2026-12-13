const mapElement = document.querySelector('#lodging-comparison-grid-map');
const mapWrap = mapElement?.closest('.map-wrap');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const valueFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const ratioFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });
const CELL_SIZE = 25;
const TYPE_LABELS = {
  all: '모든 숙박업 종류',
  tourism: '관광숙박업',
  cityHomestay: '도시민박업',
  generalLodging: '일반 및 생활 숙박업',
  hanok: '한옥체험업',
};
const TYPE_SWITCHES = [
  ['#tourism-toggle', 'tourism'],
  ['#city-homestay-toggle', 'cityHomestay'],
  ['#general-lodging-toggle', 'generalLodging'],
  ['#hanok-toggle', 'hanok'],
];

let populationData = null;
let accommodationData = null;
let lisaRegionData = null;
let currentView = 'density';
let allTypesSelected = true;
let selectedTypes = new Set(Object.keys(TYPE_LABELS).filter((type) => type !== 'all'));
let selectedRankingType = 'all';
let gridShapes = new Map();
let currentSvg = null;
let focusedGridIds = [];
let originalViewBox = null;
let focusedButton = null;

function parseGridPosition(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function currentTypeKey() {
  if (allTypesSelected) return 'all';
  const selected = [...selectedTypes].filter((type) => type !== 'all');
  return selected.length === 1 ? selected[0] : null;
}

function allRows() {
  const ids = new Set([
    ...Object.keys(populationData?.cells || {}),
    ...Object.keys(accommodationData?.cells || {}),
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
      total: Number(accommodation.total) || 0,
    };
  }).filter(Boolean);
}

function mapLayout(rows) {
  const minX = Math.min(...rows.map((row) => row.x));
  const maxX = Math.max(...rows.map((row) => row.x + CELL_SIZE));
  const minY = Math.min(...rows.map((row) => row.y));
  const maxY = Math.max(...rows.map((row) => row.y + CELL_SIZE));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  return {
    minX, maxY, scale,
    left: (900 - (maxX - minX) * scale) / 2,
    top: (610 - (maxY - minY) * scale) / 2,
  };
}

function setCellGeometry(shape, row, layout) {
  shape.setAttribute('x', (layout.left + (row.x - layout.minX) * layout.scale).toFixed(2));
  shape.setAttribute('y', (layout.top + (layout.maxY - row.y - CELL_SIZE) * layout.scale).toFixed(2));
  shape.setAttribute('width', (CELL_SIZE * layout.scale).toFixed(2));
  shape.setAttribute('height', (CELL_SIZE * layout.scale).toFixed(2));
}

function selectedCount(row, key) {
  if (key === 'all') return row.total;
  return key ? row[key] : 0;
}

function countSummary(row, key) {
  return `${TYPE_LABELS[key] || '선택한 숙박업'} ${numberFormat.format(selectedCount(row, key))}곳 · 야간인구 ${valueFormat.format(row.night)}명`;
}

function lisaBlue(value, maximum) {
  const strength = maximum > 0 ? Math.max(0, Math.min(1, Math.log1p(value) / Math.log1p(maximum))) : 0;
  const light = [190, 218, 247];
  const dark = [11, 50, 104];
  return `rgb(${light.map((channel, index) => Math.round(channel + (dark[index] - channel) * strength)).join(',')})`;
}

function clearOldShapes(svg) {
  gridShapes = new Map();
  return document.createDocumentFragment();
}

function addGridCell(row, svg, layout, fragment, fill, className, popupMetric) {
  const shape = document.createElementNS(svg.namespaceURI, 'rect');
  shape.setAttribute('class', className ? `grid-cell ${className}` : 'grid-cell');
  shape.setAttribute('fill', fill);
  shape.dataset.cell = row.id;
  shape.dataset.popupMetric = popupMetric;
  setCellGeometry(shape, row, layout);
  const title = document.createElementNS(svg.namespaceURI, 'title');
  title.textContent = popupMetric;
  shape.append(title);
  fragment.append(shape);
  gridShapes.set(row.id, shape);
}

function buildDensityMap(rows, svg, layout, fragment, typeKey) {
  const type = lisaRegionData.types[typeKey];
  const scores = type?.highHighScores || {};
  const maximum = Math.max(0, ...Object.values(scores));
  for (const row of rows) {
    const score = Number(scores[row.id]);
    const hotspot = Number.isFinite(score);
    const popup = hotspot
      ? `${TYPE_LABELS[typeKey]} LISA 고-고 군집 · ${countSummary(row, typeKey)} · 국지 Moran's I ${valueFormat.format(score)}`
      : `${TYPE_LABELS[typeKey]} LISA 고-고 군집 아님 · ${countSummary(row, typeKey)}`;
    addGridCell(
      row, svg, layout, fragment,
      hotspot ? lisaBlue(score, maximum) : '#f3f4f6',
      hotspot ? 'grid-cell--lodging-lisa' : '',
      popup,
    );
  }
  document.querySelector('#lodging-map-unit').textContent = typeKey
    ? `${TYPE_LABELS[typeKey]} LISA 고-고 군집 · 유의수준 p ≤ 0.05`
    : '숙박업 종류를 선택하면 해당 분류의 LISA 지도를 표시합니다.';
  document.querySelector('#lodging-map-note').textContent = typeKey
    ? '파란색이 진할수록 유의한 고-고 군집의 국지 Moran 통계량이 큽니다.'
    : '숙박업 스위치를 선택해 주세요.';
}

function buildOverlapMap(rows, svg, layout, fragment, typeKey, isShortage) {
  const type = typeKey ? lisaRegionData.types[typeKey] : null;
  const activeIds = new Set(type?.activationGridIds || []);
  const shortageIds = new Set(type?.shortageGridIds || []);
  const shownIds = isShortage ? shortageIds : activeIds;
  for (const row of rows) {
    const shown = shownIds.has(row.id);
    const popup = `${isShortage ? '숙박업 부족 지역' : '활성화 지역'} · ${TYPE_LABELS[typeKey] || '숙박업 종류 미선택'} · ${countSummary(row, typeKey)}`;
    addGridCell(
      row, svg, layout, fragment,
      shown ? (isShortage ? '#e97817' : '#1756a9') : '#f3f4f6',
      shown ? (isShortage ? 'grid-cell--lodging-shortage' : 'grid-cell--lodging-activation') : '',
      popup,
    );
  }
  const shownCount = shownIds.size;
  document.querySelector('#lodging-map-unit').textContent = isShortage
    ? `${numberFormat.format(shownCount)}개 격자 · 3페이지 숙박 중심지 LISA 중 ${TYPE_LABELS[typeKey] || '선택한 업종'} LISA에 없는 격자`
    : `${numberFormat.format(shownCount)}개 격자 · ${TYPE_LABELS[typeKey] || '선택한 업종'} LISA와 3페이지 숙박 중심지 LISA가 겹치는 격자`;
  document.querySelector('#lodging-map-note').textContent = isShortage
    ? '주황색 격자는 3페이지 숙박 중심지에 포함되지만 선택한 숙박업 밀도의 LISA 고-고 군집에는 포함되지 않습니다.'
    : '파란색 격자는 두 LISA 결과가 겹치는 격자입니다. 군집 전체가 아니라 겹치는 격자만 표시합니다.';
}

function clearGridFocus({ returnFocus = false, keepView = false } = {}) {
  if (!focusedGridIds.length) return;
  const returnTarget = focusedButton;
  for (const id of focusedGridIds) gridShapes.get(id)?.classList.remove('grid-cell--rank-focus');
  document.querySelectorAll('.lodging-grid-focus-button').forEach((button) => button.setAttribute('aria-pressed', 'false'));
  if (!keepView && currentSvg && originalViewBox) currentSvg.setAttribute('viewBox', originalViewBox);
  focusedGridIds = [];
  originalViewBox = null;
  focusedButton = null;
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
  if (returnFocus && returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

function focusGridRegion(region, button) {
  if (!currentSvg) return;
  clearGridFocus();
  const shapes = region.gridIds.map((id) => gridShapes.get(id)).filter(Boolean);
  if (!shapes.length) return;
  originalViewBox = currentSvg.getAttribute('viewBox');
  focusedGridIds = shapes.map((shape) => shape.dataset.cell);
  focusedButton = button;
  for (const shape of shapes) shape.classList.add('grid-cell--rank-focus');
  document.querySelectorAll('.lodging-grid-focus-button').forEach((candidate) => {
    candidate.setAttribute('aria-pressed', String(candidate === button));
  });
  const bounds = shapes.reduce((result, shape) => {
    const x = Number(shape.getAttribute('x'));
    const y = Number(shape.getAttribute('y'));
    const width = Number(shape.getAttribute('width'));
    const height = Number(shape.getAttribute('height'));
    result.left = Math.min(result.left, x);
    result.top = Math.min(result.top, y);
    result.right = Math.max(result.right, x + width);
    result.bottom = Math.max(result.bottom, y + height);
    return result;
  }, { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  const boxWidth = Math.max(90, (bounds.right - bounds.left) * 1.18);
  const boxHeight = boxWidth * 610 / 900;
  const centerX = (bounds.left + bounds.right) / 2;
  const centerY = (bounds.top + bounds.bottom) / 2;
  currentSvg.setAttribute('viewBox', `${centerX - boxWidth / 2} ${centerY - boxHeight / 2} ${boxWidth} ${boxHeight}`);
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
}

function renderRegionList(list, regions) {
  if (!regions?.length) {
    const item = document.createElement('li');
    item.className = 'lodging-ranking-empty';
    item.textContent = '조건에 맞는 연결 구역이 없습니다.';
    list.replaceChildren(item);
    return;
  }
  list.replaceChildren(...regions.map((region) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'lodging-grid-focus-button lodging-region-focus-button';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', `${region.rank}위 ${region.name}, ${region.gridCount}개 격자, 숙박업 ${numberFormat.format(region.totalCount)}곳, 야간인구 ${valueFormat.format(region.totalNight)}명, 비율 ${ratioFormat.format(region.ratio)}곳/명. 지도에서 구역 보기`);
    const rank = document.createElement('span');
    rank.className = 'lodging-grid-focus-rank';
    rank.textContent = String(region.rank).padStart(2, '0');
    const name = document.createElement('strong');
    name.className = 'lodging-grid-focus-district';
    name.textContent = region.name;
    const metric = document.createElement('span');
    metric.className = 'lodging-grid-focus-metric';
    metric.textContent = `${ratioFormat.format(region.ratio)}곳/명 · ${numberFormat.format(region.totalCount)}곳 / 야간인구 ${valueFormat.format(region.totalNight)}명 · ${region.gridCount}격자`;
    button.append(rank, name, metric);
    button.addEventListener('click', () => focusGridRegion(region, button));
    item.append(button);
    return item;
  }));
}

function renderRegionPanels() {
  const rankings = document.querySelector('#lodging-night-rankings');
  const activationPanel = document.querySelector('#lodging-activation-regions');
  const shortagePanel = document.querySelector('#lodging-shortage-regions');
  rankings.hidden = currentView === 'density';
  activationPanel.hidden = currentView !== 'night';
  shortagePanel.hidden = currentView !== 'shortage';
  if (currentView === 'density') return;
  for (const tab of document.querySelectorAll('[data-region-type]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.regionType === selectedRankingType));
  }
  const type = lisaRegionData.types[selectedRankingType];
  renderRegionList(
    document.querySelector('#lodging-activation-list'),
    type?.activationRegions || [],
  );
  renderRegionList(
    document.querySelector('#lodging-shortage-list'),
    type?.shortageRegions || [],
  );
}

function updateLegend() {
  const densityLegend = document.querySelector('#lodging-density-legend');
  const comparisonLegend = document.querySelector('#lodging-activation-legend');
  const shortageLabel = document.querySelector('#lodging-shortage-legend-label');
  densityLegend.hidden = currentView !== 'density';
  comparisonLegend.hidden = currentView === 'density';
  document.querySelector('#lodging-average-summary').hidden = true;
  if (currentView === 'density') {
    densityLegend.querySelector('small').textContent = '파란색: 숙박업 밀도의 LISA 고-고 군집 (p ≤ 0.05)';
  }
  const activationLabel = comparisonLegend.querySelector('span');
  comparisonLegend.querySelector('div:first-child').hidden = currentView === 'shortage';
  comparisonLegend.querySelector('div:nth-child(2)').hidden = currentView === 'shortage';
  activationLabel.textContent = currentView === 'shortage'
    ? '주황색: 숙박 중심지 LISA에는 포함, 업종별 밀도 LISA에는 미포함'
    : '파란색: 두 LISA 결과가 겹치는 격자';
  if (shortageLabel) shortageLabel.hidden = currentView !== 'shortage';
}

function updateMap() {
  if (!populationData || !accommodationData || !lisaRegionData) return;
  clearGridFocus();
  const rows = allRows();
  if (!rows.length) throw new Error('250m 격자 자료를 확인할 수 없습니다.');
  const layout = mapLayout(rows);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  const typeKey = currentTypeKey();
  const modeLabel = currentView === 'density' ? '숙박업 밀도 LISA 고-고 군집'
    : currentView === 'shortage' ? '숙박업 부족 지역' : '활성화 지역';
  svg.setAttribute('aria-label', `${modeLabel} 지도 · ${TYPE_LABELS[typeKey] || '업종 미선택'}`);
  const fragment = clearOldShapes(svg);
  if (!typeKey) {
    for (const row of rows) addGridCell(row, svg, layout, fragment, '#f3f4f6', '', '숙박업 종류 미선택');
    document.querySelector('#lodging-map-unit').textContent = '숙박업 종류를 선택하면 지도를 표시합니다.';
    document.querySelector('#lodging-map-note').textContent = '숙박업 종류 스위치를 선택해 주세요.';
  } else if (currentView === 'density') {
    buildDensityMap(rows, svg, layout, fragment, typeKey);
  } else {
    buildOverlapMap(rows, svg, layout, fragment, typeKey, currentView === 'shortage');
  }
  svg.append(fragment);
  mapElement.replaceChildren(svg);
  currentSvg = svg;
  document.querySelector('#lodging-grid-count').textContent = `${numberFormat.format(rows.length)}개 격자 · ${TYPE_LABELS[typeKey] || '업종 미선택'}`;
  updateLegend();
  renderRegionPanels();
  mapWrap?.dispatchEvent(new Event('mapviewchange'));
}

function setView(view) {
  if (!['density', 'night', 'shortage'].includes(view)) return;
  currentView = view;
  clearGridFocus();
  const tab = document.querySelector(`[data-lodging-view="${view}"]`);
  mapElement.setAttribute('aria-labelledby', tab.id);
  for (const viewTab of document.querySelectorAll('[data-lodging-view]')) {
    viewTab.setAttribute('aria-selected', String(viewTab.dataset.lodgingView === view));
  }
  updateMap();
}

function syncTypeSwitches() {
  const allToggle = document.querySelector('#all-lodging-toggle');
  allToggle.setAttribute('aria-checked', String(allTypesSelected));
  for (const [selector, type] of TYPE_SWITCHES) {
    const toggle = document.querySelector(selector);
    toggle.setAttribute('aria-checked', String(selectedTypes.has(type)));
    toggle.disabled = allTypesSelected;
  }
}

function selectSingleType(type, enabled) {
  allTypesSelected = false;
  selectedTypes = enabled ? new Set([type]) : new Set();
  syncTypeSwitches();
  updateMap();
}

for (const tab of document.querySelectorAll('[data-lodging-view]')) {
  tab.addEventListener('click', () => setView(tab.dataset.lodgingView));
}

document.querySelector('#all-lodging-toggle').addEventListener('click', () => {
  allTypesSelected = !allTypesSelected;
  selectedTypes = allTypesSelected
    ? new Set(TYPE_SWITCHES.map(([, type]) => type))
    : new Set();
  syncTypeSwitches();
  updateMap();
});

for (const [selector, type] of TYPE_SWITCHES) {
  const toggle = document.querySelector(selector);
  toggle.addEventListener('click', () => {
    if (allTypesSelected) return;
    selectSingleType(type, !selectedTypes.has(type));
  });
}

for (const tab of document.querySelectorAll('[data-region-type]')) {
  tab.addEventListener('click', () => {
    selectedRankingType = tab.dataset.regionType;
    clearGridFocus();
    renderRegionPanels();
  });
}

document.addEventListener('click', (event) => {
  if (!focusedGridIds.length) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.lodging-grid-focus-button, .lodging-ranking-tabs')) return;
  const clickedCell = target?.closest('.grid-cell');
  if (clickedCell && focusedGridIds.includes(clickedCell.dataset.cell)) return;
  clearGridFocus({ keepView: true });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !focusedGridIds.length) return;
  event.preventDefault();
  clearGridFocus({ returnFocus: true, keepView: true });
});

syncTypeSwitches();

async function start() {
  try {
    const paths = [
      'data/population-grid.json',
      'data/accommodation-density-grid.json',
      'data/lodging-lisa-regions.json',
    ];
    const responses = await Promise.all(paths.map((path) => fetch(path, { cache: 'no-store' })));
    const failed = paths[responses.findIndex((response) => !response.ok)];
    if (failed) throw new Error(`자료를 불러오지 못했습니다: ${failed}`);
    [populationData, accommodationData, lisaRegionData] = await Promise.all(
      responses.map((response) => response.json()),
    );
    document.querySelector('#lodging-status').textContent = `${lisaRegionData.permutations}회 순열 · LISA`;
    updateMap();
  } catch (error) {
    console.error(error);
    mapElement.innerHTML = '<p class="load-error">숙박업 LISA 자료를 불러오지 못했습니다.</p>';
    document.querySelector('#lodging-grid-count').textContent = '격자 자료 없음';
    document.querySelector('#lodging-status').textContent = '자료 연결 실패';
  }
}

start();

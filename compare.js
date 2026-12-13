const SVG_NS = 'http://www.w3.org/2000/svg';
const populationFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const gridMapElement = document.querySelector('#comparison-grid-map');
const gridMapWrap = gridMapElement.closest('.map-wrap');
const comparisonMapCard = gridMapElement.closest('.map-card');
const sleepingToggle = document.querySelector('#comparison-sleeping-toggle');
const touringToggle = document.querySelector('#comparison-touring-toggle');

let populationGridData = null;
let gridDistrictData = null;
let gridShapes = new Map();
let districtGridIds = new Map();
let sleepingEnabled = true;
let touringEnabled = true;
let focusedRegionKey = null;
let focusedRegionGridIds = new Set();
let focusedRegionButton = null;

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date ?? ''))) return '날짜 정보 없음';
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function formatAverage(value) {
  return Number.isFinite(value) ? `${populationFormat.format(value)}명` : '자료 없음';
}

function primaryDistrictName(gridId) {
  const first = gridDistrictData?.cells?.[gridId]?.[0];
  const name = Array.isArray(first) ? first[0] : first?.name;
  return name || null;
}

function gridCoordinates(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function categoryLabel(ratio) {
  if (!Number.isFinite(ratio) && ratio !== Infinity) return '배율 계산 불가';
  if (ratio < 1) return '숙박 위주';
  if (ratio > 1) return '관광 위주';
  return '낮·새벽 배율 동일';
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

function buildGridMap() {
  const cells = Object.entries(populationGridData.cells ?? {})
    .map(([id, values]) => ({ id, values, position: gridCoordinates(id) }))
    .filter((cell) => cell.position && Array.isArray(cell.values) && cell.values.length === 24)
    .map((cell) => ({ ...cell, x: cell.position[0], y: cell.position[1] }));
  if (!cells.length) throw new Error('250m 격자 자료가 비어 있습니다.');

  const cellSize = 25;
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + cellSize));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + cellSize));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 250m 격자별 숙박 및 관광 생활인구 비교 지도');
  gridShapes = new Map();

  for (const cell of cells) {
    const shape = document.createElementNS(SVG_NS, 'rect');
    shape.setAttribute('class', 'grid-cell');
    shape.setAttribute('x', (left + (cell.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - cell.y - cellSize) * scale).toFixed(2));
    shape.setAttribute('width', (cellSize * scale).toFixed(2));
    shape.setAttribute('height', (cellSize * scale).toFixed(2));
    shape.dataset.cell = cell.id;
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = cell.id;
    shape.append(title);
    svg.append(shape);
    gridShapes.set(cell.id, shape);
  }
  gridMapElement.replaceChildren(svg);
}

function gridMetrics(cellId) {
  const values = populationGridData?.cells?.[cellId];
  if (!Array.isArray(values) || values.length !== 24) return null;
  const dawnAverage = values[4];
  const daytimeAverage = values[14];
  const ratio = dawnAverage > 0 ? daytimeAverage / dawnAverage : daytimeAverage > 0 ? Infinity : null;
  return { dawnAverage, daytimeAverage, ratio };
}

function updateGridColors() {
  const rows = [...gridShapes.keys()].map((code) => {
    const metrics = gridMetrics(code);
    return metrics ? { code, ...metrics } : null;
  }).filter(Boolean);
  const sleeping = rows.filter((item) => Number.isFinite(item.ratio) && item.ratio < 1)
    .sort((a, b) => b.daytimeAverage - a.daytimeAverage || a.code.localeCompare(b.code, 'ko'));
  const touring = rows.filter((item) => item.ratio === Infinity || (Number.isFinite(item.ratio) && item.ratio > 1))
    .sort((a, b) => b.dawnAverage - a.dawnAverage || a.code.localeCompare(b.code, 'ko'));
  const sleepingRanks = new Map(sleeping.map((item, index) => [item.code, index]));
  const touringRanks = new Map(touring.map((item, index) => [item.code, index]));

  for (const [code, shape] of gridShapes) {
    const metrics = gridMetrics(code);
    const sleepRank = sleepingRanks.get(code);
    const tourRank = touringRanks.get(code);
    const fill = metrics?.ratio === 1
      ? '#dbe3ed'
      : sleepRank != null ? rankColor(sleepRank, sleeping.length, 'sleep')
        : tourRank != null ? rankColor(tourRank, touring.length, 'tour')
          : '#f5f8fc';
    const hiddenByFilter = sleepRank != null ? !sleepingEnabled : tourRank != null ? !touringEnabled : false;
    shape.style.display = hiddenByFilter && !focusedRegionGridIds.has(code) ? 'none' : '';
    shape.setAttribute('fill', fill);
    const label = metrics
      ? '야간인구 ' + formatAverage(metrics.dawnAverage) + ' · 주간인구 ' + formatAverage(metrics.daytimeAverage)
      : '야간인구·주간인구 자료 없음';
    shape.dataset.popupMetric = label;
    shape.setAttribute('aria-label', label);
    shape.querySelector('title').textContent = label;
  }
}

function updateGridLabels() {
  const cells = gridShapes.size;
  document.querySelector('#comparison-map-label').textContent = '250m 격자별 숙박·관광 생활인구';
  document.querySelector('#comparison-dong-count').textContent = countFormat.format(cells) + '개 격자';
  document.querySelector('#comparison-average-label').textContent = populationGridData.days + '일 평균';
  document.querySelector('#comparison-date').textContent = formatDate(populationGridData.latestDate);
  document.querySelector('#comparison-mode-note').textContent = '숙박 위주: 주간인구가 많을수록 진하게 · 관광 위주: 야간인구가 많을수록 진하게';
  document.querySelector('#comparison-period').textContent =
    formatDate(populationGridData.fromDate) + '~' + formatDate(populationGridData.latestDate) + ' · ' + populationGridData.days + '일 평균';
}

function buildDistrictGridIndex() {
  districtGridIds = new Map();
  for (const gridId of gridShapes.keys()) {
    const district = primaryDistrictName(gridId);
    const regionKey = district || gridId;
    const gridIds = districtGridIds.get(regionKey) ?? [];
    gridIds.push(gridId);
    districtGridIds.set(regionKey, gridIds);
  }
}

function topRegions(sortedRows, limit = 20) {
  const seen = new Set();
  const regions = [];
  for (const row of sortedRows) {
    const district = primaryDistrictName(row.id);
    const regionKey = district || row.id;
    if (seen.has(regionKey)) continue;
    seen.add(regionKey);
    regions.push({
      ...row,
      district: district || `행정동 정보 없음 · ${row.id}`,
      regionKey,
      gridIds: districtGridIds.get(regionKey) ?? [row.id],
    });
    if (regions.length >= limit) break;
  }
  return regions;
}

function createPopulationBar(label, value, maxValue, variant) {
  const row = document.createElement('span');
  row.className = 'comparison-population-bar-row';
  const rowLabel = document.createElement('span');
  rowLabel.className = 'comparison-population-bar-label';
  rowLabel.textContent = label;
  const track = document.createElement('span');
  track.className = 'comparison-population-bar-track';
  track.title = `${label}인구: ${formatAverage(value)}`;
  track.setAttribute('role', 'img');
  track.setAttribute('aria-label', `${label}인구 ${formatAverage(value)}`);
  const fill = document.createElement('span');
  fill.className = `comparison-population-bar-fill comparison-population-bar-fill--${variant}`;
  fill.style.width = maxValue > 0 ? `${Math.max(0, Math.min(100, value / maxValue * 100))}%` : '0%';
  track.append(fill);
  row.append(rowLabel, track);
  return row;
}

function createPopulationBars(row, maxDay, maxNight) {
  const bars = document.createElement('span');
  bars.className = 'comparison-population-bars';
  bars.append(
    createPopulationBar('주간', row.daytimeAverage, maxDay, 'day'),
    createPopulationBar('야간', row.dawnAverage, maxNight, 'night'),
  );
  return bars;
}

function createRankingButton(region, rank, { maxDay, maxNight, sharedWith = null } = {}) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'comparison-region-button';
  button.dataset.regionKey = region.regionKey;
  button.setAttribute('aria-pressed', 'false');
  const rankLabel = document.createElement('span');
  rankLabel.className = 'comparison-region-rank';
  rankLabel.textContent = String(rank).padStart(2, '0');
  const name = document.createElement('strong');
  name.className = 'comparison-region-name';
  name.textContent = region.district;
  const metricText = (row) => `주간인구 ${formatAverage(row.daytimeAverage)}, 야간인구 ${formatAverage(row.dawnAverage)}`;

  if (sharedWith) {
    button.classList.add('comparison-region-button--shared');
    const content = document.createElement('span');
    content.className = 'comparison-region-content';
    const metrics = document.createElement('span');
    metrics.className = 'comparison-shared-metrics';
    for (const [label, row] of [['숙박 위주 격자', region], ['관광 위주 격자', sharedWith]]) {
      const group = document.createElement('span');
      group.className = 'comparison-shared-category';
      const groupLabel = document.createElement('span');
      groupLabel.className = 'comparison-shared-category__label';
      groupLabel.textContent = label;
      group.append(groupLabel, createPopulationBars(row, maxDay, maxNight));
      metrics.append(group);
    }
    content.append(name, metrics);
    button.append(rankLabel, content);
    button.setAttribute('aria-label', `${rank}위 ${region.district}. 숙박 위주 격자 ${metricText(region)}. 관광 위주 격자 ${metricText(sharedWith)}. 지도에서 해당 지역 보기.`);
  } else {
    button.append(rankLabel, name, createPopulationBars(region, maxDay, maxNight));
    button.setAttribute('aria-label', `${rank}위 ${region.district}. ${metricText(region)}. 지도에서 해당 지역 보기.`);
  }

  button.addEventListener('click', () => focusRegion(region, button));
  item.append(button);
  return item;
}

function renderRankings() {
  const rows = Object.entries(populationGridData.cells ?? [])
    .filter(([, values]) => Array.isArray(values) && values.length === 24)
    .map(([id, values]) => ({
      id,
      dawnAverage: Number.isFinite(values[4]) ? values[4] : 0,
      daytimeAverage: Number.isFinite(values[14]) ? values[14] : 0,
    }));
  const sleepingRows = rows.filter((row) => row.daytimeAverage < row.dawnAverage)
    .sort((a, b) => b.dawnAverage - a.dawnAverage || a.id.localeCompare(b.id, 'ko'));
  const touringRows = rows.filter((row) => row.daytimeAverage > row.dawnAverage)
    .sort((a, b) => b.daytimeAverage - a.daytimeAverage || a.id.localeCompare(b.id, 'ko'));
  const sleepingTop = topRegions(sleepingRows);
  const touringTop = topRegions(touringRows);
  const maxDay = Math.max(0, ...rows.map((row) => row.daytimeAverage));
  const maxNight = Math.max(0, ...rows.map((row) => row.dawnAverage));
  const sleepingList = document.querySelector('#comparison-sleep-list');
  const touringList = document.querySelector('#comparison-tour-list');
  sleepingList.replaceChildren(...sleepingTop.map((region, index) => createRankingButton(region, index + 1, { maxDay, maxNight })));
  touringList.replaceChildren(...touringTop.map((region, index) => createRankingButton(region, index + 1, { maxDay, maxNight })));

  const touringByRegion = new Map(touringTop.map((region) => [region.regionKey, region]));
  const overlapRegions = sleepingTop
    .filter((region) => touringByRegion.has(region.regionKey))
    .map((region) => ({ region, tourism: touringByRegion.get(region.regionKey) }));
  const overlapList = document.querySelector('#comparison-overlap-list');
  const overlapEmpty = document.querySelector('#comparison-overlap-empty');
  overlapList.replaceChildren(...overlapRegions.map(({ region, tourism }, index) => createRankingButton(
    region,
    index + 1,
    { maxDay, maxNight, sharedWith: tourism },
  )));
  overlapEmpty.hidden = overlapRegions.length > 0;
}

function focusRegion(region, button) {
  const svg = gridMapElement.querySelector('svg');
  const shapes = [...gridShapes.values()];
  const regionGridIds = new Set(region.gridIds);
  const regionShapes = shapes.filter((shape) => regionGridIds.has(shape.dataset.cell));
  if (!svg || !regionShapes.length) return;

  focusedRegionKey = region.regionKey;
  focusedRegionGridIds = regionGridIds;
  focusedRegionButton = button;
  for (const shape of shapes) {
    const selected = focusedRegionGridIds.has(shape.dataset.cell);
    shape.classList.toggle('grid-cell--region-focus', selected);
    shape.classList.toggle('grid-cell--region-muted', !selected);
    if (selected) shape.style.display = '';
  }
  document.querySelectorAll('.comparison-region-button').forEach((candidate) => {
    candidate.setAttribute('aria-pressed', String(candidate.dataset.regionKey === focusedRegionKey));
  });

  const bounds = regionShapes.reduce((box, shape) => {
    const x = Number(shape.getAttribute('x'));
    const y = Number(shape.getAttribute('y'));
    const width = Number(shape.getAttribute('width'));
    const height = Number(shape.getAttribute('height'));
    return {
      minX: Math.min(box.minX, x), minY: Math.min(box.minY, y),
      maxX: Math.max(box.maxX, x + width), maxY: Math.max(box.maxY, y + height),
    };
  }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const baseWidth = 900;
  const baseHeight = 610;
  const aspect = baseWidth / baseHeight;
  const regionWidth = bounds.maxX - bounds.minX;
  const regionHeight = bounds.maxY - bounds.minY;
  const width = Math.min(baseWidth, Math.max(baseWidth / 5, regionWidth / 0.68, regionHeight * aspect / 0.68));
  const height = width / aspect;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  svg.setAttribute('viewBox', `${centerX - width / 2} ${centerY - height / 2} ${width} ${height}`);
  gridMapWrap.dispatchEvent(new Event('mapviewchange'));
  comparisonMapCard.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'center',
  });
}

function clearRegionFocus({ returnFocus = false } = {}) {
  if (!focusedRegionKey) return;
  const returnTarget = focusedRegionButton;
  for (const shape of gridShapes.values()) shape.classList.remove('grid-cell--region-focus', 'grid-cell--region-muted');
  document.querySelectorAll('.comparison-region-button').forEach((button) => button.setAttribute('aria-pressed', 'false'));
  focusedRegionKey = null;
  focusedRegionGridIds = new Set();
  focusedRegionButton = null;
  updateGridColors();
  if (returnFocus && returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
  if (!focusedRegionKey) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.comparison-region-button, #comparison-grid-filters, .page-nav-row, .page-arrows, #grid-district-popup')) return;
  const clickedCell = target?.closest('.comparison-map-wrap .grid-cell');
  if (clickedCell && focusedRegionGridIds.has(clickedCell.dataset.cell)) return;
  clearRegionFocus();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !focusedRegionKey) return;
  event.preventDefault();
  clearRegionFocus({ returnFocus: true });
});

sleepingToggle.addEventListener('click', () => {
  sleepingEnabled = !sleepingEnabled;
  sleepingToggle.setAttribute('aria-checked', String(sleepingEnabled));
  updateGridColors();
});

touringToggle.addEventListener('click', () => {
  touringEnabled = !touringEnabled;
  touringToggle.setAttribute('aria-checked', String(touringEnabled));
  updateGridColors();
});

async function start() {
  try {
    const [response, districtResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/grid-districts.json?v=20261212-2', { cache: 'no-store' }),
    ]);
    if (!response.ok) throw new Error('250m 격자 생활인구 자료를 불러오지 못했습니다.');
    populationGridData = await response.json();
    gridDistrictData = districtResponse.ok ? await districtResponse.json() : { cells: {} };
    buildGridMap();
    buildDistrictGridIndex();
    updateGridColors();
    updateGridLabels();
    renderRankings();
  } catch (error) {
    console.error(error);
    gridMapElement.textContent = '250m 격자 자료를 불러오지 못했습니다.';
    document.querySelector('#comparison-date').textContent = '자료 연결 실패';
    document.querySelector('#comparison-period').textContent = '격자 생활인구 자료를 불러오지 못했습니다.';
  }
}

start();

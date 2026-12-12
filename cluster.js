const SVG_NS = 'http://www.w3.org/2000/svg';
const valueFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const gridMapElement = document.querySelector('#cluster-grid-map');
const popularTourismToggle = document.querySelector('#popular-tourism-toggle');
const CELL_SIZE = 25;

let populationGridData = null;
let popularAttractions = [];
let showPopularAttractions = false;
let gridCellCount = 0;
let gridMapSvg = null;
let gridMapGeometry = null;
let activeRegionIds = null;
let originalRegionViewBox = null;
let activeRegionButton = null;
let nightHighHighIds = new Set();
let tourismHighHighIds = new Set();
let cellById = new Map();
let cellIdByPosition = new Map();
let cellShapeById = new Map();
let attractionOrbitTimer = null;
let attractionOrbitStep = 0;
let activeAttractionOrbitIds = new Set();
const ORBIT_OFFSETS = [
  [0, CELL_SIZE], [CELL_SIZE, CELL_SIZE], [CELL_SIZE, 0], [CELL_SIZE, -CELL_SIZE],
  [0, -CELL_SIZE], [-CELL_SIZE, -CELL_SIZE], [-CELL_SIZE, 0], [-CELL_SIZE, CELL_SIZE],
];

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date ?? ''))) return '날짜 정보 없음';
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function formatPeople(value) {
  return Number.isFinite(value) ? `${valueFormat.format(value)}명` : '자료 없음';
}

function gridPosition(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function buildGridMap(analysis) {
  const cells = Object.entries(populationGridData.cells ?? {})
    .map(([id, values]) => ({ id, values, position: gridPosition(id) }))
    .filter((cell) => cell.position && Array.isArray(cell.values) && cell.values.length === 24)
    .map((cell) => ({
      ...cell,
      x: cell.position[0],
      y: cell.position[1],
      night: cell.values[4],
      day: cell.values[14],
    }));
  if (!cells.length) throw new Error('250m 격자 자료가 비어 있습니다.');

  nightHighHighIds = new Set(analysis.nightHighHighGridIds ?? []);
  tourismHighHighIds = new Set(analysis.tourismHighHighGridIds ?? []);
  cellById = new Map(cells.map((cell) => [cell.id, cell]));
  cellIdByPosition = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell.id]));
  cellShapeById = new Map();
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + CELL_SIZE));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + CELL_SIZE));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  gridMapGeometry = { minX, maxY, scale, left, top };
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 250m 격자별 숙박·관광 중심지 지도');
  gridMapSvg = svg;
  const attractionsByGrid = new Map();
  for (const attraction of popularAttractions) {
    const entries = attractionsByGrid.get(attraction.gridId) ?? [];
    entries.push(attraction);
    attractionsByGrid.set(attraction.gridId, entries);
  }

  for (const cell of cells) {
    const nightHigh = nightHighHighIds.has(cell.id);
    const dayHigh = tourismHighHighIds.has(cell.id);
    const fill = nightHigh && dayHigh ? '#16834a'
      : nightHigh ? '#1d4ed8'
        : dayHigh ? '#e97817'
          : '#f5f8fc';
    const category = nightHigh && dayHigh ? '숙박·관광 중심지 중첩'
      : nightHigh ? '숙박 중심지'
        : dayHigh ? '관광 중심지'
          : '상위 밀집지역 아님';
    const shape = document.createElementNS(SVG_NS, 'rect');
    shape.setAttribute('class', 'grid-cell');
    shape.setAttribute('x', (left + (cell.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - cell.y - CELL_SIZE) * scale).toFixed(2));
    shape.setAttribute('width', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('height', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('fill', fill);
    shape.dataset.cell = cell.id;
    cellShapeById.set(cell.id, shape);
    const includedAttractions = attractionsByGrid.get(cell.id);
    if (includedAttractions?.length) {
      shape.dataset.popularAttractions = JSON.stringify(includedAttractions
        .sort((a, b) => a.rank - b.rank)
        .map((attraction) => `${attraction.rank}위 ${attraction.name}`));
    }
    const title = document.createElementNS(SVG_NS, 'title');
    const metric = '\u0030\u0034\uC2DC \uC6D4\uD3C9\uADE0 ' + formatPeople(cell.night) + ' \u00B7 \u0031\u0034\uC2DC \uC6D4\uD3C9\uADE0 ' + formatPeople(cell.day);
    shape.dataset.popupMetric = metric;
    shape.setAttribute('aria-label', metric);
    title.textContent = metric;
    shape.append(title);
    svg.append(shape);
  }
  gridCellCount = cells.length;
  gridMapElement.replaceChildren(svg);
  updatePopularAttractionMarkers();
}

function createStarPath(centerX, centerY, radius) {
  const innerRadius = radius * 0.46;
  return Array.from({ length: 10 }, (_, index) => {
    const angle = -Math.PI / 2 + index * Math.PI / 5;
    const pointRadius = index % 2 === 0 ? radius : innerRadius;
    return `${(centerX + Math.cos(angle) * pointRadius).toFixed(2)},${(centerY + Math.sin(angle) * pointRadius).toFixed(2)}`;
  }).join(' ');
}

function stopAttractionOrbit() {
  if (attractionOrbitTimer) clearInterval(attractionOrbitTimer);
  attractionOrbitTimer = null;
  for (const id of activeAttractionOrbitIds) {
    cellShapeById.get(id)?.classList.remove('grid-cell--tourism-orbit');
  }
  activeAttractionOrbitIds = new Set();
}

function updateAttractionOrbitHighlights() {
  const nextOrbitIds = new Set();
  const [dx, dy] = ORBIT_OFFSETS[attractionOrbitStep];
  const attractionGridIds = new Set(popularAttractions.map((attraction) => attraction.gridId));
  for (const id of attractionGridIds) {
    const cell = cellById.get(id);
    if (!cell) continue;
    const neighborId = cellIdByPosition.get(`${cell.x + dx},${cell.y + dy}`);
    if (neighborId) nextOrbitIds.add(neighborId);
  }
  for (const id of activeAttractionOrbitIds) {
    if (!nextOrbitIds.has(id)) cellShapeById.get(id)?.classList.remove('grid-cell--tourism-orbit');
  }
  for (const id of nextOrbitIds) {
    if (!activeAttractionOrbitIds.has(id)) cellShapeById.get(id)?.classList.add('grid-cell--tourism-orbit');
  }
  activeAttractionOrbitIds = nextOrbitIds;
}

function startAttractionOrbit() {
  stopAttractionOrbit();
  if (!showPopularAttractions || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  attractionOrbitStep = 0;
  updateAttractionOrbitHighlights();
  attractionOrbitTimer = setInterval(() => {
    attractionOrbitStep = (attractionOrbitStep + 1) % ORBIT_OFFSETS.length;
    updateAttractionOrbitHighlights();
  }, 180);
}

function updatePopularAttractionMarkers() {
  if (!gridMapSvg || !gridMapGeometry) return;
  stopAttractionOrbit();
  gridMapSvg.querySelector('.popular-attraction-markers')?.remove();
  gridMapSvg.querySelectorAll('.popular-attraction-empty-cell').forEach((shape) => shape.remove());
  if (!showPopularAttractions) {
    gridMapSvg.setAttribute('aria-label', '서울시 250m 격자별 숙박·관광 중심지 지도');
    return;
  }
  gridMapSvg.setAttribute('aria-label', '서울시 250m 격자별 숙박·관광 중심지 지도와 인기관광지 1위부터 30위 별표');

  const { minX, maxY, scale, left, top } = gridMapGeometry;
  const baseCellShapes = new Map([...gridMapSvg.querySelectorAll('.grid-cell')].map((shape) => [shape.dataset.cell, shape]));
  const existingCells = new Set(baseCellShapes.keys());
  const attractionsByCell = new Map();
  for (const attraction of popularAttractions) {
    const position = gridPosition(attraction.gridId);
    if (!position) continue;
    const [x, y] = position;
    const cellWidth = CELL_SIZE * scale;
    const cellX = left + (x - minX) * scale;
    const cellY = top + (maxY - y - CELL_SIZE) * scale;
    if (!existingCells.has(attraction.gridId)) {
      const emptyCell = document.createElementNS(SVG_NS, 'rect');
      emptyCell.setAttribute('class', 'popular-attraction-empty-cell');
      emptyCell.setAttribute('x', cellX.toFixed(2));
      emptyCell.setAttribute('y', cellY.toFixed(2));
      emptyCell.setAttribute('width', cellWidth.toFixed(2));
      emptyCell.setAttribute('height', cellWidth.toFixed(2));
      emptyCell.setAttribute('fill', '#f5f8fc');
      emptyCell.setAttribute('stroke', '#172b4d');
      emptyCell.setAttribute('stroke-width', '.22');
      emptyCell.setAttribute('vector-effect', 'non-scaling-stroke');
      emptyCell.setAttribute('pointer-events', 'none');
      gridMapSvg.append(emptyCell);
      const emptyCellData = { id: attraction.gridId, x, y };
      cellById.set(attraction.gridId, emptyCellData);
      cellIdByPosition.set(`${x},${y}`, attraction.gridId);
      cellShapeById.set(attraction.gridId, emptyCell);
      existingCells.add(attraction.gridId);
    }
    const entries = attractionsByCell.get(attraction.gridId) ?? [];
    entries.push({ ...attraction, centerX: cellX + cellWidth / 2, centerY: cellY + cellWidth / 2, cellWidth });
    attractionsByCell.set(attraction.gridId, entries);
  }

  const markers = document.createElementNS(SVG_NS, 'g');
  markers.setAttribute('class', 'popular-attraction-markers');
  markers.setAttribute('aria-label', '인기관광지 1위부터 30위 위치');
  for (const entries of attractionsByCell.values()) {
    const columns = Math.ceil(Math.sqrt(entries.length));
    const rows = Math.ceil(entries.length / columns);
    const slotWidth = entries[0].cellWidth / columns;
    const slotHeight = entries[0].cellWidth / rows;
    const radius = Math.max(0.65, Math.min(slotWidth, slotHeight) * 0.43);
    entries.forEach((attraction, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const centerX = attraction.centerX - attraction.cellWidth / 2 + slotWidth * (column + 0.5);
      const centerY = attraction.centerY - attraction.cellWidth / 2 + slotHeight * (row + 0.5);
      const star = document.createElementNS(SVG_NS, 'polygon');
      star.setAttribute('class', 'grid-cell popular-attraction-star');
      star.setAttribute('role', 'button');
      star.setAttribute('aria-label', `${attraction.rank}위 ${attraction.name} 관광지 격자 정보 보기`);
      star.setAttribute('tabindex', '0');
      star.setAttribute('points', createStarPath(centerX, centerY, radius));
      star.dataset.cell = attraction.gridId;
      star.dataset.popupMetric = baseCellShapes.get(attraction.gridId)?.dataset.popupMetric || `인기관광지 ${attraction.rank}위 ${attraction.name}`;
      star.dataset.popularAttractions = JSON.stringify([`${attraction.rank}위 ${attraction.name}`]);
      star.setAttribute('fill', '#050505');
      star.setAttribute('stroke', '#fff');
      star.setAttribute('stroke-width', '.65');
      star.setAttribute('vector-effect', 'non-scaling-stroke');
      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = `${attraction.rank}위 ${attraction.name}`;
      star.append(title);
      star.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        star.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      });
      markers.append(star);
    });
  }
  gridMapSvg.append(markers);
  startAttractionOrbit();
}

function updateGridLabels() {
  document.querySelector('#cluster-map-label').textContent = '250m 격자별 숙박·관광 중심지';
  document.querySelector('#cluster-grid-count').textContent = countFormat.format(gridCellCount) + '개 격자';
  document.querySelector('#cluster-average-label').textContent = populationGridData.days + '일 평균';
  document.querySelector('#cluster-date').textContent = formatDate(populationGridData.latestDate);
  document.querySelector('#cluster-map-method').textContent = '\u0030\u0034\uC2DC \uC219\uBC15 LISA HH \u00B7 \u0031\u0034\uC2DC \uAD00\uAD11 LISA HH (Local Moran\'s I)';
  document.querySelector('#cluster-map-period').textContent =
    formatDate(populationGridData.fromDate) + '~' + formatDate(populationGridData.latestDate) + ' · ' + populationGridData.days + '일 평균';
}

function renderHotspotRegions(analysis) {
  const list = document.querySelector('#hotspot-region-list');
  const empty = document.querySelector('#hotspot-region-empty');
  const regions = Array.isArray(analysis.regions) ? analysis.regions.map((region) => {
    const populationSum = (region.gridIds ?? []).reduce((total, id) => {
      const values = populationGridData.cells?.[id];
      if (!Array.isArray(values) || values.length === 0) return total;
      const hourlyAverage = values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0) / values.length;
      return total + hourlyAverage;
    }, 0);
    return { ...region, populationSum };
  }).sort((a, b) => b.populationSum - a.populationSum || Number(a.rank) - Number(b.rank)) : [];
  list.replaceChildren();
  document.querySelector('#hotspot-region-count').textContent = countFormat.format(regions.length) + '개 구역';
  document.querySelector('#hotspot-region-note').textContent =
    'LISA \uace0-\uace0 \uc911\uc2ec\uc9c0 \uaca9\uc790 5\uac1c \uc774\uc0c1 8\ubc29\ud5a5 \uc5f0\uacb0 \uad6c\uc5ed \u00b7 \uc0dd\ud65c\uc778\uad6c \ud569\uacc4 \ub0b4\ub9bc\ucc28\uc21c';
  empty.hidden = regions.length > 0;

  for (const region of regions) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hotspot-region-button';
    button.setAttribute('aria-pressed', 'false');
    const regionName = document.createElement('span');
    regionName.className = 'hotspot-region-name';
    const name = document.createElement('strong');
    name.textContent = region.dominantDong || '행정동 정보 없음';
    const regionGridIds = new Set(Array.isArray(region.gridIds) ? region.gridIds : []);
    const includedAttractions = popularAttractions
      .filter((attraction) => regionGridIds.has(attraction.gridId))
      .sort((a, b) => a.rank - b.rank);
    regionName.append(name);
    if (includedAttractions.length) {
      const attractionNames = document.createElement('span');
      attractionNames.className = 'hotspot-region-attractions';
      attractionNames.textContent = includedAttractions.map((attraction) => attraction.name).join(' · ');
      regionName.append(attractionNames);
    }
    const details = document.createElement('span');
    details.className = 'hotspot-region-grid-count';
    details.textContent = countFormat.format(region.gridCount) + '개 격자';
    const attractionLabel = includedAttractions.length
      ? ', 인기관광지 ' + includedAttractions.map((attraction) => attraction.name).join(', ')
      : '';
    button.setAttribute('aria-label', name.textContent + attractionLabel + ', ' + details.textContent + ' 지도에서 보기');
    button.append(regionName, details);
    button.addEventListener('click', () => focusRegion(region, button));
    item.append(button);
    list.append(item);
  }
}

function focusRegion(region, selectedButton) {
  if (!gridMapSvg) return;
  const ids = new Set(Array.isArray(region.gridIds) ? region.gridIds : []);
  const shapes = [...gridMapSvg.querySelectorAll('.grid-cell')];
  const regionShapes = shapes.filter((shape) => shape.localName === 'rect' && ids.has(shape.dataset.cell));
  if (!regionShapes.length) return;

  if (!activeRegionIds) originalRegionViewBox = gridMapSvg.getAttribute('viewBox');
  activeRegionIds = ids;
  activeRegionButton = selectedButton;

  for (const shape of shapes) {
    const selected = ids.has(shape.dataset.cell);
    shape.classList.toggle('grid-cell--region-highlight', selected);
    shape.classList.toggle('grid-cell--region-muted', !selected);
  }
  document.querySelectorAll('.hotspot-region-button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button === selectedButton));
  });

  const bounds = regionShapes.reduce((box, shape) => {
    const x = Number(shape.getAttribute('x'));
    const y = Number(shape.getAttribute('y'));
    const width = Number(shape.getAttribute('width'));
    const height = Number(shape.getAttribute('height'));
    return {
      minX: Math.min(box.minX, x),
      minY: Math.min(box.minY, y),
      maxX: Math.max(box.maxX, x + width),
      maxY: Math.max(box.maxY, y + height),
    };
  }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const baseWidth = 900;
  const baseHeight = 610;
  const aspect = baseWidth / baseHeight;
  const regionWidth = bounds.maxX - bounds.minX;
  const regionHeight = bounds.maxY - bounds.minY;
  const width = Math.min(baseWidth, Math.max(
    baseWidth / 5,
    regionWidth / 0.68,
    regionHeight * aspect / 0.68,
  ));
  const height = width / aspect;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const x = centerX - width / 2;
  const y = centerY - height / 2;
  gridMapSvg.setAttribute('viewBox', [x, y, width, height].join(' '));
  document.querySelector('.cluster-map-wrap')?.dispatchEvent(new Event('mapviewchange'));
}

function clearRegionFocus({ returnFocus = false } = {}) {
  if (!gridMapSvg || !activeRegionIds) return;
  const returnTarget = activeRegionButton;
  gridMapSvg.querySelectorAll('.grid-cell').forEach((shape) => {
    shape.classList.remove('grid-cell--region-highlight', 'grid-cell--region-muted');
  });
  document.querySelectorAll('.hotspot-region-button').forEach((button) => button.setAttribute('aria-pressed', 'false'));
  if (originalRegionViewBox) gridMapSvg.setAttribute('viewBox', originalRegionViewBox);
  activeRegionIds = null;
  originalRegionViewBox = null;
  activeRegionButton = null;
  document.querySelector('.cluster-map-wrap')?.dispatchEvent(new Event('mapviewchange'));
  if (returnFocus && returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
  if (!activeRegionIds) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.hotspot-region-button')) return;
  const clickedCell = target?.closest('.grid-cell');
  if (clickedCell && activeRegionIds.has(clickedCell.dataset.cell)) return;
  clearRegionFocus();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !activeRegionIds) return;
  event.preventDefault();
  clearRegionFocus({ returnFocus: true });
});

async function start() {
  try {
    const [populationResponse, hotspotResponse, attractionsResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/hotspot_analysis.json', { cache: 'no-store' }),
      fetch('data/popular_tourist_attractions.json', { cache: 'no-store' }),
    ]);
    if (!populationResponse.ok || !hotspotResponse.ok || !attractionsResponse.ok) throw new Error('250m 격자, 연결 구역 또는 인기관광지 자료를 불러오지 못했습니다.');
    const [populationData, hotspotAnalysis, attractionsData] = await Promise.all([
      populationResponse.json(), hotspotResponse.json(),
      attractionsResponse.json(),
    ]);
    if (hotspotAnalysis.populationLatestDate !== populationData.latestDate) throw new Error('LISA analysis does not match the population data date.');
    populationGridData = populationData;
    popularAttractions = Array.isArray(attractionsData.attractions) ? attractionsData.attractions : [];
    buildGridMap(hotspotAnalysis);
    updateGridLabels();
    renderHotspotRegions(hotspotAnalysis);
  } catch (error) {
    console.error(error);
    gridMapElement.textContent = '250m 격자 자료를 불러오지 못했습니다.';
    document.querySelector('#cluster-date').textContent = '자료 연결 실패';
    document.querySelector('#cluster-map-period').textContent = '격자 생활인구 자료를 불러오지 못했습니다.';
    document.querySelector('#hotspot-region-count').textContent = '자료 연결 실패';
    document.querySelector('#hotspot-region-empty').hidden = false;
  }
}

popularTourismToggle.addEventListener('click', () => {
  showPopularAttractions = popularTourismToggle.getAttribute('aria-checked') !== 'true';
  popularTourismToggle.setAttribute('aria-checked', String(showPopularAttractions));
  updatePopularAttractionMarkers();
});

start();

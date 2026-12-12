const SVG_NS = 'http://www.w3.org/2000/svg';
const valueFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const gridMapElement = document.querySelector('#cluster-grid-map');
const CELL_SIZE = 25;

let populationGridData = null;
let gridCellCount = 0;
let gridMapSvg = null;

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

function upperThreshold(values) {
  const positive = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!positive.length) return Infinity;
  return positive[Math.max(0, positive.length - Math.ceil(positive.length * 0.2))];
}

function buildGridMap() {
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

  const nightThreshold = upperThreshold(cells.map((cell) => cell.night));
  const dayThreshold = upperThreshold(cells.map((cell) => cell.day));
  const positiveNight = cells.filter((cell) => cell.night > 0);
  const positiveDay = cells.filter((cell) => cell.day > 0);
  const topNight = new Set(positiveNight
    .sort((a, b) => b.night - a.night || a.id.localeCompare(b.id, 'ko'))
    .slice(0, Math.ceil(positiveNight.length * 0.2)).map((cell) => cell.id));
  const topDay = new Set(positiveDay
    .sort((a, b) => b.day - a.day || a.id.localeCompare(b.id, 'ko'))
    .slice(0, Math.ceil(positiveDay.length * 0.2)).map((cell) => cell.id));
  const byPosition = new Map(cells.map((cell) => [cell.x + ',' + cell.y, cell]));
  const neighborOffsets = [-CELL_SIZE, 0, CELL_SIZE].flatMap((dx) =>
    [-CELL_SIZE, 0, CELL_SIZE].filter((dy) => dx !== 0 || dy !== 0).map((dy) => [dx, dy]));
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + CELL_SIZE));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + CELL_SIZE));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 250m 격자별 숙박·관광 중심지 지도');
  gridMapSvg = svg;

  for (const cell of cells) {
    const neighbors = neighborOffsets.map(([dx, dy]) => byPosition.get((cell.x + dx) + ',' + (cell.y + dy))).filter(Boolean);
    const nightLag = neighbors.length ? neighbors.reduce((sum, neighbor) => sum + neighbor.night, 0) / neighbors.length : 0;
    const dayLag = neighbors.length ? neighbors.reduce((sum, neighbor) => sum + neighbor.day, 0) / neighbors.length : 0;
    const nightHigh = topNight.has(cell.id) && nightLag >= nightThreshold;
    const dayHigh = topDay.has(cell.id) && dayLag >= dayThreshold;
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
    const title = document.createElementNS(SVG_NS, 'title');
    const metric = '야간인구 ' + formatPeople(cell.night) + ' · 주간인구 ' + formatPeople(cell.day);
    shape.dataset.popupMetric = metric;
    shape.setAttribute('aria-label', metric);
    title.textContent = metric;
    shape.append(title);
    svg.append(shape);
  }
  gridCellCount = cells.length;
  gridMapElement.replaceChildren(svg);
}

function updateGridLabels() {
  document.querySelector('#cluster-map-label').textContent = '250m 격자별 숙박·관광 중심지';
  document.querySelector('#cluster-grid-count').textContent = countFormat.format(gridCellCount) + '개 격자';
  document.querySelector('#cluster-average-label').textContent = populationGridData.days + '일 평균';
  document.querySelector('#cluster-date').textContent = formatDate(populationGridData.latestDate);
  document.querySelector('#cluster-map-method').textContent = '04시·14시 월평균 상위 20%와 인접 격자 평균';
  document.querySelector('#cluster-map-period').textContent =
    formatDate(populationGridData.fromDate) + '~' + formatDate(populationGridData.latestDate) + ' · ' + populationGridData.days + '일 평균';
}

function renderHotspotRegions(analysis) {
  const list = document.querySelector('#hotspot-region-list');
  const empty = document.querySelector('#hotspot-region-empty');
  const regions = Array.isArray(analysis.regions) ? analysis.regions : [];
  list.replaceChildren();
  document.querySelector('#hotspot-region-count').textContent = countFormat.format(regions.length) + '개 구역';
  document.querySelector('#hotspot-region-note').textContent =
    '중심지 격자가 5개 이상 8방향으로 연결된 구역 · 연결 격자 수 내림차순';
  empty.hidden = regions.length > 0;

  for (const region of regions) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hotspot-region-button';
    button.setAttribute('aria-pressed', 'false');
    const rank = document.createElement('span');
    rank.className = 'hotspot-region-rank';
    rank.textContent = String(region.rank).padStart(2, '0');
    const name = document.createElement('strong');
    name.textContent = region.dominantDong || '행정동 정보 없음';
    const details = document.createElement('span');
    details.className = 'hotspot-region-grid-count';
    details.textContent = countFormat.format(region.gridCount) + '개 격자';
    button.setAttribute('aria-label', String(region.rank) + '위 ' + name.textContent + ', ' + details.textContent + ' 지도에서 보기');
    button.append(rank, name, details);
    button.addEventListener('click', () => focusRegion(region, button));
    item.append(button);
    list.append(item);
  }
}

function focusRegion(region, selectedButton) {
  if (!gridMapSvg) return;
  const ids = new Set(Array.isArray(region.gridIds) ? region.gridIds : []);
  const shapes = [...gridMapSvg.querySelectorAll('.grid-cell')];
  const regionShapes = shapes.filter((shape) => ids.has(shape.dataset.cell));
  if (!regionShapes.length) return;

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
  const x = Math.max(0, Math.min(baseWidth - width, centerX - width / 2));
  const y = Math.max(0, Math.min(baseHeight - height, centerY - height / 2));
  gridMapSvg.setAttribute('viewBox', [x, y, width, height].join(' '));
  document.querySelector('.cluster-map-wrap')?.dispatchEvent(new Event('mapviewchange'));
}

async function start() {
  try {
    const [populationResponse, hotspotResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/hotspot_analysis.json', { cache: 'no-store' }),
    ]);
    if (!populationResponse.ok || !hotspotResponse.ok) throw new Error('250m 격자 또는 연결 구역 자료를 불러오지 못했습니다.');
    const [populationData, hotspotAnalysis] = await Promise.all([
      populationResponse.json(), hotspotResponse.json(),
    ]);
    populationGridData = populationData;
    buildGridMap();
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

start();

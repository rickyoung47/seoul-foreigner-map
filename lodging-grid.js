const gridMapElement = document.querySelector('#lodging-grid-map');
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const CELL_SIZE = 25;
let lodgingGridData = null;
let maximumGridCount = 0;

function parseGridPosition(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function formatDate(value) {
  if (!value) return '기준일 정보 없음';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function densityColor(value) {
  const light = [239, 246, 255];
  const dark = [23, 62, 107];
  const strength = maximumGridCount > 0 ? Math.sqrt(Math.max(0, Math.min(1, value / maximumGridCount))) : 0;
  const rgb = light.map((channel, index) => Math.round(channel + (dark[index] - channel) * strength));
  return 'rgb(' + rgb.join(',') + ')';
}

function buildGridMap() {
  const counts = lodgingGridData.cells || {};
  const cells = Object.keys(counts).map((id) => {
    const position = parseGridPosition(id);
    return position ? { id, x: position[0], y: position[1] } : null;
  }).filter(Boolean);
  if (!cells.length) throw new Error('250m 격자 자료가 비어 있습니다.');

  maximumGridCount = Math.max(0, ...Object.values(counts).map(Number).filter(Number.isFinite));
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + CELL_SIZE));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + CELL_SIZE));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 250m 격자별 관광숙박업소 수 지도');

  const fragment = document.createDocumentFragment();
  for (const cell of cells) {
    const count = Number(counts[cell.id]) || 0;
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', 'grid-cell');
    shape.setAttribute('x', (left + (cell.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - cell.y - CELL_SIZE) * scale).toFixed(2));
    shape.setAttribute('width', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('height', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('fill', densityColor(count));
    shape.dataset.cell = cell.id;
    const metric = '관광숙박업 ' + countFormat.format(count) + '곳';
    shape.dataset.popupMetric = metric;
    shape.setAttribute('aria-label', metric);
    fragment.append(shape);
  }
  svg.append(fragment);
  gridMapElement.replaceChildren(svg);
  document.querySelector('#lodging-grid-count').textContent = countFormat.format(cells.length) + '개 격자';
  document.querySelector('#lodging-map-unit').textContent =
    '한 격자 한 변 250m · ' + formatDate(lodgingGridData.generatedAt) + ' 자료';
  document.querySelector('#lodging-status').textContent =
    formatDate(lodgingGridData.generatedAt) + ' 자료 · 격자당 최대 ' + countFormat.format(maximumGridCount) + '곳';
}

async function loadLodgingGrid() {
  try {
    const response = await fetch('data/lodging-grid.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('관광숙박업 격자 자료를 불러오지 못했습니다.');
    lodgingGridData = await response.json();
    buildGridMap();
  } catch (error) {
    console.error(error);
    gridMapElement.textContent = '250m 격자 자료를 불러오지 못했습니다.';
    document.querySelector('#lodging-grid-count').textContent = '격자 자료 없음';
    document.querySelector('#lodging-status').textContent = '격자 자료 연결 실패';
  }
}

loadLodgingGrid();

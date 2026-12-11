const adminMapElement = document.querySelector('#lodging-map');
const gridMapElement = document.querySelector('#lodging-grid-map');
const gridToggle = document.querySelector('#lodging-grid-toggle');
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const CELL_SIZE = 25;
let lodgingGridData = null;
let gridCellCount = 0;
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
  svg.setAttribute('aria-label', '서울시 250m 격자별 관광숙박업 밀도 지도');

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
    shape.setAttribute('aria-label', cell.id + ' · 영업 중 업소 ' + countFormat.format(count) + '곳');
    fragment.append(shape);
  }
  svg.append(fragment);
  gridCellCount = cells.length;
  gridMapElement.replaceChildren(svg);
}

function setGridMode(enabled) {
  if (enabled && !lodgingGridData) {
    gridToggle.setAttribute('aria-checked', 'true');
    document.querySelector('#lodging-status').textContent = '격자 지도 준비 중';
    return;
  }
  document.body.dataset.lodgingGridMode = String(enabled);
  adminMapElement.hidden = enabled;
  gridMapElement.hidden = !enabled;
  gridToggle.setAttribute('aria-checked', String(enabled));
  document.querySelector('#lodging-map-label').textContent = enabled
    ? '250m 격자별 관광숙박업 밀도'
    : '행정동별 관광숙박업 밀도';
  document.querySelector('#lodging-dong-count').hidden = enabled;
  const gridCount = document.querySelector('#lodging-grid-count');
  gridCount.hidden = !enabled;
  gridCount.textContent = countFormat.format(gridCellCount) + '개 격자';
  document.querySelector('#lodging-legend-unit').textContent = enabled
    ? '영업 중 업소 수 / 격자'
    : '업소 수 / 100km²';
  document.querySelector('#lodging-map-unit').textContent = enabled
    ? '한 격자 한 변 250m · ' + formatDate(lodgingGridData.generatedAt) + ' 자료'
    : '서울시 행정동 경계';
  document.querySelector('#lodging-map-note').textContent = '진한 파랑일수록 업소 밀도가 높습니다.';
  document.querySelector('#lodging-status').textContent = enabled
    ? '최대 ' + countFormat.format(maximumGridCount) + '곳 / 격자'
    : document.body.dataset.lodgingAdminStatus || '관광숙박업 자료 연결 중';
}

async function loadLodgingGrid() {
  try {
    const lodgingResponse = await fetch('data/lodging-grid.json', { cache: 'default' });
    if (!lodgingResponse.ok) throw new Error('관광숙박업 격자 자료를 불러오지 못했습니다.');
    lodgingGridData = await lodgingResponse.json();
    buildGridMap();
    gridToggle.disabled = false;
    setGridMode(gridToggle.getAttribute('aria-checked') === 'true');
  } catch (error) {
    console.error(error);
    gridToggle.disabled = true;
    gridToggle.setAttribute('aria-checked', 'false');
    document.body.dataset.lodgingGridMode = 'false';
    adminMapElement.hidden = false;
    gridMapElement.hidden = true;
    document.querySelector('#lodging-grid-count').textContent = '격자 자료 없음';
    document.querySelector('#lodging-status').textContent = '격자 자료 연결 실패';
  }
}

gridToggle.addEventListener('click', () => setGridMode(gridToggle.getAttribute('aria-checked') !== 'true'));
loadLodgingGrid();

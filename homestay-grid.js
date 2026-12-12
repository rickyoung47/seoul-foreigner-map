const gridMapElement = document.querySelector('#homestay-grid-map');
const formatCount = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const CELL_SIZE = 25;

function parseGridPosition(id) {
  const match = String(id).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function dateLabel(value) {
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

function fillForCount(value, maxValue) {
  if (!value || maxValue <= 0) return '#f8fbff';
  const strength = Math.log1p(value) / Math.log1p(maxValue);
  const light = [239, 246, 255];
  const dark = [23, 62, 107];
  const rgb = light.map((channel, index) => Math.round(channel + (dark[index] - channel) * strength));
  return 'rgb(' + rgb.join(',') + ')';
}

function buildMap(populationData, homestayData) {
  const ids = new Set([
    ...Object.keys(populationData.cells || {}),
    ...Object.keys(homestayData.cells || {}),
  ]);
  const cells = [...ids].map((id) => {
    const position = parseGridPosition(id);
    return position ? { id, x: position[0], y: position[1] } : null;
  }).filter(Boolean);
  if (!cells.length) throw new Error('250m 격자 지도를 만들 자료가 없습니다.');

  const values = homestayData.cells || {};
  const maxValue = Math.max(0, ...Object.values(values).map(Number).filter(Number.isFinite));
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
  svg.setAttribute('aria-label', '서울시 250m 격자별 외국인관광도시민박업 업소 수 지도');

  for (const cell of cells) {
    const value = Number(values[cell.id]) || 0;
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', 'grid-cell');
    shape.setAttribute('x', (left + (cell.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - cell.y - CELL_SIZE) * scale).toFixed(2));
    shape.setAttribute('width', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('height', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('fill', fillForCount(value, maxValue));
    shape.dataset.cell = cell.id;
    const title = document.createElementNS(svg.namespaceURI, 'title');
    const metric = '도시민박업 ' + formatCount.format(value) + '곳';
    shape.dataset.popupMetric = metric;
    shape.setAttribute('aria-label', metric);
    title.textContent = metric;
    shape.append(title);
    svg.append(shape);
  }
  gridMapElement.replaceChildren(svg);
  document.querySelector('#homestay-cell-count').textContent = formatCount.format(cells.length) + '개 격자';
  document.querySelector('#homestay-date').textContent = dateLabel(homestayData.generatedAt) + ' 기준';
  document.querySelector('#homestay-source-date').textContent = dateLabel(homestayData.generatedAt) + ' 자료';
}

async function startHomestayGrid() {
  try {
    const [populationResponse, homestayResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/homestay-grid.json', { cache: 'no-store' }),
    ]);
    if (!populationResponse.ok || !homestayResponse.ok) throw new Error('격자 자료를 불러오지 못했습니다.');
    const [populationData, homestayData] = await Promise.all([
      populationResponse.json(),
      homestayResponse.json(),
    ]);
    buildMap(populationData, homestayData);
  } catch (error) {
    console.error(error);
    document.querySelector('#homestay-date').textContent = '자료 연결 실패';
    document.querySelector('#homestay-source-date').textContent = '자료를 불러오지 못했습니다.';
    gridMapElement.innerHTML = '<p class="load-error">250m 격자 자료를 불러오지 못했습니다.</p>';
  }
}

startHomestayGrid();

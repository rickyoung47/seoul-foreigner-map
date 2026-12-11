const overlapMapElement = document.querySelector('#homestay-overlap-map');
const lodgingCorrelationToggle = document.querySelector('#lodging-correlation-toggle');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const CELL_SIZE = 25;
let overlapDateText = '자료 불러오는 중';
let overlapCountText = '격자 자료 불러오는 중';
let overlapDetailText = '분석 자료 불러오는 중';

function parseGridPosition(id) {
  const match = String(id).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function topPositiveCells(rows) {
  const ranked = rows.filter((item) => Number.isFinite(item.value) && item.value > 0)
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id, 'ko'));
  return new Set(ranked.slice(0, Math.ceil(ranked.length * 0.2)).map((item) => item.id));
}

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date || ''))) return '기준일 정보 없음';
  return date.slice(0, 4) + '.' + date.slice(4, 6) + '.' + date.slice(6, 8);
}

function buildOverlapMap(populationData, homestayData) {
  const populationRows = Object.entries(populationData.cells || {}).map(([id, values]) => ({
    id,
    value: Array.isArray(values) ? Number(values[4]) : 0,
  }));
  const homestayRows = Object.entries(homestayData.cells || {}).map(([id, value]) => ({
    id,
    value: Number(value),
  }));
  const topNight = topPositiveCells(populationRows);
  const topHomestay = topPositiveCells(homestayRows);
  const overlap = new Set([...topNight].filter((id) => topHomestay.has(id)));

  const ids = new Set([...Object.keys(populationData.cells || {}), ...Object.keys(homestayData.cells || {})]);
  const cells = [...ids].map((id) => {
    const position = parseGridPosition(id);
    return position ? { id, x: position[0], y: position[1] } : null;
  }).filter(Boolean);
  if (!cells.length) throw new Error('250m 격자 지도를 만들 자료가 없습니다.');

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
  svg.setAttribute('aria-label', '도시민박업 밀도와 새벽 4시 생활인구 상위 20%가 겹치는 250m 격자');

  for (const cell of cells) {
    const isOverlap = overlap.has(cell.id);
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', isOverlap ? 'grid-cell grid-cell--active' : 'grid-cell');
    shape.setAttribute('x', (left + (cell.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - cell.y - CELL_SIZE) * scale).toFixed(2));
    shape.setAttribute('width', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('height', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('fill', isOverlap ? '#183b68' : '#f8fbff');
    shape.setAttribute('aria-label', cell.id + (isOverlap ? ' · 상위 20% 중첩 지역' : ' · 중첩 지역 아님'));
    shape.dataset.cell = cell.id;
    const title = document.createElementNS(svg.namespaceURI, 'title');
    const lodgingCount = Number(homestayData.cells?.[cell.id]) || 0;
    const nightPopulation = Number(populationData.cells?.[cell.id]?.[4]) || 0;
    title.textContent = cell.id + (isOverlap ? ' · 도시민박업·야간인구 상위 20% 중첩' : ' · 상위 20% 중첩 아님')
      + ' · 도시민박업 ' + numberFormat.format(lodgingCount) + '곳'
      + ' · 새벽 4시 생활인구 ' + numberFormat.format(nightPopulation) + '명';
    shape.append(title);
    svg.append(shape);
  }
  overlapMapElement.replaceChildren(svg);
  overlapDateText = formatDate(populationData.latestDate) + ' 기준';
  overlapCountText = numberFormat.format(overlap.size) + '개 겹침 격자';
  overlapDetailText = '민박 상위 ' + numberFormat.format(topHomestay.size)
    + '개 · 야간 상위 ' + numberFormat.format(topNight.size) + '개 · 전체 격자 ' + numberFormat.format(cells.length) + '개';
  setActivationMapMode(lodgingCorrelationToggle.getAttribute('aria-checked') === 'true');
}

function setActivationMapMode(lodgingMode) {
  const overlapLegend = document.querySelector('#homestay-overlap-legend');
  const lodgingLegend = document.querySelector('#lodging-correlation-legend');
  const overlapMap = document.querySelector('#homestay-overlap-map');
  const lodgingMap = document.querySelector('#lodging-correlation-map');
  const label = document.querySelector('#activation-map-label');
  const count = document.querySelector('#activation-map-count');
  const period = document.querySelector('#activation-map-period');
  const detail = document.querySelector('#overlap-detail');
  overlapMap.hidden = lodgingMode;
  lodgingMap.hidden = !lodgingMode;
  overlapLegend.hidden = lodgingMode;
  lodgingLegend.hidden = !lodgingMode;
  lodgingCorrelationToggle.setAttribute('aria-checked', String(lodgingMode));
  lodgingCorrelationToggle.setAttribute('aria-label', lodgingMode ? '도시민박업 활성화 지도 보기' : '관광숙박업·야간인구 상관 지도 보기');
  lodgingCorrelationToggle.querySelector('span:last-child').textContent = lodgingMode ? '도시민박업 지도' : '관광숙박업 분석';

  if (lodgingMode) {
    document.querySelector('#activation-data-label').textContent = '피어슨 상관계수';
    document.querySelector('#overlap-date').textContent = document.querySelector('#night-lodging-r').textContent || '계산 중';
    label.textContent = '야간인구·관광숙박업 상관 지도';
    count.textContent = document.querySelector('#night-lodging-count').textContent || '분석 중';
    period.textContent = document.querySelector('#night-lodging-period').textContent || '기간 불러오는 중';
    detail.textContent = document.querySelector('#night-lodging-summary').textContent || '분석 자료 불러오는 중';
  } else {
    document.querySelector('#activation-data-label').textContent = '도시민박업 활성화 지역';
    document.querySelector('#overlap-date').textContent = overlapDateText;
    label.textContent = '도시민박업·야간 생활인구 상위 20% 중첩';
    count.textContent = overlapCountText;
    period.textContent = '야간 생활인구는 새벽 4시 30일 평균 기준';
    detail.textContent = overlapDetailText;
  }
}

async function startOverlapMap() {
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
    buildOverlapMap(populationData, homestayData);
  } catch (error) {
    console.error(error);
    overlapDateText = '자료 연결 실패';
    overlapCountText = '자료 없음';
    overlapDetailText = '분석 자료를 불러오지 못했습니다.';
    setActivationMapMode(lodgingCorrelationToggle.getAttribute('aria-checked') === 'true');
    overlapMapElement.innerHTML = '<p class="load-error">250m 격자 자료를 불러오지 못했습니다.</p>';
  }
}

lodgingCorrelationToggle.addEventListener('click', () => {
  setActivationMapMode(lodgingCorrelationToggle.getAttribute('aria-checked') !== 'true');
});
document.addEventListener('nightlodgingready', () => {
  if (lodgingCorrelationToggle.getAttribute('aria-checked') === 'true') setActivationMapMode(true);
});
setActivationMapMode(false);

startOverlapMap();

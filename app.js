const map = document.querySelector('#map');
const slider = document.querySelector('#hour-slider');
const playButton = document.querySelector('#play-toggle');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const CELL_SIZE = 25;
let populationData = null;
let cells = [];
let timer = null;

function gridPosition(cellId) {
  const match = String(cellId).trim().match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function buildMap() {
  cells = Object.entries(populationData.cells ?? {})
    .map(([id, values]) => ({ id, values, position: gridPosition(id) }))
    .filter((cell) => cell.position && Array.isArray(cell.values) && cell.values.length === 24)
    .map((cell) => ({ ...cell, x: cell.position[0], y: cell.position[1] }));

  if (!cells.length) throw new Error('250m 격자 자료가 비어 있습니다.');

  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + CELL_SIZE));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + CELL_SIZE));
  const width = 900;
  const height = 610;
  const padX = 54;
  const padY = 58;
  const scale = Math.min((width - 2 * padX) / (maxX - minX), (height - 2 * padY) / (maxY - minY));
  const mapWidth = (maxX - minX) * scale;
  const mapHeight = (maxY - minY) * scale;
  const left = (width - mapWidth) / 2;
  const top = (height - mapHeight) / 2;
  const toSvgX = (x) => left + (x - minX) * scale;
  const toSvgY = (y) => top + (maxY - y) * scale;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('aria-label', '서울시 전체 250m 격자별 단기외국인 생활인구 지도');

  for (const cell of cells) {
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('x', toSvgX(cell.x).toFixed(2));
    shape.setAttribute('y', toSvgY(cell.y + CELL_SIZE).toFixed(2));
    shape.setAttribute('width', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('height', (CELL_SIZE * scale).toFixed(2));
    shape.setAttribute('class', 'grid-cell');
    shape.dataset.cell = cell.id;
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = cell.id;
    shape.append(title);
    svg.append(shape);
  }

  map.replaceChildren(svg);
  document.querySelector('#cell-count').textContent = `${numberFormat.format(cells.length)}개 격자`;
}

function colorFor(value, min, max) {
  if (!Number.isFinite(value)) return '#f5f8fc';
  const ratio = max === min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const stops = [[249, 251, 254], [218, 230, 244], [111, 147, 191], [24, 59, 103]];
  const scaled = ratio * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const blend = scaled - index;
  const rgb = stops[index].map((channel, i) => Math.round(channel + (stops[index + 1][i] - channel) * blend));
  return `rgb(${rgb.join(',')})`;
}

function formatDate(date) {
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function render() {
  if (!populationData) return;
  const hour = Number(slider.value);
  const values = cells.map((cell) => cell.values[hour]).filter(Number.isFinite);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  document.querySelector('#selected-hour').textContent = `${String(hour).padStart(2, '0')}:00`;
  slider.style.setProperty('--progress', `${hour / 23 * 100}%`);

  for (const shape of map.querySelectorAll('.grid-cell')) {
    const value = populationData.cells[shape.dataset.cell]?.[hour];
    shape.setAttribute('fill', colorFor(value, min, max));
    const period = hour <= 8 || hour >= 19 ? '야간인구' : '주간인구';
    const metric = period + ' ' + (Number.isFinite(value) ? numberFormat.format(value) + '명' : '자료 없음');
    shape.dataset.popupMetric = metric;
    shape.setAttribute('aria-label', metric);
    shape.querySelector('title').textContent = metric;
  }
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  playButton.textContent = '▶';
  playButton.title = '재생';
  playButton.setAttribute('aria-label', '시간대 재생');
  playButton.setAttribute('aria-pressed', 'false');
}

function togglePlayback() {
  if (timer) { stop(); return; }
  if (Number(slider.value) >= 23) slider.value = '0';
  playButton.textContent = 'Ⅱ';
  playButton.title = '일시정지';
  playButton.setAttribute('aria-label', '시간대 재생 일시정지');
  playButton.setAttribute('aria-pressed', 'true');
  render();
  timer = setInterval(() => {
    const nextHour = Number(slider.value) + 1;
    slider.value = String(nextHour);
    render();
    if (nextHour >= 23) stop();
  }, 450);
}

slider.addEventListener('input', () => { stop(); render(); });
playButton.addEventListener('click', togglePlayback);

async function start() {
  try {
    const response = await fetch('data/population-grid.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('250m 격자 생활인구 자료를 불러오지 못했습니다.');
    populationData = await response.json();
    buildMap();
    document.querySelector('#data-date').textContent = `${formatDate(populationData.latestDate)} 기준`;
    document.querySelector('#map-message').textContent = `${populationData.days}일 평균 · ${formatDate(populationData.fromDate)}–${formatDate(populationData.latestDate)}`;
    render();
  } catch (error) {
    console.error(error);
    document.querySelector('#data-date').textContent = '자료를 불러오지 못했습니다';
    document.querySelector('#map-message').textContent = '자료 연결을 확인한 뒤 다시 시도해 주세요.';
    map.innerHTML = '<p class="load-error">250m 격자 생활인구 자료를 불러오지 못했습니다.</p>';
  }
}

start();

const map = document.querySelector('#map');
const slider = document.querySelector('#hour-slider');
const playButton = document.querySelector('#play-toggle');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const CELL_SIZE = 25;
let populationData = null;
let lisaData = null;
let cells = [];
let timer = null;
let orbitTimer = null;
let orbitStep = 0;
let activeHotspotIds = new Set();
let activeOrbitIds = new Set();
let cellById = new Map();
let cellIdByPosition = new Map();
let cellShapeById = new Map();
const ORBIT_OFFSETS = [
  [0, CELL_SIZE], [CELL_SIZE, CELL_SIZE], [CELL_SIZE, 0], [CELL_SIZE, -CELL_SIZE],
  [0, -CELL_SIZE], [-CELL_SIZE, -CELL_SIZE], [-CELL_SIZE, 0], [-CELL_SIZE, CELL_SIZE],
];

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

  cellById = new Map(cells.map((cell) => [cell.id, cell]));
  cellIdByPosition = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell.id]));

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
  cellShapeById = new Map([...svg.querySelectorAll('.grid-cell')].map((shape) => [shape.dataset.cell, shape]));
  document.querySelector('#cell-count').textContent = `${numberFormat.format(cells.length)}개 격자`;
}

function quantileColors(hour) {
  const palette = ['#f9fbfe', '#e5edf6', '#cbd9e9', '#a9bfd8', '#809fbe', '#527ba5', '#183b67'];
  const cumulativeShares = [0.5, 0.75, 0.875, 0.9375, 0.96875, 0.99, 1];
  const ordered = cells.filter((cell) => Number.isFinite(cell.values[hour]))
    .sort((a, b) => a.values[hour] - b.values[hour] || a.id.localeCompare(b.id, 'ko'));
  const colors = new Map();
  ordered.forEach((cell, index) => {
    const percentile = (index + 1) / ordered.length;
    const quantile = cumulativeShares.findIndex((share) => percentile <= share);
    colors.set(cell.id, palette[quantile < 0 ? palette.length - 1 : quantile]);
  });
  return colors;
}

function formatDate(date) {
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function render() {
  if (!populationData) return;
  const hour = Number(slider.value);
  const colors = quantileColors(hour);
  renderLisaHotspots(hour);
  document.querySelector('#selected-hour').textContent = `${String(hour).padStart(2, '0')}:00`;
  slider.style.setProperty('--progress', `${hour / 23 * 100}%`);

  for (const shape of map.querySelectorAll('.grid-cell')) {
    const value = populationData.cells[shape.dataset.cell]?.[hour];
    shape.setAttribute('fill', colors.get(shape.dataset.cell) || '#f5f8fc');
    const metric = '생활인구 ' + (Number.isFinite(value) ? numberFormat.format(value) + '명' : '자료 없음');
    const popupMetric = activeHotspotIds.has(shape.dataset.cell)
      ? `${metric} \u00b7 LISA \uACE0\uBC00\uB3C4 \uD56B\uC2A4\uD31F`
      : metric;
    shape.dataset.popupMetric = popupMetric;
    shape.setAttribute('aria-label', popupMetric);
    shape.querySelector('title').textContent = popupMetric;
  }
}

function updateOrbitHighlights() {
  const nextOrbitIds = new Set();
  const [dx, dy] = ORBIT_OFFSETS[orbitStep];
  for (const hotspotId of activeHotspotIds) {
    const hotspot = cellById.get(hotspotId);
    if (!hotspot) continue;
    const neighborId = cellIdByPosition.get(`${hotspot.x + dx},${hotspot.y + dy}`);
    if (neighborId) nextOrbitIds.add(neighborId);
  }
  for (const id of activeOrbitIds) {
    if (!nextOrbitIds.has(id)) cellShapeById.get(id)?.classList.remove('grid-cell--lisa-orbit');
  }
  for (const id of nextOrbitIds) {
    if (!activeOrbitIds.has(id)) cellShapeById.get(id)?.classList.add('grid-cell--lisa-orbit');
  }
  activeOrbitIds = nextOrbitIds;
}

function renderLisaHotspots(hour) {
  if (orbitTimer) clearInterval(orbitTimer);
  orbitTimer = null;
  for (const id of activeHotspotIds) cellShapeById.get(id)?.classList.remove('grid-cell--lisa-hotspot');
  for (const id of activeOrbitIds) cellShapeById.get(id)?.classList.remove('grid-cell--lisa-orbit');
  activeOrbitIds = new Set();
  activeHotspotIds = new Set(lisaData?.hours?.[String(hour)] ?? []);
  for (const id of activeHotspotIds) cellShapeById.get(id)?.classList.add('grid-cell--lisa-hotspot');

  orbitStep = 0;
  if (!activeHotspotIds.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  updateOrbitHighlights();
  orbitTimer = setInterval(() => {
    orbitStep = (orbitStep + 1) % ORBIT_OFFSETS.length;
    updateOrbitHighlights();
  }, 180);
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
  }, 900);
}

slider.addEventListener('input', () => { stop(); render(); });
playButton.addEventListener('click', togglePlayback);

async function start() {
  try {
    const [response, lisaResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/population-lisa-hotspots.json', { cache: 'no-store' }),
    ]);
    if (!response.ok) throw new Error('250m 격자 생활인구 자료를 불러오지 못했습니다.');
    populationData = await response.json();
    if (!lisaResponse.ok) throw new Error('LISA hotspot data could not be loaded.');
    lisaData = await lisaResponse.json();
    if (lisaData.populationLatestDate !== populationData.latestDate) throw new Error('LISA hotspot data does not match the population data date.');
    window.populationGridData = populationData;
    window.dispatchEvent(new CustomEvent('populationgridready', { detail: populationData }));
    buildMap();
    document.querySelector('#map-message').textContent = '\uB178\uB780 \uD14C\uB450\uB9AC: \uD574\uB2F9 \uC2DC\uAC04\uB300 LISA \uACE0\uBC00\uB3C4 \uD56B\uC2A4\uD31F \u00B7 \uC8FC\uBCC0 \uACA9\uC790\uB97C \uC2DC\uACC4\uBC29\uD5A5\uC73C\uB85C \uAC15\uC870';
    document.querySelector('#data-date').textContent = `${formatDate(populationData.latestDate)} 기준`;
    document.querySelector('#map-message').textContent = '\uB178\uB780 \uC678\uACFD\uC120: LISA \uD56B\uC2A4\uD31F';
    render();
  } catch (error) {
    console.error(error);
    document.querySelector('#data-date').textContent = '자료를 불러오지 못했습니다';
    document.querySelector('#map-message').textContent = '자료 연결을 확인한 뒤 다시 시도해 주세요.';
    map.innerHTML = '<p class="load-error">250m 격자 생활인구 자료를 불러오지 못했습니다.</p>';
  }
}

start();

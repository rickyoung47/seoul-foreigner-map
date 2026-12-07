const map = document.querySelector('#map');
const slider = document.querySelector('#hour-slider');
const playButton = document.querySelector('#play-toggle');
const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
let populationData = null;
let features = [];
let timer = null;

function coordinate(point) {
  const [longitude, latitude] = point;
  return [longitude * Math.cos(37.55 * Math.PI / 180), latitude];
}

function ringsFor(feature) {
  return feature.geometry.type === 'Polygon' ? feature.geometry.coordinates : feature.geometry.coordinates.flat();
}

function buildMap() {
  const points = features.flatMap((feature) => ringsFor(feature).flat());
  const projected = points.map(coordinate);
  const xs = projected.map((point) => point[0]);
  const ys = projected.map((point) => point[1]);
  const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const width = 900;
  const height = 610;
  const padX = 54;
  const padY = 58;
  const scale = Math.min((width - 2 * padX) / (bounds.maxX - bounds.minX), (height - 2 * padY) / (bounds.maxY - bounds.minY));
  const mapWidth = (bounds.maxX - bounds.minX) * scale;
  const mapHeight = (bounds.maxY - bounds.minY) * scale;
  const left = (width - mapWidth) / 2;
  const top = (height - mapHeight) / 2;
  const toSvg = ([x, y]) => [left + (x - bounds.minX) * scale, top + (bounds.maxY - y) * scale];
  const pathData = (feature) => ringsFor(feature).map((ring) => {
    const commands = ring.map((point, index) => {
      const [x, y] = toSvg(coordinate(point));
      return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
    });
    return `${commands.join('')}Z`;
  }).join('');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('aria-label', '서울시 전체 행정동별 단기외국인 생활인구 지도');
  for (const feature of features) {
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', pathData(feature));
    shape.setAttribute('class', 'dong-shape');
    shape.setAttribute('fill-rule', 'evenodd');
    shape.dataset.code = String(feature.properties.code);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = feature.properties.name;
    shape.append(title);
    svg.append(shape);
  }
  map.replaceChildren(svg);
  document.querySelector('#dong-count').textContent = `${features.length}개 행정동`;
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

function render() {
  const hour = Number(slider.value);
  const values = features.map((feature) => populationData?.districts?.[String(feature.properties.code)]?.values?.[hour]).filter(Number.isFinite);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  document.querySelector('#selected-hour').textContent = `${String(hour).padStart(2, '0')}:00`;
  slider.style.setProperty('--progress', `${hour / 23 * 100}%`);
  for (const shape of map.querySelectorAll('.dong-shape')) {
    const value = populationData?.districts?.[shape.dataset.code]?.values?.[hour];
    shape.setAttribute('fill', colorFor(value, min, max));
    shape.querySelector('title').textContent = `${features.find((feature) => String(feature.properties.code) === shape.dataset.code)?.properties.name ?? ''} · ${Number.isFinite(value) ? `${numberFormat.format(value)}명` : '자료 없음'}`;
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
  }, 900);
}

slider.addEventListener('input', () => { stop(); render(); });
playButton.addEventListener('click', togglePlayback);

async function start() {
  try {
    const response = await fetch('data/boundaries.json');
    if (!response.ok) throw new Error('행정동 경계 데이터를 불러오지 못했습니다.');
    const boundaryData = await response.json();
    features = boundaryData.features;
    buildMap();
    try {
      const populationResponse = await fetch('/api/population');
      if (!populationResponse.ok) throw new Error('생활인구 API 응답 오류');
      populationData = await populationResponse.json();
      document.querySelector('#data-date').textContent = populationData.date ? `${populationData.date.slice(0, 4)}.${populationData.date.slice(4, 6)}.${populationData.date.slice(6, 8)}` : '최신 제공 데이터';
    } catch (error) {
      console.error(error);
      document.querySelector('#data-date').textContent = '자료 연결 대기';
      document.querySelector('#map-message').textContent = '인구 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
    }
    render();
  } catch (error) {
    console.error(error);
    map.innerHTML = '<p class="load-error">서울시 행정동 경계 데이터를 불러오지 못했습니다.</p>';
  }
}

start();

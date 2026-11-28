const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const hourSlider = document.querySelector('#hour-slider');
const mapElement = document.querySelector('#map');
const populationLayerStyles = {
  missing: { color: '#aebcc8', fillColor: '#e6ebef', fillOpacity: 0.56, weight: 0.72 },
  outline: '#f7fbff',
};

let dataset;
let map;
let dongLayer;
let selectedFeature;
let totalAtHour = 0;

function formatPopulation(value) {
  return value == null ? '자료 없음' : numberFormat.format(Math.round(value));
}

function valueFor(feature, hour) {
  return dataset.population[feature.properties.code]?.[hour] ?? null;
}

function colorFor(value, maxValue) {
  if (value == null) return populationLayerStyles.missing.fillColor;
  const ratio = maxValue > 0 ? value / maxValue : 0;
  if (ratio >= 0.78) return '#174b82';
  if (ratio >= 0.56) return '#286ca7';
  if (ratio >= 0.38) return '#3987c7';
  if (ratio >= 0.22) return '#78b2e2';
  if (ratio >= 0.1) return '#b8d7f2';
  return '#e6f1fb';
}

function updateSelectedPanel(feature, hour) {
  const name = document.querySelector('#dong-name');
  const population = document.querySelector('#dong-population');
  const share = document.querySelector('#dong-share');
  const message = document.querySelector('#selection-message');
  const state = document.querySelector('#selection-state');
  const value = valueFor(feature, hour);
  state.textContent = 'SELECTED ADMINISTRATIVE DONG';
  name.textContent = feature.properties.name;
  population.textContent = formatPopulation(value);
  share.textContent = value == null || totalAtHour === 0 ? '—' : `${(value / totalAtHour * 100).toFixed(1)}%`;
  message.textContent = value == null
    ? '선택 시간의 인구 자료가 공개되지 않은 행정동입니다.'
    : `${hour}:00 기준 단기체류 외국인 추정 생활인구입니다.`;
}

function styleFeature(feature, hour, maxValue) {
  const value = valueFor(feature, hour);
  const isSelected = selectedFeature?.properties.code === feature.properties.code;
  return {
    color: isSelected ? '#113c68' : populationLayerStyles.outline,
    fillColor: colorFor(value, maxValue),
    fillOpacity: isSelected ? 0.95 : 0.83,
    weight: isSelected ? 2 : 0.85,
  };
}

function refreshMap() {
  const hour = hourSlider.value.padStart(2, '0');
  const values = Object.values(dataset.population)
    .map((row) => row[hour])
    .filter((value) => value != null);
  const maxValue = Math.max(...values, 0);
  totalAtHour = values.reduce((total, value) => total + value, 0);

  document.querySelector('#selected-time').textContent = `${hour}:00`;
  document.querySelector('#city-total').textContent = numberFormat.format(Math.round(totalAtHour));
  document.querySelector('#legend-max').textContent = `${numberFormat.format(Math.round(maxValue))}명`;
  hourSlider.style.setProperty('--slider-progress', `${Number(hour) / 23 * 100}%`);

  if (dongLayer) {
    dongLayer.setStyle((feature) => styleFeature(feature, hour, maxValue));
    dongLayer.eachLayer((layer) => {
      const feature = layer.feature;
      layer.setTooltipContent(`${feature.properties.name} · ${formatPopulation(valueFor(feature, hour))}명`);
    });
  }
  if (selectedFeature) updateSelectedPanel(selectedFeature, hour);
}

function chooseFeature(feature, layer) {
  selectedFeature = feature;
  refreshMap();
  if (layer) layer.bringToFront();
}

function initMap() {
  map = L.map(mapElement, { zoomControl: false, scrollWheelZoom: true, preferCanvas: true });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const hour = hourSlider.value.padStart(2, '0');
  const values = Object.values(dataset.population).map((row) => row[hour]).filter((value) => value != null);
  const maxValue = Math.max(...values, 0);
  dongLayer = L.geoJSON(dataset.features, {
    style: (feature) => styleFeature(feature, hour, maxValue),
    onEachFeature(feature, layer) {
      const value = valueFor(feature, hour);
      layer.bindTooltip(`${feature.properties.name} · ${formatPopulation(value)}명`, { className: 'dong-tooltip', sticky: true });
      layer.on({
        mouseover() { if (selectedFeature?.properties.code !== feature.properties.code) layer.setStyle({ weight: 1.8, color: '#2b5f8e', fillOpacity: 0.95 }); },
        mouseout() { refreshMap(); },
        click() { chooseFeature(feature, layer); },
      });
    },
  }).addTo(map);
  map.fitBounds(dongLayer.getBounds(), { padding: [16, 16] });
  document.querySelector('#dong-count').textContent = new Intl.NumberFormat('ko-KR').format(Object.keys(dataset.population).length);
  refreshMap();
}

async function start() {
  const [boundariesResponse, populationResponse] = await Promise.all([
    fetch('data/boundaries.json'),
    fetch('/api/population'),
  ]);
  if (!boundariesResponse.ok || !populationResponse.ok) throw new Error('데이터를 불러오지 못했습니다.');
  const [boundaries, population] = await Promise.all([boundariesResponse.json(), populationResponse.json()]);
  dataset = { ...population, features: boundaries.features };
  document.querySelector('#data-date').textContent = `${dataset.date.slice(0, 4)}.${dataset.date.slice(4, 6)}.${dataset.date.slice(6, 8)}`;
  initMap();
  hourSlider.addEventListener('input', refreshMap);
}

start().catch((error) => {
  console.error(error);
  document.querySelector('#data-date').textContent = '데이터 오류';
  mapElement.innerHTML = '<div class="load-error">지도를 불러오지 못했습니다.<br />페이지를 새로고침해 주세요.</div>';
});

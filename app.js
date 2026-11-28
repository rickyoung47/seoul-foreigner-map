const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const mapElement = document.querySelector('#map');
const populationLayerStyles = {
  missing: { color: '#aebcc8', fillColor: '#e6ebef', fillOpacity: 0.56, weight: 0.72 },
  outline: '#f7fbff',
};

let dataset;
let map;
let districtLayer;
let selectedCode = null;

function formatPopulation(value) {
  return value == null ? '자료 없음' : numberFormat.format(Math.round(value));
}

function populationFor(feature) {
  return dataset.districts[feature.properties.code]?.population ?? null;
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

function styleDistrict(feature, maxValue) {
  const value = populationFor(feature);
  const isSelected = selectedCode === feature.properties.code;
  return {
    color: isSelected ? '#113c68' : populationLayerStyles.outline,
    fillColor: colorFor(value, maxValue),
    fillOpacity: isSelected ? 0.95 : 0.86,
    weight: isSelected ? 2 : 1.2,
  };
}

function updateSelectedPanel() {
  const item = selectedCode ? dataset.districts[selectedCode] : null;
  document.querySelector('#selection-state').textContent = item ? 'SELECTED DISTRICT' : 'DISTRICT SELECTION';
  document.querySelector('#district-name').textContent = item?.name ?? '자치구를 선택하세요';
  document.querySelector('#district-population').textContent = item ? formatPopulation(item.population) : '—';
  document.querySelector('#district-share').textContent = item && dataset.cityTotal
    ? `${(item.population / dataset.cityTotal * 100).toFixed(1)}%`
    : '—';
  document.querySelector('#selection-message').textContent = item
    ? `${dataset.date.slice(0, 4)}년 ${Number(dataset.date.slice(4, 6))}월 ${Number(dataset.date.slice(6, 8))}일 기준 단기체류외국인 수입니다.`
    : '지도나 순위에서 자치구를 선택하면 해당 구의 인구를 보여드립니다.';
}

function selectDistrict(code, layer) {
  selectedCode = code;
  refreshMap();
  if (layer) layer.bringToFront();
}

function renderRanking() {
  const list = Object.entries(dataset.districts)
    .map(([code, item]) => ({ code, ...item }))
    .sort((a, b) => b.population - a.population)
    .slice(0, 5);
  const max = list[0]?.population ?? 1;
  const container = document.querySelector('#ranking-list');
  container.replaceChildren();

  list.forEach((item, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ranking-row${selectedCode === item.code ? ' is-selected' : ''}`;
    button.setAttribute('aria-pressed', String(selectedCode === item.code));
    button.dataset.districtCode = item.code;

    const rank = document.createElement('span');
    rank.className = 'ranking-number';
    rank.textContent = String(index + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.className = 'ranking-name';
    name.textContent = item.name;
    const track = document.createElement('span');
    track.className = 'ranking-track';
    const bar = document.createElement('span');
    bar.className = 'ranking-bar';
    bar.style.width = `${Math.max(2, item.population / max * 100)}%`;
    track.append(bar);
    const value = document.createElement('span');
    value.className = 'ranking-value';
    value.textContent = `${formatPopulation(item.population)}명`;
    button.append(rank, name, track, value);
    button.addEventListener('click', () => selectDistrict(item.code, findLayer(item.code)));
    container.append(button);
  });
}

function findLayer(code) {
  let match = null;
  districtLayer?.eachLayer((layer) => {
    if (layer.feature.properties.code === code) match = layer;
  });
  return match;
}

function refreshMap() {
  const items = Object.values(dataset.districts);
  const maxValue = Math.max(...items.map((item) => item.population), 0);
  document.querySelector('#city-total').textContent = formatPopulation(dataset.cityTotal);
  document.querySelector('#legend-max').textContent = `${formatPopulation(maxValue)}명`;
  document.querySelector('#data-date').textContent = `${dataset.date.slice(0, 4)}.${dataset.date.slice(4, 6)}.${dataset.date.slice(6, 8)}`;
  document.querySelector('#summary-date').textContent = document.querySelector('#data-date').textContent;
  document.querySelector('#ranking-date').textContent = `${dataset.date.slice(0, 4)}.${dataset.date.slice(4, 6)}.${dataset.date.slice(6, 8)} 기준`;

  if (districtLayer) {
    districtLayer.setStyle((feature) => styleDistrict(feature, maxValue));
    districtLayer.eachLayer((layer) => {
      const feature = layer.feature;
      layer.setTooltipContent(`${feature.properties.name} · ${formatPopulation(populationFor(feature))}명`);
    });
  }
  updateSelectedPanel();
  renderRanking();
}

function initMap(features) {
  map = L.map(mapElement, { zoomControl: false, scrollWheelZoom: true, preferCanvas: true, maxBoundsViscosity: 1 });
  L.control.zoom({ position: 'topright' }).addTo(map);
  const maxValue = Math.max(...Object.values(dataset.districts).map((item) => item.population), 0);
  districtLayer = L.geoJSON(features, {
    style: (feature) => styleDistrict(feature, maxValue),
    onEachFeature(feature, layer) {
      layer.bindTooltip(`${feature.properties.name} · ${formatPopulation(populationFor(feature))}명`, { className: 'dong-tooltip', sticky: true });
      layer.on({
        mouseover() { if (selectedCode !== feature.properties.code) layer.setStyle({ weight: 2, color: '#2b5f8e', fillOpacity: 0.96 }); },
        mouseout() { refreshMap(); },
        click() { selectDistrict(feature.properties.code, layer); },
      });
    },
  }).addTo(map);
  const bounds = districtLayer.getBounds();
  map.fitBounds(bounds, { padding: [16, 16] });
  map.setMinZoom(map.getZoom());
  map.setMaxBounds(bounds.pad(0.015));
  document.querySelector('#district-count').textContent = String(Object.keys(dataset.districts).length);
  refreshMap();
}

async function start() {
  const [boundariesResponse, populationResponse] = await Promise.all([
    fetch('data/districts.json'),
    fetch('/api/population'),
  ]);
  if (!boundariesResponse.ok || !populationResponse.ok) throw new Error('데이터를 불러오지 못했습니다.');
  const [boundaries, population] = await Promise.all([boundariesResponse.json(), populationResponse.json()]);
  dataset = population;
  initMap(boundaries.features);
}

start().catch((error) => {
  console.error(error);
  document.querySelector('#data-date').textContent = '데이터 오류';
  document.querySelector('#ranking-list').textContent = '최신 자료를 불러오지 못했습니다.';
  mapElement.innerHTML = '<div class="load-error">지도를 불러오지 못했습니다.<br />페이지를 새로고침해 주세요.</div>';
});

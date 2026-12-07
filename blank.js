const target = document.querySelector('#blank-map');
const ns = 'http://www.w3.org/2000/svg';

function collectPoints(value, output) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') output.push(value);
  else value.forEach((child) => collectPoints(child, output));
}

function project(features) {
  const points = [];
  features.forEach((feature) => collectPoints(feature.geometry.coordinates, points));
  const centerLat = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  const cosine = Math.cos(centerLat * Math.PI / 180);
  const xs = points.map(([longitude]) => longitude * cosine);
  const ys = points.map(([, latitude]) => latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const width = 900, height = 610, paddingX = 54, paddingY = 58;
  const scale = Math.min((width - paddingX * 2) / (maxX - minX), (height - paddingY * 2) / (maxY - minY));
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  return ([longitude, latitude]) => [offsetX + (longitude * cosine - minX) * scale, height - offsetY - (latitude - minY) * scale];
}

function pathFor(geometry, toSvg) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ring.map((point, index) => {
    const [x, y] = toSvg(point);
    return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ') + ' Z').join(' ')).join(' ');
}

async function start() {
  const response = await fetch('data/boundaries.json');
  if (!response.ok) throw new Error('행정동 경계 데이터를 불러오지 못했습니다.');
  const data = await response.json();
  const toSvg = project(data.features);
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  for (const feature of data.features) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', pathFor(feature.geometry, toSvg));
    path.setAttribute('class', 'dong-shape');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('fill', '#f5f8fc');
    path.setAttribute('aria-label', feature.properties.name);
    svg.append(path);
  }
  target.replaceChildren(svg);
}

start().catch((error) => {
  console.error(error);
  target.innerHTML = '<p class="load-error">서울시 행정동 경계를 불러오지 못했습니다.</p>';
});

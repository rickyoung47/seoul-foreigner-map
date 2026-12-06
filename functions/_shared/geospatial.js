let cachedDongShapes = null;

export function collectBounds(value, bounds) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') {
    bounds.minLon = Math.min(bounds.minLon, value[0]);
    bounds.maxLon = Math.max(bounds.maxLon, value[0]);
    bounds.minLat = Math.min(bounds.minLat, value[1]);
    bounds.maxLat = Math.max(bounds.maxLat, value[1]);
    return;
  }
  for (const child of value) collectBounds(child, bounds);
}

export async function getDongShapes(env) {
  if (cachedDongShapes) return cachedDongShapes;
  if (!env.ASSETS) throw new Error('Static boundary asset binding is unavailable');
  const response = await env.ASSETS.fetch('https://assets.local/data/boundaries.json');
  if (!response.ok) throw new Error('Administrative dong boundaries could not be loaded');
  const boundaryData = await response.json();
  cachedDongShapes = boundaryData.features.map((feature) => {
    const bounds = { minLon: Infinity, maxLon: -Infinity, minLat: Infinity, maxLat: -Infinity };
    collectBounds(feature.geometry.coordinates, bounds);
    return { code: String(feature.properties.code), geometry: feature.geometry, ...bounds };
  });
  return cachedDongShapes;
}

export function geographicToGeocentric(longitude, latitude, semiMajor, eccentricitySquared) {
  const sinLatitude = Math.sin(latitude);
  const cosLatitude = Math.cos(latitude);
  const primeVertical = semiMajor / Math.sqrt(1 - eccentricitySquared * sinLatitude * sinLatitude);
  return [
    primeVertical * cosLatitude * Math.cos(longitude),
    primeVertical * cosLatitude * Math.sin(longitude),
    primeVertical * (1 - eccentricitySquared) * sinLatitude,
  ];
}

export function geocentricToGeographic(x, y, z, semiMajor, eccentricitySquared) {
  const longitude = Math.atan2(y, x);
  const horizontal = Math.hypot(x, y);
  let latitude = Math.atan2(z, horizontal * (1 - eccentricitySquared));
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const sinLatitude = Math.sin(latitude);
    const primeVertical = semiMajor / Math.sqrt(1 - eccentricitySquared * sinLatitude * sinLatitude);
    const height = horizontal / Math.max(Math.cos(latitude), 1e-12) - primeVertical;
    const nextLatitude = Math.atan2(z, horizontal * (1 - eccentricitySquared * primeVertical / (primeVertical + height)));
    if (Math.abs(nextLatitude - latitude) < 1e-13) {
      latitude = nextLatitude;
      break;
    }
    latitude = nextLatitude;
  }
  return [longitude, latitude];
}

export function epsg5174ToWgs84(easting, northing) {
  const a = 6377397.155;
  const inverseFlattening = 299.1528128;
  const flattening = 1 / inverseFlattening;
  const eccentricitySquared = flattening * (2 - flattening);
  const secondEccentricitySquared = eccentricitySquared / (1 - eccentricitySquared);
  const latitudeOrigin = 38 * Math.PI / 180;
  const longitudeOrigin = 127.002890277778 * Math.PI / 180;
  const falseEasting = 200000;
  const falseNorthing = 500000;
  const x = easting - falseEasting;
  const meridionalArc = (latitude) => a * (
    (1 - eccentricitySquared / 4 - 3 * eccentricitySquared ** 2 / 64 - 5 * eccentricitySquared ** 3 / 256) * latitude
    - (3 * eccentricitySquared / 8 + 3 * eccentricitySquared ** 2 / 32 + 45 * eccentricitySquared ** 3 / 1024) * Math.sin(2 * latitude)
    + (15 * eccentricitySquared ** 2 / 256 + 45 * eccentricitySquared ** 3 / 1024) * Math.sin(4 * latitude)
    - 35 * eccentricitySquared ** 3 / 3072 * Math.sin(6 * latitude)
  );
  const y = northing - falseNorthing + meridionalArc(latitudeOrigin);
  const e1 = (1 - Math.sqrt(1 - eccentricitySquared)) / (1 + Math.sqrt(1 - eccentricitySquared));
  const mu = y / (a * (1 - eccentricitySquared / 4 - 3 * eccentricitySquared ** 2 / 64 - 5 * eccentricitySquared ** 3 / 256));
  const phi1 = mu
    + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + 151 * e1 ** 3 / 96 * Math.sin(6 * mu)
    + 1097 * e1 ** 4 / 512 * Math.sin(8 * mu);
  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const tanPhi1 = Math.tan(phi1);
  const n1 = a / Math.sqrt(1 - eccentricitySquared * sinPhi1 * sinPhi1);
  const r1 = a * (1 - eccentricitySquared) / (1 - eccentricitySquared * sinPhi1 * sinPhi1) ** 1.5;
  const t1 = tanPhi1 * tanPhi1;
  const c1 = secondEccentricitySquared * cosPhi1 * cosPhi1;
  const d = x / n1;
  const latitude = phi1 - (n1 * tanPhi1 / r1) * (
    d ** 2 / 2
    - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * secondEccentricitySquared) * d ** 4 / 24
    + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * secondEccentricitySquared - 3 * c1 ** 2) * d ** 6 / 720
  );
  const longitude = longitudeOrigin + (
    d
    - (1 + 2 * t1 + c1) * d ** 3 / 6
    + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * secondEccentricitySquared + 24 * t1 ** 2) * d ** 5 / 120
  ) / cosPhi1;

  const [x1985, y1985, z1985] = geographicToGeocentric(longitude, latitude, a, eccentricitySquared);
  const arcSecond = Math.PI / (180 * 3600);
  const rx = -1.162 * arcSecond;
  const ry = 2.347 * arcSecond;
  const rz = 1.592 * arcSecond;
  const scale = 6.342e-6;
  const xWgs = -145.907 + (1 + scale) * x1985 - rz * y1985 + ry * z1985;
  const yWgs = 505.034 + rz * x1985 + (1 + scale) * y1985 - rx * z1985;
  const zWgs = 685.756 - ry * x1985 + rx * y1985 + (1 + scale) * z1985;
  const wgsFlattening = 1 / 298.257223563;
  const wgsEccentricitySquared = wgsFlattening * (2 - wgsFlattening);
  const [longitudeWgs, latitudeWgs] = geocentricToGeographic(xWgs, yWgs, zWgs, 6378137, wgsEccentricitySquared);
  return [longitudeWgs * 180 / Math.PI, latitudeWgs * 180 / Math.PI];
}

export function pointInRing(longitude, latitude, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > latitude) !== (y2 > latitude)) {
      const intersection = (x2 - x1) * (latitude - y1) / (y2 - y1) + x1;
      if (longitude < intersection) inside = !inside;
    }
  }
  return inside;
}

export function pointInGeometry(longitude, latitude, geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    if (!polygon.length || !pointInRing(longitude, latitude, polygon[0])) continue;
    if (polygon.slice(1).some((hole) => pointInRing(longitude, latitude, hole))) continue;
    return true;
  }
  return false;
}

export function ringAreaKm2(ring) {
  const radiusKm = 6371.0088;
  let sum = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];
    const longitudeDelta = (next[0] - current[0]) * Math.PI / 180;
    const latitude1 = current[1] * Math.PI / 180;
    const latitude2 = next[1] * Math.PI / 180;
    sum += longitudeDelta * (2 + Math.sin(latitude1) + Math.sin(latitude2));
  }
  return Math.abs(sum) * radiusKm ** 2 / 2;
}

export function polygonAreaKm2(polygon) {
  if (!polygon.length) return 0;
  return Math.max(0, ringAreaKm2(polygon[0]) - polygon.slice(1).reduce((sum, ring) => sum + ringAreaKm2(ring), 0));
}

export function geometryAreaKm2(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.reduce((sum, polygon) => sum + polygonAreaKm2(polygon), 0);
}

export function parseCoordinate(value) {
  if (value == null || String(value).trim() === '') return null;
  const parsed = Number(String(value).replaceAll(',', '').trim());
  return Number.isFinite(parsed) ? parsed : null;
}


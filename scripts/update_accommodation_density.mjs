import { readFile, writeFile } from 'node:fs/promises';

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'));
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

async function main() {
  const [tourism, cityHomestay, generalLodging, hanok, population] = await Promise.all([
    readJson('../data/lodging-grid.json'),
    readJson('../data/homestay-grid.json'),
    readJson('../data/general-lodging-grid.json'),
    readJson('../data/hanok-grid.json'),
    readJson('../data/population-grid.json'),
  ]);
  const ids = new Set([
    ...Object.keys(population.cells || {}),
    ...Object.keys(tourism.cells || {}),
    ...Object.keys(cityHomestay.cells || {}),
    ...Object.keys(generalLodging.cells || {}),
    ...Object.keys(hanok.cells || {}),
  ]);
  const cells = Object.fromEntries([...ids].sort((a, b) => a.localeCompare(b, 'ko')).map((id) => {
    const tourismCount = count(tourism.cells?.[id]);
    const cityHomestayCount = count(cityHomestay.cells?.[id]);
    const generalLodgingCount = count(generalLodging.cells?.[id]);
    const hanokCount = count(hanok.cells?.[id]);
    return [id, {
      tourism: tourismCount,
      cityHomestay: cityHomestayCount,
      generalLodging: generalLodgingCount,
      hanok: hanokCount,
      total: tourismCount + cityHomestayCount + generalLodgingCount + hanokCount,
    }];
  }));
  const payload = {
    source: 'data/lodging-grid.json + data/homestay-grid.json + data/general-lodging-grid.json + data/hanok-grid.json',
    description: '250m 격자별 관광숙박업, 도시민박업, 일반 및 생활 숙박업, 한옥체험업 영업 중 업소 수 및 합계',
    generatedAt: new Date().toISOString(),
    cellSizeMeters: 250,
    cellCount: Object.keys(cells).length,
    sourceDates: {
      tourism: tourism.generatedAt || null,
      cityHomestay: cityHomestay.generatedAt || null,
      generalLodging: generalLodging.generatedAt || null,
      hanok: hanok.generatedAt || null,
      population: population.latestDate || null,
    },
    totals: Object.values(cells).reduce((sum, cell) => ({
      tourism: sum.tourism + cell.tourism,
      cityHomestay: sum.cityHomestay + cell.cityHomestay,
      generalLodging: sum.generalLodging + cell.generalLodging,
      hanok: sum.hanok + cell.hanok,
      total: sum.total + cell.total,
    }), { tourism: 0, cityHomestay: 0, generalLodging: 0, hanok: 0, total: 0 }),
    cells,
  };
  const destination = new URL('../data/accommodation-density-grid.json', import.meta.url);
  await writeFile(destination, JSON.stringify(payload) + '\n', 'utf8');
  console.log('저장: data/accommodation-density-grid.json');
  console.log('대상 격자: ' + payload.cellCount.toLocaleString('ko-KR') + '개');
  console.log('관광숙박업: ' + payload.totals.tourism.toLocaleString('ko-KR') + '곳');
  console.log('도시민박업: ' + payload.totals.cityHomestay.toLocaleString('ko-KR') + '곳');
  console.log('일반 및 생활 숙박업: ' + payload.totals.generalLodging.toLocaleString('ko-KR') + '곳');
  console.log('한옥체험업: ' + payload.totals.hanok.toLocaleString('ko-KR') + '곳');
  console.log('합계: ' + payload.totals.total.toLocaleString('ko-KR') + '곳');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable, Transform } from 'node:stream';
import { createInflateRaw } from 'node:zlib';

const API_BASE = 'http://openapi.seoul.go.kr:8088';
const SERVICE = 'Se250MSpopFornTempResd';
const DATASET_ID = 'OA-22786';
const DATASET_URL = `https://data.seoul.go.kr/dataList/${DATASET_ID}/S/1/datasetView.do`;
const FILE_URL = 'https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false';
const PAGE_SIZE = 1000;
const PAGE_CONCURRENCY = 8;
const WINDOW_DAYS = 30;
const DATE_PATTERN = /^\d{8}$/;
const CELL_PATTERN = /^[가-힣]{2}\d{8}$/u;

function readEnvValue(text, name) {
  const line = text.split(/\r?\n/).find((row) => row.trim().startsWith(`${name}=`));
  if (!line) return '';
  return line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '');
}

async function loadApiKey() {
  if (process.env.SEOUL_API_KEY?.trim()) return process.env.SEOUL_API_KEY.trim();
  const envText = await readFile(new URL('../.env', import.meta.url), 'utf8').catch(() => '');
  const apiKey = readEnvValue(envText, 'SEOUL_API_KEY');
  if (!apiKey) throw new Error('SEOUL_API_KEY가 환경 변수 또는 .env에 필요합니다.');
  return apiKey;
}

async function requestApiPage(apiKey, start, end) {
  const url = `${API_BASE}/${encodeURIComponent(apiKey)}/json/${SERVICE}/${start}/${end}/`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    const payload = await response.json();
    const result = payload[SERVICE];
    if (!result || result.RESULT?.CODE !== 'INFO-000') throw new Error();
    return result;
  } catch {
    throw new Error(`서울 OpenAPI ${start}–${end}행 요청에 실패했습니다.`);
  }
}

function dateFromRow(row) {
  const date = String(row.YMD ?? '').replace(/\D/g, '').slice(0, 8);
  return DATE_PATTERN.test(date) ? date : '';
}

function dateRangeEndingOn(latestDate, count) {
  const [year, month, day] = [latestDate.slice(0, 4), latestDate.slice(4, 6), latestDate.slice(6, 8)].map(Number);
  const latest = new Date(Date.UTC(year, month - 1, day));
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(latest);
    date.setUTCDate(latest.getUTCDate() - count + 1 + index);
    return date.toISOString().slice(0, 10).replaceAll('-', '');
  });
}

function numericPopulation(value) {
  const text = String(value ?? '').trim().replaceAll(',', '');
  if (!text || text === '*' || text === '-') return 0;
  const number = Number(text);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function addRow(sums, row, expectedDate, seenDates) {
  const date = dateFromRow(row);
  if (!date || date !== expectedDate) return;
  const cellId = String(row.CELL_ID ?? '').trim();
  const hour = Number.parseInt(String(row.TT ?? '').trim(), 10);
  if (!CELL_PATTERN.test(cellId) || !Number.isInteger(hour) || hour < 0 || hour > 23) return;
  seenDates.add(date);
  if (!sums.has(cellId)) sums.set(cellId, new Float64Array(24));
  sums.get(cellId)[hour] += numericPopulation(row.SPOP);
}

async function loadLatestDay(apiKey, sums) {
  const first = await requestApiPage(apiKey, 1, PAGE_SIZE);
  const totalRows = Number(first.list_total_count);
  const latestDate = (first.row ?? []).map(dateFromRow).filter(Boolean).sort().at(-1);
  if (!Number.isSafeInteger(totalRows) || totalRows < 1 || !latestDate) {
    throw new Error('OpenAPI에서 최신 제공일을 찾지 못했습니다.');
  }

  const seenDates = new Set();
  const processRows = (rows) => {
    for (const row of rows ?? []) addRow(sums, row, latestDate, seenDates);
  };
  processRows(first.row);
  const starts = [];
  for (let start = PAGE_SIZE + 1; start <= totalRows; start += PAGE_SIZE) starts.push(start);
  const pageCount = starts.length + 1;

  for (let index = 0; index < starts.length; index += PAGE_CONCURRENCY) {
    const batch = starts.slice(index, index + PAGE_CONCURRENCY);
    const pages = await Promise.all(batch.map((start) => requestApiPage(apiKey, start, Math.min(start + PAGE_SIZE - 1, totalRows))));
    pages.forEach((page) => processRows(page.row));
    console.log(`OpenAPI 최신일 ${latestDate}: ${Math.min(index + batch.length + 1, pageCount)}/${pageCount} 페이지`);
  }

  if (!seenDates.has(latestDate)) throw new Error('최신일의 격자 데이터를 받지 못했습니다.');
  return { latestDate, totalRows };
}

function parseFileList(html) {
  const files = [];
  for (const segment of html.split(/<tr id="fileTr_\d+">/).slice(1)) {
    const name = segment.match(/title="(250_FORN_TEMP_[^"]+\.zip)"/)?.[1];
    const sequence = segment.match(/downloadFile\('([^']+)'\)/)?.[1];
    if (name && sequence) files.push({ name, sequence });
  }
  return files;
}

async function loadDatasetPage() {
  const response = await fetch(DATASET_URL);
  if (!response.ok) throw new Error('서울 열린데이터광장 자료 목록을 불러오지 못했습니다.');
  const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0]).join('; ');
  return { html: await response.text(), cookies };
}

async function downloadArchive(file, cookies) {
  const response = await fetch(FILE_URL, {
    method: 'POST',
    headers: {
      cookie: cookies,
      'content-type': 'application/x-www-form-urlencoded',
      referer: DATASET_URL,
      origin: 'https://data.seoul.go.kr',
    },
    body: new URLSearchParams({ infId: DATASET_ID, seqNo: '', seq: file.sequence, infSeq: '1' }),
  });
  if (!response.ok) throw new Error(`${file.name} 다운로드에 실패했습니다.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`${file.name}이 ZIP 파일로 반환되지 않았습니다.`);
  }
  console.log(`자료 다운로드: ${file.name} (${(bytes.length / 1_000_000).toFixed(1)} MB)`);
  return bytes;
}

function zipEntries(zip) {
  const minimum = Math.max(0, zip.length - 65_557);
  let end = -1;
  for (let offset = zip.length - 22; offset >= minimum; offset -= 1) {
    if (zip.readUInt32LE(offset) === 0x06054b50) { end = offset; break; }
  }
  if (end < 0) throw new Error('ZIP 중앙 디렉터리를 찾지 못했습니다.');
  const entryCount = zip.readUInt16LE(end + 10);
  let offset = zip.readUInt32LE(end + 16);
  const entries = [];

  for (let index = 0; index < entryCount; index += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP 항목 헤더를 읽지 못했습니다.');
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    offset += 46 + nameLength + extraLength + commentLength;

    if (!name.toLowerCase().endsWith('.csv')) continue;
    if (method !== 0 && method !== 8) throw new Error(`${name}의 압축 방식을 지원하지 않습니다.`);
    if (zip.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`${name}의 로컬 헤더를 읽지 못했습니다.`);
    const localNameLength = zip.readUInt16LE(localOffset + 26);
    const localExtraLength = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.push({ name, method, dataStart, compressedSize });
  }
  return entries;
}

function csvStream(zip, entry, encoding) {
  const compressed = zip.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
  const source = Readable.from([compressed]);
  const decompressed = entry.method === 8 ? source.pipe(createInflateRaw()) : source;
  const decoder = new TextDecoder(encoding);
  const text = new Transform({
    transform(chunk, encoding, callback) {
      try { callback(null, decoder.decode(chunk, { stream: true })); } catch (error) { callback(error); }
    },
    flush(callback) {
      try { callback(null, decoder.decode()); } catch (error) { callback(error); }
    },
  });
  return decompressed.pipe(text);
}

async function readCsvEntry(zip, entry, requestedDates, sums, seenDates, encoding) {
  const lines = createInterface({ input: csvStream(zip, entry, encoding), crlfDelay: Infinity });
  let isHeader = true;
  let validRows = 0;
  for await (const rawLine of lines) {
    if (isHeader) { isHeader = false; continue; }
    if (!rawLine) continue;
    const columns = rawLine.split(',');
    if (columns.length < 5) continue;
    const ymd = columns[0].replace(/^\uFEFF/, '').trim().replace(/^"|"$/g, '');
    if (!requestedDates.has(ymd)) continue;
    const cellId = columns[3].trim().replace(/^"|"$/g, '');
    const hour = columns[1].trim().replace(/^"|"$/g, '');
    if (!CELL_PATTERN.test(cellId) || !/^\d{1,2}$/.test(hour)) continue;
    const row = { YMD: ymd, TT: hour, CELL_ID: cellId, SPOP: columns[4].trim().replace(/^"|"$/g, '') };
    addRow(sums, row, ymd, seenDates);
    validRows += 1;
  }
  return validRows;
}

async function processCsv(zip, entry, requestedDates, sums, seenDates) {
  const utf8Rows = await readCsvEntry(zip, entry, requestedDates, sums, seenDates, 'utf-8');
  if (utf8Rows) return utf8Rows;
  return readCsvEntry(zip, entry, requestedDates, sums, seenDates, 'euc-kr');
}

async function loadHistoricalDays(latestDate, sums) {
  const dates = dateRangeEndingOn(latestDate, WINDOW_DAYS);
  const { html, cookies } = await loadDatasetPage();
  const files = parseFileList(html);
  const daily = new Map(files.map((file) => [file.name, file]));
  const monthly = new Map(files.map((file) => [file.name, file]));
  const assignments = new Map();
  const historicalDates = dates.filter((date) => date !== latestDate);

  for (const date of historicalDates) {
    const dailyName = `250_FORN_TEMP_${date}.zip`;
    const monthName = `250_FORN_TEMP_${date.slice(0, 6)}.zip`;
    const archive = daily.get(dailyName) ?? monthly.get(monthName);
    if (!archive) throw new Error(`최근 30일 자료 목록에 ${date} 파일이 없습니다.`);
    if (!assignments.has(archive.name)) assignments.set(archive.name, { file: archive, dates: new Set() });
    assignments.get(archive.name).dates.add(date);
  }

  const seenDates = new Set();
  for (const { file, dates: archiveDates } of assignments.values()) {
    const zip = await downloadArchive(file, cookies);
    const entries = zipEntries(zip);
    if (!entries.length) throw new Error(`${file.name}에서 CSV를 찾지 못했습니다.`);
    let rowsRead = 0;
    for (const entry of entries) rowsRead += await processCsv(zip, entry, archiveDates, sums, seenDates);
    if (!rowsRead) throw new Error(`${file.name}에서 최근 30일 데이터를 찾지 못했습니다.`);
  }

  const missing = historicalDates.filter((date) => !seenDates.has(date));
  if (missing.length) throw new Error(`과거 자료에서 날짜를 확인하지 못했습니다: ${missing.join(', ')}`);
  return { dates, seenDates };
}

async function main() {
  const apiKey = await loadApiKey();
  const sums = new Map();
  const { latestDate, totalRows } = await loadLatestDay(apiKey, sums);
  console.log(`최신 OpenAPI 날짜: ${latestDate} (${totalRows.toLocaleString('ko-KR')}행)`);
  const { dates } = await loadHistoricalDays(latestDate, sums);

  const cells = Object.fromEntries(
    [...sums.entries()].sort(([left], [right]) => left.localeCompare(right, 'ko'))
      .map(([cellId, values]) => [cellId, Array.from(values, (value) => Number((value / WINDOW_DAYS).toFixed(2)))]),
  );
  const payload = {
    latestDate,
    fromDate: dates[0],
    days: WINDOW_DAYS,
    maskedValues: '0으로 처리',
    cells,
  };
  const destination = new URL('../data/population-grid.json', import.meta.url);
  const json = `${JSON.stringify(payload)}\n`;
  await writeFile(destination, json, 'utf8');
  console.log(`생성 완료: ${payload.fromDate}–${latestDate}, ${Object.keys(cells).length.toLocaleString('ko-KR')}개 격자, ${(Buffer.byteLength(json) / 1_000_000).toFixed(2)} MB`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

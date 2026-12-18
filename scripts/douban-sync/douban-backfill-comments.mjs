import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { writeJsonAtomic, USER_AGENT, sleep, parseListPage, applyOwnerComments } from './lib.mjs';

const USER = process.env.DOUBAN_USER;
if (!USER) {
  console.error('Error: DOUBAN_USER env var is required');
  process.exit(1);
}

const BASE_DIR = process.env.DOUBAN_OUTPUT_DIR || path.join(os.homedir(), 'douban-sync');
const OUTPUT_DIR = path.join(BASE_DIR, USER);
const JSON_PATH = path.join(OUTPUT_DIR, 'movies.json');
const META_PATH = path.join(OUTPUT_DIR, 'meta.json');

const PER_PAGE = 30;
const MAX_PAGES = 200;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;
const PAGE_DELAY_MS = Number(process.env.DOUBAN_DELAY_MS ?? 1_500);
const LIST_URL = `https://movie.douban.com/people/${USER}/collect`;
const UA = USER_AGENT;

function buildListUrl(start) {
  return `${LIST_URL}?start=${start}&sort=time&rating=all&filter=all&mode=list`;
}

async function fetchPage(start) {
  const url = buildListUrl(start);
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (resp.ok) return await resp.text();
      console.error(`Failed to fetch list page start=${start}: HTTP ${resp.status} (attempt ${attempt}/${MAX_ATTEMPTS})`);
    } catch (error) {
      console.error(`Failed to fetch list page start=${start}: ${error.message} (attempt ${attempt}/${MAX_ATTEMPTS})`);
    }
    if (attempt < MAX_ATTEMPTS) await sleep(RETRY_DELAY_MS);
  }
  return null;
}

async function fetchOwnerList() {
  const items = [];
  let reachedEnd = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const html = await fetchPage(page * PER_PAGE);
    if (html === null) {
      throw new Error(`List page start=${page * PER_PAGE} unavailable after ${MAX_ATTEMPTS} attempts`);
    }
    const pageItems = parseListPage(html);
    if (pageItems.length === 0) {
      reachedEnd = true;
      break;
    }
    items.push(...pageItems);
    console.log(`  page ${page + 1}: ${pageItems.length} items, total ${items.length}`);
    if (PAGE_DELAY_MS > 0) await sleep(PAGE_DELAY_MS);
  }
  if (!reachedEnd) {
    throw new Error(`Reached MAX_PAGES=${MAX_PAGES} before the end of the list`);
  }
  return items;
}

async function main() {
  if (!fs.existsSync(JSON_PATH)) {
    console.error(`Error: ${JSON_PATH} not found. Run douban-full-export.mjs first.`);
    process.exit(1);
  }
  const movies = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  console.log(`Backfilling owner short comments for ${movies.length} movies ...`);

  const items = await fetchOwnerList();
  const ownComments = new Map(items.map((it) => [it.url, it.comment ?? '']));
  const ownCount = [...ownComments.values()].filter(Boolean).length;
  console.log(`Scanned ${items.length} list entries, found ${ownCount} owner short comments.`);

  const result = applyOwnerComments(movies, ownComments);
  console.log(`Matched ${result.matched} of ${movies.length} movies, updated ${result.changed} comment(s).`);

  if (result.changed > 0) {
    writeJsonAtomic(JSON_PATH, result.movies);
    writeJsonAtomic(META_PATH, { updatedAt: new Date().toISOString(), type: 'douban-sync' });
  }
  console.log('Done.');
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});

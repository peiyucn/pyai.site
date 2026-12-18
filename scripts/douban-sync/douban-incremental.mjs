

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

const PENDING_PATH = path.join(OUTPUT_DIR, 'pending-enrich.json');

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 30_000;

const UA = USER_AGENT;

async function main() {
  if (!fs.existsSync(JSON_PATH)) {
    console.error(`Error: ${JSON_PATH} not found. Run douban-full-export.mjs first.`);
    process.exit(1);
  }

  const movies = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  const existingUrls = new Set(movies.map((m) => m.url));
  console.log(`Existing: ${movies.length} movies`);



  const url = `https://movie.douban.com/people/${USER}/collect?start=0&sort=time&rating=all&filter=all&mode=list`;
  let html = '';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (resp.ok) {
        html = await resp.text();
        break;
      }
      console.error(`Failed to fetch list page: HTTP ${resp.status} (attempt ${attempt + 1}/${MAX_ATTEMPTS})`);
    } catch (e) {
      console.error(`Fetch error: ${e.message} (attempt ${attempt + 1}/${MAX_ATTEMPTS})`);
    }
    if (attempt < MAX_ATTEMPTS - 1) await sleep(RETRY_DELAY_MS);
  }
  if (!html) {
    console.error(`Douban list page unavailable after ${MAX_ATTEMPTS} attempts. Failing this run.`);
    writeOutput('new_count', 0);
    process.exit(1);
  }
  const items = parseListPage(html);
  console.log(`Fetched ${items.length} recent items`);

  const ownerComments = new Map(
    items.filter((it) => existingUrls.has(it.url)).map((it) => [it.url, it.comment]),
  );
  const synced = applyOwnerComments(movies, ownerComments);
  const existing = synced.movies;
  if (synced.changed > 0) {
    console.log(`Updated owner short comments on ${synced.changed} existing item(s)`);
  }

  const fresh = items.filter((it) => !existingUrls.has(it.url));
  if (fresh.length === 0) {
    console.log('No new items. Nothing to do.');

    if (synced.changed > 0) writeJsonAtomic(JSON_PATH, existing);
    writeJsonAtomic(META_PATH, { updatedAt: new Date().toISOString(), type: 'douban-sync' });

    writeOutput('new_count', 0);
    return;
  }

  console.log(`Adding ${fresh.length} new items:`);
  const output = [...existing];
  for (const it of fresh) {
    console.log(`  + ${it.title} (${it.date})`);
    output.push({
      title: it.title,
      url: it.url,
      date: it.date,
      rating: parseInt(it.rating) || 0,
      status: '看过',
      comment: it.comment ?? '',
      director: '',
      country: '',
      year: '',
      genre: '',
      doubanRating: 0,
      isTv: false,
      subtype: '',
    });
  }

  writeJsonAtomic(JSON_PATH, output);
  writeJsonAtomic(META_PATH, { updatedAt: new Date().toISOString(), type: 'douban-sync' });

  writeJsonAtomic(PENDING_PATH, fresh.map((it) => it.url));
  writeOutput('new_count', fresh.length);
  console.log(`Saved. Total now: ${output.length}`);
}


function writeOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});

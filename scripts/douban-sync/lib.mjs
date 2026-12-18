import fs from 'node:fs';
import path from 'node:path';

export function writeJsonAtomic(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function writeTextAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`);
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

export const stripTags = (s) => {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '<') {
      const end = s.indexOf('>', i);
      i = end === -1 ? i + 1 : end + 1;
    } else if (s[i] === '>') {
      i++;
    } else {
      out += s[i++];
    }
  }
  return out.trim();
};

export const subjectId = (url) => {
  const m = url.match(/subject\/(\d+)\//);
  return m ? m[1] : '';
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const COMMENT_USEFUL_SPAN = /<span class="pl">[\s\S]*?<\/span>/g;

const HTML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtmlEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    const mapped = HTML_ENTITIES[body.toLowerCase()];
    return mapped === undefined ? whole : mapped;
  });
}

export function parseListPage(html) {
  const items = [];
  const blocks = html.split(/<li id="list\d+" class="item[^"]*">/).slice(1);
  for (const block of blocks) {
    const titleMatch = block.match(/<div class="title">\s*<a href="([^"]+)">\s*([\s\S]*?)\s*<\/a>/);
    if (!titleMatch) continue;
    const url = titleMatch[1].trim();
    const rawTitle = stripTags(titleMatch[2]);
    const title = rawTitle.split(' / ')[0].trim();
    const dateMatch = block.match(/(\d{4}-\d{2}-\d{2})/);
    const date = dateMatch ? dateMatch[1] : '';
    const ratingMatch = block.match(/<span class="rating(\d)-t"><\/span>/);
    const rating = ratingMatch ? ratingMatch[1] : '';
    const commentMatch = block.match(/<div class="comment">([\s\S]*?)<\/div>/);
    const comment = commentMatch
      ? decodeHtmlEntities(stripTags(commentMatch[1].replace(COMMENT_USEFUL_SPAN, ''))).replace(/\s+/g, ' ').trim()
      : '';
    const introMatch = block.match(/<span class="intro">([\s\S]*?)<\/span>/);
    const intro = introMatch ? stripTags(introMatch[1]) : '';
    items.push({ title, url, date, rating, comment, intro });
  }
  return items;
}

export function applyOwnerComments(movies, ownerComments) {
  let matched = 0;
  let changed = 0;
  const updated = movies.map((movie) => {
    if (!ownerComments.has(movie.url)) return movie;
    matched++;
    const comment = ownerComments.get(movie.url) ?? '';
    if ((movie.comment ?? '') === comment) return movie;
    changed++;
    return { ...movie, comment };
  });
  return { movies: updated, matched, changed };
}

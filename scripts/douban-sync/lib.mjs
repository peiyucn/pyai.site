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

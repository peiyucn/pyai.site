import fs from 'node:fs';
import process from 'node:process';

const stubFile = process.env.FETCH_STUB_FILE;
const routes = stubFile ? JSON.parse(fs.readFileSync(stubFile, 'utf8')) : [];

globalThis.fetch = async (input) => {
  const target = String(input);
  const route = routes.find((entry) => target.includes(entry.match));
  if (!route) throw new Error(`Unexpected fetch in test stub: ${target}`);
  const payload = typeof route.body === 'string' ? route.body : JSON.stringify(route.body);
  const status = route.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => payload,
    json: async () => JSON.parse(payload),
  };
};

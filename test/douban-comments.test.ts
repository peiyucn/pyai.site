import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyOwnerComments, parseListPage } from '../scripts/douban-sync/lib.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const STUB = join(ROOT, 'test', 'fetch-stub.mjs');
const SCRIPTS = join(ROOT, 'scripts', 'douban-sync');
const USER = 'tester';

type Route = { match: string; body: unknown; status?: number };

type MovieRecord = {
  title: string;
  url: string;
  date: string;
  rating: number;
  status: string;
  comment: string;
  director: string;
  country: string;
  year: string;
  genre: string;
  doubanRating: number;
  isTv: boolean;
  subtype: string;
};

type ListItem = { id: string; title: string; date: string; rating?: number | string; comment?: string; intro?: string };

function listItem({ id, title, date, rating, comment, intro = '' }: ListItem): string {

  const commentBlock = comment === undefined
    ? ''
    : `<div class="comment">\n                    ${comment}\n                    \n                        <span class="pl">(6 有用)</span>\n                </div>`;
  return `
        <li id="list${id}" class="item">
            <div class="item-show">
                <div class="title">
                    <a href="https://movie.douban.com/subject/${id}/">
                        ${title}
                    </a>
                </div>
                <div class="date">
                        <span class="rating${rating ?? 0}-t"></span>&nbsp;&nbsp;
                ${date}
                </div>
            </div>
            <div id="grid${id}" data-cid="1" class="hide comment-item">
                <div class="grid-date">
                        <span class="intro">${intro}</span><br />
                </div>
                ${commentBlock}
            </div>
        </li>`;
}

function listPage(items: string[]): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><title>pe i 看过的影视(3)</title></head><body><ul class="list-view">${items.join('')}</ul></body></html>`;
}

function emptyListPage() {
  return '<!DOCTYPE html><html><body><ul class="list-view"></ul><div class="paginator"></div></body></html>';
}

function withSandbox<T>(fn: (root: string) => T): T {
  const root = mkdtempSync(join(tmpdir(), 'pyai-douban-test-'));
  try {
    mkdirSync(join(root, USER), { recursive: true });
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function seedMovies(root: string, movies: MovieRecord[]): void {
  writeFileSync(join(root, USER, 'movies.json'), JSON.stringify(movies, null, 2), 'utf8');
}

function readMovies(root: string): MovieRecord[] {
  return JSON.parse(readFileSync(join(root, USER, 'movies.json'), 'utf8'));
}

function runScript(root: string, script: string, routes: Route[], extraEnv: Record<string, string> = {}) {
  const stubFile = join(root, 'routes.json');
  writeFileSync(stubFile, JSON.stringify(routes), 'utf8');
  const result = spawnSync(process.execPath, ['--import', STUB, join(SCRIPTS, script)], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      DOUBAN_USER: USER,
      DOUBAN_OUTPUT_DIR: root,
      FETCH_STUB_FILE: stubFile,
      DELAY_MS: '0',
      DELAY_MIN: '0',
      DELAY_MAX: '0',
      DOUBAN_DELAY_MS: '0',
      ...extraEnv,
    },
    timeout: 60_000,
  });
  assert.equal(result.status, 0, `script ${script} exited with ${result.status}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  return result;
}

function movie(overrides: Partial<MovieRecord>): MovieRecord {
  return {
    title: '默认',
    url: 'https://movie.douban.com/subject/0/',
    date: '2026-01-01',
    rating: 3,
    status: '看过',
    comment: '',
    director: '',
    country: '',
    year: '',
    genre: '',
    doubanRating: 0,
    isTv: false,
    subtype: '',
    ...overrides,
  };
}

test('parseListPage 只提取本人列表里的 div.comment 短评并去掉有用数与HTML实体', () => {
  const first = listItem({
    id: '100',
    title: '挽救计划 / Project Hail Mary',
    date: '2026-03-29',
    rating: 1,
    comment: '如果你喜欢《星际穿越》，那你看这部时会嫌弃它粗暴的模仿。\n                    ',
  });
  const second = listItem({ id: '200', title: '泥面人 / Clayface', date: '2026-12-07', rating: 4 });
  const third = listItem({
    id: '300',
    title: '带实体 & 多行的短评',
    date: '2020-01-02',
    rating: 5,
    comment: '第一行\n第二行 &amp; &quot;引号&quot; &#x4e2d;',
  });
  const items = parseListPage(listPage([first, second, third]));

  assert.equal(items.length, 3);
  assert.deepEqual(items.map((item) => item.url), [
    'https://movie.douban.com/subject/100/',
    'https://movie.douban.com/subject/200/',
    'https://movie.douban.com/subject/300/',
  ]);
  assert.equal(items[0].title, '挽救计划');
  assert.equal(items[0].date, '2026-03-29');
  assert.equal(items[0].rating, '1');
  assert.equal(items[0].comment, '如果你喜欢《星际穿越》，那你看这部时会嫌弃它粗暴的模仿。');
  assert.equal(items[1].comment, '');
  assert.equal(items[2].comment, '第一行 第二行 & "引号" 中');
});

test('parseListPage 只认列表自己的短评容器，不把条目页的 span.comment 当作本人短评', () => {
  const item = listItem({ id: '400', title: '恶魔之灵', date: '2026-02-20', rating: 2 });
  const html = listPage([item]).replace('</li>', '<span class="comment">别人的短评</span></li>');
  const items = parseListPage(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].comment, '');
});

test('applyOwnerComments 用本人列表清理错抓短评并写入本人短评，未知条目保持原样', () => {
  const movies = [
    movie({ title: '错抓', url: 'https://movie.douban.com/subject/100/', comment: '别人的短评', rating: 2 }),
    movie({ title: '本人', url: 'https://movie.douban.com/subject/200/', comment: '', rating: 4 }),
    movie({ title: '未在列表', url: 'https://movie.douban.com/subject/900/', comment: '保留', rating: 1 }),
  ];
  const own = new Map([
    ['https://movie.douban.com/subject/100/', ''],
    ['https://movie.douban.com/subject/200/', '我自己的短评'],
  ]);
  const result = applyOwnerComments(movies, own);
  assert.equal(result.matched, 2);
  assert.equal(result.changed, 2);
  assert.equal(result.movies[0].comment, '');
  assert.equal(result.movies[0].rating, 2);
  assert.equal(result.movies[1].comment, '我自己的短评');
  assert.equal(result.movies[2], movies[2]);
  assert.deepEqual(result.movies.map((m: MovieRecord) => m.title), ['错抓', '本人', '未在列表']);
  assert.equal(movies[0].comment, '别人的短评');

  const again = applyOwnerComments(result.movies, own);
  assert.equal(again.changed, 0);
  assert.deepEqual(again.movies, result.movies);
});

test('douban-enrich 补评分与地区时绝不把条目接口的他人 short_comment 写进短评', () => {
  withSandbox((root) => {
    seedMovies(root, [
      movie({ title: '空短评条目', url: 'https://movie.douban.com/subject/37089222/', comment: '' }),
      movie({ title: '本人短评条目', url: 'https://movie.douban.com/subject/35010610/', comment: '我自己的短评' }),
    ]);
    const subject = {
      title: '恶魔之灵 Diabolic‎ (2025)',
      rate: '6.4',
      directors: ['某导演'],
      region: '澳大利亚',
      types: ['恐怖'],
      is_tv: false,
      subtype: 'Movie',
      release_year: '2025',
      short_comment: { content: 'BD25，别人的短评', author: '路人甲' },
    };
    runScript(root, 'douban-enrich.mjs', [
      { match: 'subject_abstract?subject_id=37089222', body: { r: 0, subject } },
      { match: 'subject_abstract?subject_id=35010610', body: { r: 0, subject } },
    ]);
    const updated = readMovies(root);
    assert.equal(updated[0].comment, '');
    assert.equal(updated[0].doubanRating, 6.4);
    assert.equal(updated[0].country, '澳大利亚');
    assert.equal(updated[0].director, '某导演');
    assert.equal(updated[1].comment, '我自己的短评');
    assert.equal(updated[1].doubanRating, 6.4);
  });
});

test('douban-incremental 新条目只带本人列表短评，并清理老条目错抓、更新本人短评', () => {
  withSandbox((root) => {
    const existingPolluted = movie({ title: '错抓老片', url: 'https://movie.douban.com/subject/100/', comment: '别人的短评', rating: 2 });
    const existingOwn = movie({ title: '本人老片', url: 'https://movie.douban.com/subject/200/', comment: '旧短评', rating: 4 });
    const untouched = movie({ title: '不在首页', url: 'https://movie.douban.com/subject/900/', comment: '', rating: 5 });
    seedMovies(root, [existingPolluted, existingOwn, untouched]);
    const page = listPage([
      listItem({ id: '100', title: '错抓老片', date: '2025-01-01', rating: 2 }),
      listItem({ id: '200', title: '本人老片', date: '2025-02-02', rating: 4, comment: '更新后的本人短评' }),
      listItem({ id: '300', title: '新片有短评', date: '2026-12-17', rating: 3, comment: '新片是本人写的' }),
      listItem({ id: '400', title: '新片无短评', date: '2026-12-16', rating: 1 }),
    ]);
    const routes = [{ match: '/people/tester/collect?', body: page }];
    runScript(root, 'douban-incremental.mjs', routes);

    const updated = readMovies(root);
    assert.deepEqual(updated.map((m: MovieRecord) => m.title), ['错抓老片', '本人老片', '不在首页', '新片有短评', '新片无短评']);
    assert.equal(updated[0].comment, '');
    assert.equal(updated[1].comment, '更新后的本人短评');
    assert.equal(updated[2].comment, '');
    assert.equal(updated[3].comment, '新片是本人写的');
    assert.equal(updated[3].rating, 3);
    assert.equal(updated[3].doubanRating, 0);
    assert.equal(updated[4].comment, '');
    const pending = JSON.parse(readFileSync(join(root, USER, 'pending-enrich.json'), 'utf8'));
    assert.deepEqual(pending, ['https://movie.douban.com/subject/300/', 'https://movie.douban.com/subject/400/']);

    runScript(root, 'douban-incremental.mjs', routes);
    assert.deepEqual(readMovies(root), updated);
  });
});

test('douban-backfill-comments 遍历完整本人列表并回填历史短评', () => {
  withSandbox((root) => {
    seedMovies(root, [
      movie({ title: '被错抓的', url: 'https://movie.douban.com/subject/100/', comment: '别人的短评', rating: 1 }),
      movie({ title: '漏掉的历史短评', url: 'https://movie.douban.com/subject/200/', comment: '', rating: 4 }),
      movie({ title: '历史错抓', url: 'https://movie.douban.com/subject/300/', comment: '又是别人的', rating: 3 }),
      movie({ title: '列表外条目', url: 'https://movie.douban.com/subject/900/', comment: '', rating: 5 }),
    ]);
    const first = listItem({ id: '100', title: '被错抓的', date: '2025-01-01', rating: 1 });
    const second = listItem({ id: '200', title: '漏掉的历史短评', date: '2015-05-05', rating: 4, comment: '很多年前自己写的\n        ' });
    const extra = listItem({ id: '777', title: '列表多出的条目', date: '2010-01-01', rating: 2, comment: '不在快照里' });
    const third = listItem({ id: '300', title: '历史错抓', date: '2018-08-08', rating: 3 });
    const routes = [
      { match: 'collect?start=0&', body: listPage([first, second, extra]) },
      { match: 'collect?start=30&', body: listPage([third]) },
      { match: 'collect?start=60&', body: emptyListPage() },
    ];
    runScript(root, 'douban-backfill-comments.mjs', routes);
    const updated = readMovies(root);
    assert.equal(updated[0].comment, '');
    assert.equal(updated[1].comment, '很多年前自己写的');
    assert.equal(updated[2].comment, '');
    assert.equal(updated[3].comment, '');
    assert.deepEqual(updated.map((m: MovieRecord) => m.title), ['被错抓的', '漏掉的历史短评', '历史错抓', '列表外条目']);
    assert.equal(updated[1].doubanRating, 0);
  });
});

test('douban-full-export 全量初始化只使用本人列表短评', () => {
  withSandbox((root) => {
    const first = listItem({ id: '100', title: '有本人短评', date: '2026-03-29', rating: 1, comment: '本人的短评 &amp; 感言' });
    const second = listItem({ id: '200', title: '没写短评', date: '2026-12-07', rating: 4 });
    const rexxar = (id: string): Route => ({
      match: `m.douban.com/rexxar/api/v2/movie/${id}`,
      body: {
        directors: [{ name: '导演' }],
        countries: ['美国'],
        genres: ['科幻'],
        year: 2026,
        rating: { value: 8.1 },
        type: 'movie',
        short_comment: { content: '别的观众写的', author: '路人乙' },
      },
    });
    const routes = [
      { match: 'collect?start=0&', body: listPage([first, second]) },
      { match: 'collect?start=30&', body: emptyListPage() },
      { match: 'collect?start=60&', body: emptyListPage() },
      rexxar('100'),
      rexxar('200'),
    ];
    runScript(root, 'douban-full-export.mjs', routes);
    const output = readMovies(root);
    assert.equal(output.length, 2);
    assert.deepEqual(output.map((m: MovieRecord) => m.comment), ['本人的短评 & 感言', '']);
    assert.equal(output[0].doubanRating, 8.1);
    assert.equal(output[0].country, '美国');
    assert.equal(output[0].genre, '科幻');
    assert.equal(output[0].isTv, false);
  });
});

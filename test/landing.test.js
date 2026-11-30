const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist', 'landing');

before(() => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-landing.mjs')], {
    cwd: ROOT,
    stdio: 'pipe',
  });
});

test('лендинг собирается с тремя разделами', () => {
  const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  assert.match(html, /Портфолио/);
  assert.match(html, /Индивидуальные заказы/);
  assert.match(html, /Эксперименты/);
  assert.match(html, /href="\/portfolio\/showcases\/"/);
});

test('витрины лежат в /portfolio и не светят /experiments', () => {
  const file = path.join(OUT, 'portfolio', 'showcases', 'index.html');
  assert.ok(fs.existsSync(file));
  const html = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(html, /\/experiments\//);
  assert.match(html, /href="\/portfolio\/ui-space\/"/);
  assert.match(html, /href="\/"/);
});

test('виджет чат-движка ведёт в контакты', () => {
  const file = path.join(OUT, 'portfolio', 'ocenka-site', 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  assert.match(html, /href="\/#contact"/);
});

test('build.json перечисляет собранные проекты', () => {
  const build = JSON.parse(fs.readFileSync(path.join(OUT, 'build.json'), 'utf8'));
  for (const id of ['showcases', 'ocenka-site', 'scene-builder']) {
    assert.ok(build.portfolio.includes(id), id);
  }
});

test('build.json содержит все витрины из манифеста', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'deploy', 'edge', 'portfolio.json'), 'utf8'),
  );
  const build = JSON.parse(fs.readFileSync(path.join(OUT, 'build.json'), 'utf8'));
  assert.deepEqual(build.portfolio, [...manifest.ids].sort());
});

test('счётчик Яндекс.Метрики есть на каждой HTML-странице', () => {
  const files = [];
  (function collect(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(abs);
      else if (entry.name.toLowerCase().endsWith('.html')) files.push(abs);
    }
  })(OUT);

  assert.ok(files.length >= 10, `в dist/landing всего ${files.length} HTML`);

  for (const file of files) {
    const rel = path.relative(OUT, file);
    const html = fs.readFileSync(file, 'utf8');
    const hits = (html.match(/114791227/g) || []).length;
    assert.equal(hits, 3, `${rel}: должно быть 3 упоминания id счётчика`);
    assert.match(html, /<!-- Yandex\.Metrika counter -->/, `${rel}: нет блока счётчика`);
    assert.match(html, /mc\.yandex\.ru\/metrika\/tag\.js\?id=114791227/, `${rel}: нет tag.js`);
    assert.match(html, /mc\.yandex\.ru\/watch\/114791227/, `${rel}: нет noscript-пикселя`);
    assert.ok(
      html.indexOf('<!-- Yandex.Metrika counter -->') < html.search(/<\/head\s*>/i),
      `${rel}: счётчик должен быть внутри <head>`,
    );
  }
});

test('фрагмент счётчика в репозитории совпадает с установленным', () => {
  const snippet = fs.readFileSync(path.join(ROOT, 'deploy', 'edge', 'metrika.html'), 'utf8');
  assert.match(snippet, /ym\(114791227, 'init'/);
  assert.match(snippet, /<!-- \/Yandex\.Metrika counter -->/);
  assert.equal(snippet.split('114791227').length - 1, 3);
});

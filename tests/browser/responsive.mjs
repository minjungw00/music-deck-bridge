import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, firefox } from 'playwright';
import { resolve } from 'node:path';

test('responsive controls stay on one bar and serialize compact menu interactions', async t => {
  const extension = resolve(process.env.MDB_TEST_EXTENSION || 'chrome-extension');
  const engine = process.env.MDB_TEST_BROWSER === 'firefox' ? firefox : chromium;
  const browser = await engine.launch({ executablePath: process.env.MDB_TEST_EXECUTABLE || undefined,
    channel: engine === firefox ? undefined : process.env.MDB_TEST_BROWSER === 'edge' ? 'msedge' : 'chromium' });
  t.after(() => browser.close());
  t.diagnostic(browser.version());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
    <style>ytmusic-player-bar {display:block}
      @media(max-width:1149px){.wide{display:none}}
      @media(max-width:935px){ytmusic-like-button-renderer{display:none}}
      @media(max-width:615px){.previous-button,.expand-button{display:none}}</style>
    <div style="visibility:hidden"><ytmusic-player-bar><span class="title">Ghost</span></ytmusic-player-bar></div>
    <ytmusic-player-bar id="bar"><span class="title">Song</span><button class="previous-button">Prev</button>
      <ytmusic-like-button-renderer like-status="LIKE"><button class="like">Like</button></ytmusic-like-button-renderer>
      <yt-icon-button class="wide repeat">Repeat</yt-icon-button><yt-icon-button class="wide shuffle">Shuffle</yt-icon-button>
      <button class="expand-button">Menu</button>
      <ytmusic-player-expanding-menu id="expanding-menu" hidden>
        <yt-icon-button class="repeat" id="expand-repeat">Repeat</yt-icon-button>
        <yt-icon-button id="expand-shuffle">Shuffle</yt-icon-button>
      </ytmusic-player-expanding-menu>
    </ytmusic-player-bar>` }));
  await page.goto('https://music.youtube.com/');
  for (const file of ['artwork-policy.js', 'content/metadata.js', 'background/player-playback.js']) {
    await page.addScriptTag({ path: resolve(extension, file) });
  }
  await page.evaluate(() => {
    window.read = MusicDeckContentMetadata.create({ window, document, navigator, location }).current;
    window.run = MusicDeckPageControls.playerPlayback;
    window.log = [];
    window.menu = bar.querySelector('#expanding-menu');
    window.openerButton = bar.querySelector('.expand-button');
    window.song = 'aaaaaaaaaaa';
    bar.playerApi = { getVideoData: () => ({ video_id: song }), getPlayerState: () => 2 };
    bar.repeatMode = 'NONE';
    bar.shuffleOn = false;
    openerButton.onclick = () => { menu.hidden = !menu.hidden; log.push(menu.hidden ? 'close' : 'open'); };
    for (const item of bar.querySelectorAll('yt-icon-button')) item.onclick = () => {
      log.push(item.id || item.textContent);
      if (item.textContent === 'Repeat') bar.repeatMode = bar.repeatMode === 'NONE' ? 'ALL' : 'NONE';
      else bar.shuffleOn = !bar.shuffleOn;
    };
  });
  const width = async width => {
    await page.setViewportSize({ width, height: 540 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
  const logs = () => page.evaluate(() => log.splice(0));
  const state = () => page.evaluate(async () => ({ ...read(), ...await run('state') }));
  await width(1150);
  assert.equal((await state()).title, 'Song');
  await width(1149);
  assert.equal((await state()).repeatMode, 'NONE');
  assert.equal((await state()).shuffleEnabled, false);
  assert.deepEqual(await logs(), []);
  assert.deepEqual(await page.evaluate(() => Promise.all([run('repeat'), run('shuffle')])), [{ ok: true }, { ok: true }]);
  assert.deepEqual(await logs(), ['open', 'expand-repeat', 'close', 'open', 'expand-shuffle', 'close']);
  await page.evaluate(() => { menu.hidden = false; });
  assert.ok(await page.evaluate(async () => (await run('shuffle')).ok && !menu.hidden));
  assert.deepEqual(await logs(), ['expand-shuffle']);
  await page.evaluate(() => { menu.hidden = true; openerButton.disabled = true; });
  assert.equal((await state()).repeatMode, null);
  await page.evaluate(() => { openerButton.disabled = false; });
  await width(615);
  assert.equal((await page.evaluate(() => run('repeat'))).ok, false);
  assert.deepEqual(await logs(), []);
  await width(616);
  for (const action of ['song', 'close', 'resize', 'lock']) {
    const result = await page.evaluate(action => {
      openerButton.addEventListener('click', () => {
        if (action === 'song') song = 'bbbbbbbbbbb';
        if (action === 'close') menu.hidden = true;
        if (action === 'resize') window.dispatchEvent(new Event('resize'));
        if (action === 'lock') menu.setAttribute('disabled', '');
      }, { once: true });
      return run('repeat', Date.now() + 700, false, true);
    }, action);
    assert.ok(!result.ok && !result.retry, action);
    assert.ok(!(await logs()).some(item => item.includes('repeat')), action);
    await page.evaluate(() => { menu.hidden = true; menu.removeAttribute('disabled'); });
  }
  await width(1150);
  await page.evaluate(() => { document.body.append(bar.cloneNode(true)); });
  assert.equal((await state()).title, '');
  assert.equal((await page.evaluate(() => run('repeat'))).ok, false);
  assert.deepEqual(await logs(), []);
});

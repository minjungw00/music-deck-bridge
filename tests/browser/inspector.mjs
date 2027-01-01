import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { WebSocketServer } from 'ws';

const { supported, html } = createRequire(import.meta.url)('../../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/language.js');
const inspector = new URL('../../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/settings.html', import.meta.url);
const actionPrefix = 'io.github.minjungw00.musicdeckbridge.';
const trackTextSettings = { showTitle: 'keyShowTitle', showArtist: 'keyShowArtist' };
const checkboxIds = [
  'keyArtworkShowIcon', 'playlistTemporaryWindow', 'playlistManageTab', 'playlistSwitchTab',
  'playlistRestoreWindow', 'showTitle', 'showArtist', 'titleBackground', 'artworkShowTitle',
  'artworkShowArtist', 'artworkTitleBackground', 'volumeShowValue', 'volumeShowPercent',
].sort();
const legacyTrack = { keyDisplay: 'default', showArtist: false };
const saved = { showTitle: false, showArtist: true, titleBackground: false, artworkShowTitle: true,
  artworkShowArtist: true, artworkTitleBackground: false, volumeShowValue: true, volumeShowPercent: false,
  volumeStep: 3, volumeFeedbackSeconds: 1.5, dialDisplay: 'artwork', infoTitleMode: 'scroll',
  keyDisplay: 'linked', keyArtworkShowIcon: true, keyArtworkIconPosition: 'bottom-right', albumGroup: 'A' };

test('real SDPI components localize their first rendered labels without changing fresh or saved settings', { timeout: 30000 }, async t => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  let browser;
  t.after(async () => {
    await browser?.close();
    for (const socket of server.clients) socket.terminate();
    if (server.address()) await new Promise(resolve => server.close(resolve));
  });
  await once(server, 'listening');
  browser = await chromium.launch({ headless: true });
  const messages = [];
  let current;
  server.on('connection', socket => {
    const fixture = current;
    socket.on('message', raw => {
      const event = JSON.parse(raw.toString()); messages.push(event);
      if (event.event === 'getSettings') socket.send(JSON.stringify({ event: 'didReceiveSettings',
        action: fixture.action, context: fixture.context, device: fixture.device, payload: { settings: fixture.settings } }));
      if (event.event === 'sendToPlugin') {
        if (event.payload.type === 'playlist-options') {
          socket.send(JSON.stringify({ event: 'sendToPropertyInspector', payload: {
            type: 'playlist-options', ok: true, browser: 'chrome', options: [
              { id: 'PL_first', name: '가요' }, { id: 'PL_second', name: '팝' },
            ],
          } }));
          return;
        }
        if (event.payload.type === 'generate-pin') fixture.pinBrowser = event.payload.browser;
        if (event.payload.type === 'playlist-check') {
          const { id, browser } = event.payload;
          fixture.playlistMembership = { id, browser, status: 'present' };
        }
        if (event.payload.type === 'select-browser') fixture.browser = event.payload.browser;
        if (event.payload.type === 'clear-deck-failure' && event.payload.id === 17) fixture.cleared = true;
        socket.send(JSON.stringify({ event: 'sendToPropertyInspector',
          payload: { type: 'connection', paired: Boolean(fixture.browser), browser: fixture.browser,
            playlistMembership: fixture.playlistMembership,
            ...(fixture.pinBrowser && { pin: '123456', pinBrowser: fixture.pinBrowser }),
            recentDeckFailure: fixture.browser && !fixture.cleared ?
              { id: 17, recovered: !!fixture.recovered, browser: 'firefox', at: 1760000000000,
                label: 'Now Playing · Play / Pause', error: 'autoplay-blocked' } : null,
            targets: [{ browser: 'firefox', online: false }, { browser: 'edge', online: true }], serverPort: 17864 } }));
      }
    });
  });
  for (const language of supported) for (const settings of language === 'ko' ? [{}, saved, legacyTrack] : [{}, saved]) {
    for (const action of ['nowplaying', 'trackdial', 'volumeup', 'volumedown', 'playlist', 'playlistremove', 'playlistplay', 'playlistdial']) {
      if (action.startsWith('playlist') && language !== 'ko') continue;
      if (settings === legacyTrack && action !== 'nowplaying') continue;
      const page = await browser.newPage({ viewport: { width: 380, height: 900 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(inspector.href);
      // Finish the bundled components' initial English render before the host
      // supplies its locale. No checkbox value is changed to force an update.
      await page.evaluate(async () => {
        await customElements.whenDefined('sdpi-checkbox');
        await Promise.all([...document.querySelectorAll('sdpi-item, sdpi-checkbox')].map(element => element.updateComplete));
      });
      current = { action: actionPrefix + action, context: 'fixture-action', device: 'fixture-device', settings,
        browser: action === 'nowplaying' && settings === saved ? 'firefox' : undefined };
      const before = messages.length;
      await page.evaluate(({ port, language, action, settings }) => {
        window.connectElgatoStreamDeckSocket(String(port), 'fixture-inspector', 'registerPropertyInspector',
          JSON.stringify({ application: { language } }), JSON.stringify({ action,
            context: 'fixture-action', device: 'fixture-device', payload: { settings } }));
      }, { port: server.address().port, language, action: current.action, settings });
      await page.waitForFunction(language => document.documentElement.lang === language &&
        document.getElementById('pairState').textContent !== 'Checking connection…', html(language));
      assert.equal(await page.evaluate(() => document.body.firstElementChild.id), 'connectionSection');
      const labels = await page.evaluate(async () => {
        const elements = [...document.querySelectorAll('sdpi-item[label], sdpi-checkbox[label]')];
        await Promise.all(elements.map(element => element.updateComplete));
        return elements.map(element => {
          const checkbox = element.localName === 'sdpi-checkbox';
          return { id: element.id, kind: element.localName, expected: element.getAttribute('label'),
            actual: element.shadowRoot.querySelector(checkbox ? '.checkable-text' : '.label label')?.textContent.trim(),
            value: checkbox ? element.value : undefined,
            checked: checkbox ? element.shadowRoot.querySelector('input').checked : undefined };
        });
      });
      assert.deepEqual(labels.filter(label => label.kind === 'sdpi-checkbox').map(label => label.id).sort(),
        checkboxIds, `${language}/${action}: localized checkbox IDs`);
      const selects = await page.evaluate(async () => {
        const elements = [...document.querySelectorAll('sdpi-select')];
        await Promise.all(elements.map(element => element.items.taskComplete));
        await Promise.all(elements.map(element => element.updateComplete));
        return elements.map(element => ({ id: element.id, value: element.value,
          expected: [...element.querySelectorAll('option')].map(option => [option.value, option.textContent]),
          actual: [...element.shadowRoot.querySelectorAll('option')].map(option => [option.value, option.textContent]),
          selected: element.shadowRoot.querySelector('select').value, fallback: element.getAttribute('default') }));
      });
      for (const select of selects) {
        assert.deepEqual(select.actual, select.expected, `${language}/${action}/${select.id}: rendered dropdown text`);
        if (select.id === 'keyDisplay') {
          const iconValue = action === 'nowplaying' ? 'icon' : 'default';
          assert.deepEqual(select.actual.map(([value]) => value), [iconValue, 'artwork', 'linked']);
          if (language === 'ko' || language === 'en') {
            assert.equal(select.actual[0][1], language === 'ko' ? '아이콘' : 'Icon');
          }
        }
        if (select.id === 'linkedArtworkFit') {
          assert.equal(select.selected, 'height');
          assert.equal(select.value, 'height');
          continue;
        }
        const legacyDisplay = settings === legacyTrack && select.id === 'keyDisplay';
        assert.equal(select.selected, (legacyDisplay ? undefined : settings[select.id]) || select.fallback);
        assert.equal(select.value, settings[select.id]);
      }
      assert.equal(await page.locator('#albumGroup').evaluate(element => element.value), settings.albumGroup);
      for (const label of labels) {
        if (language === 'ko') assert.match(label.expected, /[가-힣]/, label.id);
        assert.equal(label.actual, label.expected + (label.kind === 'sdpi-item' ? ':' : ''),
          `${language}/${action}/${Object.keys(settings).length ? 'saved' : 'fresh'}/${label.id}`);
        if (label.kind === 'sdpi-checkbox') {
          const setting = trackTextSettings[label.id] || label.id;
          const defaultChecked = label.id === 'volumeShowValue' ||
            (Boolean(trackTextSettings[label.id]) && action === 'nowplaying' && settings !== saved && settings[label.id] !== false);
          assert.equal(label.value, settings[setting], `${label.id}: localization preserves the setting value`);
          assert.equal(label.checked, settings[setting] ?? defaultChecked, `${label.id}: rendered checkbox state`);
        }
      }
      const clipped = await page.evaluate(() => [...document.querySelectorAll('sdpi-item, sdpi-checkbox')].flatMap(element => {
        const text = element.shadowRoot.querySelector(element.localName === 'sdpi-checkbox' ? '.checkable-text' : '.label label');
        if (!text) return [];
        const range = document.createRange(); range.selectNodeContents(text);
        return [...range.getClientRects()].some(rect => rect.width && (rect.left < -.5 || rect.right > innerWidth + .5)) ? [element.id] : [];
      }));
      assert.deepEqual(clipped, [], `${language}/${action}: text outside inspector viewport`);
      if (action === 'nowplaying' && settings === saved) {
        const target = page.locator('#targetBrowser');
        await target.waitFor({ state: 'visible' });
        assert.equal(await target.inputValue(), 'firefox');
        const history = page.locator('#recentFailure');
        assert.match(await history.locator('summary').innerText(), /Firefox[\s\S]+autoplay-blocked/);
        assert.equal(await page.locator('#commandStatus').isVisible(), false);
        await history.locator('summary').click();
        assert.match(await page.locator('#failureHint').innerText(), /music.youtube.com/);
        assert.ok(await history.evaluate(section => section.scrollWidth <= innerWidth - 116));
        await target.selectOption('edge');
        await page.waitForFunction(() => document.getElementById('pairState').textContent.startsWith('Microsoft Edge'));
        assert.equal(await history.isVisible(), true);
        assert.match(await history.locator('summary').innerText(), /Firefox/);
        assert.match(await page.locator('#failureHint').innerText(), /music\.youtube\.com/);
        assert.equal(current.browser, 'edge');
        assert.equal(await target.locator('option').count(), 2);
        current.recovered = true;
        await target.selectOption('firefox');
        await page.locator('#failureRecovery').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#failureHint').isVisible(), false);
        assert.match(await history.locator('summary').innerText(), /autoplay-blocked/);
        assert.equal(await history.locator('summary').evaluate(node => getComputedStyle(node).color), 'rgb(187, 187, 187)');
        if (language === 'ko') assert.equal(await page.locator('#failureRecovery').textContent(), '이후 정상 동작 확인');
        await page.locator('#clearFailure').click();
        await history.waitFor({ state: 'hidden' });
        assert.ok(await page.locator('#connectionSection').evaluate(section => section.scrollWidth <= innerWidth));
      }
      if (action === 'nowplaying' && settings !== saved && settings !== legacyTrack) {
        const guide = page.locator('#guideBrowser');
        await page.setViewportSize({ width: 320, height: 900 });
        const narrow = (await guide.boundingBox()).width;
        const store = await page.locator('#installExtension').boundingBox();
        assert.ok(store.x + store.width <= 320, language + ': narrow store button');
        await guide.selectOption('firefox');
        assert.equal((await guide.boundingBox()).width, narrow);
        await guide.selectOption('chrome');
        await page.setViewportSize({ width: 380, height: 900 });
        const width = (await guide.boundingBox()).width;
        for (const name of ['firefox', 'edge', 'brave', 'opera', 'vivaldi', 'chrome']) {
          await guide.selectOption(name);
          assert.equal((await guide.boundingBox()).width, width, `${language}/${name}: stable guide width`);
          assert.equal(await page.locator('#installExtension').isVisible(), name !== 'firefox');
          assert.equal(await page.locator('#installExtension').evaluate(button => button.inert), name === 'firefox');
          const hint = await page.locator('#companionHint').textContent();
          assert.ok(hint.includes(name === 'firefox' ? 'about:addons' : await guide.locator('option:checked').textContent()));
          assert.ok((await page.locator('#pairHint').textContent()).includes(await guide.locator('option:checked').textContent()));
          assert.ok(await page.locator('#connectionSection').evaluate(section => section.scrollWidth <= innerWidth),
            `${language}/${name}: guide outside inspector viewport`);
          if (language === 'ko' && name !== 'firefox') await page.locator('#installExtension').click();
        }
        if (language === 'ko') {
          const requests = () => messages.slice(before).filter(m => m.event === 'sendToPlugin' && m.payload?.type === 'open-extension-store');
          for (let attempt = 0; attempt < 25 && requests().length < 5; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          assert.deepEqual(requests().map(m => m.payload.browser), ['edge', 'brave', 'opera', 'vivaldi', 'chrome']);
          assert.equal(messages.slice(before).some(m => m.event === 'openUrl'), false);
        }
        await page.setViewportSize({ width: 320, height: 900 });
        const pin = page.locator('#pinOutput');
        assert.equal(await pin.isVisible(), false);
        const override = page.locator('#pinBrowser');
        assert.equal(await override.isVisible(), false);
        await page.locator('#pinOptionsLabel').click();
        assert.equal(await override.inputValue(), '');
        await override.selectOption('vivaldi');
        assert.ok(await page.locator('#pinOptions').evaluate(el => el.scrollWidth <= el.clientWidth), language);
        await page.locator('#generatePin').click();
        await override.waitFor({ state: 'hidden' });
        assert.equal(await override.inputValue(), '');
        assert.equal(await guide.inputValue(), 'chrome');
        const issued = () => messages.slice(before).find(m => m.payload?.type === 'generate-pin');
        for (let i = 0; i < 25 && !issued(); i++) await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(issued()?.payload.browser, 'vivaldi', language);
        await pin.waitFor({ state: 'visible', timeout: 2500 });
        assert.equal(await pin.textContent(), '123456');
        for (const width of [320, 380]) {
          await page.setViewportSize({ width, height: 900 });
          const button = await page.locator('#generatePin').boundingBox();
          const code = await pin.boundingBox();
          assert.ok(code.x > button.x + button.width && code.x + code.width <= width, language + ': PIN fits to the right');
          assert.ok(Math.abs(code.y + code.height / 2 - button.y - button.height / 2) < 2, language + ': PIN centered');
          const port = await page.locator('#portStatus').boundingBox();
          assert.ok(port.y + port.height <= (await guide.boundingBox()).y, language + ': port hint precedes setup');
        }
      }
      assert.deepEqual(messages.slice(before).filter(message => message.event === 'setSettings'), [], 'localization must not save defaults or change settings');
      if (action.startsWith('playlist')) {
        const dial = action === 'playlistdial';
        assert.equal(await page.locator('#keyArtworkSection').isVisible(), !dial);
        const destination = page.locator('#playlistDestination');
        const hints = page.locator('#playlistSection .hint:visible');
        assert.equal(await hints.count(), 0);
        assert.equal(await destination.getAttribute('aria-label'), dial ? '시작 목록' : '재생목록');
        const check = page.locator('#playlistCheck');
        const auto = page.locator('#playlistLookup');
        const mode = page.locator('#playlistMode');
        const advanced = page.locator('#playlistAdvanced');
        const temporaryWindow = page.locator('#playlistTemporaryWindow');
        const manageTab = page.locator('#playlistManageTab');
        const switchTab = page.locator('#playlistSwitchTab');
        const restoreWindow = page.locator('#playlistRestoreWindow');
        assert.equal(await mode.isVisible(), false);
        assert.equal(await advanced.isVisible(), false);
        assert.equal(await switchTab.isVisible(), false);
        assert.equal(await manageTab.isVisible(), false);
        assert.equal(await restoreWindow.isVisible(), false);
        assert.equal(await auto.isVisible(), false);
        assert.equal(await check.isVisible(), false);
        assert.equal(await destination.inputValue(), '');
        await page.locator('#playlistRefresh').click();
        await destination.selectOption({ label: '팝' }, { timeout: 2000 });
        const change = () => messages.slice(before).find(m => m.event === 'setSettings' &&
          m.payload.playlistDestination?.id === 'PL_second');
        for (let attempt = 0; attempt < 25 && !change(); attempt++) await new Promise(resolve => setTimeout(resolve, 20));
        const library = { browser: 'chrome', options: [
          { id: 'PL_first', name: '가요' }, { id: 'PL_second', name: '팝' },
        ] };
        assert.deepEqual(change()?.payload, { ...settings, ...(dial && { playlistLibrary: library }), playlistDestination: {
          browser: 'chrome', name: '팝', id: 'PL_second',
        } });
        assert.equal(await mode.isVisible(), action === 'playlist');
        assert.equal(await auto.isVisible(), action === 'playlist');
        assert.equal(await hints.count(), action === 'playlist' ? 1 : 0);
        assert.equal(await advanced.isVisible(), ['playlist', 'playlistremove'].includes(action));
        assert.equal(await restoreWindow.isVisible(), false);
        if (action === 'playlist' || action === 'playlistremove') {
          await advanced.locator('summary').click();
          assert.equal(await switchTab.isVisible(), action === 'playlistremove');
          assert.equal(await restoreWindow.isVisible(), true);
          assert.equal(await manageTab.isVisible(), false);
        }
        if (action === 'playlist') {
          const lastSave = () => messages.slice(before).filter(m => m.event === 'setSettings').at(-1)?.payload;
          async function select(control, value, patch) {
            const expected = { ...lastSave(), ...patch };
            const offset = messages.length;
            await control.selectOption(value);
            const saves = () => messages.slice(offset).filter(m => m.event === 'setSettings').map(m => m.payload);
            for (let attempt = 0; attempt < 25 && !saves().length; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
            assert.deepEqual(saves(), [expected]);
            assert.equal(await control.inputValue(), value);
          }
          assert.equal(await auto.inputValue(), 'off');
          assert.equal(await temporaryWindow.isVisible(), false);
          assert.equal(await mode.inputValue(), 'add');
          assert.match(await hints.innerText(), /중복/);
          await select(auto, 'temporary', { playlistAutoCheck: true, playlistBackgroundCheck: true });
          assert.equal(await temporaryWindow.isVisible(), true);
          assert.equal(await temporaryWindow.locator('input').isChecked(), false);
          await select(mode, 'toggle', { playlistToggle: true });
          assert.equal(await auto.inputValue(), 'temporary');
          assert.equal(await page.locator('#playlistOff').isDisabled(), true);
          assert.match(await hints.innerText(), /✓.*확인 없이/);
          assert.equal(await manageTab.isVisible(), true);
          assert.equal(await switchTab.isVisible(), true);
          assert.equal(await switchTab.evaluate(element => !!element.value), false);
          if (settings === saved) {
            assert.equal(await page.locator('#keyArtworkShowIcon').isVisible(), false);
            assert.equal(await page.locator('#keyArtworkIconPosition').isVisible(), true);
          }
          const toggled = lastSave();
          await temporaryWindow.locator('.checkable-symbol').click({ timeout: 2000 });
          await manageTab.locator('.checkable-symbol').click({ timeout: 2000 });
          await switchTab.locator('.checkable-symbol').click({ timeout: 2000 });
          await restoreWindow.locator('.checkable-symbol').click({ timeout: 2000 });
          for (let attempt = 0; attempt < 25 && !lastSave().playlistRestoreWindow; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
          assert.deepEqual(lastSave(), { ...toggled, playlistTemporaryWindow: true,
            playlistManageTab: true, playlistRestoreWindow: true, playlistSwitchTab: true });
          await advanced.locator('summary').click();
          assert.equal(await page.locator('#playlistManageHint').isVisible(), true);
          await select(auto, 'open', { playlistBackgroundCheck: false });
          await select(mode, 'add', { playlistToggle: false });
          assert.equal(await page.locator('#playlistManageHint').isVisible(), false);
          assert.equal(await auto.inputValue(), 'open');
          assert.equal(await page.locator('#playlistOff').isDisabled(), false);
          await select(auto, 'off', { playlistAutoCheck: false });
          await select(mode, 'toggle', { playlistToggle: true, playlistAutoCheck: true });
          assert.equal(await auto.inputValue(), 'open');
          assert.equal(await page.locator('#playlistTemporary').textContent(), '임시 탭 사용 (권장)');
          await select(mode, 'add', { playlistToggle: false });
          assert.equal(await auto.inputValue(), 'open');
          await select(mode, 'toggle', { playlistToggle: true });
          await select(auto, 'temporary', { playlistBackgroundCheck: true });
          await select(mode, 'add', { playlistToggle: false });
          assert.equal(await auto.inputValue(), 'temporary');
          assert.equal(await page.locator('#playlistTemporary').textContent(), '임시 탭 사용');
          if (settings === saved) assert.equal(await page.locator('#keyArtworkShowIcon').isVisible(), true);
        }
        if (action === 'playlist' || action === 'playlistremove') {
          await check.click({ timeout: 2000 });
          await page.waitForFunction(() => document.getElementById('playlistMembership').textContent.includes('한 번'),
            undefined, { timeout: 2000 });
        } else assert.equal(await check.isVisible(), false);
      }
      assert.deepEqual(errors, []);
      if (action === 'trackdial') {
        const dial = selects.find(select => select.id === 'dialDisplay');
        assert.deepEqual(dial.actual.map(([value]) => value), ['title', 'info', 'artwork']);
      }
      if (language === 'ko' && action === 'trackdial' && settings !== saved) {
        const display = page.locator('#dialDisplay select');
        const textOptions = page.locator('#infoTitleModeRow');
        const artworkOptions = page.locator('#artworkOptions');
        for (const mode of ['title', 'artwork', 'info']) {
          const since = messages.length;
          await display.selectOption(mode);
          await textOptions.waitFor({ state: mode === 'artwork' ? 'hidden' : 'visible' });
          await artworkOptions.waitFor({ state: mode === 'artwork' ? 'visible' : 'hidden' });
          const savedMode = () => messages.slice(since).some(message =>
            message.event === 'setSettings' && message.payload?.dialDisplay === mode);
          for (let attempt = 0; attempt < 25 && !savedMode(); attempt++) {
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          assert.ok(savedMode(), mode);
        }
      }
      if (language === 'ko' && action === 'nowplaying' && settings !== saved && settings !== legacyTrack) {
        const display = page.locator('#keyDisplay select');
        const iconRow = page.locator('#keyArtworkIconRow');
        await display.selectOption('icon');
        await iconRow.waitFor({ state: 'hidden' });
        const title = page.locator('#showTitle input');
        const artist = page.locator('#showArtist input');
        assert.equal(await title.isChecked(), false);
        assert.equal(await artist.isChecked(), false);
        await page.locator('#showTitle .checkable-symbol').click();
        await page.locator('#showArtist .checkable-symbol').click();
        for (const mode of ['artwork', 'linked']) {
          await display.selectOption(mode);
          await iconRow.waitFor({ state: 'visible' });
          assert.equal(await title.isChecked(), true, mode);
          assert.equal(await artist.isChecked(), true, mode);
          assert.equal(await page.locator('#keyArtworkShowIcon input').isChecked(), false, mode);
          assert.equal(await page.locator('#keyArtworkIconPositionRow').isVisible(), false, mode);
          await display.selectOption('icon');
          await iconRow.waitFor({ state: 'hidden' });
        }
        await page.waitForFunction(() => document.querySelector('#showTitle').value === true &&
          document.querySelector('#showArtist').value === true);
        assert.ok(messages.slice(before).some(message => message.event === 'setSettings' &&
          message.payload?.keyShowTitle === true && message.payload?.keyShowArtist === true));
      }
      if (language === 'ko' && action === 'nowplaying' && settings === saved) {
        await page.locator('#keyArtworkIconPositionRow').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#keyArtworkShowIcon input').isChecked(), true);
        const since = messages.length;
        for (const peer of server.clients) peer.send(JSON.stringify({ event: 'sendToPropertyInspector',
          payload: { type: 'connection', paired: true, extensionOnline: true, playerActive: false,
            linkedArtworkFit: 'width', linkedArtworkGap: { horizontal: 20, vertical: 30 } } }));
        await page.waitForFunction(() => document.body.firstElementChild.id === 'keyArtworkSection');
        const fit = page.locator('#linkedArtworkFit select');
        await page.waitForFunction(() => document.querySelector('#linkedArtworkFit').shadowRoot.querySelector('select').value === 'width');
        assert.equal(await fit.inputValue(), 'width');
        const styles = await page.evaluate(() => ['linkedArtworkFit', 'artworkFit'].map(id => {
          const select = document.getElementById(id).shadowRoot.querySelector('select');
          const css = getComputedStyle(select);
          return [css.fontFamily, css.fontSize, css.backgroundColor, css.color, css.border, css.borderRadius];
        }));
        assert.deepEqual(styles[0], styles[1], 'linked fit uses the same SDPI styling as dial artwork fit');
        assert.equal(messages.slice(since).some(message => message.payload?.type === 'set-linked-fit'), false, 'group status must not send a change');
        assert.equal(await page.locator('#keyArtworkIconPosition').evaluate(element =>
          element.shadowRoot.querySelectorAll('option').length), 9);
        const gapFields = await page.evaluate(() => ['linkedGapHorizontal', 'linkedGapVertical'].map(id => {
          const field = document.getElementById(id).shadowRoot.querySelector('input').getBoundingClientRect();
          return { left: field.left, width: field.width, height: field.height };
        }));
        assert.ok(gapFields[0].width > 0);
        assert.deepEqual(gapFields[0], gapFields[1], 'gap inputs have the same size and left edge');
        await fit.selectOption('height');
        for (let attempt = 0; attempt < 25 && !messages.slice(since).some(message => message.payload?.type === 'set-linked-fit'); attempt++) {
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.equal(messages.slice(since).find(message => message.payload?.type === 'set-linked-fit')?.payload.fit, 'height');
        await page.locator('#linkedGapHorizontal input').fill('25');
        await page.locator('#linkedGapVertical input').fill('50');
        await page.locator('#applyLinkedGap').click();
        for (let attempt = 0; attempt < 25 && !messages.slice(since).some(message => message.payload?.type === 'set-linked-gap'); attempt++) {
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.deepEqual(messages.slice(since).find(message => message.payload?.type === 'set-linked-gap')?.payload.gap,
          { horizontal: 25, vertical: 50 });
      }
      await page.close();
    }
  }
  t.diagnostic('Bundled sdpi-components 4.0.1 and real Shadow DOM; 67 locale/action/settings combinations. Mock Stream Deck host; no physical host observation.');
});

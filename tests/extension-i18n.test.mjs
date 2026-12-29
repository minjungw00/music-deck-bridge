import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPopup } from './helpers/popup.mjs';
import { createRequire } from 'node:module';
const { resolve } = createRequire(import.meta.url)('../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/language.js');

const english = JSON.parse(readFileSync(new URL('../chrome-extension/_locales/en/messages.json', import.meta.url)));

for (const locale of ['en', 'ko', 'zh-CN', 'zh-TW', 'ja', 'es', 'fr', 'de', 'pt-BR']) {
  test(`popup localizes controls, PIN validation and pairing state for ${locale}`, async () => {
    const catalog = JSON.parse(readFileSync(new URL(`../chrome-extension/_locales/${resolve(locale)}/messages.json`, import.meta.url)));
    const nodes = new Map();
    function element(id) {
      if (!nodes.has(id)) nodes.set(id, {
        value: '', textContent: '', style: { setProperty() {} }, handlers: {}, attrs: {},
        get src() { return this.attrs.src; }, set src(value) { this.attrs.src = value; },
        getAttribute(key) { return this.attrs[key] ?? null; },
        setAttribute(key, value) { this.attrs[key] = value; }, removeAttribute(key) { delete this.attrs[key]; },
        addEventListener(event, handler) { this.handlers[event] = handler; },
        click() { return this.handlers.click(); }, select() { this.selected = true; },
      });
      return nodes.get(id);
    }
    const calls = [];
    const report = { extension: '1.3.1-dev', bridge: { command: 'toggle', button: 'hidden' }, standalone: null };
    let copied;
    const navigator = { userAgent: 'Chrome/159.0 Edg/159.0', clipboard: { writeText(value) { copied = value; } } };
    let unpairFailed = false;
    let status = { ok: true, active: false };
    const chrome = {
      i18n: { getUILanguage: () => locale, getMessage: key => (catalog[key] || english[key])?.message || '' },
      runtime: { async sendMessage(message) {
        calls.push(message);
        if (message.type === 'diagnostics') return { ok: true, report };
        if (message.type === 'player-status') return { ok: true, active: false, mode: 'local' };
        if (message.type === 'get-port') return { ok: true, port: 17864 };
        if (message.type === 'unpair') return unpairFailed ? { ok: false, error: catalog.unpairFailed.message } : { ok: true };
        if (message.type === 'pair') return { ok: true };
        return status;
      } },
    };
    const document = { documentElement: {}, getElementById: element, addEventListener() {} };
    loadPopup({ chrome, document, navigator, setInterval: () => 1, clearInterval() {},
      window: { addEventListener() {} } });
    // Drain startup status/port promises before exercising user input.
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(document.title, 'Music Deck Bridge');
    assert.equal(element('heading').textContent, 'Music Deck Bridge');
    assert.equal(element('playerSection').getAttribute('aria-label'), catalog.nowPlayingLabel.message);
    assert.equal(document.documentElement.lang, catalog.uiLanguageCode.message);
    assert.equal(element('connect').textContent, catalog.connect.message);
    assert.equal(element('openPlayer').textContent, catalog.openPlayer.message);
    assert.equal(element('lists').getAttribute('aria-label'), catalog.playlists.message);
    assert.equal(element('libraryTitle').textContent, catalog.playlists.message);
    assert.equal(element('libraryHint').textContent, catalog.playlistCurrent.message);
    assert.equal(element('lists').disabled, true);
    assert.equal(element('status').textContent, catalog.paired.message);
    status = { ok: false, error: catalog.updateExtension.message, compatibility: {
      compatible: false, pluginVersion: '2.0.0', extensionVersion: '1.0.2-dev', updateRequired: 'extension' } };
    await element('refresh').click();
    assert.equal(element('status').textContent, catalog.updateExtension.message);
    assert.match(element('versions').textContent, /2\.0\.0.*1\.0\.2-dev/);
    for (const [code, key] of [
      ['missing', 'coverMissing'], ['blocked', 'coverBlocked'], ['ready', 'coverReady'],
      ['downloading', 'coverDownloading'], ['waiting', 'coverWaiting'], ['failed', 'coverFailed'],
      ['future-status', 'coverWaiting'], [undefined, 'coverWaiting'], ['표시 준비 완료', 'coverWaiting'],
      ['__proto__', 'coverWaiting'],
    ]) {
      status = { ok: true, active: true, standalone: true, track: 'Test song', coverStatus: code };
      await element('refresh').click();
      assert.equal(element('status').textContent,
        `${catalog.player.message} · ${catalog.app.message}${code === 'ready' ? '' : `\n${catalog.artwork.message}: ${catalog[key].message}`}\n${catalog.controlUpdate.message}`);
    }
    assert.equal(element('trackTitle').textContent, 'Test song');
    assert.equal(element('connectionStatusLabel').textContent, catalog.connectionStatusLabel.message);
    assert.equal(element('settingsSummary').textContent, catalog.settingsSummary.message);
    assert.equal(element('playPause').attrs['aria-label'], catalog.play.message);
    assert.equal(element('installPlugin').hidden, true);
    status = { ok: false, paired: false };
    await element('refresh').click();
    assert.equal(element('status').textContent, catalog.notConnected.message);
    assert.equal(element('installPlugin').hidden, false);
    element('pin').value = '12';
    await element('connect').click();
    assert.equal(element('feedback').textContent, catalog.invalid.message);
    assert.ok(!calls.some(call => call.type === 'pair'));
    element('pin').value = '123456';
    await element('connect').click();
    assert.equal(element('pin').value, '');
    assert.deepEqual({ ...calls.find(call => call.type === 'pair') },
      { type: 'pair', pin: '123456', browser: 'edge', autoBrowser: true });
    await element('copyDiagnostics').click();
    assert.deepEqual(JSON.parse(copied), report);
    assert.equal(element('copyStatus').textContent, catalog.diagnosticsCopied.message);
    navigator.clipboard = undefined;
    await element('copyDiagnostics').click();
    assert.equal(element('diagnosticText').selected, true);
    assert.equal(element('diagnosticText').value, copied);
    assert.equal(element('feedback').textContent, '');
    assert.equal(element('status').textContent, catalog.player.message);
    unpairFailed = true;
    await element('forget').click();
    assert.equal(element('feedback').textContent, catalog.unpairFailed.message);
    unpairFailed = false;
    await element('forget').click();
    assert.equal(element('feedback').textContent, catalog.removed.message);
    element('port').value = '1';
    await element('savePort').click();
    assert.equal(element('feedback').textContent, catalog.portInvalid.message);
  });
}

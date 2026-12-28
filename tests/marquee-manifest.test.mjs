import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marquee } from '../streamdeck/src/presentation/track-text.cjs';
import { versionInfo } from '../scripts/version.mjs';

const root=join(dirname(fileURLToPath(import.meta.url)),'..','streamdeck','io.github.minjungw00.musicdeckbridge.sdPlugin');
const m=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
const version=JSON.parse(readFileSync(join(root,'..','..','package.json'),'utf8')).version;

test('manifest exposes the supported actions and shares the property inspector',()=>{
  assert.equal(m.UUID,'io.github.minjungw00.musicdeckbridge');
  assert.equal(m.PropertyInspectorPath,'property-inspector/settings.html');
  assert.equal(m.Version,versionInfo(version).pluginVersion);
  assert.deepEqual(m.Actions.map(a=>a.UUID.slice(m.UUID.length+1)),
    ['nowplaying','toggle','prev','next','mute','volumeup','volumedown','volume','trackdial','open','like','dislike','repeat','shuffle','playlist','playlistremove','playlistplay','playlistdial']);
  assert.ok(m.Actions.every(a=>!a.PropertyInspectorPath));
  for (const name of ['toggle', 'like', 'dislike', 'open', 'volumeup', 'volumedown', 'repeat', 'shuffle']) {
    assert.ok(m.Actions.find(action=>action.UUID.endsWith('.'+name)).States.every(state=>state.ShowTitle===false));
  }
});

test('dial names, default icons and touch descriptions match their controls', () => {
  const dial = m.Actions.find(a => a.UUID.endsWith('.trackdial'));
  const playlist = m.Actions.find(a => a.UUID.endsWith('.playlistdial'));
  const volume = m.Actions.find(a => a.UUID.endsWith('.volume'));
  assert.equal(dial.Name, 'Current Track Dial');
  assert.equal(dial.Icon, 'imgs/actions/toggle/icon');
  assert.equal(dial.Encoder.layout, 'layouts/current-track-info.json');
  assert.equal(playlist.Encoder.layout, dial.Encoder.layout);
  assert.equal(volume.Encoder.layout, '$B1');
  const info = JSON.parse(readFileSync(join(root, dial.Encoder.layout), 'utf8'));
  const title = JSON.parse(readFileSync(join(root, 'layouts/current-track-title.json'), 'utf8'));
  const header = { key: 'title', type: 'text', rect: [16, 10, 136, 24], font: { size: 16, weight: 600 }, alignment: 'left' };
  assert.deepEqual(info.items.find(item => item.key === 'title'), header);
  assert.deepEqual(title.items.find(item => item.key === 'title'), header);
  assert.deepEqual(info.items.find(item => item.key === 'icon'), { key: 'icon', type: 'pixmap', rect: [16, 40, 48, 48] });
  for (const key of ['value', 'time']) {
    const text = info.items.find(item => item.key === key);
    assert.equal(text.alignment, 'right');
    assert.ok(text.rect[0] >= 16 + 48);
  }
  assert.ok(title.items.every(item => item.type === 'text'));
  assert.equal(volume.Encoder.TriggerDescription.Touch, 'Mute');
  const ko = JSON.parse(readFileSync(join(root, 'ko.json'), 'utf8'));
  assert.equal(ko[dial.UUID].Name, '현재 곡 다이얼');
  assert.equal(ko[volume.UUID].Encoder.TriggerDescription.Touch, '음소거');
  const art = JSON.parse(readFileSync(join(root, 'layouts/current-track-artwork.json'), 'utf8'));
  assert.deepEqual(art.items.find(item => item.key === 'artwork').rect, [0, 0, 200, 100]);
  assert.deepEqual(art.items.find(item => item.key === 'fallback').rect, [50, 0, 100, 100]);
  const name = art.items.find(item => item.key === 'songName');
  assert.equal(name.enabled, false);
  assert.equal(name.background, 'transparent');
  assert.ok(name.zOrder > art.items[0].zOrder, 'song name overlays the artwork');
  assert.deepEqual(art.items.find(item => item.key === 'songTitleAbove').rect, [0, 48, 200, 26]);
  assert.deepEqual(art.items.find(item => item.key === 'songArtist').rect, [0, 74, 200, 26]);
});

test('marquee scrolls long titles and artists leftwards and preserves Unicode graphemes',()=>{
  const title='가나다라마바사아자차카타파하';
  assert.equal(marquee('짧은 노래',1000,1000),'짧은 노래');
  assert.equal(marquee(title,1000,1000),title.slice(0,11));
  assert.equal(marquee(title,1000,1000+4*380),title.slice(1,12));
  assert.equal(marquee('한글🇰🇷이모지🙂문자열길어요',1000,1000).includes('�'),false);
});

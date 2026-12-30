import { model, visible } from './playlist-inspection.mjs';

// Use Music's own components and the commands it supplied for this song.
// Never synthesize an edit or send a command object across the bridge.
const navigation = 'ytmusic-menu-navigation-item-renderer';
const option = 'ytmusic-playlist-add-to-option-renderer';
const service = 'ytmusic-menu-service-item-renderer';
const single = rows => rows?.length === 1 ? rows[0] : undefined;

function onlyCommand(endpoint, key) {
  return endpoint?.[key] && Object.keys(endpoint).every(field => field === key || field === 'clickTrackingParams');
}

function mount(owner, tag, data) {
  if (!owner.isConnected || !customElements.get(tag)) return;
  const node = document.createElement(tag);
  node.hidden = true;
  owner.append(node);
  try {
    node.data = data;
    if (model(node) === data) return node;
  } catch { /* Unsupported renderer. */ }
  node.remove();
}

function saveMenu(owner, videoId) {
  const items = model(owner)?.items;
  if (!Array.isArray(items)) return;
  const entry = single(items.map(item => item?.menuNavigationItemRenderer)
    .filter(row => row?.navigationEndpoint?.addToPlaylistEndpoint));
  if (onlyCommand(entry?.navigationEndpoint, 'addToPlaylistEndpoint') &&
      entry.navigationEndpoint.addToPlaylistEndpoint.videoId === videoId) return entry;
}

function destination(rows, { id, videoId }) {
  if (!Array.isArray(rows)) return;
  const data = single(rows.map(row => row?.playlistAddToOptionRenderer).filter(row => row?.playlistId === id));
  if (!onlyCommand(data?.addToPlaylistServiceEndpoint, 'playlistEditEndpoint')) return;
  const edit = data.addToPlaylistServiceEndpoint.playlistEditEndpoint;
  if (!Array.isArray(edit.actions)) return;
  const action = single(edit?.actions);
  if (data.isEditable === false || edit.playlistId !== id || action?.action !== 'ACTION_ADD_VIDEO' ||
      action.removedVideoId != null || action.setVideoId != null ||
      action.addedVideoId !== videoId || action.dedupeOption !== 'DEDUPE_OPTION_CHECK') return;
  return data;
}

async function readChooser(trigger, request, waitFor) {
  const owner = trigger.closest('ytmusic-menu-renderer');
  if (!owner) return;
  const item = saveMenu(owner, request.videoId);
  const node = item && mount(owner, navigation, item);
  if (!node) return;
  let rows;
  try {
    // Only intercept our own lookup. No existing menu or user event is modified.
    node.addEventListener('yt-action', event => {
      if (event.detail?.actionName !== 'yt-open-popup-action') return;
      event.stopPropagation();
      const popup = event.detail.args?.[0]?.openPopupAction?.popup;
      rows = rows === undefined ? popup?.addToPlaylistRenderer?.playlists ?? null : null;
    });
    const link = node.querySelector('#navigation-endpoint');
    if (!link) return;
    link.click();
    await waitFor(() => rows);
  } finally { node.remove(); }
  return { owner, item, rows };
}

// undefined means no lookup was issued. Once issued, never click the
// visible trigger as a retry, even if Music returned an unusable popup.
export async function coveredPlaylists(trigger, request, waitFor) {
  const lookup = await readChooser(trigger, request, waitFor);
  if (!lookup) return;
  const { owner, item, rows } = lookup;
  return owner.isConnected && saveMenu(owner, request.videoId) === item && Array.isArray(rows) ? rows : null;
}

export async function coveredSave(trigger, request, waitFor) {
  if (!customElements.get(option)) return;
  const lookup = await readChooser(trigger, request, waitFor);
  if (!lookup) return;
  const { owner, item, rows } = lookup;
  const data = destination(rows, request);
  if (!data) return;
  const name = data.title?.simpleText || data.title?.runs?.map(run => run.text).join('');
  if (typeof name !== 'string' || !name.trim()) return;
  return { name, data, owner, tag: option, valid: () => owner.isConnected &&
    saveMenu(owner, request.videoId) === item && destination(rows, request) === data };
}

export function coveredRemoval(trigger, matches) {
  const owner = trigger.closest('ytmusic-menu-renderer');
  if (!owner || !customElements.get(service)) return;
  const command = () => {
    const items = model(owner)?.items;
    if (!Array.isArray(items)) return;
    return single(items.map(item => item?.menuServiceItemRenderer).filter(row =>
      onlyCommand(row?.serviceEndpoint, 'playlistEditEndpoint') && matches(row.serviceEndpoint)));
  };
  const data = command();
  const title = single(visible(document, 'ytmusic-responsive-header-renderer .title'));
  if (data) return { name: title?.textContent.trim(), data, owner, tag: service,
    valid: () => owner.isConnected && command() === data };
}

export function dispatchCovered({ owner, tag, data, valid }) {
  const node = mount(owner, tag, data);
  if (!node) return false;
  try {
    const button = tag === option ? single(node.querySelectorAll('button')) : node;
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true' || !valid()) return false;
    button.click();
    return true;
  } finally { node.remove(); }
}

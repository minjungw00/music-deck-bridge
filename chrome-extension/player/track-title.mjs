import { songLabels, songTitle } from './dom.mjs';
import { queueRow } from './site.mjs';

function normalizedTitle(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

// Music can include a featured artist in its queue and bar while the
// player omits that credit. Keep the full title for the final input check.
function hasFeaturedCredit(playerTitle, queueTitle, bar) {
  return queueTitle.startsWith(playerTitle) &&
    /^ ?\((?:feat\.?|ft\.?|featuring) [^()\s][^()]*\)$/i.test(queueTitle.slice(playerTitle.length)) &&
    songTitle(bar, true) === queueTitle;
}

// A Music queue label may include a prefix omitted by both player sources.
// A suffix match alone cannot distinguish different recordings of a song.
function hasQueuePrefix(video, details, row, playerTitle, queueTitle, bar) {
  if (!row || !queueTitle.endsWith(' - ' + playerTitle) || songTitle(bar, true) !== queueTitle ||
      row.navigationEndpoint?.watchEndpoint?.videoId !== row.videoId) return false;
  const artist = normalizedTitle(details.author);
  const credit = row.longBylineText?.runs?.[0];
  return Boolean(artist) && artist === normalizedTitle(video.author) && artist === songLabels(bar).artist &&
    artist === normalizedTitle(credit?.text) && /^UC[\w-]{22}$/.test(details.channelId) &&
    credit.navigationEndpoint?.browseEndpoint?.browseId === details.channelId;
}

// The index can lag, and the same video can occur more than once. All
// matching titles must agree, even if the selected row already matched.
function readQueueTitle(items, videoId, index) {
  let queueTitle = '';
  let selected;
  const rows = Array.isArray(items) ? items : Object.values(items ?? {});
  for (let position = 0; position < rows.length; position++) {
    const item = rows[position];
    const row = queueRow(item) ?? item;
    if (row?.videoId !== videoId) continue;
    const title = row.title;
    const value = Array.isArray(title?.runs) ? title.runs.map(run => run?.text).join('') : title?.simpleText ?? title;
    const label = normalizedTitle(value);
    if (!label) continue;
    if (queueTitle && queueTitle !== label) return null;
    if (position === index) selected = row;
    queueTitle = label;
  }
  return { title: queueTitle, selected };
}

// An empty string allows cached evidence for this ID. A conflict (null)
// revokes it. Keep the full bar title for the last check before input.
export function currentTitle({ video, response, items, videoId, bar, index }) {
  if (!videoId) return '';
  const details = response?.videoDetails;
  const videoTitle = normalizedTitle(video?.title);
  const responseTitle = details?.videoId === videoId ? normalizedTitle(details.title) : '';
  if (videoTitle && responseTitle && videoTitle !== responseTitle) return null;

  const queue = readQueueTitle(items, videoId, index);
  if (!queue) return null;
  const playerTitle = videoTitle || responseTitle;
  const title = (queue.title || playerTitle).slice(0, 256);
  if (!queue.title || !playerTitle || queue.title === playerTitle) return title;
  if (details?.videoId && details.videoId !== videoId) return null;

  if (hasFeaturedCredit(playerTitle, queue.title, bar)) return title;
  if (videoTitle && responseTitle && hasQueuePrefix(video, details, queue.selected, playerTitle, queue.title, bar)) return title;
  return null;
}

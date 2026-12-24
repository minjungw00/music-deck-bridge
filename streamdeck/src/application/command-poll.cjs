'use strict';
// Both channels use the same long poll lifetime. The owner registers the
// poll before starting it, so even an immediate disconnect can release it.
function createCommandPoll(channel, detach, { setTimeout, clearTimeout }) {
  let timer;
  let complete = false;
  function finish() {
    if (complete) return false;
    complete = true;
    clearTimeout(timer);
    detach();
    return true;
  }
  function reply(message, status = 200) {
    if (finish()) channel.reply(message, status);
  }
  function start() {
    // Keep idle polls below the MV3 service worker request lifetime.
    timer = setTimeout(() => reply({ commands: [] }), 12000);
    channel.onClose(finish);
  }
  return { reply, start };
}
module.exports = { createCommandPoll };

'use strict';
const { validFeedbackSeconds, defaultSeconds, validStep, configuredStep } =
  require('../../io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/volume-settings.js');

function volumeFeedbackDuration(settings) {
  return Math.round((validFeedbackSeconds(settings?.volumeFeedbackSeconds) ?? defaultSeconds) * 1000);
}

module.exports = { validStep, configuredStep, validFeedbackSeconds, volumeFeedbackDuration };

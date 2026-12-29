'use strict';
(function (root) {
  const defaultStep = 4, defaultSeconds = 2;
  const minStep = 1, maxStep = 5;

  function validStep(value) {
    const step = Number(value);
    return Number.isInteger(step) && step >= minStep && step <= maxStep ? step : null;
  }

  // The editor rejects invalid input. Existing profiles historically
  // clamp integer steps outside the range when a key or dial is used.
  function configuredStep(value) {
    const step = Number(value);
    return Number.isInteger(step) ? Math.max(minStep, Math.min(maxStep, step)) : defaultStep;
  }

  function validFeedbackSeconds(value) {
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds >= 0 && seconds <= 3 ? Math.round(seconds * 10) / 10 : null;
  }

  const api = Object.freeze({ defaultStep, defaultSeconds, validStep, configuredStep, validFeedbackSeconds });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckVolumeSettings = api;
})(globalThis);

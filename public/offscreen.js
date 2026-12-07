/* global chrome */

const ALLOWED_SOUNDS = new Set([
  'sounds/wakeup_notification.mp3',
  'sounds/snooze.m4a',
]);

function playSound(path) {
  if (!ALLOWED_SOUNDS.has(path)) {
    console.warn('Blocked disallowed offscreen audio path:', path);
    return false;
  }

  try {
    const audio = new Audio(chrome.runtime.getURL(path));
    audio.volume = 0.5;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(err => console.warn('Audio play failed:', err));
    }
    return true;
  } catch (err) {
    console.warn('Audio init failed:', err);
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender && chrome.runtime && chrome.runtime.id && sender.id !== chrome.runtime.id) {
    return;
  }

  if (!message || message.target !== 'offscreen') {
    return;
  }

  if (message.action === 'playSound' && typeof message.sound === 'string') {
    const ok = playSound(message.sound);
    sendResponse({ ok });
  }
});

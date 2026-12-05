/* global chrome */

function playSound(path) {
  try {
    const audio = new Audio(chrome.runtime.getURL(path));
    audio.volume = 0.5;
    audio.play().catch(err => console.warn('Audio play failed:', err));
  } catch (err) {
    console.warn('Audio init failed:', err);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target !== 'offscreen') {
    return;
  }

  if (message.action === 'playSound' && typeof message.sound === 'string') {
    playSound(message.sound);
    sendResponse({ ok: true });
  }
});


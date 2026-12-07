// @flow
import { getSettings } from './settings';

/* global chrome */

export const SOUND_TAB_SNOOZE1 = 'sounds/snooze.m4a';
export const SOUND_NOTIFICATION = 'sounds/wakeup_notification.mp3';

let playSoundEffects = false;

if (
  typeof window !== 'undefined' &&
  typeof chrome !== 'undefined' &&
  chrome &&
  chrome.storage &&
  chrome.storage.local
) {
  getSettings()
    .then(settings => {
      playSoundEffects = Boolean(settings.playSoundEffects);
    })
    .catch(() => {});
}

export function loadAudio(sound: string): HTMLAudioElement {
  const audio = new window.Audio();
  audio.src = sound;
  audio.preload = 'auto';
  audio.volume = 0.5;

  return audio;
}

export function loadSoundEffect(sound: string): ?HTMLAudioElement {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
    return null;
  }
  if (playSoundEffects) {
    return loadAudio(sound);
  }
  return null;
}

export function playAudio(sound: string) {
  if (playSoundEffects && typeof window !== 'undefined' && typeof window.Audio === 'function') {
    try {
      const playPromise = loadAudio(sound).play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(err =>
          console.warn('Error playing snooze sound:', err)
        );
      }
    } catch (err) {
      console.error('Error playing snooze sound:', err);
    }
  }
}

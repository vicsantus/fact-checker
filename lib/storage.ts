import { storage } from 'wxt/utils/storage';
import type { Settings } from './providers';

// Keys stay in local storage only: sync would copy them to the browser account.
export const settings = storage.defineItem<Settings>('local:settings', {
  fallback: { lang: 'auto', provider: 'gemini', keys: {}, models: {} },
});

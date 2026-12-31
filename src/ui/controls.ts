import type { Settings } from '../core/types';
/** macOS mutes the trackpad while keys are held, so Mac laptops default to keyboard attack + aim assist. */
export const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) && !(navigator.maxTouchPoints > 1);
export const trackpadOn = (s: Settings): boolean => s.trackpad ?? isMac();
/** live choice, read by HUD labels; Game keeps it in step with the settings */
export const controls = { trackpad: isMac() };
export const keyLabel = (k: string): string => !controls.trackpad ? k : k === 'Left mouse' ? 'J' : k === 'Right mouse' ? 'K' : k === 'Shift' ? 'L' : k;

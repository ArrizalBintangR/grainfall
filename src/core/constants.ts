/** World unit = 1 sand cell = 1 "big pixel". Y grows DOWN. All sim times are in ticks (60/s). */
export const TICK_RATE = 60;
export const DT_MS = 1000 / 60;
export const WORLD_W = 1024;
export const WORLD_H = 640;
export const CHUNK = 32;
export const CHUNKS_X = WORLD_W / CHUNK;
export const CHUNKS_Y = WORLD_H / CHUNK;
/** Visible area in world units (renderer may upscale freely; width may flex with aspect ratio). */
export const VIEW_W = 384;
export const VIEW_H = 216;
/** Coarse navigation cell size (flow fields, GOAP travel, gen rooms). */
export const NAV = 8;
export const NAV_W = WORLD_W / NAV;
export const NAV_H = WORLD_H / NAV;
/** Player hitbox. Corridors must be >= 26 high and >= 16 wide. */
export const PLAYER_W = 8;
export const PLAYER_H = 18;
/** Jump reach guarantee for level gen: base jump clears 44 units up, 80 across. */
export const JUMP_REACH_Y = 44;
export const JUMP_REACH_X = 80;
export const FLOORS = 9;          // boss on 3, 6, 9
/** Rewind history: one snapshot every HISTORY_STEP ticks, HISTORY_MAX entries. */
export const HISTORY_STEP = 3;
export const HISTORY_MAX = 120;   // 6 s
/** Ticks before the hourglass starts pouring sand from the ceiling. */
export const SANDFALL_TICKS = 60 * 150;

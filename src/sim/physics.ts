import type { Body, IWorld } from '../core/types';
/** STUB — owner: SIM. Moves body by vx,vy with sub-stepped collision against the grid; auto step-up ≤ `step` cells; sets ground/wall/liquid; unsticks bodies buried by sand (pushes up). */
export function moveBody(w: IWorld, b: Body, o?: { step?: number; planks?: boolean; bounce?: number; ghost?: boolean }): { hitX: boolean; hitY: boolean; impact: number } { throw new Error('stub'); }
export function overlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean { throw new Error('stub'); }

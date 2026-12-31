import type { ItemDef } from '../core/types';
/** STUB — owner: UI/META. */
export const ITEMS: ItemDef[] = [];
export const itemById = (id: string): ItemDef | undefined => ITEMS.find((i) => i.id === id);

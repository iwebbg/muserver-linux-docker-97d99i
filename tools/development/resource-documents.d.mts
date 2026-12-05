import type { ItemDefinition } from "../../services/dataserver/src/items/catalog.ts";
export function itemDocument(definitions: ReadonlyMap<number, Readonly<ItemDefinition>>): {
  _comment: string;
  items: readonly unknown[];
};
export function shopDocument(
  text: string,
  id: number,
  definitions: ReadonlyMap<number, Readonly<ItemDefinition>>,
): { _comment: string; items: readonly unknown[] };
export function eventBagDocument(
  text: string,
  name: string,
  definitions: ReadonlyMap<number, Readonly<ItemDefinition>>,
): { _comment: string; items: readonly unknown[] };

export function skillDocument(text: string): { _comment: string; skills: readonly unknown[] };

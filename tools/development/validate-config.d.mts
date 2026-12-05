export function validateConfiguration(
  directory?: string,
): Promise<{
  items: number;
  shops: number;
  shopEntries: number;
  eventBags: number;
  eventBagEntries: number;
  eventDropsActive: boolean;
}>;

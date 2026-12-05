export function validateConfiguration(directory?: string): Promise<{
  skills: number;
  items: number;
  shops: number;
  shopEntries: number;
  eventBags: number;
  eventBagEntries: number;
  eventDropsActive: boolean;
}>;

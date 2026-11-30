/**
 * BMSIT Peer Marketplace - Fresh Start & Purge Utility
 * Ensures old discarded test listing IDs from previous debugging
 * are excluded while allowing all student accounts, new listings,
 * and wanted requests to function normally across the platform.
 */

export const LEGACY_PURGED_PRODUCT_IDS: string[] = [
  'dc2d3ab3-8fe4-4d74-8da9-cac3c362c720',
  'cdc341fc-c15c-4ac7-ade2-e5ebdc39ad2b',
  'a85e0bae-bd20-405e-bca5-847852a3649c',
];

/**
 * Checks if a product ID matches one of the old discarded test items.
 */
export function isItemPurged(id?: string): boolean {
  if (!id) return false;
  return LEGACY_PURGED_PRODUCT_IDS.includes(id);
}

/**
 * Wipes legacy localStorage versions across all devices.
 */
export function purgeLegacyStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      // Remove any marketplace keys from older versions (v1, v2, v3, v4)
      if (key && key.startsWith('marketplace_bmsit_') && !key.endsWith('_v5')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
  } catch (err) {
    console.warn('Storage purge warning:', err);
  }
}

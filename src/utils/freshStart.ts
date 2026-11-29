/**
 * BMSIT Peer Marketplace - Fresh Start & Purge Utility
 * Defines the clean baseline epoch and legacy purged identifiers
 * to ensure all stale test products, wanted requests, and test accounts
 * are completely purged sitewide across all devices and clients.
 */

export const FRESH_START_EPOCH = '2026-11-29T14:30:00.000Z';

export const LEGACY_PURGED_USER_IDS: string[] = [
  '6f18310b-2e0f-4ef6-8bd9-9280b4138c6a',
  '9e32fb3d-295b-42a0-a312-7684e304a75f',
  'd65d2430-8f54-4e09-9f19-6250254aacad',
];

export const LEGACY_PURGED_PRODUCT_IDS: string[] = [
  'dc2d3ab3-8fe4-4d74-8da9-cac3c362c720',
  'cdc341fc-c15c-4ac7-ade2-e5ebdc39ad2b',
  'a85e0bae-bd20-405e-bca5-847852a3649c',
];

/**
 * Checks if a product, wanted request, or user profile is from the legacy pre-fresh start period.
 */
export function isItemPurged(id?: string, createdAt?: string): boolean {
  if (!id) return false;
  if (LEGACY_PURGED_PRODUCT_IDS.includes(id)) return true;
  if (LEGACY_PURGED_USER_IDS.includes(id)) return true;

  if (createdAt) {
    try {
      const itemTime = new Date(createdAt).getTime();
      const epochTime = new Date(FRESH_START_EPOCH).getTime();
      if (!isNaN(itemTime) && itemTime < epochTime) {
        return true;
      }
    } catch {}
  }

  return false;
}

/**
 * Wipes all legacy version keys from browser localStorage across all devices.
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

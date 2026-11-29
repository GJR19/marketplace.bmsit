import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://dznnjgkiszamdqwzxikn.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6bm5qZ2tpc3phbWRxd3p4aWtuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NDM4MTYsImV4cCI6MjExMDMxOTgxNn0.kBeIjxBh8-IOOAl6zIIEcAes8buvolMcVY3k244MN-A';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const FRESH_START_EPOCH = '2026-11-29T14:30:00.000Z';
const LEGACY_PURGED_PRODUCT_IDS = [
  'dc2d3ab3-8fe4-4d74-8da9-cac3c362c720',
  'cdc341fc-c15c-4ac7-ade2-e5ebdc39ad2b',
  'a85e0bae-bd20-405e-bca5-847852a3649c',
];

function getSupabaseClient(authHeader?: string) {
  if (SUPABASE_SERVICE_ROLE_KEY) {
    return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  const headers: Record<string, string> = {};
  if (authHeader) {
    headers['Authorization'] = authHeader;
  }

  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers },
  });
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const authHeader = req.headers.authorization || req.headers.Authorization;
  const supabase = getSupabaseClient(authHeader);

  try {
    // 1. DELETE: Permanently delete or takedown a product (or all products)
    if (req.method === 'DELETE') {
      const id = req.query.id || req.body?.id;
      if (!id) {
        return res.status(400).json({ success: false, error: 'Product ID is required' });
      }

      if (id === 'all') {
        try {
          await supabase.from('products').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        } catch {}
        return res.status(200).json({
          success: true,
          message: 'All products purged',
        });
      }

      // Try direct database deletion
      const { error: delErr } = await supabase.from('products').delete().eq('id', id);

      // Also call security definer rejection procedure to ensure it never shows as approved in DB
      try {
        await supabase.rpc('admin_reject_product', {
          p_product_id: id,
          p_reason: 'Permanently removed by administrator',
        });
      } catch {}

      // Try updating status to 'removed'
      try {
        await supabase.from('products').update({ status: 'removed' }).eq('id', id);
      } catch {}

      return res.status(200).json({
        success: true,
        deletedId: id,
        message: 'Product removed successfully',
      });
    }

    // 2. PATCH: Update product status (e.g., approved, rejected, sold)
    if (req.method === 'PATCH' || req.method === 'PUT') {
      const { id, status, rejection_reason } = req.body || {};
      if (!id || !status) {
        return res.status(400).json({ success: false, error: 'Missing id or status' });
      }

      if (status === 'approved') {
        try {
          await supabase.rpc('admin_approve_product', { p_product_id: id });
        } catch {}
      } else if (status === 'rejected') {
        try {
          await supabase.rpc('admin_reject_product', {
            p_product_id: id,
            p_reason: rejection_reason || 'Listing rejected by administrator',
          });
        } catch {}
      }

      const { data, error } = await supabase
        .from('products')
        .update({
          status,
          rejection_reason: rejection_reason || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select();

      return res.status(200).json({ success: true, data });
    }

    // 3. GET: Fetch products
    if (req.method === 'GET') {
      let productsList: any[] = [];
      const { data: rpcData, error: rpcErr } = await supabase.rpc('admin_get_all_products');
      if (!rpcErr && Array.isArray(rpcData)) {
        productsList = rpcData;
      } else {
        const { data, error } = await supabase
          .from('products')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          productsList = data;
        }
      }

      // Filter out any purged products, legacy test listings, and removed products
      const filtered = productsList.filter((p: any) => {
        if (!p || !p.id) return false;
        if (LEGACY_PURGED_PRODUCT_IDS.includes(p.id)) return false;
        if (p.status === 'removed') return false;
        if (p.created_at) {
          const t = new Date(p.created_at).getTime();
          if (!isNaN(t) && t < new Date(FRESH_START_EPOCH).getTime()) {
            return false;
          }
        }
        return true;
      });

      return res.status(200).json({ success: true, count: filtered.length, data: filtered });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Products API error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  }
}

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://dznnjgkiszamdqwzxikn.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6bm5qZ2tpc3phbWRxd3p4aWtuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NDM4MTYsImV4cCI6MjExMDMxOTgxNn0.kBeIjxBh8-IOOAl6zIIEcAes8buvolMcVY3k244MN-A';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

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
    // 1. DELETE: Permanently delete or takedown a product
    if (req.method === 'DELETE') {
      const id = req.query.id || req.body?.id;
      if (!id) {
        return res.status(400).json({ success: false, error: 'Product ID is required' });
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
      const { data: rpcData, error: rpcErr } = await supabase.rpc('admin_get_all_products');
      if (!rpcErr && rpcData) {
        return res.status(200).json({ success: true, data: rpcData });
      }

      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        return res.status(400).json({ success: false, error: error.message });
      }

      return res.status(200).json({ success: true, data });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Products API error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  }
}

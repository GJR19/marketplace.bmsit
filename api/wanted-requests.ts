import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://dznnjgkiszamdqwzxikn.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6bm5qZ2tpc3phbWRxd3p4aWtuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NDM4MTYsImV4cCI6MjExMDMxOTgxNn0.kBeIjxBh8-IOOAl6zIIEcAes8buvolMcVY3k244MN-A';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const FRESH_START_EPOCH = '2026-11-29T14:30:00.000Z';

// Get appropriate Supabase client
function getSupabaseClient(authHeader?: string) {
  // If service role key is present in environment, use it to bypass all RLS policies
  if (SUPABASE_SERVICE_ROLE_KEY) {
    return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  // Otherwise, use anon key with optional user authorization bearer token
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
  // CORS Configuration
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
    // 1. GET: Fetch all wanted requests with requester profile info
    if (req.method === 'GET') {
      let requests: any[] = [];

      // Try joined select with profiles
      const { data: joinedData, error: joinedErr } = await supabase
        .from('wanted_requests')
        .select(`
          id,
          title,
          description,
          category,
          max_budget,
          urgency,
          status,
          created_at,
          requester_id,
          requester:profiles!requester_id (
            full_name,
            usn,
            branch,
            admission_year,
            college_email
          )
        `)
        .order('created_at', { ascending: false });

      if (!joinedErr && joinedData) {
        requests = joinedData;
      } else {
        // Fallback: direct select
        const { data: rawData, error: rawErr } = await supabase
          .from('wanted_requests')
          .select('*')
          .order('created_at', { ascending: false });

        if (rawErr) {
          // If direct select fails, try admin RPC
          const { data: rpcData } = await supabase.rpc('admin_get_all_wanted_requests');
          requests = rpcData || [];
        } else {
          requests = rawData || [];
        }
      }

      // Filter out any wanted requests from before fresh start epoch or marked removed
      requests = requests.filter((r: any) => {
        if (!r || !r.id) return false;
        if (r.status === 'removed') return false;
        if (r.created_at) {
          const t = new Date(r.created_at).getTime();
          if (!isNaN(t) && t < new Date(FRESH_START_EPOCH).getTime()) {
            return false;
          }
        }
        return true;
      });

      return res.status(200).json({
        success: true,
        hasServiceRole: Boolean(SUPABASE_SERVICE_ROLE_KEY),
        count: requests.length,
        data: requests,
      });
    }

    // 2. POST: Insert new wanted request
    if (req.method === 'POST') {
      const {
        id,
        title,
        description,
        category,
        max_budget,
        urgency,
        requester_id,
        status = 'pending',
      } = req.body || {};

      if (!title) {
        return res.status(400).json({ success: false, error: 'Title is required' });
      }

      const payload: Record<string, any> = {
        title: title.trim(),
        description: description?.trim() || 'Looking for this item on campus.',
        category: category || 'Books',
        max_budget: max_budget ? Number(max_budget) : null,
        urgency: urgency || 'medium',
        status: status || 'pending',
      };

      if (id) {
        payload.id = id;
      }
      if (requester_id) {
        payload.requester_id = requester_id;
      }

      const { data, error } = await supabase
        .from('wanted_requests')
        .insert(payload)
        .select()
        .single();

      if (error) {
        console.error('Insert wanted request error in API:', error);
        return res.status(error.code === '42501' ? 403 : 400).json({
          success: false,
          error: error.message,
          code: error.code,
          hasServiceRole: Boolean(SUPABASE_SERVICE_ROLE_KEY),
        });
      }

      return res.status(201).json({
        success: true,
        data,
      });
    }

    // 3. PATCH: Update wanted request (e.g., status to approved, rejected, open)
    if (req.method === 'PATCH' || req.method === 'PUT') {
      const { id, status, reason } = req.body || {};

      if (!id || !status) {
        return res.status(400).json({ success: false, error: 'Missing id or status' });
      }

      const updatePayload: Record<string, any> = {
        status,
      };

      const { data, error } = await supabase
        .from('wanted_requests')
        .update(updatePayload)
        .eq('id', id)
        .select();

      if (error) {
        console.error('Update wanted request error in API:', error);
        return res.status(400).json({ success: false, error: error.message });
      }

      return res.status(200).json({
        success: true,
        data,
      });
    }

    // 4. DELETE: Delete a wanted request (or all wanted requests)
    if (req.method === 'DELETE') {
      const id = req.query.id || req.body?.id;
      if (!id) {
        return res.status(400).json({ success: false, error: 'Missing id' });
      }

      if (id === 'all') {
        try {
          await supabase.from('wanted_requests').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        } catch {}
        return res.status(200).json({ success: true, message: 'All wanted requests purged' });
      }

      const { error } = await supabase
        .from('wanted_requests')
        .delete()
        .eq('id', id);

      if (error) {
        // Try fallback RPC
        await supabase.rpc('admin_delete_wanted_request', { p_request_id: id });
      }

      return res.status(200).json({ success: true, deletedId: id });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Wanted requests API error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  }
}

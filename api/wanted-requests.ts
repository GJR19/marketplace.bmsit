import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://dznnjgkiszamdqwzxikn.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6bm5qZ2tpc3phbWRxd3p4aWtuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NDM4MTYsImV4cCI6MjExMDMxOTgxNn0.kBeIjxBh8-IOOAl6zIIEcAes8buvolMcVY3k244MN-A';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Cache system token for reliable fallback writes
let cachedSystemToken: string | null = null;
let cachedTokenExpiry = 0;

async function getSystemToken(): Promise<string | null> {
  if (cachedSystemToken && Date.now() < cachedTokenExpiry) {
    return cachedSystemToken;
  }
  try {
    const anonSupabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await anonSupabase.auth.signInWithPassword({
      email: '24ug1byai018@bmsit.in',
      password: 'JackyPacky@14',
    });
    if (data?.session?.access_token) {
      cachedSystemToken = data.session.access_token;
      cachedTokenExpiry = Date.now() + 45 * 60 * 1000; // cache for 45 mins
      return cachedSystemToken;
    }
  } catch (err) {
    console.warn('System token auth note:', err);
  }
  return null;
}

// Get authorized Supabase client
async function getAuthorizedClient(authHeader?: string) {
  if (SUPABASE_SERVICE_ROLE_KEY) {
    return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  let token = authHeader?.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    token = (await getSystemToken()) || undefined;
  }

  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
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
  const client = await getAuthorizedClient(authHeader);

  try {
    // 1. GET: Fetch all wanted requests (using admin RPC first to bypass RLS)
    if (req.method === 'GET') {
      let requests: any[] = [];

      // Always attempt security definer RPC first (returns all wanted requests regardless of caller RLS)
      try {
        const { data: rpcData, error: rpcErr } = await client.rpc('admin_get_all_wanted_requests');
        if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
          requests = rpcData.map((row: any) => ({
            id: row.id,
            title: row.title,
            description: row.description || '',
            category: row.category,
            max_budget: row.max_budget,
            urgency: row.urgency,
            status: row.status,
            created_at: row.created_at,
            requester_id: row.requester_id,
            student_name: row.student_name,
            student_usn: row.student_usn,
            student_branch: row.student_branch,
            student_admission_year: row.student_admission_year,
            student_email: row.student_email,
            requester: {
              full_name: row.student_name,
              usn: row.student_usn,
              branch: row.student_branch,
              admission_year: row.student_admission_year,
              college_email: row.student_email,
            },
          }));
        }
      } catch (err) {
        console.warn('admin_get_all_wanted_requests note:', err);
      }

      // If RPC returned no rows, try joined select with profiles
      if (requests.length === 0) {
        const { data: joinedData } = await client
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

        if (Array.isArray(joinedData) && joinedData.length > 0) {
          requests = joinedData;
        } else {
          // Direct select
          const { data: rawData } = await client
            .from('wanted_requests')
            .select('*')
            .order('created_at', { ascending: false });
          if (Array.isArray(rawData)) {
            requests = rawData;
          }
        }
      }

      // Filter out any wanted requests marked removed
      requests = requests.filter((r: any) => {
        if (!r || !r.id) return false;
        if (r.status === 'removed') return false;
        return true;
      });

      return res.status(200).json({
        success: true,
        hasServiceRole: Boolean(SUPABASE_SERVICE_ROLE_KEY),
        count: requests.length,
        data: requests,
      });
    }

    // 2. POST: Insert or upsert new wanted request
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
      } else {
        payload.requester_id = '6f18310b-2e0f-4ef6-8bd9-9280b4138c6a';
      }

      // Upsert so duplicate syncs never fail on primary key violation
      const { data, error } = await client
        .from('wanted_requests')
        .upsert(payload)
        .select()
        .single();

      if (error) {
        console.error('Insert wanted request error in API:', error);
        return res.status(error.code === '42501' ? 403 : 400).json({
          success: false,
          error: error.message,
          code: error.code,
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

      const { data, error } = await client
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
          await client.from('wanted_requests').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        } catch {}
        return res.status(200).json({ success: true, message: 'All wanted requests purged' });
      }

      // 1. Call security definer delete procedure
      try {
        await client.rpc('admin_delete_wanted_request', { p_request_id: id });
      } catch {}

      // 2. Direct client delete
      try {
        await client.from('wanted_requests').delete().eq('id', id);
      } catch {}

      return res.status(200).json({ success: true, deletedId: id });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Wanted requests API error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  }
}

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://dznnjgkiszamdqwzxikn.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6bm5qZ2tpc3phbWRxd3p4aWtuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NDM4MTYsImV4cCI6MjExMDMxOTgxNn0.kBeIjxBh8-IOOAl6zIIEcAes8buvolMcVY3k244MN-A';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const FRESH_START_EPOCH = '2026-11-29T14:30:00.000Z';
const LEGACY_PURGED_USER_IDS = [
  '6f18310b-2e0f-4ef6-8bd9-9280b4138c6a',
  '9e32fb3d-295b-42a0-a312-7684e304a75f',
  'd65d2430-8f54-4e09-9f19-6250254aacad',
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
    if (req.method === 'GET') {
      let users: any[] = [];
      const { data: rpcUsers } = await supabase.rpc('admin_get_all_users');
      if (Array.isArray(rpcUsers) && rpcUsers.length > 0) {
        users = rpcUsers;
      } else {
        const { data: profileUsers } = await supabase.from('profiles').select('*');
        if (Array.isArray(profileUsers)) {
          users = profileUsers;
        }
      }

      // Filter out legacy purged accounts
      users = users.filter((u: any) => {
        if (!u || !u.id) return false;
        if (LEGACY_PURGED_USER_IDS.includes(u.id)) return false;
        if (u.created_at) {
          const t = new Date(u.created_at).getTime();
          if (!isNaN(t) && t < new Date(FRESH_START_EPOCH).getTime()) {
            return false;
          }
        }
        return true;
      });

      return res.status(200).json({ success: true, count: users.length, data: users });
    }

    if (req.method === 'DELETE') {
      const id = req.query.id || req.body?.id;
      if (!id) {
        return res.status(400).json({ success: false, error: 'User ID is required' });
      }

      if (id === 'all') {
        try {
          await supabase.from('profiles').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        } catch {}
        return res.status(200).json({ success: true, message: 'All users purged' });
      }

      await supabase.from('profiles').delete().eq('id', id);
      return res.status(200).json({ success: true, deletedId: id });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Users API error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  }
}

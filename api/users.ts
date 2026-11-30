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

      // Filter out invalid records
      users = users.filter((u: any) => Boolean(u && u.id));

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

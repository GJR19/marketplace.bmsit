const REDIS_HASH_KEY = 'bmsit:wanted_requests_v1';

interface RedisConfig {
  url: string;
  token: string;
  source: string;
}

/**
 * Resolves Upstash Redis / Vercel KV REST credentials from environment variables.
 * Supports default Upstash (`UPSTASH_REDIS_REST_*`), Vercel KV (`KV_REST_API_*`),
 * and any custom-prefixed Vercel Storage Redis connection (`<PREFIX>_REST_API_*` or `<PREFIX>_REDIS_REST_*`).
 */
function getRedisConfig(): RedisConfig | null {
  const candidates: Array<{ urlKey: string; tokenKey: string }> = [
    { urlKey: 'UPSTASH_REDIS_REST_URL', tokenKey: 'UPSTASH_REDIS_REST_TOKEN' },
    { urlKey: 'KV_REST_API_URL', tokenKey: 'KV_REST_API_TOKEN' },
  ];

  // Auto-discover any custom prefix set when linking Upstash in Vercel Storage
  for (const key of Object.keys(process.env)) {
    if (key.endsWith('_REST_API_URL')) {
      const prefix = key.slice(0, -'_REST_API_URL'.length);
      candidates.push({ urlKey: key, tokenKey: `${prefix}_REST_API_TOKEN` });
    } else if (key.endsWith('_REDIS_REST_URL')) {
      const prefix = key.slice(0, -'_REDIS_REST_URL'.length);
      candidates.push({ urlKey: key, tokenKey: `${prefix}_REDIS_REST_TOKEN` });
    }
  }

  for (const { urlKey, tokenKey } of candidates) {
    const url = process.env[urlKey]?.trim();
    const token = process.env[tokenKey]?.trim();
    if (url && token) {
      return { url: url.replace(/\/+$/, ''), token, source: urlKey };
    }
  }

  return null;
}

async function redisCommand<T = any>(config: RedisConfig, command: (string | number)[]): Promise<T> {
  const res = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Upstash Redis HTTP ${res.status}: ${text || res.statusText}`);
  }

  const json = await res.json();
  if (json?.error) {
    throw new Error(`Upstash Redis error: ${json.error}`);
  }

  return json.result as T;
}

function generateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'wanted-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
}

function normalizeStatus(status?: string): string {
  if (!status || status === 'pending' || status === 'pending_approval') {
    return 'pending_approval';
  }
  if (status === 'approved' || status === 'open') {
    return 'open';
  }
  return status;
}

function parseHashValues(rawResult: any): any[] {
  const items: any[] = [];
  if (!rawResult) return items;

  const tryPush = (rawJson: unknown) => {
    if (typeof rawJson !== 'string') return;
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && parsed.id && parsed.status !== 'removed') {
        items.push(parsed);
      }
    } catch {
      // Skip malformed entry
    }
  };

  if (Array.isArray(rawResult)) {
    // Standard Redis HGETALL flat array: [field1, value1, field2, value2, ...]
    for (let i = 1; i < rawResult.length; i += 2) {
      tryPush(rawResult[i]);
    }
  } else if (typeof rawResult === 'object') {
    for (const val of Object.values(rawResult)) {
      tryPush(val);
    }
  }

  return items.sort((a, b) => {
    const ta = new Date(a.createdAt || a.postedDate || 0).getTime();
    const tb = new Date(b.createdAt || b.postedDate || 0).getTime();
    return tb - ta;
  });
}

function buildWantedRecord(body: any, existing?: any) {
  const nowIso = new Date().toISOString();
  const id = String(body?.id || existing?.id || generateId());
  const rawBudget = body?.maxBudget ?? body?.max_budget ?? existing?.maxBudget;

  return {
    id,
    title: String(body?.title ?? existing?.title ?? '').trim(),
    description:
      String(body?.description ?? existing?.description ?? '').trim() ||
      'Looking for this item on campus.',
    category: String(body?.category ?? existing?.category ?? 'Books'),
    maxBudget: rawBudget !== undefined && rawBudget !== null && rawBudget !== '' ? Number(rawBudget) : undefined,
    studentId: String(body?.studentId ?? body?.requester_id ?? existing?.studentId ?? 'guest'),
    studentName: String(body?.studentName ?? body?.student_name ?? existing?.studentName ?? 'BMSIT Student'),
    studentUSN: String(body?.studentUSN ?? body?.student_usn ?? existing?.studentUSN ?? '1BY24XX000'),
    studentBranch: String(body?.studentBranch ?? body?.student_branch ?? existing?.studentBranch ?? 'Engineering'),
    studentAdmissionYear: Number(
      body?.studentAdmissionYear ?? body?.student_admission_year ?? existing?.studentAdmissionYear ?? 2024
    ),
    status: normalizeStatus(body?.status ?? existing?.status ?? 'pending_approval'),
    postedDate: String(body?.postedDate ?? existing?.postedDate ?? nowIso.split('T')[0]),
    createdAt: String(body?.createdAt ?? existing?.createdAt ?? nowIso),
    responses: Array.isArray(body?.responses)
      ? body.responses
      : Array.isArray(existing?.responses)
      ? existing.responses
      : [],
    ...(body?.rejectionReason || existing?.rejectionReason
      ? { rejectionReason: String(body?.rejectionReason ?? existing?.rejectionReason) }
      : {}),
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const redis = getRedisConfig();

  try {
    // 1. GET: Return all wanted requests from Upstash Redis
    if (req.method === 'GET') {
      if (!redis) {
        return res.status(200).json({
          success: true,
          backend: 'upstash-redis',
          configured: false,
          count: 0,
          data: [],
        });
      }

      const rawHash = await redisCommand(redis, ['HGETALL', REDIS_HASH_KEY]);
      const items = parseHashValues(rawHash);

      return res.status(200).json({
        success: true,
        backend: 'upstash-redis',
        configured: true,
        count: items.length,
        data: items,
      });
    }

    if (!redis) {
      return res.status(503).json({
        success: false,
        backend: 'upstash-redis',
        configured: false,
        error: 'Upstash Redis is not connected in Vercel Storage yet.',
      });
    }

    // 2. POST: Create a new wanted request (idempotent by ID so stale syncs never overwrite moderated status)
    if (req.method === 'POST') {
      const body = req.body || {};
      if (!body.title || !String(body.title).trim()) {
        return res.status(400).json({ success: false, error: 'Title is required' });
      }

      const id = String(body.id || generateId());
      const existingRaw = await redisCommand<string | null>(redis, ['HGET', REDIS_HASH_KEY, id]);
      if (existingRaw) {
        try {
          const existing = JSON.parse(existingRaw);
          return res.status(200).json({
            success: true,
            backend: 'upstash-redis',
            configured: true,
            alreadyExists: true,
            data: existing,
          });
        } catch {
          // Overwrite if corrupted
        }
      }

      const record = buildWantedRecord({ ...body, id });
      await redisCommand(redis, ['HSET', REDIS_HASH_KEY, id, JSON.stringify(record)]);

      return res.status(201).json({
        success: true,
        backend: 'upstash-redis',
        configured: true,
        data: record,
      });
    }

    // 3. PATCH / PUT: Update status (open/rejected/fulfilled/expired) or edit details
    if (req.method === 'PATCH' || req.method === 'PUT') {
      const { id, status, reason, updates, fallbackItem } = req.body || {};
      if (!id) {
        return res.status(400).json({ success: false, error: 'Missing wanted request id' });
      }

      const existingRaw = await redisCommand<string | null>(redis, ['HGET', REDIS_HASH_KEY, String(id)]);
      let existing: any = null;
      if (existingRaw) {
        try {
          existing = JSON.parse(existingRaw);
        } catch {
          existing = null;
        }
      }

      const base = existing || fallbackItem;
      if (!base) {
        return res.status(404).json({ success: false, error: 'Wanted request not found' });
      }

      const merged = buildWantedRecord(
        {
          ...base,
          ...(updates || {}),
          id: String(id),
          ...(status ? { status: normalizeStatus(status) } : {}),
          ...(reason ? { rejectionReason: reason } : {}),
        },
        base
      );

      await redisCommand(redis, ['HSET', REDIS_HASH_KEY, String(id), JSON.stringify(merged)]);

      return res.status(200).json({
        success: true,
        backend: 'upstash-redis',
        configured: true,
        data: merged,
      });
    }

    // 4. DELETE: Remove a wanted request or wipe all wanted requests
    if (req.method === 'DELETE') {
      const id = req.query?.id || req.body?.id;
      if (!id) {
        return res.status(400).json({ success: false, error: 'Missing id' });
      }

      if (String(id) === 'all') {
        await redisCommand(redis, ['DEL', REDIS_HASH_KEY]);
        return res.status(200).json({
          success: true,
          backend: 'upstash-redis',
          configured: true,
          message: 'All wanted requests purged',
        });
      }

      await redisCommand(redis, ['HDEL', REDIS_HASH_KEY, String(id)]);
      return res.status(200).json({
        success: true,
        backend: 'upstash-redis',
        configured: true,
        deletedId: String(id),
      });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Wanted requests Redis API error:', err);
    return res.status(500).json({
      success: false,
      backend: 'upstash-redis',
      error: err.message || 'Server error',
    });
  }
}

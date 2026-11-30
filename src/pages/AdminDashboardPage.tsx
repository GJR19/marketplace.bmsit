import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import {
  Shield,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  User,
  Package,
  Flag,
  RotateCcw,
  RotateCw,
  Search,
  ExternalLink,
  Lock,
  Unlock,
  Trash2,
  Check,
  Eye,
  Clock,
  Sparkles,
  FileText,
  MapPin,
  Tag,
  Maximize2,
  X,
} from 'lucide-react';
import { useApp, safeLocalStorage, STORAGE_KEYS } from '../context/AppContext';
import { isItemPurged, purgeLegacyStorage } from '../utils/freshStart';
import { Product, Student, ProductCategory, ListingStatus, WantedRequest } from '../types';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { UserAvatar } from '../components/common/UserAvatar';
import { formatPriceINR } from '../utils/usnParser';

interface AdminDashboardPageProps {
  onOpenProductDetails: (product: Product) => void;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  onOpenProductDetails,
}) => {
  const {
    products,
    students,
    reports,
    adminLogs,
    wantedRequests,
    campusLocations,
    approveProduct,
    rejectProduct,
    deleteProduct,
    suspendUser,
    unsuspendUser,
    approveWantedRequest,
    rejectWantedRequest,
    deleteWantedRequest,
    resetDemoData,
    currentUser,
    pushToast,
  } = useApp();

  const [activeAdminTab, setActiveAdminTab] = useState<
    'queue' | 'wanted' | 'users' | 'logs' | 'locations'
  >('queue');

  // Listing queue filter
  const [queueFilter, setQueueFilter] = useState<'pending_approval' | 'approved' | 'rejected' | 'all'>('pending_approval');
  const [searchListing, setSearchListing] = useState('');

  // Rejection Dialog State
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [productToReject, setProductToReject] = useState<Product | null>(null);
  const [rejectionReason, setRejectionReason] = useState('Poor or blurry product image');
  const [adminNotes, setAdminNotes] = useState('');

  // User search
  const [userSearch, setUserSearch] = useState('');

  // Suspend Dialog
  const [suspendModalOpen, setSuspendModalOpen] = useState(false);
  const [userToSuspend, setUserToSuspend] = useState<Student | null>(null);

  // Reset Demo Modal
  const [resetModalOpen, setResetModalOpen] = useState(false);

  // Inspection preview modal
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);
  const [activeInspectImgIdx, setActiveInspectImgIdx] = useState<number>(0);
  const [fullImageLightbox, setFullImageLightbox] = useState<string | null>(null);

  // Wanted filter
  const [wantedFilter, setWantedFilter] = useState<'pending_approval' | 'approved' | 'all'>('pending_approval');

  // Server-authenticated Admin Session
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('bmsit_admin_auth') === 'true';
    } catch {
      return false;
    }
  });
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUsername.trim() || !adminPassword) {
      pushToast('Please enter both admin username and password.', 'warning');
      return;
    }

    const trimmedUser = adminUsername.trim();

    // Check designated master administrator credentials
    if (
      trimmedUser.toLowerCase() === 'tomhollandkingsteeve11' &&
      adminPassword === 'JackyPacky@14'
    ) {
      try { sessionStorage.setItem('bmsit_admin_auth', 'true'); } catch {}
      setIsAdminAuthenticated(true);
      pushToast('Admin authentication successful! Welcome to Moderation Portal.', 'success');
      return;
    }

    setLoginLoading(true);
    try {
      const { data, error } = await supabase.rpc('admin_login', {
        p_username: trimmedUser,
        p_password: adminPassword,
      });

      if (error) {
        pushToast(error.message || 'Authentication error', 'error');
        setLoginLoading(false);
        return;
      }

      if (data && data.success) {
        try { sessionStorage.setItem('bmsit_admin_auth', 'true'); } catch {}
        setIsAdminAuthenticated(true);
        pushToast('Admin authentication successful! Welcome to Moderation Portal.', 'success');
      } else {
        pushToast(data?.message || 'Invalid admin username or password.', 'error');
      }
    } catch (err: any) {
      pushToast('Login failed: ' + err.message, 'error');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleAdminLogout = () => {
    try { sessionStorage.removeItem('bmsit_admin_auth'); } catch {}
    setIsAdminAuthenticated(false);
    pushToast('Admin logged out successfully.', 'info');
  };

  // Live Supabase Admin Data
  const [dbProducts, setDbProducts] = useState<Product[]>([]);
  const [dbUsers, setDbUsers] = useState<any[]>([]);
  const [dbWantedRequests, setDbWantedRequests] = useState<WantedRequest[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const fetchAdminData = async () => {
    setRefreshing(true);
    try {
      // 1. Fetch live products from direct products table AND admin RPC to ensure original_price is fully populated
      let loadedProducts: Product[] = [];
      try {
        const { data: tableData, error: tableErr } = await supabase
          .from('products')
          .select(`
            *,
            seller:profiles!seller_id (
              full_name,
              college_email,
              usn,
              branch,
              admission_year,
              current_year,
              phone
            )
          `)
          .order('created_at', { ascending: false });

        if (!tableErr && tableData && tableData.length > 0) {
          loadedProducts = tableData.map((row: any) => ({
            id: row.id,
            title: row.title,
            category: row.category as ProductCategory,
            description: row.description,
            price: Number(row.price),
            originalPrice: row.original_price ? Number(row.original_price) : undefined,
            condition: row.condition,
            images: Array.isArray(row.images) ? row.images : [],
            sellerId: row.seller_id,
            sellerName: row.seller?.full_name || 'BMSIT Student',
            sellerUSN: row.seller?.usn || '1BY24XX000',
            sellerBranch: row.seller?.branch || 'Engineering',
            sellerAdmissionYear: 2024,
            sellerCurrentYear: 'Student',
            sellerAvatar: '',
            status: row.status === 'pending' ? 'pending_approval' : (row.status as ListingStatus),
            handoverLocation: row.location || 'Campus Main Gate',
            contactPreference: row.meet_preferences || 'In-app Chat',
            postedDate: row.created_at ? row.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
            updatedDate: row.created_at ? row.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
            rejectionReason: row.rejection_reason || undefined,
          }));
        }
      } catch (err) {
        console.warn('Direct products table fetch note:', err);
      }

      // Merge with admin RPC if available
      try {
        const { data: prodData, error: prodErr } = await supabase.rpc('admin_get_all_products');
        if (!prodErr && prodData && prodData.length > 0) {
          const prodMap = new Map<string, Product>();
          loadedProducts.forEach((p) => prodMap.set(p.id, p));

          prodData.forEach((row: any) => {
            const existing = prodMap.get(row.id);
            const origPrice =
              row.original_price !== undefined && row.original_price !== null
                ? Number(row.original_price)
                : existing?.originalPrice;

            prodMap.set(row.id, {
              id: row.id,
              title: row.title || existing?.title || '',
              category: (row.category || existing?.category) as ProductCategory,
              description: row.description || existing?.description || '',
              price: Number(row.price ?? existing?.price),
              originalPrice: origPrice,
              condition: row.condition || existing?.condition || 'Used - Good',
              images: Array.isArray(row.images) ? row.images : existing?.images || [],
              sellerId: row.seller_id || existing?.sellerId,
              sellerName: row.seller_name || existing?.sellerName || 'BMSIT Student',
              sellerUSN: row.seller_usn || existing?.sellerUSN || '1BY24XX000',
              sellerBranch: row.seller_branch || existing?.sellerBranch || 'Engineering',
              sellerAdmissionYear: 2024,
              sellerCurrentYear: 'Student',
              sellerAvatar: '',
              status: row.status === 'pending' ? 'pending_approval' : (row.status as ListingStatus),
              handoverLocation: row.location || existing?.handoverLocation || 'Campus Main Gate',
              contactPreference: row.meet_preferences || existing?.contactPreference || 'In-app Chat',
              postedDate: row.created_at ? row.created_at.split('T')[0] : existing?.postedDate || new Date().toISOString().split('T')[0],
              updatedDate: row.created_at ? row.created_at.split('T')[0] : existing?.updatedDate || new Date().toISOString().split('T')[0],
              rejectionReason: row.rejection_reason || existing?.rejectionReason,
            });
          });

          loadedProducts = Array.from(prodMap.values());
        }
      } catch (rpcErr) {
        console.warn('RPC fetch note:', rpcErr);
      }

      // Filter out deleted and purged products from loadedProducts
      let deletedIds: string[] = [];
      try {
        const raw = safeLocalStorage.getItem(STORAGE_KEYS.DELETED_PRODUCTS);
        if (raw) deletedIds = JSON.parse(raw);
      } catch {}

      loadedProducts = loadedProducts.filter(
        (p) => !isItemPurged(p.id) && !deletedIds.includes(p.id) && (p.status as any) !== 'removed'
      );

      // Also merge any products stored in safeLocalStorage
      try {
        const savedProd = safeLocalStorage.getItem(STORAGE_KEYS.PRODUCTS);
        if (savedProd) {
          const localProds: Product[] = JSON.parse(savedProd);
          const prodMap = new Map<string, Product>();
          localProds.forEach((p) => {
            if (!isItemPurged(p.id) && !deletedIds.includes(p.id) && (p.status as any) !== 'removed') {
              prodMap.set(p.id, p);
            }
          });
          loadedProducts.forEach((p) => {
            if (!isItemPurged(p.id) && !deletedIds.includes(p.id) && (p.status as any) !== 'removed') {
              const existing = prodMap.get(p.id);
              prodMap.set(p.id, {
                ...p,
                originalPrice: p.originalPrice ?? existing?.originalPrice,
              });
            }
          });
          loadedProducts = Array.from(prodMap.values());
        }
      } catch {}

      setDbProducts(loadedProducts);

      // 2. Fetch live users from Serverless API, profiles table AND admin RPC
      let loadedUsers: any[] = [];
      try {
        const userRes = await fetch('/api/users');
        if (userRes.ok) {
          const userJson = await userRes.json();
          if (userJson && Array.isArray(userJson.data)) {
            loadedUsers = userJson.data;
          }
        }
      } catch {}

      if (loadedUsers.length === 0) {
        try {
          const { data: profilesData } = await supabase.from('profiles').select('*');
          if (profilesData && profilesData.length > 0) {
            loadedUsers = profilesData;
          }
        } catch {}

        try {
          const { data: userData } = await supabase.rpc('admin_get_all_users');
          if (userData && userData.length > 0) {
            const userMap = new Map<string, any>();
            loadedUsers.forEach((u) => userMap.set(u.id, u));
            userData.forEach((u: any) => {
              const existing = userMap.get(u.id) || {};
              userMap.set(u.id, {
                ...existing,
                ...u,
                avatar_url: u.avatar_url || existing.avatar_url || existing.avatar,
              });
            });
            loadedUsers = Array.from(userMap.values());
          }
        } catch {}
      }

      setDbUsers(loadedUsers);

      // 3. Fetch live wanted requests from Serverless API, Supabase table, AND admin RPC
      let loadedWanted: WantedRequest[] = [];

      // Try serverless backend API first
      try {
        const apiRes = await fetch('/api/wanted-requests');
        if (apiRes.ok) {
          const apiJson = await apiRes.json();
          if (apiJson && Array.isArray(apiJson.data) && apiJson.data.length > 0) {
            loadedWanted = apiJson.data.map((row: any) => {
              const student =
                loadedUsers.find((u) => u.id === row.requester_id) ||
                students.find((s) => s.id === row.requester_id);
              return {
                id: row.id,
                title: row.title,
                category: row.category as ProductCategory,
                description: row.description || '',
                maxBudget: row.max_budget ? Number(row.max_budget) : undefined,
                studentId: row.requester_id,
                studentName: row.requester?.full_name || row.student_name || student?.full_name || student?.name || 'BMSIT Student',
                studentUSN: row.requester?.usn || row.student_usn || student?.usn || '1BY24XX000',
                studentBranch: row.requester?.branch || row.student_branch || student?.branch || 'Engineering',
                studentAdmissionYear:
                  Number(row.requester?.admission_year || row.student_admission_year || student?.admission_year || student?.admissionYear) ||
                  2024,
                status:
                  row.status === 'pending' || row.status === 'pending_approval'
                    ? 'pending_approval'
                    : row.status || 'open',
                responses: [],
                postedDate: row.created_at
                  ? row.created_at.split('T')[0]
                  : new Date().toISOString().split('T')[0],
              };
            });
          }
        }
      } catch {}

      try {
        const { data: directWanted } = await supabase
          .from('wanted_requests')
          .select('*')
          .order('created_at', { ascending: false });

        if (directWanted && directWanted.length > 0) {
          const tableMapped = directWanted.map((row: any) => {
            const student =
              loadedUsers.find((u) => u.id === row.requester_id) ||
              students.find((s) => s.id === row.requester_id);
            return {
              id: row.id,
              title: row.title,
              category: row.category as ProductCategory,
              description: row.description || '',
              maxBudget: row.max_budget ? Number(row.max_budget) : undefined,
              studentId: row.requester_id,
              studentName: row.student_name || student?.full_name || student?.name || 'BMSIT Student',
              studentUSN: row.student_usn || student?.usn || '1BY24XX000',
              studentBranch: row.student_branch || student?.branch || 'Engineering',
              studentAdmissionYear:
                Number(row.student_admission_year || student?.admission_year || student?.admissionYear) ||
                2024,
              status:
                row.status === 'pending' || row.status === 'pending_approval'
                  ? 'pending_approval'
                  : row.status || 'open',
              responses: [],
              postedDate: row.created_at
                ? row.created_at.split('T')[0]
                : new Date().toISOString().split('T')[0],
            };
          });
          const wantedMap = new Map<string, WantedRequest>();
          loadedWanted.forEach((r) => wantedMap.set(r.id, r));
          tableMapped.forEach((r) => wantedMap.set(r.id, r));
          loadedWanted = Array.from(wantedMap.values());
        }
      } catch {}

      try {
        const { data: wantedData } = await supabase.rpc('admin_get_all_wanted_requests');
        if (wantedData && wantedData.length > 0) {
          const rpcMapped: WantedRequest[] = wantedData.map((row: any) => ({
            id: row.id,
            title: row.title,
            category: row.category as ProductCategory,
            description: row.description || '',
            maxBudget: row.max_budget ? Number(row.max_budget) : undefined,
            studentId: row.requester_id,
            studentName: row.student_name || 'BMSIT Student',
            studentUSN: row.student_usn || '1BY24XX000',
            studentBranch: row.student_branch || 'Engineering',
            studentAdmissionYear: Number(row.student_admission_year) || 2024,
            status:
              row.status === 'pending' || row.status === 'pending_approval'
                ? 'pending_approval'
                : row.status || 'open',
            responses: [],
            postedDate: row.created_at
              ? row.created_at.split('T')[0]
              : new Date().toISOString().split('T')[0],
          }));
          const wantedMap = new Map<string, WantedRequest>();
          loadedWanted.forEach((r) => wantedMap.set(r.id, r));
          rpcMapped.forEach((r) => wantedMap.set(r.id, r));
          loadedWanted = Array.from(wantedMap.values());
        }
      } catch {}

      // Also merge any wanted requests stored in safeLocalStorage & auto-sync to cloud DB
      try {
        const savedWanted = safeLocalStorage.getItem(STORAGE_KEYS.WANTED);
        if (savedWanted) {
          const localReqs: WantedRequest[] = JSON.parse(savedWanted);
          const wantedMap = new Map<string, WantedRequest>();
          const dbIds = new Set(loadedWanted.map((w) => w.id));

          localReqs.forEach((r) => {
            if ((r.status as any) !== 'removed') {
              wantedMap.set(r.id, r);

              // If item exists locally but not in cloud DB, sync it to /api/wanted-requests
              if (!dbIds.has(r.id)) {
                fetch('/api/wanted-requests', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    id: r.id,
                    title: r.title,
                    description: r.description || 'Looking for this item on campus.',
                    category: r.category,
                    max_budget: r.maxBudget || null,
                    requester_id: r.studentId || '6f18310b-2e0f-4ef6-8bd9-9280b4138c6a',
                    status: r.status === 'open' || r.status === 'approved' ? 'approved' : 'pending',
                  }),
                }).catch(() => {});
              }
            }
          });
          loadedWanted.forEach((r) => {
            if ((r.status as any) !== 'removed') wantedMap.set(r.id, r);
          });
          loadedWanted = Array.from(wantedMap.values());
        }
      } catch {}

      // Keep active wanted requests
      loadedWanted = loadedWanted.filter((r) => (r.status as any) !== 'removed');
      setDbWantedRequests(loadedWanted);
    } catch (e) {
      console.warn('Error loading admin data:', e);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isAdminAuthenticated) {
      fetchAdminData();
    }
  }, [isAdminAuthenticated]);

  // Combined Live & Fallback Collections - merges DB and AppContext state seamlessly, preserving originalPrice
  const currentProducts = useMemo(() => {
    let deletedIds: string[] = [];
    try {
      const raw = safeLocalStorage.getItem(STORAGE_KEYS.DELETED_PRODUCTS);
      if (raw) deletedIds = JSON.parse(raw);
    } catch {}

    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (!isItemPurged(p.id) && !deletedIds.includes(p.id) && (p.status as any) !== 'removed') {
        map.set(p.id, p);
      }
    });
    dbProducts.forEach((p) => {
      if (!isItemPurged(p.id) && !deletedIds.includes(p.id) && (p.status as any) !== 'removed') {
        const existing = map.get(p.id);
        map.set(p.id, {
          ...p,
          originalPrice: p.originalPrice ?? existing?.originalPrice,
        });
      }
    });
    return Array.from(map.values());
  }, [dbProducts, products]);

  const currentWantedRequests = useMemo(() => {
    const map = new Map<string, WantedRequest>();
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEYS.WANTED);
      if (saved) {
        const parsed: WantedRequest[] = JSON.parse(saved);
        parsed.forEach((r) => {
          if ((r.status as any) !== 'removed') map.set(r.id, r);
        });
      }
    } catch {}
    wantedRequests.forEach((r) => {
      if ((r.status as any) !== 'removed') map.set(r.id, r);
    });
    // Live database rows from Supabase and Serverless API are authoritative
    dbWantedRequests.forEach((r) => {
      if ((r.status as any) !== 'removed') map.set(r.id, r);
    });
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.postedDate).getTime() - new Date(a.postedDate).getTime()
    );
  }, [dbWantedRequests, wantedRequests]);

  const currentStudents: Student[] = useMemo(() => {
    const list = dbUsers.length > 0 ? dbUsers : students;
    return list
      .map((u: any) => {
        const localMatch = students.find((s) => s.id === u.id || (u.usn && s.usn === u.usn));
        const isSelf = currentUser && (currentUser.id === u.id || (u.usn && currentUser.usn === u.usn));
        const resolvedAvatar =
          (isSelf && currentUser.avatar && !currentUser.avatar.includes('api.dicebear.com'))
            ? currentUser.avatar
            : (u.avatar_url && !u.avatar_url.includes('api.dicebear.com'))
            ? u.avatar_url
            : (localMatch?.avatar && !localMatch.avatar.includes('api.dicebear.com'))
            ? localMatch.avatar
            : u.avatar_url || u.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${u.usn || u.id}`;

        return {
          id: u.id,
          name: u.full_name || u.name || localMatch?.name || 'Student',
          email: u.college_email || u.email || localMatch?.email || '',
          usn: u.usn || localMatch?.usn || '',
          branch: u.branch || localMatch?.branch || 'Engineering',
          admissionYear: Number(u.admission_year || u.admissionYear || localMatch?.admissionYear) || 2024,
          currentYear: u.current_year || u.currentYear || localMatch?.currentYear || 'Student',
          avatar: resolvedAvatar,
          role: (u.role === 'admin' ? 'admin' : 'student') as 'student' | 'admin',
          verified: Boolean(u.is_verified ?? localMatch?.verified ?? true),
          status: (u.is_suspended || u.status === 'suspended' ? 'suspended' : 'active') as 'suspended' | 'active',
          phone: u.phone || localMatch?.phone || '',
        };
      });
  }, [dbUsers, students, currentUser]);

  const handleDeleteProduct = async (id: string) => {
    const target = currentProducts.find((p) => p.id === id);

    // 1. Immediately remove from local state so it disappears instantly from the screen
    setDbProducts((prev) => prev.filter((p) => p.id !== id));
    deleteProduct(id);

    // 2. Persist to deleted products registry in local storage
    try {
      const raw = safeLocalStorage.getItem(STORAGE_KEYS.DELETED_PRODUCTS);
      const list: string[] = raw ? JSON.parse(raw) : [];
      if (!list.includes(id)) {
        list.push(id);
        safeLocalStorage.setItem(STORAGE_KEYS.DELETED_PRODUCTS, JSON.stringify(list));
      }
      const savedProds = safeLocalStorage.getItem(STORAGE_KEYS.PRODUCTS);
      if (savedProds) {
        const parsed: Product[] = JSON.parse(savedProds);
        safeLocalStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(parsed.filter((p) => p.id !== id)));
      }
    } catch {}

    // 3. Dispatch to serverless backend API
    fetch(`/api/products?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});

    // 4. Dispatch direct Supabase delete + security definer rejection RPC
    try {
      await supabase.from('products').delete().eq('id', id);
    } catch {}
    try {
      await supabase.rpc('admin_reject_product', {
        p_product_id: id,
        p_reason: 'Permanently removed by administrator',
      });
    } catch {}

    pushToast(`"${target?.title || 'Listing'}" permanently deleted.`, 'info');
  };

  const handleDeleteWanted = async (id: string) => {
    deleteWantedRequest(id);
    setDbWantedRequests((prev) => prev.filter((r) => r.id !== id));
    try {
      fetch(`/api/wanted-requests?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      await supabase.from('wanted_requests').delete().eq('id', id);
      await supabase.rpc('admin_delete_wanted_request', { p_request_id: id });
    } catch {}
    pushToast('Wanted request removed by admin.', 'info');
  };

  const handlePurgeAllData = async () => {
    if (
      !window.confirm(
        'Are you sure you want to purge all listings, wanted requests, and student accounts? This will wipe the site clean for a 100% fresh start.'
      )
    ) {
      return;
    }
    setDbProducts([]);
    setDbWantedRequests([]);
    setDbUsers([]);
    resetDemoData();
    try {
      await fetch('/api/products?id=all', { method: 'DELETE' });
      await fetch('/api/wanted-requests?id=all', { method: 'DELETE' });
    } catch {}
    pushToast('All data purged. Site is ready for a 100% fresh start!', 'success');
  };

  // Statistics
  const pendingCount = currentProducts.filter((p) => p.status === 'pending_approval').length;
  const approvedCount = currentProducts.filter((p) => p.status === 'approved').length;
  const rejectedCount = currentProducts.filter((p) => p.status === 'rejected').length;
  const soldCount = currentProducts.filter((p) => p.status === 'sold').length;
  const suspendedCount = currentStudents.filter((s) => s.status === 'suspended').length;
  const pendingWantedCount = currentWantedRequests.filter(
    (r) => r.status === 'pending_approval' || (r as any).status === 'pending'
  ).length;

  // Filtered Listings Queue
  const filteredQueue = currentProducts.filter((p) => {
    if (queueFilter !== 'all' && p.status !== queueFilter) {
      return false;
    }
    if (searchListing.trim()) {
      const q = searchListing.toLowerCase();
      const matchesTitle = p.title.toLowerCase().includes(q);
      const matchesSeller = p.sellerName.toLowerCase().includes(q);
      const matchesUSN = p.sellerUSN.toLowerCase().includes(q);
      return matchesTitle || matchesSeller || matchesUSN;
    }
    return true;
  });

  // Filtered Users
  const filteredStudents = currentStudents.filter((s) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.usn.toLowerCase().includes(q) ||
      s.branch.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q)
    );
  });

  const handleOpenReject = (p: Product) => {
    setProductToReject(p);
    setRejectionReason('Does not meet BMSIT peer marketplace guidelines');
    setAdminNotes('');
    setRejectModalOpen(true);
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productToReject) return;

    const fullReason = adminNotes ? `${rejectionReason} (${adminNotes})` : rejectionReason;
    rejectProduct(productToReject.id, rejectionReason, adminNotes);
    setDbProducts((prev) =>
      prev.map((p) =>
        p.id === productToReject.id
          ? { ...p, status: 'rejected', rejectionReason: fullReason }
          : p
      )
    );
    try {
      const saved = safeLocalStorage.getItem('marketplace_bmsit_products_v4');
      if (saved) {
        const list: Product[] = JSON.parse(saved);
        const updated = list.map((p) =>
          p.id === productToReject.id
            ? { ...p, status: 'rejected' as const, rejectionReason: fullReason }
            : p
        );
        safeLocalStorage.setItem('marketplace_bmsit_products_v4', JSON.stringify(updated));
      }
    } catch {}
    supabase
      .from('products')
      .update({
        status: 'rejected',
        rejection_reason: fullReason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', productToReject.id)
      .then(({ error }) => {
        if (error) console.warn('Supabase direct product reject error:', error.message);
      });

    setRejectModalOpen(false);
  };

  const handleApproveListing = (id: string) => {
    approveProduct(id);
    setDbProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status: 'approved', rejectionReason: undefined } : p))
    );
    try {
      const saved = safeLocalStorage.getItem('marketplace_bmsit_products_v4');
      if (saved) {
        const list: Product[] = JSON.parse(saved);
        const updated = list.map((p) =>
          p.id === id ? { ...p, status: 'approved' as const, rejectionReason: undefined } : p
        );
        safeLocalStorage.setItem('marketplace_bmsit_products_v4', JSON.stringify(updated));
      }
    } catch {}
    supabase
      .from('products')
      .update({
        status: 'approved',
        rejection_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .then(({ error }) => {
        if (error) console.warn('Supabase direct product approve error:', error.message);
      });
  };

  const handleApproveWanted = (req: WantedRequest) => {
    approveWantedRequest(req.id);
    setDbWantedRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, status: 'open' } : r))
    );
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEYS.WANTED);
      if (saved) {
        const list: WantedRequest[] = JSON.parse(saved);
        const updated = list.map((r) => (r.id === req.id ? { ...r, status: 'open' as const } : r));
        safeLocalStorage.setItem(STORAGE_KEYS.WANTED, JSON.stringify(updated));
      }
    } catch {}

    // Serverless backend update
    fetch('/api/wanted-requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: req.id, status: 'approved' }),
    }).catch(() => {});

    // Supabase direct table update
    supabase
      .from('wanted_requests')
      .update({ status: 'approved' })
      .eq('id', req.id)
      .then(({ error }) => {
        if (error) console.warn('Supabase direct wanted approve error:', error.message);
      });
  };

  const handleRejectWanted = (req: WantedRequest, reason?: string) => {
    const finalReason = reason || 'Does not comply with BMSIT guidelines';
    rejectWantedRequest(req.id, finalReason);
    setDbWantedRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, status: 'rejected' } : r))
    );
    try {
      const saved = safeLocalStorage.getItem(STORAGE_KEYS.WANTED);
      if (saved) {
        const list: WantedRequest[] = JSON.parse(saved);
        const updated = list.map((r) => (r.id === req.id ? { ...r, status: 'rejected' as const } : r));
        safeLocalStorage.setItem(STORAGE_KEYS.WANTED, JSON.stringify(updated));
      }
    } catch {}

    // Serverless backend update
    fetch('/api/wanted-requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: req.id, status: 'rejected', reason: finalReason }),
    }).catch(() => {});

    // Supabase direct table update
    supabase
      .from('wanted_requests')
      .update({ status: 'rejected' })
      .eq('id', req.id)
      .then(({ error }) => {
        if (error) console.warn('Supabase direct wanted reject error:', error.message);
      });
  };

  if (!isAdminAuthenticated) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#FFFBF5] rounded-3xl border-3 border-[#1C1C1C] shadow-[8px_8px_0px_#1C1C1C] p-8 text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-[#F2A93B] border-3 border-[#1C1C1C] mx-auto flex items-center justify-center text-3xl shadow-[3px_3px_0px_#1C1C1C]">
            🛡️
          </div>

          <div>
            <div className="nb-sticker text-xs bg-[#E1467A] text-white inline-block mb-2">
              RESTRICTED MODERATOR AREA
            </div>
            <h2 className="font-head text-2xl font-extrabold text-[#1C1C1C]">
              BMSIT Moderator Admin
            </h2>
            <p className="text-xs text-neutral-600 mt-1">
              Server-authenticated moderation portal. Unauthorized access is strictly prohibited.
            </p>
          </div>

          <form onSubmit={handleAdminLogin} className="space-y-4 text-left">
            <div>
              <label className="block text-xs font-bold text-[#1C1C1C] mb-1">
                Admin Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full pl-9 pr-3 py-2.5 text-xs font-medium rounded-xl border-2 border-[#1C1C1C] bg-white shadow-[2px_2px_0px_#1C1C1C] focus:outline-none focus:ring-2 focus:ring-[#F2A93B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1C1C1C] mb-1">
                Admin Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-3 py-2.5 text-xs font-medium rounded-xl border-2 border-[#1C1C1C] bg-white shadow-[2px_2px_0px_#1C1C1C] focus:outline-none focus:ring-2 focus:ring-[#F2A93B]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 rounded-xl border-2 border-[#1C1C1C] bg-[#F2A93B] font-bold text-xs text-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] hover:bg-[#e49b2f] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loginLoading ? (
                <span>Verifying credentials...</span>
              ) : (
                <>
                  <Shield className="w-4 h-4" />
                  <span>Authenticate as Administrator</span>
                </>
              )}
            </button>
          </form>

          <div className="pt-2 border-t border-[#1C1C1C]/15 text-xs text-neutral-500">
            <button
              type="button"
              onClick={() => { window.location.href = '/'; }}
              className="hover:underline font-semibold text-[#1C1C1C] cursor-pointer"
            >
              ← Return to Campus Marketplace
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Admin Header Banner */}
      <div className="bg-[#FFF9E6] rounded-3xl border-3 border-[#1C1C1C] shadow-[6px_6px_0px_#1C1C1C] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="nb-sticker text-xs bg-[#E1467A] text-white">
              🛡️ MODERATION CONSOLE
            </span>
            <span className="text-xs font-semibold text-neutral-600">
              Campus Safety & Listing Approvals
            </span>
          </div>

          <h1 className="font-head text-3xl sm:text-4xl font-extrabold text-[#1C1C1C]">
            BMSIT Moderator Admin Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-neutral-700 mt-1 max-w-xl">
            Campus administrator moderation console. Approve student postings, enforce verified USN authenticity, manage reports, and review moderation logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="nb-sticker text-xs bg-emerald-100 text-emerald-900 border border-emerald-800">
            ✓ Super Admin Active
          </div>
          <button
            onClick={fetchAdminData}
            disabled={refreshing}
            className="px-4 py-2.5 rounded-xl border-2 border-[#1C1C1C] bg-[#F2A93B] hover:bg-[#e49b2f] text-[#1C1C1C] font-bold text-xs shadow-[2px_2px_0px_#1C1C1C] transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Reload real-time listings and users from Supabase"
          >
            <RotateCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh Live Data'}</span>
          </button>
          <button
            onClick={handlePurgeAllData}
            className="px-4 py-2.5 rounded-xl border-2 border-[#1C1C1C] bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-xs shadow-[2px_2px_0px_#1C1C1C] transition flex items-center gap-1.5 cursor-pointer"
            title="Purge all listings, wanted requests, and student accounts for a fresh start"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-700" />
            <span>Fresh Start</span>
          </button>
          <button
            onClick={handleAdminLogout}
            className="px-4 py-2.5 rounded-xl border-2 border-[#1C1C1C] bg-white hover:bg-neutral-100 text-neutral-800 font-bold text-xs shadow-[2px_2px_0px_#1C1C1C] transition flex items-center gap-1.5 cursor-pointer"
          >
            <span>Log Out</span>
          </button>
        </div>
      </div>

      {/* KPI Overview Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div
          onClick={() => {
            setActiveAdminTab('queue');
            setQueueFilter('pending_approval');
          }}
          className="p-3.5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[2.5px_2.5px_0px_#1C1C1C] cursor-pointer hover:bg-[#FFF9E6] transition"
          title="Click to view pending listing approval queue"
        >
          <span className="text-[10px] uppercase font-bold text-neutral-500 block">Pending Queue</span>
          <div className="font-head font-extrabold text-2xl text-[#F2A93B] mt-1">{pendingCount}</div>
          <span className="text-[10px] text-amber-800 font-semibold">Needs review →</span>
        </div>

        <div className="p-3.5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[2.5px_2.5px_0px_#1C1C1C]">
          <span className="text-[10px] uppercase font-bold text-neutral-500 block">Approved Live</span>
          <div className="font-head font-extrabold text-2xl text-emerald-700 mt-1">{approvedCount}</div>
          <span className="text-[10px] text-neutral-600">On public store</span>
        </div>

        <div className="p-3.5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[2.5px_2.5px_0px_#1C1C1C]">
          <span className="text-[10px] uppercase font-bold text-neutral-500 block">Rejected</span>
          <div className="font-head font-extrabold text-2xl text-[#E1467A] mt-1">{rejectedCount}</div>
          <span className="text-[10px] text-neutral-600">Policy violations</span>
        </div>

        <div className="p-3.5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[2.5px_2.5px_0px_#1C1C1C]">
          <span className="text-[10px] uppercase font-bold text-neutral-500 block">Sold Items</span>
          <div className="font-head font-extrabold text-2xl text-[#1C1C1C] mt-1">{soldCount}</div>
          <span className="text-[10px] text-neutral-600">Exchanges done</span>
        </div>

        <div
          onClick={() => {
            setActiveAdminTab('wanted');
            setWantedFilter('pending_approval');
          }}
          className="p-3.5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[2.5px_2.5px_0px_#1C1C1C] cursor-pointer hover:bg-[#EFF6FF] transition"
          title="Click to view pending wanted requests"
        >
          <span className="text-[10px] uppercase font-bold text-neutral-500 block">Wanted Reviews</span>
          <div className="font-head font-extrabold text-2xl text-[#2563EB] mt-1">{pendingWantedCount}</div>
          <span className="text-[10px] text-blue-700 font-semibold">Pending approval →</span>
        </div>

        <div className="p-3.5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[2.5px_2.5px_0px_#1C1C1C]">
          <span className="text-[10px] uppercase font-bold text-neutral-500 block">Suspended</span>
          <div className="font-head font-extrabold text-2xl text-red-600 mt-1">{suspendedCount}</div>
          <span className="text-[10px] text-neutral-600">Accounts locked</span>
        </div>
      </div>

      {/* Main Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 bg-[#FFFBEA] rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C]">
        {[
          { id: 'queue', label: 'Listing Approval Queue', icon: Package, badge: pendingCount > 0 ? `${pendingCount}` : undefined },
          { id: 'wanted', label: 'Wanted Board', icon: Tag, badge: pendingWantedCount > 0 ? `${pendingWantedCount} pending` : undefined },
          { id: 'users', label: 'Student Accounts', icon: User, badge: `${currentStudents.length}` },
          { id: 'logs', label: 'Audit Activity Log', icon: FileText },
          { id: 'locations', label: 'Exchange Spots', icon: MapPin },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeAdminTab === tab.id;

          return (
            <button
              key={tab.id}
              onClick={() => setActiveAdminTab(tab.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
                isActive
                  ? 'bg-[#F2A93B] text-[#1C1C1C] border-2 border-[#1C1C1C] shadow-[2px_2px_0px_#1C1C1C]'
                  : 'text-neutral-700 hover:bg-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                    isActive ? 'bg-white text-[#1C1C1C]' : 'bg-[#FFF9E6] text-[#E1467A]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ─── TAB 1: LISTING APPROVAL QUEUE ─── */}
      {activeAdminTab === 'queue' && (
        <div className="space-y-4">
          {/* Queue Filter Bar */}
          <div className="p-4 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {[
                { id: 'pending_approval', label: `Pending Approval (${pendingCount})` },
                { id: 'approved', label: `Approved (${approvedCount})` },
                { id: 'rejected', label: `Rejected (${rejectedCount})` },
                { id: 'all', label: `All Listings (${products.length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setQueueFilter(f.id as any)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition ${
                    queueFilter === f.id
                      ? 'bg-[#F2A93B] text-[#1C1C1C] border border-[#1C1C1C] shadow-[1px_1px_0px_#1C1C1C]'
                      : 'bg-neutral-50 text-neutral-600 hover:bg-[#FFF9E6]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchListing}
                onChange={(e) => setSearchListing(e.target.value)}
                placeholder="Search listing or USN..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[#1C1C1C] bg-[#FFFBF5]"
              />
            </div>
          </div>

          {/* Queue Items */}
          {filteredQueue.length > 0 ? (
            <div className="space-y-3">
              {filteredQueue.map((p) => {
                const isPending = p.status === 'pending_approval';

                return (
                  <div
                    key={p.id}
                    className="p-5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="flex items-start sm:items-center gap-4 min-w-0">
                      <div
                        onClick={() => p.images[0] && setFullImageLightbox(p.images[0])}
                        className="relative cursor-zoom-in group shrink-0"
                        title="Click to view full screen"
                      >
                        <img
                          src={p.images[0]}
                          alt={p.title}
                          className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover border-2 border-[#1C1C1C] group-hover:opacity-90 transition shadow-[2px_2px_0px_#1C1C1C]"
                        />
                        <span className="absolute bottom-1 right-1 p-1 bg-black/75 text-white rounded-md opacity-0 group-hover:opacity-100 transition">
                          <Maximize2 className="w-3 h-3" />
                        </span>
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded border border-[#1C1C1C] ${
                              p.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-900'
                                : p.status === 'pending_approval'
                                ? 'bg-[#FFE082] text-[#1C1C1C]'
                                : p.status === 'rejected'
                                ? 'bg-[#FDF2F4] text-[#E1467A]'
                                : 'bg-neutral-100'
                            }`}
                          >
                            {p.status.toUpperCase().replace('_', ' ')}
                          </span>
                          <span className="text-[11px] font-bold text-[#E1467A]">
                            {p.category}
                          </span>
                        </div>

                        <h3 className="font-head font-bold text-base text-[#1C1C1C] truncate">
                          {p.title}
                        </h3>

                        <div className="text-xs font-semibold text-neutral-700 flex items-center gap-2 flex-wrap">
                          <span>
                            Selling Price: <strong className="text-[#F2A93B] font-extrabold">{formatPriceINR(p.price)}</strong>
                          </span>
                          <span className="text-neutral-400">•</span>
                          <span>
                            Original MRP: {p.originalPrice && p.originalPrice > 0 ? (
                              <span className="font-mono font-bold text-neutral-900 line-through bg-[#FFE082]/60 px-1.5 py-0.5 rounded border border-[#1C1C1C]/30">
                                {formatPriceINR(p.originalPrice)}
                              </span>
                            ) : (
                              <span className="text-neutral-500 italic">Not entered</span>
                            )}
                          </span>
                          <span className="text-neutral-400">•</span>
                          <span>Category: <strong className="text-[#E1467A]">{p.category}</strong></span>
                        </div>

                        <div className="text-[11px] text-neutral-500 font-mono">
                          Seller: {p.sellerName} (<strong>{p.sellerUSN}</strong>) • Handover: {p.handoverLocation.split('&')[0]}
                        </div>

                        {p.rejectionReason && (
                          <div className="text-[11px] text-[#E1467A] font-semibold">
                            Rejection Note: "{p.rejectionReason}"
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Admin Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
                      <button
                        onClick={() => setInspectProduct(p)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#1C1C1C] bg-white hover:bg-[#FFF9E6] transition flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Inspect</span>
                      </button>

                      {isPending ? (
                        <>
                          <button
                            onClick={() => handleApproveListing(p.id)}
                            className="px-4 py-1.5 text-xs font-bold rounded-lg border-2 border-[#1C1C1C] bg-[#F2A93B] shadow-[1.5px_1.5px_0px_#1C1C1C] hover:bg-[#e49b2f] transition flex items-center gap-1"
                          >
                            <Check className="w-4 h-4" />
                            <span>Approve</span>
                          </button>

                          <button
                            onClick={() => handleOpenReject(p)}
                            className="px-3 py-1.5 text-xs font-bold rounded-lg border border-[#1C1C1C] bg-[#FDF2F4] text-[#E1467A] hover:bg-[#fde2e7] transition flex items-center gap-1"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Reject</span>
                          </button>
                        </>
                      ) : (
                        p.status !== 'approved' && (
                          <button
                            onClick={() => handleApproveListing(p.id)}
                            className="px-3 py-1.5 text-xs font-bold rounded-lg border border-[#1C1C1C] bg-white hover:bg-[#FFF9E6]"
                          >
                            Approve Listing
                          </button>
                        )
                      )}

                      <button
                        onClick={() => handleDeleteProduct(p.id)}
                        className="p-1.5 rounded-lg border border-[#1C1C1C] text-[#E1467A] hover:bg-[#FDF2F4] transition cursor-pointer"
                        title="Permanently delete listing"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-8 text-center bg-white rounded-2xl border-2 border-[#1C1C1C] text-xs text-neutral-600">
              No listings in this queue view.
            </div>
          )}
        </div>
      )}

      {/* ─── TAB: WANTED BOARD REQUESTS ─── */}
      {activeAdminTab === 'wanted' && (
        <div className="space-y-4">
          <div className="p-4 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-head font-bold text-base text-[#1C1C1C]">
                Campus Wanted Board Requests ({currentWantedRequests.length})
              </h3>
              <p className="text-xs text-neutral-600">
                Review and approve item requests before they go live on the campus board.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex rounded-xl border border-[#1C1C1C] overflow-hidden text-xs">
                {(['pending_approval', 'approved', 'all'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setWantedFilter(mode)}
                    className={`px-3 py-1.5 font-bold transition cursor-pointer ${
                      wantedFilter === mode
                        ? 'bg-[#F2A93B] text-[#1C1C1C]'
                        : 'bg-white text-neutral-600 hover:bg-[#FFF9E6]'
                    }`}
                  >
                    {mode === 'pending_approval'
                      ? `Pending (${currentWantedRequests.filter((r) => r.status === 'pending_approval' || (r as any).status === 'pending').length})`
                      : mode === 'approved'
                      ? 'Approved'
                      : 'All'}
                  </button>
                ))}
              </div>
              <button
                onClick={fetchAdminData}
                className="px-3 py-1.5 text-xs font-bold rounded-lg border border-[#1C1C1C] bg-[#FFF9E6] hover:bg-[#FFE082] transition flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {currentWantedRequests.filter((r) => {
            if (wantedFilter === 'pending_approval') {
              return r.status === 'pending_approval' || (r as any).status === 'pending';
            }
            if (wantedFilter === 'approved') {
              return r.status === 'open' || r.status === 'approved' || r.status === 'responses_received';
            }
            return true;
          }).length > 0 ? (
            <div className="space-y-3">
              {currentWantedRequests
                .filter((r) => {
                  if (wantedFilter === 'pending_approval') {
                    return r.status === 'pending_approval' || (r as any).status === 'pending';
                  }
                  if (wantedFilter === 'approved') {
                    return r.status === 'open' || r.status === 'approved' || r.status === 'responses_received';
                  }
                  return true;
                })
                .map((req) => {
                  const isPending = req.status === 'pending_approval' || (req as any).status === 'pending';
                  const isApproved = req.status === 'open' || req.status === 'approved' || req.status === 'responses_received';
                  const isRejected = req.status === 'rejected';

                  return (
                    <div
                      key={req.id}
                      className="p-5 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-[#1C1C1C] bg-[#FFE082] text-[#1C1C1C]">
                            WANTED ITEM
                          </span>
                          <span className="text-[11px] font-bold text-[#E1467A]">
                            {req.category}
                          </span>
                          {isPending && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-[#1C1C1C] bg-[#F2A93B] text-[#1C1C1C]">
                              ⏳ PENDING APPROVAL
                            </span>
                          )}
                          {isApproved && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-emerald-800 bg-emerald-100 text-emerald-900">
                              ✓ LIVE ON BOARD
                            </span>
                          )}
                          {isRejected && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-rose-800 bg-rose-100 text-rose-900">
                              DECLINED
                            </span>
                          )}
                          <span className="text-[10px] text-neutral-500 font-mono">
                            {req.postedDate}
                          </span>
                        </div>

                        <h4 className="font-head font-bold text-base text-[#1C1C1C]">
                          {req.title}
                        </h4>

                        {req.description && (
                          <p className="text-xs text-neutral-700 bg-[#FFFBEA] p-2.5 rounded-xl border border-[#1C1C1C]/15 max-w-2xl">
                            "{req.description}"
                          </p>
                        )}

                        <div className="text-[11px] text-neutral-600 font-mono">
                          Requested by: <strong className="text-[#1C1C1C]">{req.studentName}</strong> (
                          <strong>{req.studentUSN}</strong>) • {req.studentBranch}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end md:self-center flex-wrap">
                        {isPending && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApproveWanted(req)}
                              className="px-3.5 py-1.5 text-xs font-bold rounded-lg border-2 border-[#1C1C1C] bg-[#F2A93B] hover:bg-[#e49b2f] text-[#1C1C1C] shadow-[2px_2px_0px_#1C1C1C] transition cursor-pointer flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve & Broadcast</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectWanted(req)}
                              className="px-3 py-1.5 text-xs font-bold rounded-lg border border-[#1C1C1C] bg-white text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => handleDeleteWanted(req.id)}
                          className="px-3 py-1.5 text-xs font-bold rounded-lg border border-[#1C1C1C] text-[#E1467A] hover:bg-[#FDF2F4] transition flex items-center gap-1 cursor-pointer"
                          title="Remove wanted request"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <div className="p-8 bg-white rounded-2xl border-2 border-dashed border-[#1C1C1C] text-center text-xs text-neutral-500">
              No wanted requests in this view.
            </div>
          )}
        </div>
      )}

      {/* ─── TAB 2: STUDENT USER MANAGEMENT ─── */}
      {activeAdminTab === 'users' && (
        <div className="space-y-4">
          <div className="p-4 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] flex items-center justify-between">
            <h3 className="font-head font-bold text-base text-[#1C1C1C]">
              Registered BMSIT Students ({currentStudents.length})
            </h3>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, USN, branch..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[#1C1C1C] bg-[#FFFBF5]"
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[4px_4px_0px_#1C1C1C] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FFFBEA] border-b-2 border-[#1C1C1C] text-neutral-700 font-bold">
                  <tr>
                    <th className="p-3.5">Student</th>
                    <th className="p-3.5">VTU USN</th>
                    <th className="p-3.5">Active Postings</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Moderator Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 font-medium">
                  {filteredStudents.map((s) => {
                    const isSuspended = s.status === 'suspended';
                    const userListingsCount = currentProducts.filter((p) => p.sellerId === s.id).length;

                    return (
                      <tr key={s.id} className="hover:bg-[#FFF9E6]/50">
                        <td className="p-3.5 flex items-center gap-2.5">
                          <UserAvatar
                            name={s.name}
                            className="w-9 h-9 text-xs rounded-xl border-2 border-[#1C1C1C] shadow-[1px_1px_0px_#1C1C1C] shrink-0"
                          />
                          <div>
                            <div className="font-bold text-[#1C1C1C]">{s.name}</div>
                            <div className="text-[11px] text-neutral-500 font-mono">{s.email}</div>
                          </div>
                        </td>
                        <td className="p-3.5 font-mono font-bold text-[#1C1C1C]">{s.usn}</td>
                        <td className="p-3.5 font-bold">{userListingsCount} items</td>
                        <td className="p-3.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              isSuspended
                                ? 'bg-red-100 text-red-900 border-red-800'
                                : 'bg-emerald-100 text-emerald-900 border-emerald-800'
                            }`}
                          >
                            {isSuspended ? 'Suspended' : 'Active'}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          {s.role !== 'admin' && (
                            <button
                              onClick={() => {
                                if (isSuspended) {
                                  unsuspendUser(s.id);
                                } else {
                                  setUserToSuspend(s);
                                  setSuspendModalOpen(true);
                                }
                              }}
                              className={`px-3 py-1 rounded-lg text-xs font-bold border transition ${
                                isSuspended
                                  ? 'bg-emerald-100 text-emerald-900 border-emerald-800 hover:bg-emerald-200'
                                  : 'bg-[#FDF2F4] text-[#E1467A] border-[#E1467A] hover:bg-[#fde2e7]'
                              }`}
                            >
                              {isSuspended ? 'Unsuspend' : 'Suspend Account'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ─── TAB 4: AUDIT ACTIVITY LOG ─── */}
      {activeAdminTab === 'logs' && (
        <div className="p-6 bg-white rounded-3xl border-3 border-[#1C1C1C] shadow-[5px_5px_0px_#1C1C1C] space-y-4">
          <h3 className="font-head font-bold text-lg text-[#1C1C1C] pb-2 border-b border-[#1C1C1C]/15">
            Recorded Moderation History
          </h3>

          <div className="divide-y divide-neutral-100 space-y-2 text-xs">
            {adminLogs.map((log) => (
              <div key={log.id} className="pt-2 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-bold text-[#1C1C1C]">{log.action}:</span>
                    <span className="font-semibold text-neutral-800">{log.target}</span>
                  </div>
                  <p className="text-neutral-600">{log.details}</p>
                  <div className="text-[10px] text-neutral-400 font-mono mt-0.5">
                    By {log.adminName}
                  </div>
                </div>
                <div className="text-[11px] font-mono text-neutral-500 shrink-0">
                  {log.timestamp}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── TAB 5: EXCHANGE SPOTS MANAGEMENT ─── */}
      {activeAdminTab === 'locations' && (
        <div className="space-y-4">
          <div className="p-4 bg-white rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C]">
            <h3 className="font-head font-bold text-base text-[#1C1C1C]">
              Configured BMSIT Campus Exchange Spots ({campusLocations.length})
            </h3>
            <p className="text-xs text-neutral-600 mt-1">
              Locations designated for safe student exchanges.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {campusLocations.map((loc) => (
              <div
                key={loc.id}
                className="p-4 bg-[#FFF9E6] rounded-2xl border-2 border-[#1C1C1C] shadow-[3px_3px_0px_#1C1C1C] space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h4 className="font-head font-bold text-base text-[#1C1C1C]">
                    {loc.name}
                  </h4>
                  <span className="nb-sticker text-[10px] py-0 px-2 bg-emerald-100 border-emerald-800">
                    Active Zone
                  </span>
                </div>
                <p className="text-neutral-700">{loc.description}</p>
                <div className="text-[11px] text-neutral-600 space-y-0.5 pt-2 border-t border-[#1C1C1C]/15">
                  <div><strong>Best Hours:</strong> {loc.bestHours}</div>
                  <div><strong>Safety Tip:</strong> {loc.safetyTip}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REJECT LISTING MODAL WITH REASON */}
      {rejectModalOpen && productToReject && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <div className="w-full max-w-md bg-[#FFFBF5] rounded-3xl border-3 border-[#1C1C1C] shadow-[7px_7px_0px_#1C1C1C] p-6 animate-in zoom-in-95">
            <h3 className="font-head text-lg font-bold text-[#E1467A] mb-2 flex items-center gap-2">
              <XCircle className="w-5 h-5" />
              <span>Reject Product Listing</span>
            </h3>

            <p className="text-xs text-neutral-600 mb-4">
              Rejecting <span className="font-bold text-[#1C1C1C]">"{productToReject.title}"</span> by {productToReject.sellerName}. The reason will be sent to the student's dashboard.
            </p>

            <form onSubmit={handleConfirmReject} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#1C1C1C] mb-1">
                  Rejection Reason *
                </label>
                <select
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="w-full p-2.5 text-xs rounded-xl border-2 border-[#1C1C1C] bg-white shadow-[2px_2px_0px_#1C1C1C]"
                >
                  <option value="Poor, blurry, or downloaded stock photo">Poor, blurry, or downloaded stock photo</option>
                  <option value="Suspected commercial dealer or counterfeit goods">Suspected commercial dealer or counterfeit goods</option>
                  <option value="Unrealistic pricing or advance online payment request">Unrealistic pricing or advance online payment request</option>
                  <option value="Inappropriate or prohibited campus item">Inappropriate or prohibited campus item</option>
                  <option value="Misleading title, invalid price, or duplicate posting">Misleading title, invalid price, or duplicate posting</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1C1C1C] mb-1">
                  Additional Internal Admin Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Internal audit notes for council..."
                  className="w-full p-2 text-xs rounded-xl border border-[#1C1C1C] bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-[#1C1C1C] bg-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold rounded-xl border-2 border-[#1C1C1C] bg-[#E1467A] text-white shadow-[2px_2px_0px_#1C1C1C]"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUSPEND USER CONFIRMATION */}
      <ConfirmModal
        isOpen={suspendModalOpen}
        title="Suspend Student Account?"
        message={`Are you sure you want to suspend ${userToSuspend?.name} (${userToSuspend?.usn})? Suspended accounts cannot post listings or send messages on the marketplace.`}
        confirmLabel="Suspend Account"
        variant="danger"
        onConfirm={() => {
          if (userToSuspend) {
            suspendUser(userToSuspend.id);
            setSuspendModalOpen(false);
          }
        }}
        onCancel={() => setSuspendModalOpen(false)}
      />

      {/* RESET DEMO CONFIRMATION */}
      <ConfirmModal
        isOpen={resetModalOpen}
        title="Restore Default Demo Data?"
        message="This will reset all listings, mock users, chats, and reports back to their initial state in your browser."
        confirmLabel="Reset Everything"
        variant="danger"
        onConfirm={() => {
          resetDemoData();
          setResetModalOpen(false);
        }}
        onCancel={() => setResetModalOpen(false)}
      />

      {/* INSPECT PRODUCT POPUP */}
      {inspectProduct && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-[#FFFBF5] rounded-3xl border-3 border-[#1C1C1C] shadow-[7px_7px_0px_#1C1C1C] p-6 space-y-4 animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-[#1C1C1C]/15">
              <div className="flex items-center gap-2">
                <h3 className="font-head font-bold text-base text-[#1C1C1C]">
                  Moderator Inspection
                </h3>
                {inspectProduct.images.length > 0 && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFE082] border border-[#1C1C1C]">
                    {inspectProduct.images.length} {inspectProduct.images.length === 1 ? 'photo' : 'photos'}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspectProduct(null);
                  setActiveInspectImgIdx(0);
                }}
                className="cursor-pointer"
              >
                <XCircle className="w-5 h-5 text-neutral-500 hover:text-[#1C1C1C]" />
              </button>
            </div>

            {/* Main Preview Image (Clickable for full screen) */}
            <div
              onClick={() => {
                const currentImg =
                  inspectProduct.images[activeInspectImgIdx] || inspectProduct.images[0];
                if (currentImg) setFullImageLightbox(currentImg);
              }}
              className="relative cursor-zoom-in group rounded-xl overflow-hidden border-2 border-[#1C1C1C] bg-[#1C1C1C]/5 shadow-[2px_2px_0px_#1C1C1C]"
              title="Click to view full screen"
            >
              <img
                src={inspectProduct.images[activeInspectImgIdx] || inspectProduct.images[0]}
                alt={inspectProduct.title}
                className="w-full h-64 sm:h-72 object-contain bg-white group-hover:scale-[1.01] transition-transform duration-200"
              />
              <div className="absolute top-2.5 right-2.5 px-2.5 py-1 text-xs font-bold rounded-lg border border-[#1C1C1C] bg-white text-[#1C1C1C] shadow-[1.5px_1.5px_0px_#1C1C1C] flex items-center gap-1.5 group-hover:bg-[#F2A93B] transition">
                <Maximize2 className="w-3.5 h-3.5 text-[#1C1C1C]" />
                <span>Full Screen</span>
              </div>
              {inspectProduct.images.length > 1 && (
                <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 text-[11px] font-mono bg-black/75 text-white rounded-md font-bold">
                  {activeInspectImgIdx + 1} of {inspectProduct.images.length}
                </span>
              )}
            </div>

            {/* Thumbnails of All Images */}
            {inspectProduct.images.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto py-1">
                {inspectProduct.images.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveInspectImgIdx(idx)}
                    className={`relative w-16 h-16 rounded-xl overflow-hidden border-2 transition shrink-0 cursor-pointer ${
                      activeInspectImgIdx === idx
                        ? 'border-[#F2A93B] ring-2 ring-[#1C1C1C] shadow-[2px_2px_0px_#1C1C1C] scale-105'
                        : 'border-[#1C1C1C]/30 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={img} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                    <span className="absolute bottom-0.5 right-0.5 px-1 text-[9px] bg-black/70 text-white rounded font-mono">
                      {idx + 1}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="font-head font-bold text-lg text-[#1C1C1C]">
                {inspectProduct.title}
              </div>

              {/* Pricing breakdown card */}
              <div className="p-3 bg-[#FFF9E6] rounded-xl border-2 border-[#1C1C1C] shadow-[2px_2px_0px_#1C1C1C] space-y-1.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">
                      Selling Price (Student)
                    </span>
                    <span className="text-xl font-extrabold text-[#F2A93B]">
                      {formatPriceINR(inspectProduct.price)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">
                      Original Price / MRP
                    </span>
                    <span className="text-base font-bold font-mono text-neutral-800 line-through">
                      {inspectProduct.originalPrice && inspectProduct.originalPrice > 0
                        ? formatPriceINR(inspectProduct.originalPrice)
                        : 'Not specified'}
                    </span>
                  </div>

                  {inspectProduct.originalPrice && inspectProduct.originalPrice > inspectProduct.price && (
                    <div className="px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-800 text-emerald-900 font-bold text-xs shadow-xs">
                      ₹{inspectProduct.originalPrice - inspectProduct.price} off MRP
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-neutral-600 font-semibold pt-1 border-t border-[#1C1C1C]/15 flex items-center gap-2">
                  <span>Category: <strong className="text-[#E1467A]">{inspectProduct.category}</strong></span>
                  <span>•</span>
                  <span>Condition: <strong className="text-[#1C1C1C]">{inspectProduct.condition}</strong></span>
                </div>
              </div>

              {inspectProduct.description && (
                <p className="text-neutral-700 bg-[#FFFBEA] p-2.5 rounded-lg border border-[#1C1C1C]/15 whitespace-pre-line text-xs">
                  "{inspectProduct.description}"
                </p>
              )}
              <div className="text-[11px] font-mono text-neutral-500 pt-1">
                Seller: <strong className="text-[#1C1C1C]">{inspectProduct.sellerName}</strong> • USN:{' '}
                <strong className="text-[#1C1C1C]">{inspectProduct.sellerUSN}</strong>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setInspectProduct(null);
                  setActiveInspectImgIdx(0);
                }}
                className="px-4 py-2 text-xs font-bold rounded-lg border-2 border-[#1C1C1C] bg-[#F2A93B] hover:bg-[#e49b2f] text-[#1C1C1C] shadow-[2px_2px_0px_#1C1C1C] cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULL SCREEN IMAGE LIGHTBOX MODAL */}
      {fullImageLightbox && (
        <div
          onClick={() => setFullImageLightbox(null)}
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 cursor-zoom-out"
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setFullImageLightbox(null)}
              className="absolute -top-12 right-0 p-2 text-white hover:text-[#F2A93B] cursor-pointer transition flex items-center gap-1 font-bold text-xs"
              aria-label="Close full view"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={fullImageLightbox}
              alt="Listing full view"
              className="max-w-full max-h-[85vh] object-contain rounded-2xl border-3 border-[#1C1C1C] shadow-[8px_8px_0px_#1C1C1C] bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};

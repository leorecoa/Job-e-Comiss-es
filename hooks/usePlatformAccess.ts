import React from 'react';
import { getIsSuperAdmin } from '../services/platformAdminRepository';
import { getSupportRole } from '../services/supportRepository';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';

// Acesso aos painéis da plataforma: os atalhos de Administração e Suporte só
// aparecem para quem o servidor confirma; sem as migrações correspondentes,
// nunca aparecem.
export function usePlatformAccess({
  userId,
  isAuthLoading,
  isPublicBookingRoute
}: {
  userId?: string;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
}) {
  const [isSuperAdmin, setIsSuperAdmin] = React.useState(false);
  const [isSupportStaff, setIsSupportStaff] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    if (!isSupabaseConfigured || shouldUseLocalFallback || isAuthLoading
      || !userId || isPublicBookingRoute) {
      setIsSuperAdmin(false);
      setIsSupportStaff(false);
      return;
    }
    void getIsSuperAdmin().then((value) => { if (!cancelled) setIsSuperAdmin(value); });
    void getSupportRole().then((role) => {
      if (!cancelled) setIsSupportStaff(role !== null);
    });
    return () => { cancelled = true; };
  }, [userId, isAuthLoading, isPublicBookingRoute]);

  return { isSuperAdmin, isSupportStaff };
}

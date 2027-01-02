import { useCallback, useEffect, type Dispatch, type SetStateAction } from 'react';
import type { TourStep } from '../components/tourUtils';
import { TOUR_STORAGE_KEY } from '../utils/appBootstrap';
import type { UserProfile } from '../types';

interface UseAppTourParams {
  userProfile: UserProfile | null;
  isPublicBookingRoute: boolean;
  authRole: string | undefined;
  viewMode: 'daily' | 'monthly';
  isTourOpen: boolean;
  setTourOpen: Dispatch<SetStateAction<boolean>>;
  isTourReopenRequested: boolean;
  setTourReopenRequested: Dispatch<SetStateAction<boolean>>;
  // Reabrir o tour volta para a Agenda pela navegação do painel, para o
  // hash acompanhar a tela em vez de só trocar o modo de visão.
  navigateToAgenda: () => void;
}

// TOUR STEPS CONFIG
const tourSteps: TourStep[] = [
  {
    targetId: 'tour-stats',
    title: 'Resumo do dia',
    content: 'Aqui aparecem os principais números e atendimentos do período selecionado.',
    position: 'bottom'
  },
  {
    targetId: 'tour-actions',
    title: 'Ações rápidas',
    content: 'Use esta área para agendar, registrar vales e abrir funções operacionais.',
    position: 'bottom'
  },
  {
    targetId: 'tour-filters',
    title: 'Relatórios',
    content: 'Aqui você consulta resultados e gera relatórios do período.',
    position: 'bottom'
  }
];

/**
 * Tour guiado do painel do dono: abertura automática na primeira vez (ou
 * quando reaberto pelo botão Ajuda), conclusão e reabertura.
 * Extraído do App.tsx sem mudança de comportamento (etapa 13 da quebra
 * gradual). O estado aberto/reabertura continua em hooks/useAppUiState.ts.
 */
export const useAppTour = ({
  userProfile,
  isPublicBookingRoute,
  authRole,
  viewMode,
  isTourOpen,
  setTourOpen,
  isTourReopenRequested,
  setTourReopenRequested,
  navigateToAgenda
}: UseAppTourParams) => {
  // Check for First Time Tour
  useEffect(() => {
    const shouldAutoOpen = Boolean(userProfile && !localStorage.getItem(TOUR_STORAGE_KEY));
    const shouldOpen = Boolean(
      userProfile
      && !isPublicBookingRoute
      && authRole !== 'barber'
      && viewMode === 'daily'
      && !isTourOpen
      && (shouldAutoOpen || isTourReopenRequested)
    );

    if (!shouldOpen) return;

    let cancelled = false;
    let attempts = 0;
    let timeoutId: number | undefined;

    const tryOpenTour = async () => {
      if (cancelled) return;

      const { areTourTargetsReady } = await import('../components/tourUtils');
      if (cancelled) return;

      if (areTourTargetsReady()) {
        setTourOpen(true);
        setTourReopenRequested(false);
        return;
      }

      attempts += 1;
      if (attempts < 30) {
        timeoutId = window.setTimeout(tryOpenTour, 100);
        return;
      }

      setTourReopenRequested(false);
    };

    timeoutId = window.setTimeout(tryOpenTour, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [authRole, isPublicBookingRoute, isTourOpen, isTourReopenRequested, userProfile, viewMode]);

  const handleTourComplete = () => {
    setTourOpen(false);
    setTourReopenRequested(false);
    localStorage.setItem(TOUR_STORAGE_KEY, 'true');
  };

  const handleReopenTour = useCallback(() => {
    navigateToAgenda();
    setTourOpen(false);
    setTourReopenRequested(true);
  }, [navigateToAgenda]);

  return {
    tourSteps,
    handleTourComplete,
    handleReopenTour
  };
};

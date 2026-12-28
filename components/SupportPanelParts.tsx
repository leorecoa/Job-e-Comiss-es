import React, { useEffect, useState } from 'react';
import type {
  StaffRole,
  SupportAccessIssue,
  SupportBarbershop,
  SupportEffectiveStatus,
  SupportInvitation
} from '../services/supportRepository';
import { Badge, Button, Input, Surface } from './ui';

/**
 * Rótulos, formatação e peças da área de suporte, incluindo o link do
 * convite reenviado com copiar e ocultar. Extraído de SupportPanel sem
 * mudança de comportamento; o painel reexporta rótulos e formatador.
 */

export const SUPPORT_STATUS_LABEL: Record<SupportEffectiveStatus, string> = {
  unassigned: 'Sem assinatura',
  pending: 'Aguardando pagamento',
  trial: 'Em teste grátis',
  active: 'Ativa',
  past_due: 'Inadimplente (tolerância)',
  blocked: 'Bloqueada',
  canceled: 'Cancelada'
};

export const STATUS_TONE: Record<SupportEffectiveStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  unassigned: 'neutral',
  pending: 'warning',
  trial: 'success',
  active: 'success',
  past_due: 'warning',
  blocked: 'danger',
  canceled: 'neutral'
};

export const STAFF_ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: 'Administrador',
  support: 'Suporte'
};

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  support_viewed: 'Abriu a área de suporte',
  support_searched: 'Buscou barbearia',
  support_shop_viewed: 'Abriu o detalhe da barbearia',
  support_denied: 'Tentativa sem permissão',
  support_note_added: 'Registrou observação interna',
  support_invite_resent: 'Reenviou convite de equipe',
  support_access_unblocked: 'Desbloqueio operacional (reativação)',
  support_action_rejected: 'Ação recusada pelas regras'
};

export const INVITATION_STATE_LABEL: Record<SupportInvitation['state'], string> = {
  pending: 'Aguardando aceite',
  expired: 'Expirado',
  accepted: 'Aceito',
  revoked: 'Revogado'
};

export const ISSUE_TONE: Record<SupportAccessIssue['severity'], 'danger' | 'warning' | 'neutral'> = {
  danger: 'danger',
  warning: 'warning',
  info: 'neutral'
};

export const formatSupportDate = (iso: string | null): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export const SectionTitle: React.FC<{ children: React.ReactNode; detail?: string }> = ({
  children, detail
}) => (
  <div className="mt-8">
    <h2 className="font-display text-2xl font-bold text-foreground">{children}</h2>
    {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
  </div>
);


export type PendingUnblock = {
  targetType: 'barbershop' | 'profile' | 'barber';
  targetId: string;
  label: string;
};


export const ShopRow: React.FC<{
  shop: SupportBarbershop;
  selected: boolean;
  onSelect: () => void;
}> = ({ shop, selected, onSelect }) => (
  <li className="border-b border-border py-4 last:border-b-0">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="font-bold text-foreground">
          {shop.name}
          {!shop.active && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">(inativa)</span>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          /book/{shop.slug} · desde {formatSupportDate(shop.createdAt)}
        </p>
        <p className="text-sm text-muted-foreground">
          Dono: {shop.ownerName || '—'}
          {shop.ownerEmail ? ` (${shop.ownerEmail})` : ''}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {shop.activeUsers} de {shop.totalUsers} usuários ativos ·{' '}
          {shop.activeBarbers} de {shop.totalBarbers} barbeiros ativos
          {shop.expiredInvitations > 0
            && ` · ${shop.expiredInvitations} convite(s) expirado(s)`}
          {shop.pendingInvitations > 0
            && ` · ${shop.pendingInvitations} convite(s) aguardando aceite`}
        </p>
      </div>
      <div className="flex flex-col items-end gap-2">
        <Badge tone={STATUS_TONE[shop.effectiveStatus]}>
          {SUPPORT_STATUS_LABEL[shop.effectiveStatus]}
        </Badge>
        <Button type="button" variant={selected ? 'primary' : 'secondary'} onClick={onSelect}>
          {selected ? 'Atendendo' : 'Atender'}
        </Button>
      </div>
    </div>
  </li>
);


/**
 * Link do convite reenviado: botão de copiar e ocultação visual após
 * copiar, ao ocultar manualmente ou quando o prazo de 48 horas vence.
 * Ocultar é só apresentação nesta tela — o link copiado continua válido
 * para a pessoa convidada aceitar, sem nenhuma mudança no aceite.
 */
export const ResentInviteLink: React.FC<{
  link: string;
  expiresAt?: string | null;
}> = ({ link, expiresAt }) => {
  const alreadyExpired = Boolean(
    expiresAt && Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) <= Date.now()
  );
  const [hidden, setHidden] = useState(alreadyExpired);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [expired, setExpired] = useState(alreadyExpired);

  useEffect(() => {
    setHidden(false);
    setCopied(false);
    setCopyError(false);
    setExpired(false);
  }, [link]);

  useEffect(() => {
    if (!expiresAt) return undefined;
    const remaining = Date.parse(expiresAt) - Date.now();
    if (!Number.isFinite(remaining)) return undefined;
    if (remaining <= 0) {
      setExpired(true);
      setHidden(true);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setExpired(true);
      setHidden(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [expiresAt, link]);

  const copyLink = async (): Promise<void> => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setCopyError(false);
      setHidden(true);
    } catch {
      setCopyError(true);
    }
  };

  return (
    <Surface className="mt-6 p-4">
      <p className="font-bold text-foreground">Link do convite reenviado</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Envie este link para a pessoa convidada. Ele vale por 48 horas,
        aparece só agora e o link anterior foi revogado.
      </p>
      {expired ? (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          O prazo deste link venceu e ele foi ocultado. Reenvie o convite
          para gerar um link novo.
        </p>
      ) : hidden ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground" role="status">
            {copied
              ? 'Link copiado e ocultado. Ele continua válido para quem recebeu.'
              : 'Link ocultado nesta tela. Ele continua válido para quem recebeu.'}
          </p>
          <Button type="button" variant="secondary" onClick={() => setHidden(false)}>
            Mostrar novamente
          </Button>
        </div>
      ) : (
        <>
          <Input
            readOnly
            value={link}
            aria-label="Link do convite reenviado"
            className="mt-3 w-full"
            onFocus={(event) => event.target.select()}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={() => void copyLink()}>
              Copiar link
            </Button>
            <Button type="button" variant="secondary" onClick={() => setHidden(true)}>
              Ocultar link
            </Button>
          </div>
          {copyError && (
            <p className="mt-2 text-sm text-muted-foreground" role="alert">
              Não foi possível copiar automaticamente. Selecione o link
              acima e copie manualmente.
            </p>
          )}
        </>
      )}
    </Surface>
  );
};

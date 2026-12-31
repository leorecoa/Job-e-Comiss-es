import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, InlineNotice, Input, Surface } from './ui';
import { PasswordField } from './PasswordField';
import {
  AccountDeletionError,
  canSubmitAccountDeletion,
  postAccountDeletion
} from '../services/accountDeletionRepository';
import { signOut } from '../services/authRepository';

export type AccountDeletionRole = 'owner' | 'barber';

const OWNER_WARNINGS = [
  'Sua conta e o acesso de toda a equipe a esta barbearia são encerrados. As contas dos profissionais não são apagadas, mas eles perdem o vínculo com a barbearia.',
  'Agendamentos futuros são apagados e o link público de agendamento deixa de funcionar. Avise seus clientes antes.',
  'Nome, telefones, endereço, imagens e dados dos clientes são apagados ou anonimizados.',
  'O programa de selos é encerrado: cartões, saldos e links dos clientes são apagados e os passes salvos na Google Wallet são inativados.',
  'Valores de atendimentos, comissões, vales, pagamentos e cobranças da assinatura são mantidos sem identificação, pelo prazo exigido por obrigações fiscais e trabalhistas.',
  'Se houver assinatura ativa, cancele antes em Gestão → Plano.',
  'Não há como desfazer nem recuperar os dados depois.'
];

const BARBER_WARNINGS = [
  'Sua conta, seu acesso à agenda, sua foto e sua jornada são apagados.',
  'Seu nome é removido dos atendimentos, vales e pagamentos de comissão já registrados.',
  'Os dados dos clientes e os valores da barbearia permanecem com a barbearia, sem o seu nome.',
  'Não há como desfazer nem recuperar os dados depois.'
];

export const accountDeletionWarnings = (
  role: AccountDeletionRole
): string[] => (role === 'owner' ? OWNER_WARNINGS : BARBER_WARNINGS);

/**
 * Zona de exclusão da própria conta, com confirmação forte: avisos do
 * que some e do que é retido, palavra EXCLUIR e senha atual conferida
 * no servidor. Em caso de sucesso, encerra a sessão local e leva à
 * página pública de confirmação.
 */
export const AccountDeletionPanel: React.FC<{
  role: AccountDeletionRole;
}> = ({ role }) => {
  const [expanded, setExpanded] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!canSubmitAccountDeletion(confirmation, password) || busy) return;
    setBusy(true);
    setError(null);
    try {
      await postAccountDeletion(password);
      await signOut().catch(() => undefined);
      window.location.assign('/excluir-conta?concluida=1');
    } catch (caught) {
      setError(caught instanceof AccountDeletionError
        ? caught.message
        : 'Não foi possível concluir a exclusão agora. Tente novamente.');
      setBusy(false);
    }
  };

  return (
    <Surface className="p-6">
      <h2 className="font-display text-xl font-bold text-foreground">
        Excluir minha conta
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--color-muted)]">
        {role === 'owner'
          ? 'Encerra sua conta e esta barbearia no sistema, apagando ou anonimizando os dados pessoais.'
          : 'Encerra sua conta e remove seus dados pessoais do sistema.'}{' '}
        Antes de decidir, leia a{' '}
        <a href="/privacidade" className="ui-auth-link">política de privacidade</a>{' '}
        e a página{' '}
        <a href="/excluir-conta" className="ui-auth-link">Excluir conta</a>.
      </p>

      {!expanded ? (
        <Button
          type="button"
          variant="danger"
          className="mt-4 min-h-11"
          onClick={() => setExpanded(true)}
        >
          <Trash2 size={18} aria-hidden="true" />
          Quero excluir minha conta
        </Button>
      ) : (
        <div className="mt-4 space-y-4">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground">
            {accountDeletionWarnings(role).map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>

          {error && <InlineNotice tone="error">{error}</InlineNotice>}

          <Input
            id={`account-deletion-confirmation-${role}`}
            label="Digite EXCLUIR para confirmar"
            value={confirmation}
            autoComplete="off"
            autoCapitalize="characters"
            onChange={(event) => setConfirmation(event.target.value)}
          />
          <PasswordField
            id={`account-deletion-password-${role}`}
            label="Senha atual da sua conta"
            value={password}
            autoComplete="current-password"
            onChange={setPassword}
          />

          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              loading={busy}
              disabled={!canSubmitAccountDeletion(confirmation, password)}
              onClick={() => void handleDelete()}
            >
              {busy ? 'Excluindo…' : 'Excluir minha conta para sempre'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={busy}
              onClick={() => {
                setExpanded(false);
                setConfirmation('');
                setPassword('');
                setError(null);
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </Surface>
  );
};

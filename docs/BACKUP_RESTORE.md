# Backup e restauração

Os dados do Job e Comissões vivem no **Supabase** (banco multi-tenant com
RLS), não no navegador. Este documento resume a rotina; o procedimento
completo, com comandos e ensaio de restauração, está em
[supabase-backup-recovery-runbook.md](supabase-backup-recovery-runbook.md).

## Quando fazer backup

- Antes de aplicar qualquer migração em produção (ex.: 046–050, na ordem
  do [checklist de produção](checklist-producao.md)).
- Antes de ativar a cobrança em produção ou trocar chaves.
- Em rotina fixa enquanto o backup for manual (ex.: toda semana, no mesmo
  dia), porque não há automação nem alerta de falha no plano atual.

## Como fazer

1. Siga a seção "Create a logical backup" do runbook.
2. Guarde o arquivo fora do Supabase, em mais de um lugar seguro.
3. Anote data e hora — é esse arquivo que define até onde dá para voltar
   (não há PITR no plano atual).

## Como restaurar

- Ensaio e validação: seções "Restore rehearsal: local only" e "Restore
  validation" do runbook — restaure primeiro em ambiente local, nunca
  direto em produção sem conferir.
- Incidente real: siga o "Incident checklist" do runbook.

## Cuidados

- Backup contém dados pessoais de clientes: não compartilhe publicamente,
  não envie por issue do GitHub nem por chat.
- Arquivos de backup antigos devem ser descartados com segurança
  (retenção mínima necessária) — ver "Retention and disposal" no runbook.
- Exportações do app (relatórios PDF/CSV, CSV do fechamento mensal) são
  cópia dos números para o dono, mas **não** substituem o backup do banco.

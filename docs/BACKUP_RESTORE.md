# Backup e restauração

Os dados do Job & Comissões vivem no **Supabase** (banco multi-tenant com
RLS), não no navegador. Este documento resume a rotina; o procedimento
completo, com comandos e ensaio de restauração, está em
[supabase-backup-recovery-runbook.md](supabase-backup-recovery-runbook.md).

## Quando fazer backup

- Antes de aplicar qualquer migração futura em produção, seguindo o
  [checklist de produção](checklist-producao.md).
- Antes de ativar a cobrança em produção ou trocar chaves.
- Em rotina fixa semanal, no mesmo dia, porque a decisão vigente
  (2026-12-31) é permanecer no plano gratuito, sem backup automático
  pago nem PITR: sem automação, o ponto de retorno é a última
  exportação bem-sucedida.

## Como fazer

1. Exporte as tabelas públicas no formato JSON com manifesto
   (`tables`, `columns`, `counts`) praticado antes de cada migração, ou
   siga a seção "Create a logical backup" do runbook para o dump
   lógico completo.
2. Valide na hora, sem tocar banco:
   `node scripts/backup-restore-rehearsal.mjs <backup.json> --validate-only`
3. Guarde o arquivo fora do Supabase, em mais de um lugar seguro, com
   data, hora e SHA-256 anotados — é esse arquivo que define até onde
   dá para voltar (não há PITR no plano gratuito).

## Como restaurar

- Ensaio e validação: `scripts/backup-restore-rehearsal.mjs` restaura o
  JSON em PostgreSQL descartável local e confere contagens e valores
  (recusa destino remoto); o contrato executado na CI repete o ensaio
  completo com dado fictício a cada PR. O ensaio completo do dump lógico segue as seções "Restore
  rehearsal: local only" e "Restore validation" do runbook — restaure
  primeiro em ambiente local, nunca direto em produção sem conferir.
- O JSON não contém senhas/identidades do Auth, objetos físicos do
  Storage nem segredos (`excluded: "auth passwords, storage, secrets"`):
  recuperação completa exige recriar contas, reenviar arquivos de marca
  da cópia separada e recriar segredos nos painéis, conforme o runbook.
  Ensaio datado mais recente: 2026-12-31, 30 tabelas e 180 linhas do
  backup pré-migração 076 restauradas e conferidas localmente.
- Incidente real: siga o "Incident checklist" do runbook.

## Cuidados

- Backup contém dados pessoais de clientes: não compartilhe publicamente,
  não envie por issue do GitHub nem por chat.
- Arquivos de backup antigos devem ser descartados com segurança
  (retenção mínima necessária) — ver "Retention and disposal" no runbook.
- Exportações do app (relatórios PDF/CSV, CSV do fechamento mensal) são
  cópia dos números para o dono, mas **não** substituem o backup do banco.

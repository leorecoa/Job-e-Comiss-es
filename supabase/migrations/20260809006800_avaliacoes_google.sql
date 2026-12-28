-- Avaliações do Google na página pública da barbearia.
-- Link oficial da ficha e exibição opt-in; sem nota armazenada.
-- Colunas novas com padrão desligado: nenhuma barbearia existente muda
-- de comportamento e nenhum registro é apagado ou reescrito.

alter table public.barbershops
  add column if not exists google_reviews_url text,
  add column if not exists google_reviews_enabled boolean not null default false;

alter table public.barbershops
  drop constraint if exists barbershops_google_reviews_url_safe;

alter table public.barbershops
  add constraint barbershops_google_reviews_url_safe check (
    google_reviews_url is null
    or (
      char_length(google_reviews_url) <= 500
      and google_reviews_url ~ '^https://(g\.page|maps\.app\.goo\.gl|goo\.gl|www\.google\.com|google\.com|maps\.google\.com|www\.google\.com\.br|google\.com\.br|maps\.google\.com\.br|search\.google\.com)(/.*)?$'
    )
  );

alter table public.barbershops
  drop constraint if exists barbershops_google_reviews_enabled_requires_url;

alter table public.barbershops
  add constraint barbershops_google_reviews_enabled_requires_url check (
    google_reviews_enabled = false or google_reviews_url is not null
  );

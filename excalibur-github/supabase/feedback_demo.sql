-- Tabela auxiliar de feedback da demo (opcional).
-- Somente dados de feedback. Observações analíticas NUNCA devem ser gravadas aqui.
create table if not exists public.feedback_demo (
  id bigint generated always as identity primary key,
  nome text not null check (char_length(nome) between 1 and 100),
  unidade text check (char_length(unidade) <= 100),
  nota smallint not null check (nota between 1 and 5),
  comentario text check (char_length(comentario) <= 1000),
  criado_em timestamptz not null default now()
);

alter table public.feedback_demo enable row level security;

-- A anon key (pública) pode apenas INSERIR. Leitura, edição e exclusão ficam bloqueadas.
drop policy if exists "feedback_demo_insert_anon" on public.feedback_demo;
create policy "feedback_demo_insert_anon"
  on public.feedback_demo
  for insert
  to anon
  with check (true);

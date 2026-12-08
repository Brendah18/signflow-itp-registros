-- ========================================================
-- SCHEMA SQL PARA SUPABASE - SISTEMA MULTI-LISTA / MULTI-EVENTO
-- Proyecto: SignFlow Pro Multi-Event Cloud (Producción y Móviles)
-- ========================================================
-- Instrucciones:
-- 1. Ve a tu panel de Supabase (https://supabase.com) y entra a tu proyecto.
-- 2. En el menú lateral izquierdo, haz clic en "SQL Editor".
-- 3. Haz clic en "New Query", pega este código completo y pulsa "Run".
-- ========================================================

-- 1. Crear tabla de Listas / Eventos (con campos enriquecidos seguros)
CREATE TABLE IF NOT EXISTS public.listas (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    subtitulo TEXT DEFAULT '',
    descripcion TEXT DEFAULT '',
    estado TEXT DEFAULT 'en_proceso',
    etiquetas JSONB DEFAULT '[]'::jsonb,
    comentarios JSONB DEFAULT '[]'::jsonb,
    avances JSONB DEFAULT '[]'::jsonb,
    activa BOOLEAN DEFAULT true,
    timestamp BIGINT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Migración segura sin pérdida de datos para tablas existentes de listas
ALTER TABLE public.listas ADD COLUMN IF NOT EXISTS descripcion TEXT DEFAULT '';
ALTER TABLE public.listas ADD COLUMN IF NOT EXISTS estado TEXT DEFAULT 'en_proceso';
ALTER TABLE public.listas ADD COLUMN IF NOT EXISTS etiquetas JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.listas ADD COLUMN IF NOT EXISTS comentarios JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.listas ADD COLUMN IF NOT EXISTS avances JSONB DEFAULT '[]'::jsonb;

-- 2. Crear tabla de Registros vinculada a cada lista
CREATE TABLE IF NOT EXISTS public.registros (
    id TEXT PRIMARY KEY,
    lista_id TEXT NOT NULL REFERENCES public.listas(id) ON DELETE CASCADE,
    nombre TEXT NOT NULL,
    carrera TEXT NOT NULL,
    semestre TEXT DEFAULT 'No especificado',
    num_control TEXT NOT NULL,
    firma TEXT NOT NULL,
    fecha_hora TEXT NOT NULL,
    estado TEXT DEFAULT 'completado',
    notas TEXT DEFAULT '',
    timestamp BIGINT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Migración segura sin pérdida de datos para tablas existentes de registros
ALTER TABLE public.registros ADD COLUMN IF NOT EXISTS semestre TEXT DEFAULT 'No especificado';
ALTER TABLE public.registros ADD COLUMN IF NOT EXISTS estado TEXT DEFAULT 'completado';
ALTER TABLE public.registros ADD COLUMN IF NOT EXISTS notas TEXT DEFAULT '';

-- 3. Índices para acelerar consultas por lista
CREATE INDEX IF NOT EXISTS idx_registros_lista_id ON public.registros(lista_id);
CREATE INDEX IF NOT EXISTS idx_registros_timestamp ON public.registros(timestamp DESC);

-- 4. Permisos explícitos de esquema y tablas para usuarios anónimos (anon) y autenticados
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON TABLE public.listas TO anon, authenticated;
GRANT ALL ON TABLE public.registros TO anon, authenticated;

-- 5. Habilitar Row Level Security (RLS) con políticas públicas explícitas para anon
ALTER TABLE public.listas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registros ENABLE ROW LEVEL SECURITY;

-- Limpiar políticas previas si existen para evitar errores al re-ejecutar el script
DROP POLICY IF EXISTS "Permitir lectura publica de listas" ON public.listas;
DROP POLICY IF EXISTS "Permitir insercion de listas" ON public.listas;
DROP POLICY IF EXISTS "Permitir actualizacion de listas" ON public.listas;
DROP POLICY IF EXISTS "Permitir eliminacion de listas" ON public.listas;

DROP POLICY IF EXISTS "Permitir lectura publica de registros" ON public.registros;
DROP POLICY IF EXISTS "Permitir insercion publica de nuevos registros" ON public.registros;
DROP POLICY IF EXISTS "Permitir actualizacion de registros" ON public.registros;
DROP POLICY IF EXISTS "Permitir eliminacion de registros" ON public.registros;

-- 6. Políticas de Acceso Anónimo (Público) para Listas (SELECT, INSERT, UPDATE, DELETE)
CREATE POLICY "Permitir lectura publica de listas"
ON public.listas FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Permitir insercion de listas"
ON public.listas FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY "Permitir actualizacion de listas"
ON public.listas FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Permitir eliminacion de listas"
ON public.listas FOR DELETE TO anon, authenticated USING (true);

-- 7. Políticas de Acceso Anónimo (Público) para Registros (SELECT, INSERT, UPDATE, DELETE)
CREATE POLICY "Permitir lectura publica de registros"
ON public.registros FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Permitir insercion publica de nuevos registros"
ON public.registros FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY "Permitir actualizacion de registros"
ON public.registros FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Permitir eliminacion de registros"
ON public.registros FOR DELETE TO anon, authenticated USING (true);

-- 8. Insertar listas semilla por defecto para pruebas inmediatas si no existen
INSERT INTO public.listas (id, titulo, subtitulo, activa, timestamp)
VALUES 
  ('taller-robotica-2026', 'Taller de Robótica e Inteligencia Artificial', 'Auditorio de Ingeniería - 28 de Octubre 2026', true, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT - 3600000),
  ('dia-de-la-cultura', 'Día de la Cultura y Ciencia 2026', 'Plaza Cívica Universitaria - Octubre 2026', true, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT - 7200000),
  ('conferencia-bienvenida', 'Conferencia Magna de Bienvenida', 'Gimnasio Auditorio - Semestre 2026', true, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT - 10800000)
ON CONFLICT (id) DO NOTHING;

-- 9. Habilitar la replicación en Tiempo Real (Realtime) para ambas tablas
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'listas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.listas;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'registros'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.registros;
  END IF;
END $$;

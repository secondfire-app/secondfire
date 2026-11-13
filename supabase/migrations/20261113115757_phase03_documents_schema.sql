CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE TABLE public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
  origin text NOT NULL DEFAULT 'uploaded' CHECK (origin IN ('uploaded','connected','generated')),
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  UNIQUE (company_id,id)
);
CREATE TABLE public.document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  version_number integer NOT NULL CHECK (version_number>0),
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 240),
  media_type text NOT NULL CHECK (media_type IN ('text/plain','text/markdown','application/pdf')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  content_hash text NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  processing_status text NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending','processing','ready','failed')),
  failure_reason text CHECK (length(failure_reason) <= 1000),
  processing_token uuid,
  processed_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id,document_id) REFERENCES public.documents(company_id,id) ON DELETE CASCADE,
  UNIQUE (company_id,id), UNIQUE (company_id,document_id,version_number), UNIQUE (company_id,content_hash),
  CHECK (storage_path = company_id::text || '/' || document_id::text || '/' || id::text),
  CHECK ((processing_status='failed') = (failure_reason IS NOT NULL))
);
CREATE TABLE public.document_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('company','department','person')),
  access_level text NOT NULL DEFAULT 'read' CHECK (access_level IN ('read','write')),
  department_id uuid,
  user_id uuid,
  FOREIGN KEY (company_id,document_id) REFERENCES public.documents(company_id,id) ON DELETE CASCADE,
  FOREIGN KEY (company_id,department_id) REFERENCES public.departments(company_id,id) ON DELETE CASCADE,
  FOREIGN KEY (company_id,user_id) REFERENCES public.memberships(company_id,user_id) ON DELETE CASCADE,
  CHECK ((kind='company' AND department_id IS NULL AND user_id IS NULL)
    OR (kind='department' AND department_id IS NOT NULL AND user_id IS NULL)
    OR (kind='person' AND department_id IS NULL AND user_id IS NOT NULL)),
  UNIQUE NULLS NOT DISTINCT (company_id,document_id,kind,department_id,user_id)
);
CREATE TABLE public.document_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  previous_access jsonb NOT NULL,
  next_access jsonb NOT NULL,
  FOREIGN KEY (company_id,document_id) REFERENCES public.documents(company_id,id) ON DELETE CASCADE
);
CREATE TABLE public.document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  version_id uuid NOT NULL,
  chunk_index integer NOT NULL CHECK (chunk_index>=0),
  page_number integer CHECK (page_number>0),
  section text NOT NULL CHECK (length(section) BETWEEN 1 AND 240),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 4000),
  embedding extensions.vector(1024) NOT NULL,
  embedding_model text NOT NULL CHECK (embedding_model IN ('bge-m3','deterministic-test')),
  embedding_dimensions integer NOT NULL CHECK (embedding_dimensions=1024),
  suspicious boolean NOT NULL DEFAULT false,
  search_text tsvector GENERATED ALWAYS AS (to_tsvector('italian'::regconfig,content)) STORED,
  FOREIGN KEY (company_id,version_id) REFERENCES public.document_versions(company_id,id) ON DELETE CASCADE,
  UNIQUE (company_id,version_id,chunk_index)
);
CREATE TABLE public.agent_version_documents (
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  agent_version_id uuid NOT NULL,
  document_id uuid NOT NULL,
  PRIMARY KEY (company_id,agent_version_id,document_id),
  FOREIGN KEY (company_id,agent_version_id) REFERENCES public.agent_versions(company_id,id) ON DELETE CASCADE,
  FOREIGN KEY (company_id,document_id) REFERENCES public.documents(company_id,id)
);
CREATE INDEX document_access_document ON public.document_access(company_id,document_id);
CREATE INDEX document_versions_document ON public.document_versions(company_id,document_id,version_number DESC);
CREATE INDEX document_chunks_version ON public.document_chunks(company_id,version_id);
CREATE INDEX document_chunks_words ON public.document_chunks USING gin(search_text);
CREATE INDEX document_chunks_meaning ON public.document_chunks USING hnsw(embedding extensions.vector_cosine_ops);
CREATE INDEX documents_company ON public.documents(company_id);
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_version_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.documents, public.document_versions, public.document_access, public.document_access_events, public.document_chunks, public.agent_version_documents FROM anon, authenticated, service_role;
GRANT SELECT ON public.documents, public.document_versions, public.document_access, public.document_access_events, public.document_chunks, public.agent_version_documents TO authenticated;

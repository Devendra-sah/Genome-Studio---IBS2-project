CREATE TABLE IF NOT EXISTS analyses (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  input_name text NOT NULL,
  input_kind text NOT NULL,
  k integer NOT NULL,
  correction_algo text NOT NULL,
  max_records integer NOT NULL,
  summary jsonb NOT NULL,
  graph jsonb NOT NULL,
  record_preview jsonb NOT NULL,
  original_sequence text,
  corrected_sequence text
);

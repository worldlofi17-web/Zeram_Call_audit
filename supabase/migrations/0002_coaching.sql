CREATE TABLE coaching_rules (
  client_id varchar(36) PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  cutoff double precision NOT NULL DEFAULT 75 CHECK (cutoff BETWEEN 0 AND 100)
);

CREATE TABLE coaching_tasks (
  id varchar(36) PRIMARY KEY,
  client_id varchar(36) NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  call_id varchar(36) NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  audit_id varchar(36) REFERENCES audits(id) ON DELETE SET NULL,
  agent_id varchar(36) NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  score double precision NOT NULL CHECK (score BETWEEN 0 AND 100),
  cutoff double precision NOT NULL CHECK (cutoff BETWEEN 0 AND 100),
  criteria jsonb NOT NULL DEFAULT '[]',
  plan text NOT NULL,
  owner_id varchar(36) REFERENCES users(id) ON DELETE SET NULL,
  due_date varchar(10),
  status varchar(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'FOLLOW_UP_DUE', 'COMPLETED')),
  follow_up_audit_id varchar(36) REFERENCES audits(id) ON DELETE SET NULL,
  completion_reason text,
  reviewed_source jsonb,
  follow_up_evidence jsonb,
  review_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX coaching_tasks_call_uq ON coaching_tasks (call_id);
CREATE INDEX coaching_tasks_client_status_idx ON coaching_tasks (client_id, status);
ALTER TABLE coaching_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE coaching_tasks ENABLE ROW LEVEL SECURITY;

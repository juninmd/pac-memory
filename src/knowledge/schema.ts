export const DDL = `
CREATE TABLE IF NOT EXISTS knowledge (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  title           TEXT    NOT NULL,
  content         TEXT    NOT NULL,
  summary         TEXT    NOT NULL DEFAULT '',
  category        TEXT    NOT NULL DEFAULT 'uncategorized',
  source          TEXT    NOT NULL,
  metadata        TEXT    NOT NULL DEFAULT '{}',
  importance_score REAL   NOT NULL DEFAULT 0.5,
  pinned          INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  title, content, summary,
  content='knowledge',
  content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS knowledge_ai AFTER INSERT ON knowledge BEGIN
  INSERT INTO knowledge_fts(rowid, title, content, summary) VALUES (new.id, new.title, new.content, new.summary);
END;

CREATE TRIGGER IF NOT EXISTS knowledge_ad AFTER DELETE ON knowledge BEGIN
  INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, summary)
    VALUES ('delete', old.id, old.title, old.content, old.summary);
END;

CREATE TRIGGER IF NOT EXISTS knowledge_au AFTER UPDATE ON knowledge BEGIN
  INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, summary)
    VALUES ('delete', old.id, old.title, old.content, old.summary);
  INSERT INTO knowledge_fts(rowid, title, content, summary) VALUES (new.id, new.title, new.content, new.summary);
END;

CREATE TABLE IF NOT EXISTS sources (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT    NOT NULL UNIQUE,
  type         TEXT    NOT NULL,
  url          TEXT,
  config       TEXT    NOT NULL DEFAULT '{}',
  last_checked TEXT,
  is_active    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS evolution_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger_reason  TEXT NOT NULL,
  generated_file  TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending',
  gemini_prompt   TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_name      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'running',
  items_collected INTEGER NOT NULL DEFAULT 0,
  error           TEXT,
  started_at      TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at     TEXT
);

CREATE TABLE IF NOT EXISTS knowledge_embeddings (
  knowledge_id  INTEGER PRIMARY KEY REFERENCES knowledge(id) ON DELETE CASCADE,
  vector        TEXT    NOT NULL,
  model         TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge(category);
CREATE INDEX IF NOT EXISTS idx_knowledge_source ON knowledge(source);
CREATE INDEX IF NOT EXISTS idx_knowledge_updated ON knowledge(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_importance ON knowledge(importance_score DESC);
CREATE INDEX IF NOT EXISTS idx_sources_type ON sources(type);
CREATE INDEX IF NOT EXISTS idx_sources_active ON sources(is_active);
CREATE INDEX IF NOT EXISTS idx_agent_runs_agent ON agent_runs(agent_name, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_evolution_status ON evolution_log(status);

CREATE TABLE IF NOT EXISTS knowledge_metrics_snapshots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  captured_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  total           INTEGER NOT NULL,
  avg_importance  REAL    NOT NULL,
  stale_count     INTEGER NOT NULL,
  category_count  INTEGER NOT NULL,
  source_count    INTEGER NOT NULL,
  embedded_count  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_metrics_captured ON knowledge_metrics_snapshots(captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_knowledge_created_at  ON knowledge(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_source_cat  ON knowledge(source, category);
CREATE INDEX IF NOT EXISTS idx_evolution_log_created ON evolution_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_embeddings_model      ON knowledge_embeddings(model);

CREATE TABLE IF NOT EXISTS knowledge_revisions (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  knowledge_id     INTEGER NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  title            TEXT    NOT NULL,
  content          TEXT    NOT NULL,
  summary          TEXT    NOT NULL DEFAULT '',
  category         TEXT    NOT NULL,
  metadata         TEXT    NOT NULL DEFAULT '{}',
  importance_score REAL    NOT NULL DEFAULT 0.5,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_knowledge_revisions_kid
  ON knowledge_revisions(knowledge_id, id DESC);
`

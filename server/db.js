// Simple SQLite wrapper using better-sqlite3
import Database from 'better-sqlite3'
import path from 'node:path'
import fs from 'node:fs'

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data')
const DB_FILE = path.join(DATA_DIR, 'vonix.sqlite')

export function dbFileExists() {
  try {
    return fs.existsSync(DB_FILE)
  } catch {
    return false
  }
}

export function getDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  const db = new Database(DB_FILE)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  // Migrations (very simple)
  db.exec(`
    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY,
      name TEXT,
      host TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- Social: groups
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      blurb TEXT DEFAULT '',
      tag TEXT DEFAULT 'General',
      emoji TEXT DEFAULT '👥',
      about TEXT DEFAULT '',
      rules TEXT DEFAULT '[]', -- JSON array of strings
      privacy TEXT NOT NULL DEFAULT 'public' CHECK (privacy IN ('public','private')),
      join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','approval')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_groups_slug ON groups(slug);
    CREATE INDEX IF NOT EXISTS idx_groups_name ON groups(name);

    -- Social: group memberships
    CREATE TABLE IF NOT EXISTS group_members (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin','owner')),
      status TEXT NOT NULL DEFAULT 'joined' CHECK (status IN ('joined','pending','banned')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (group_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_gm_group ON group_members(group_id);
    CREATE INDEX IF NOT EXISTS idx_gm_user ON group_members(user_id);

    -- Social: posts
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      attachments TEXT DEFAULT '[]', -- JSON array of strings/objects
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_posts_group ON posts(group_id);
    CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
    CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at);

    -- Social: comments
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);
    CREATE INDEX IF NOT EXISTS idx_comments_author ON comments(author_id);

    -- Social: likes
    CREATE TABLE IF NOT EXISTS likes (
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (post_id, user_id)
    );
    
    -- Social: group invites
    CREATE TABLE IF NOT EXISTS group_invites (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      max_uses INTEGER,
      uses INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_invites_group ON group_invites(group_id);
    CREATE INDEX IF NOT EXISTS idx_invites_code ON group_invites(code);
  `)
  // Lightweight migrations for new columns on servers
  try {
    const scols = db.prepare("PRAGMA table_info(servers)").all()
    const hasMapUrl = scols.some(c => String(c.name) === 'map_url')
    if (!hasMapUrl) {
      db.prepare('ALTER TABLE servers ADD COLUMN map_url TEXT').run()
    }
    const hasBedrock = scols.some(c => String(c.name) === 'bedrock_port')
    if (!hasBedrock) {
      db.prepare('ALTER TABLE servers ADD COLUMN bedrock_port INTEGER').run()
    }
  } catch {
    // ignore
  }
  // Messaging tables
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('dm','group')),
        title TEXT,
        group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_conv_type ON conversations(type);
      CREATE INDEX IF NOT EXISTS idx_conv_group ON conversations(group_id);

      CREATE TABLE IF NOT EXISTS conversation_members (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','owner')),
        joined_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (conversation_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_cmem_conv ON conversation_members(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_cmem_user ON conversation_members(user_id);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_msg_created ON messages(created_at);
    `)
  } catch {
    // ignore
  }
  // Lightweight migrations for new columns
  try {
    const cols = db.prepare("PRAGMA table_info(groups)").all()
    const hasImageUrl = cols.some(c => String(c.name) === 'image_url')
    if (!hasImageUrl) {
      db.prepare('ALTER TABLE groups ADD COLUMN image_url TEXT').run()
    }
  } catch {
    // ignore
  }
  // Conversation members: add last_read_at for unread tracking
  try {
    const cmcols = db.prepare("PRAGMA table_info(conversation_members)").all()
    const hasLastRead = cmcols.some(c => String(c.name) === 'last_read_at')
    if (!hasLastRead) {
      db.prepare('ALTER TABLE conversation_members ADD COLUMN last_read_at TEXT').run()
    }
  } catch {
    // ignore
  }
  // Friends: friend requests table
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS friend_requests (
        id TEXT PRIMARY KEY,
        from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_fr_from ON friend_requests(from_user);
      CREATE INDEX IF NOT EXISTS idx_fr_to ON friend_requests(to_user);
      CREATE INDEX IF NOT EXISTS idx_fr_status ON friend_requests(status);
    `)
  } catch {
    // ignore
  }
  // Add optional profile fields to users
  try {
    const ucols = db.prepare("PRAGMA table_info(users)").all()
    const hasAbout = ucols.some(c => String(c.name) === 'about')
    if (!hasAbout) {
      db.prepare("ALTER TABLE users ADD COLUMN about TEXT DEFAULT ''").run()
    }
    const hasLastSeen = ucols.some(c => String(c.name) === 'last_seen')
    if (!hasLastSeen) {
      db.prepare("ALTER TABLE users ADD COLUMN last_seen TEXT").run()
    }
    const hasLastReq = ucols.some(c => String(c.name) === 'last_request_at')
    if (!hasLastReq) {
      db.prepare("ALTER TABLE users ADD COLUMN last_request_at TEXT").run()
    }
  } catch {
    // ignore
  }
  return db
}

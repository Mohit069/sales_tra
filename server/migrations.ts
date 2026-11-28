/** Schema migrations — append only. Each entry runs once, in order. */
export const MIGRATIONS: string[] = [
  /* v1 — initial schema */ `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin','sales')),
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    user_agent TEXT
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE counters (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );

  CREATE TABLE collections (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT,
    collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
    description TEXT,
    vein TEXT,
    grain TEXT,
    finishes TEXT NOT NULL DEFAULT '[]',
    thicknesses TEXT NOT NULL DEFAULT '[]',
    slab_size TEXT,
    colour_family TEXT,
    applications TEXT NOT NULL DEFAULT '[]',
    hsn_code TEXT,
    default_price REAL,
    default_unit TEXT,
    availability TEXT NOT NULL DEFAULT 'available',
    active INTEGER NOT NULL DEFAULT 1,
    archived INTEGER NOT NULL DEFAULT 0,
    visualizer_url TEXT,
    view360_url TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    source_slug TEXT UNIQUE,
    source_updated_at TEXT,
    sync_enabled INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_products_collection ON products(collection_id);

  CREATE TABLE product_images (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('slab','closeup','application','detail','other')),
    original TEXT NOT NULL,
    large TEXT NOT NULL,
    thumb TEXT NOT NULL,
    swatch TEXT NOT NULL,
    print TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    source_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_images_product ON product_images(product_id);

  CREATE TABLE clients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    contact_person TEXT,
    phone TEXT,
    email TEXT,
    billing_address TEXT,
    shipping_address TEXT,
    shipping_same INTEGER NOT NULL DEFAULT 1,
    gstin TEXT,
    state TEXT,
    state_code TEXT,
    country TEXT NOT NULL DEFAULT 'India',
    client_type TEXT,
    notes TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_clients_name ON clients(name);

  CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('proforma','invoice')),
    number TEXT UNIQUE,
    status TEXT NOT NULL,
    client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client TEXT NOT NULL DEFAULT '{}',
    issue_date TEXT NOT NULL,
    valid_until TEXT,
    due_date TEXT,
    reference TEXT,
    place_of_supply TEXT,
    place_of_supply_code TEXT,
    tax_mode TEXT NOT NULL DEFAULT 'auto',
    treatment TEXT NOT NULL DEFAULT 'intra',
    currency TEXT NOT NULL DEFAULT 'INR',
    additional_discount_type TEXT NOT NULL DEFAULT 'percent',
    additional_discount_value REAL NOT NULL DEFAULT 0,
    charges TEXT NOT NULL DEFAULT '[]',
    advance_amount REAL NOT NULL DEFAULT 0,
    round_off INTEGER NOT NULL DEFAULT 1,
    payment_terms TEXT,
    delivery_terms TEXT,
    notes TEXT,
    terms TEXT,
    internal_notes TEXT,
    show_showcase INTEGER NOT NULL DEFAULT 1,
    show_bank INTEGER NOT NULL DEFAULT 1,
    totals TEXT NOT NULL DEFAULT '{}',
    subtotal REAL NOT NULL DEFAULT 0,
    taxable_total REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    grand_total REAL NOT NULL DEFAULT 0,
    amount_paid REAL NOT NULL DEFAULT 0,
    source_document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
    salesperson_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sent_at TEXT,
    approved_at TEXT,
    rejected_at TEXT,
    converted_at TEXT,
    issued_at TEXT,
    cancelled_at TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_documents_type_status ON documents(type, status);
  CREATE INDEX idx_documents_client ON documents(client_id);
  CREATE INDEX idx_documents_source ON documents(source_document_id);
  CREATE INDEX idx_documents_issue ON documents(issue_date);

  CREATE TABLE document_items (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    is_custom INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    code TEXT,
    collection TEXT,
    image_id INTEGER,
    image_thumb TEXT,
    image_swatch TEXT,
    image_print TEXT,
    size TEXT,
    thickness TEXT,
    finish TEXT,
    hsn_code TEXT,
    quantity REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'sqft',
    slabs REAL,
    rate REAL NOT NULL DEFAULT 0,
    discount_type TEXT NOT NULL DEFAULT 'percent',
    discount_value REAL NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 0,
    note TEXT,
    gross REAL NOT NULL DEFAULT 0,
    discount REAL NOT NULL DEFAULT 0,
    net REAL NOT NULL DEFAULT 0,
    taxable REAL NOT NULL DEFAULT 0,
    tax REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_items_document ON document_items(document_id);
  CREATE INDEX idx_items_product ON document_items(product_id);

  CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    amount REAL NOT NULL,
    method TEXT,
    reference TEXT,
    note TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_payments_document ON payments(document_id);

  CREATE TABLE document_events (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_events_document ON document_events(document_id);

  CREATE TABLE share_links (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT,
    revoked_at TEXT,
    view_count INTEGER NOT NULL DEFAULT 0,
    last_viewed_at TEXT
  );
  CREATE INDEX idx_share_document ON share_links(document_id);
  `,

  /* v2 — online quotation requests from the public client page */ `
  CREATE TABLE enquiries (
    id INTEGER PRIMARY KEY,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    company TEXT,
    city TEXT,
    state TEXT,
    state_code TEXT,
    client_type TEXT,
    message TEXT,
    items TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'new',
    client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
    handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    staff_note TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_enquiries_status ON enquiries(status);
  `,

  /* v3 — attempt counters for sign-in and the public form (the PHP edition keeps no memory between requests) */ `
  CREATE TABLE throttle (
    key TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_throttle_key ON throttle(key, at);
  `,

  /* v4 — reference and salesperson on client requests */ `
  ALTER TABLE enquiries ADD COLUMN reference TEXT;
  ALTER TABLE enquiries ADD COLUMN salesperson_name TEXT;
  ALTER TABLE enquiries ADD COLUMN salesperson_phone TEXT;
  `,
];

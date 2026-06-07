import sqlite3
import os
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(__file__), "monitor.db")

def get_connection():
    """Returns a connection to the SQLite database with row factory enabled."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    # Enable foreign keys
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn

def init_db():
    """Initializes the database schema if it doesn't already exist."""
    conn = get_connection()
    cursor = conn.cursor()
    
    # 1. Create products table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url TEXT UNIQUE NOT NULL,
            title TEXT NOT NULL,
            current_price REAL,
            target_price REAL NOT NULL,
            image_url TEXT,
            selector TEXT,
            created_at TEXT NOT NULL
        );
    """)
    
    # 2. Create price history table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS price_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            price REAL NOT NULL,
            timestamp TEXT NOT NULL,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
        );
    """)
    
    # 3. Create settings table (single row with id=1)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            webhook_url TEXT,
            webhook_type TEXT DEFAULT 'none'
        );
    """)
    
    # Insert default settings if not exists
    cursor.execute("""
        INSERT OR IGNORE INTO settings (id, webhook_url, webhook_type)
        VALUES (1, '', 'none');
    """)
    
    conn.commit()
    conn.close()

# --- Product DB Operations ---

def add_product(url: str, title: str, current_price: float, target_price: float, image_url: str = None, selector: str = None):
    """Adds a new product and records its initial price in history."""
    conn = get_connection()
    cursor = conn.cursor()
    created_at = datetime.now().isoformat()
    
    try:
        # Insert product
        cursor.execute("""
            INSERT INTO products (url, title, current_price, target_price, image_url, selector, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?);
        """, (url, title, current_price, target_price, image_url, selector, created_at))
        
        product_id = cursor.lastrowid
        
        # Insert initial price history
        if current_price is not None:
            cursor.execute("""
                INSERT INTO price_history (product_id, price, timestamp)
                VALUES (?, ?, ?);
            """, (product_id, current_price, created_at))
            
        conn.commit()
        return product_id
    except sqlite3.IntegrityError:
        # Product already exists, update target price and selector instead
        cursor.execute("""
            UPDATE products 
            SET target_price = ?, selector = ?
            WHERE url = ?;
        """, (target_price, selector, url))
        
        cursor.execute("SELECT id FROM products WHERE url = ?;", (url,))
        product_id = cursor.fetchone()[0]
        conn.commit()
        return product_id
    finally:
        conn.close()

def get_products():
    """Retrieves all products, including their recent price history."""
    conn = get_connection()
    cursor = conn.cursor()
    
    # Get all products
    cursor.execute("SELECT * FROM products ORDER BY created_at DESC;")
    products = [dict(row) for row in cursor.fetchall()]
    
    # Get price history for each product
    for product in products:
        cursor.execute("""
            SELECT price, timestamp 
            FROM price_history 
            WHERE product_id = ? 
            ORDER BY timestamp ASC;
        """, (product["id"],))
        product["history"] = [dict(row) for row in cursor.fetchall()]
        
    conn.close()
    return products

def get_product(product_id: int):
    """Retrieves a single product and its price history."""
    conn = get_connection()
    cursor = conn.cursor()
    
    cursor.execute("SELECT * FROM products WHERE id = ?;", (product_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return None
        
    product = dict(row)
    
    cursor.execute("""
        SELECT price, timestamp 
        FROM price_history 
        WHERE product_id = ? 
        ORDER BY timestamp ASC;
    """, (product["id"],))
    product["history"] = [dict(row) for row in cursor.fetchall()]
    
    conn.close()
    return product

def delete_product(product_id: int):
    """Deletes a product and its history cascade."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM products WHERE id = ?;", (product_id,))
    conn.commit()
    conn.close()

def update_product_price(product_id: int, new_price: float):
    """Updates a product's current price and appends to price history."""
    conn = get_connection()
    cursor = conn.cursor()
    timestamp = datetime.now().isoformat()
    
    cursor.execute("""
        UPDATE products 
        SET current_price = ? 
        WHERE id = ?;
    """, (new_price, product_id))
    
    cursor.execute("""
        INSERT INTO price_history (product_id, price, timestamp)
        VALUES (?, ?, ?);
    """, (product_id, new_price, timestamp))
    
    conn.commit()
    conn.close()

# --- Settings DB Operations ---

def get_settings():
    """Gets the webhook settings."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT webhook_url, webhook_type FROM settings WHERE id = 1;")
    row = cursor.fetchone()
    conn.close()
    if row:
        return dict(row)
    return {"webhook_url": "", "webhook_type": "none"}

def update_settings(webhook_url: str, webhook_type: str):
    """Updates the webhook settings."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE settings 
        SET webhook_url = ?, webhook_type = ? 
        WHERE id = 1;
    """, (webhook_url, webhook_type))
    conn.commit()
    conn.close()

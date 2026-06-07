import threading
import time
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, HttpUrl
from typing import Optional
import os

from database import (
    init_db, add_product, get_products, get_product, 
    delete_product, update_product_price, get_settings, update_settings
)
from scraper import scrape_product_details, trigger_notification

app = FastAPI(title="Price Drop Monitor API")

# Allow all origins (dev mode)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize database on startup
init_db()

# --- Request Models ---
class ProductCreate(BaseModel):
    url: str
    target_price: float
    selector: Optional[str] = None

class SettingsUpdate(BaseModel):
    webhook_url: str
    webhook_type: str  # 'discord', 'slack', 'none'

class WebhookTest(BaseModel):
    webhook_url: str
    webhook_type: str

# --- Memory Logs for UI Logs Console ---
scan_logs = []

def add_scan_log(message: str):
    timestamp = time.strftime("%H:%M:%S")
    scan_logs.append(f"[{timestamp}] {message}")
    # Keep last 50 logs
    if len(scan_logs) > 50:
        scan_logs.pop(0)

# --- Background Scheduler ---
scheduler_event = threading.Event()

def scan_all_products_job():
    """Scrapes all products, checks for price drops, and sends alerts."""
    try:
        products = get_products()
        if not products:
            add_scan_log("Scheduler: No products to scan.")
            return
            
        settings = get_settings()
        webhook_url = settings["webhook_url"]
        webhook_type = settings["webhook_type"]
        
        add_scan_log(f"Scheduler: Starting scan of {len(products)} products...")
        
        for product in products:
            try:
                details = scrape_product_details(product["url"], product["selector"])
                new_price = details["price"]
                old_price = product["current_price"]
                
                if new_price <= 0:
                    add_scan_log(f"Scheduler Warning: Scraped price for '{product['title']}' was ₹0.00 or could not be parsed. Skipping.")
                    continue
                
                # Check for price drop
                # Alert triggers if new price is less than previous price AND less than or equal to target price
                price_dropped = old_price is not None and new_price < old_price
                target_met = new_price <= product["target_price"]
                
                # Update database
                update_product_price(product["id"], new_price)
                
                log_msg = f"Scraped '{product['title']}': Price ₹{new_price:.2f}"
                if old_price:
                    log_msg += f" (was ₹{old_price:.2f})"
                add_scan_log(log_msg)
                
                if price_dropped and target_met:
                    add_scan_log(f"🚨 ALERT: '{product['title']}' dropped to ₹{new_price:.2f}! (Target: ₹{product['target_price']:.2f})")
                    if webhook_url and webhook_type != "none":
                        success = trigger_notification(
                            webhook_url, webhook_type, product["title"], product["url"],
                            old_price, new_price, product["target_price"], product["image_url"]
                        )
                        if success:
                            add_scan_log(f"Webhook alert sent to {webhook_type} successfully.")
                        else:
                            add_scan_log(f"Failed to send webhook alert to {webhook_type}.")
                            
            except Exception as pe:
                add_scan_log(f"Scheduler Error scanning {product['url']}: {str(pe)}")
                
        add_scan_log("Scheduler: Scan completed.")
    except Exception as e:
        add_scan_log(f"Scheduler Critical Error: {str(e)}")

def scheduler_loop():
    """Loops every 10 minutes (600s) to run product scans."""
    add_scan_log("Background Scheduler thread started.")
    # Initial wait to let server start up fully
    time.sleep(5)
    while not scheduler_event.is_set():
        scan_all_products_job()
        # Sleep for 10 minutes, but check for shutdown event every second
        for _ in range(600):
            if scheduler_event.is_set():
                break
            time.sleep(1)
            
    add_scan_log("Background Scheduler thread stopped.")

@app.on_event("startup")
def startup_event():
    # Start scheduler in a daemon thread
    t = threading.Thread(target=scheduler_loop, daemon=True)
    t.start()

@app.on_event("shutdown")
def shutdown_event():
    scheduler_event.set()

# --- API Endpoints ---

@app.get("/api/logs")
def get_logs():
    """Retrieves the recent scan event logs."""
    return {"logs": scan_logs}

@app.get("/api/products")
def api_get_products():
    """Gets list of all monitored products."""
    return get_products()

@app.post("/api/products")
def api_add_product(product: ProductCreate):
    """Scrapes product details, verifies them, and adds product to monitor database."""
    add_scan_log(f"Adding product: {product.url}")
    try:
        details = scrape_product_details(product.url, product.selector)
        if details["price"] is None or details["price"] == 0:
            add_scan_log(f"Failed to scrape price for: {product.url}")
            # We will still allow adding it, but warn the client
            details["price"] = 0.0
            
        product_id = add_product(
            url=product.url,
            title=details["title"],
            current_price=details["price"],
            target_price=product.target_price,
            image_url=details["image_url"],
            selector=product.selector
        )
        
        add_scan_log(f"Added product successfully: '{details['title']}' at ₹{details['price']:.2f}")
        return {"status": "success", "product_id": product_id, "details": details}
    except Exception as e:
        add_scan_log(f"Error adding product: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/api/products/{product_id}")
def api_delete_product(product_id: int):
    """Deletes a product from the database."""
    product = get_product(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    delete_product(product_id)
    add_scan_log(f"Deleted product: '{product['title']}'")
    return {"status": "success"}

@app.post("/api/products/{product_id}/check")
def api_check_product(product_id: int):
    """Manually triggers a price scrape for a single product."""
    product = get_product(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
        
    add_scan_log(f"Manual scan triggered for: '{product['title']}'")
    try:
        details = scrape_product_details(product["url"], product["selector"])
        new_price = details["price"]
        old_price = product["current_price"]
        
        if new_price <= 0:
            raise Exception("Parsed price is 0.0 or invalid")
            
        update_product_price(product_id, new_price)
        
        price_dropped = old_price is not None and new_price < old_price
        target_met = new_price <= product["target_price"]
        
        add_scan_log(f"Scraped price: ₹{new_price:.2f} (Target: ₹{product['target_price']:.2f})")
        
        alert_sent = False
        if price_dropped and target_met:
            settings = get_settings()
            if settings["webhook_url"] and settings["webhook_type"] != "none":
                alert_sent = trigger_notification(
                    settings["webhook_url"], settings["webhook_type"], product["title"], product["url"],
                    old_price, new_price, product["target_price"], product["image_url"]
                )
                if alert_sent:
                    add_scan_log("Price drop alert webhook sent successfully.")
                else:
                    add_scan_log("Failed to send webhook alert.")
                    
        return {
            "status": "success",
            "old_price": old_price,
            "new_price": new_price,
            "price_dropped": price_dropped,
            "target_met": target_met,
            "alert_sent": alert_sent
        }
    except Exception as e:
        add_scan_log(f"Error scanning product: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/scan-all")
def api_scan_all(background_tasks: BackgroundTasks):
    """Triggers an asynchronous scan of all products."""
    background_tasks.add_task(scan_all_products_job)
    return {"status": "scan_triggered", "message": "Background scan of all products has been started."}

@app.get("/api/settings")
def api_get_settings():
    """Gets webhook configuration settings."""
    return get_settings()

@app.post("/api/settings")
def api_update_settings(settings: SettingsUpdate):
    """Updates webhook configuration settings."""
    update_settings(settings.webhook_url, settings.webhook_type)
    add_scan_log(f"Settings updated: Webhook type set to '{settings.webhook_type}'")
    return {"status": "success"}

@app.post("/api/test-webhook")
def api_test_webhook(config: WebhookTest):
    """Sends a mock alert to test webhook integrations."""
    add_scan_log(f"Sending test alert to {config.webhook_type}...")
    success = trigger_notification(
        config.webhook_url, config.webhook_type, 
        "Test Product Matcher", "http://books.toscrape.com", 
        99.99, 49.99, 50.00, 
        "http://books.toscrape.com/media/cache/2c/da/2cdad77c44d002e7be037a85be60610e.jpg"
    )
    if success:
        add_scan_log("Test alert sent successfully.")
        return {"status": "success"}
    else:
        add_scan_log("Test alert failed.")
        raise HTTPException(status_code=400, detail="Webhook delivery failed. Please check the URL.")

# --- Serve Frontend ---
# Make sure directories exist
os.makedirs("frontend", exist_ok=True)

# Mount static folder
app.mount("/static", StaticFiles(directory="frontend"), name="static")

@app.get("/")
def read_root():
    return FileResponse("frontend/index.html")

import re
import random
import requests
from datetime import datetime
from bs4 import BeautifulSoup
from urllib.parse import urljoin

# Rotate through realistic User-Agent strings
USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
]

def _get_headers():
    return {
        "User-Agent": random.choice(USER_AGENTS),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate, br",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        "Sec-Fetch-User": "?1",
        "Cache-Control": "max-age=0",
        "DNT": "1",
    }

def clean_price(price_str: str) -> float:
    """Strips currency symbols and converts a price string to float."""
    if not price_str:
        return 0.0
    
    # Remove whitespace, currency symbols, and commas
    # Handles: $, £, €, ₹, and standard text
    clean_str = re.sub(r"[^\d\.]", "", price_str.replace(",", "."))
    
    # If there are multiple dots, it might be due to replacement, clean it up
    if clean_str.count(".") > 1:
        parts = clean_str.split(".")
        # Join all but the last part as integer, last part as decimals
        clean_str = "".join(parts[:-1]) + "." + parts[-1]
        
    try:
        return float(clean_str)
    except ValueError:
        return 0.0

def scrape_product_details(url: str, custom_selector: str = None):
    """
    Scrapes product details (Title, Price, Image URL) from a given URL.
    Tries specific selectors, meta tags, and falls back to generic regex.
    """
    try:
        session = requests.Session()
        session.headers.update(_get_headers())
        response = session.get(url, timeout=15, allow_redirects=True)
        response.raise_for_status()
    except Exception as e:
        raise Exception(f"Failed to fetch webpage: {str(e)}")
        
    soup = BeautifulSoup(response.text, "html.parser")
    
    title = None
    price = None
    image_url = None

    # --- 1. EXTRACT TITLE ---
    # Try meta og:title first
    meta_title = soup.find("meta", property="og:title")
    if meta_title and meta_title.get("content"):
        title = meta_title["content"].strip()
    
    if not title:
        h1 = soup.find("h1")
        if h1:
            title = h1.text.strip()
            
    if not title:
        title_tag = soup.find("title")
        if title_tag:
            title = title_tag.text.replace("- Books to Scrape", "").strip()
            
    if not title:
        title = "Unknown Product"

    # --- 2. EXTRACT IMAGE ---
    # Try meta og:image first
    meta_img = soup.find("meta", property="og:image")
    if meta_img and meta_img.get("content"):
        image_url = meta_img["content"].strip()
        
    if not image_url:
        # Check standard product image selectors
        img_tags = soup.find_all("img")
        for img in img_tags:
            # Skip logos, icons
            img_src = img.get("src", "")
            img_class = " ".join(img.get("class", []))
            img_id = img.get("id", "")
            
            # Check for keywords in class/id
            if any(k in img_class.lower() or k in img_id.lower() for k in ["product", "detail", "item", "large"]):
                image_url = img_src
                break
        
        # If still no image, grab the first substantial image
        if not image_url and img_tags:
            image_url = img_tags[0].get("src")
            
    # Resolve relative URLs
    if image_url:
        image_url = urljoin(url, image_url)

    # --- 3. EXTRACT PRICE ---
    # Case A: Custom Selector provided by user
    if custom_selector:
        price_elem = soup.select_one(custom_selector)
        if price_elem:
            price = clean_price(price_elem.text)

    # Case B: Amazon-specific selectors
    if not price and "amazon." in url:
        amazon_selectors = [
            "#priceblock_ourprice",
            "#priceblock_dealprice",
            "#priceblock_saleprice",
            "span.a-price span.a-offscreen",
            "#corePrice_feature_div span.a-offscreen",
            "#apex_offerDisplay_desktop span.a-offscreen",
            ".a-price .a-offscreen",
            "#price_inside_buybox",
            "#newBuyBoxPrice",
        ]
        for sel in amazon_selectors:
            elem = soup.select_one(sel)
            if elem:
                price = clean_price(elem.text)
                if price > 0:
                    break

        # Also try to fix title for Amazon (og:title can be generic)
        if not title or title == "Unknown Product":
            title_elem = soup.select_one("#productTitle")
            if title_elem:
                title = title_elem.text.strip()

    # Case C: Standard target site: books.toscrape.com
    if not price and "books.toscrape.com" in url:
        price_elem = soup.select_one(".price_color")
        if price_elem:
            price = clean_price(price_elem.text)
            
    # Case D: Meta tags (common in e-commerce)
    if not price:
        meta_price = (
            soup.find("meta", property="product:price:amount") or
            soup.find("meta", property="og:price:amount") or
            soup.find("meta", attrs={"name": "price"})
        )
        if meta_price and meta_price.get("content"):
            price = clean_price(meta_price["content"])

    # Case D: Common price class names
    if not price:
        for class_kw in ["price", "current-price", "offer-price", "amount"]:
            price_elems = soup.find_all(class_=re.compile(class_kw, re.I))
            for elem in price_elems:
                text = elem.text.strip()
                # If text contains a number, parse it
                if re.search(r"\d", text):
                    price = clean_price(text)
                    if price > 0:
                        break
            if price:
                break

    # Case E: Regex Search Fallback (looks for currency symbol followed by numbers)
    if not price:
        # Match common price expressions e.g. $19.99, £45, €12.50
        price_matches = re.findall(r"[\$\£\€\₹]\s*\d+(?:[\.,]\d{2})?", response.text)
        if price_matches:
            # Take first matching price pattern
            price = clean_price(price_matches[0])

    if price is None or price == 0:
        # Final fallback, search raw numbers in text if possible, or set to 0.0
        price = 0.0

    return {
        "title": title,
        "price": price,
        "image_url": image_url
    }

# --- WEBHOOK SENDERS ---

def send_discord_webhook(webhook_url: str, title: str, product_url: str, old_price: float, new_price: float, target_price: float, image_url: str = None):
    """Sends a rich Discord embed notification for price drops."""
    try:
        embed = {
            "title": "🚨 Price Drop Alert!",
            "description": f"[{title}]({product_url}) has dropped in price!",
            "color": 3066993,  # Green / Emerald
            "fields": [
                {"name": "Previous Price", "value": f"₹{old_price:.2f}" if old_price else "N/A", "inline": True},
                {"name": "New Price", "value": f"₹{new_price:.2f}", "inline": True},
                {"name": "Target Price", "value": f"₹{target_price:.2f}", "inline": True}
            ],
            "timestamp": datetime.utcnow().isoformat() + "Z"
        }
        
        if image_url:
            embed["thumbnail"] = {"url": image_url}
            
        payload = {"embeds": [embed]}
        
        response = requests.post(webhook_url, json=payload, headers={"Content-Type": "application/json"}, timeout=5)
        response.raise_for_status()
        return True
    except Exception as e:
        print(f"Error sending Discord webhook: {str(e)}")
        return False

def send_slack_webhook(webhook_url: str, title: str, product_url: str, old_price: float, new_price: float, target_price: float, image_url: str = None):
    """Sends a formatted Slack block message for price drops."""
    try:
        prev_price_str = f"₹{old_price:.2f}" if old_price else "N/A"
        message_text = (
            f"🚨 *Price Drop Alert!*\n"
            f"*Product:* <{product_url}|{title}>\n"
            f"*Previous Price:* {prev_price_str} | *New Price:* ₹{new_price:.2f} | *Target Price:* ₹{target_price:.2f}"
        )
        
        payload = {"text": message_text}
        
        response = requests.post(webhook_url, json=payload, headers={"Content-Type": "application/json"}, timeout=5)
        response.raise_for_status()
        return True
    except Exception as e:
        print(f"Error sending Slack webhook: {str(e)}")
        return False

def trigger_notification(webhook_url: str, webhook_type: str, title: str, product_url: str, old_price: float, new_price: float, target_price: float, image_url: str = None):
    """Dispatches the alert to the configured service."""
    if not webhook_url or webhook_type == "none":
        return False
        
    if webhook_type == "discord":
        return send_discord_webhook(webhook_url, title, product_url, old_price, new_price, target_price, image_url)
    elif webhook_type == "slack":
        return send_slack_webhook(webhook_url, title, product_url, old_price, new_price, target_price, image_url)
        
    return False

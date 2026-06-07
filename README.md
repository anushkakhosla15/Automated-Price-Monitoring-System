# 🚨 Price Drop Monitor & Webhook Alerter

A beautiful, production-minded web application that monitors product URLs, scrapes their current prices in the background, and sends real-time rich embeds to Discord or Slack webhooks when prices drop below user-defined target thresholds.

This project was built from scratch using a **Python (FastAPI + SQLite) backend** and a premium, responsive **Vanilla HTML/CSS/JS frontend** designed to showcase clean code, system architecture, and API integration capabilities.

---

## 🎨 Application Dashboard Preview
*   **Theme**: Cyberpunk Glassmorphic Dark-mode.
*   **Highlights**: Responsive layout, live terminal-like scraper console, custom inline SVG sparkline charts, and animated interface actions.

---

## ⚙️ Architecture Design

```mermaid
graph TD
    A[HTML/CSS/JS Frontend] -->|REST API Requests| B[FastAPI Web Server]
    B -->|SQL Queries| C[(SQLite Database)]
    D[Background Thread Scheduler] -->|Triggers Scrape| E[Scraper Engine]
    E -->|HTTP GET Request| F[Target E-Commerce Site]
    E -->|Update DB Price| C
    E -->|Sends JSON Embed| G[Discord / Slack Webhooks]
```

### Key Technical Achievements
1.  **Algorithmic SVG Sparklines**: Developed a custom mathematical mapping function in pure JavaScript to plot historical price coordinates into an inline SVG `<path>` (complete with gradient fills and highlighting points) without utilizing heavy external charting libraries (like Chart.js or D3).
2.  **Robust Web Scraper Engine**: Built a multi-layered BeautifulSoup extractor. Supports:
    *   First-class support for `books.toscrape.com` (a sandbox site designed for scrapers).
    *   Parsing standard metadata tags (OpenGraph `og:price:amount`, product schemas).
    *   A generic regex-based numeric search as a global fallback.
    *   **Advanced custom CSS selector input** to allow scraping of arbitrary, complex e-commerce pages.
3.  **Background Thread Scheduler**: Features a lightweight Python daemon thread that executes scans periodically in the background, updating values and triggering webhooks asynchronously without blocking API request threads.

---

## 📂 Project Structure

```text
├── backend/
│   ├── database.py       # SQLite connection pool, schema setup, & CRUD helpers
│   ├── scraper.py        # Web scraping logic & Webhook payload dispatchers
│   └── main.py           # FastAPI endpoints, background scheduler, static file mounts
├── frontend/
│   ├── index.html        # Glassmorphic skeleton dashboard
│   ├── styles.css        # Premium vanilla CSS styling system
│   └── app.js            # Frontend DOM interaction, fetch requests, SVG drawing
├── requirements.txt      # Python dependencies
└── README.md             # Project documentation
```

---

## 🚀 Setup & Installation

### 1. Prerequisite
Ensure you have **Python 3.8+** installed on your system.

### 2. Clone and Setup Environment
Navigate to the project root and install the dependencies:
```bash
pip install -r requirements.txt
```

### 3. Launch the Server
Run the FastAPI app using Uvicorn:
```bash
python -m uvicorn backend.main:app --reload
```

### 4. Open the App
Go to your browser and open:
```text
http://127.0.0.1:8000
```

---

## 💡 How to Demonstrate the Project (Recruiter Guide)

To showcase this application in an interview or demo session:

### Step 1: Add a Product
1.  Go to [Books to Scrape](http://books.toscrape.com) and pick any book.
    *   *Example URL*: `http://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html`
2.  On the dashboard, paste the URL, set a target price (e.g., `60.00`), and click **Add to Monitor List**.
3.  The backend will immediately scrape the page, parse the title, price (£51.77), and image, adding it to the dashboard.

### Step 2: Configure Webhook Notifications
1.  Create a test channel in your Discord server.
2.  Go to `Channel Settings` -> `Integrations` -> `Webhooks` -> `Create Webhook`. Copy the Webhook URL.
3.  On the Webhook card of the dashboard, select **Discord Webhook**, paste the URL, and click **Save Config**.
4.  Click **Test Alert** to instantly verify integration. You will receive a rich formatted notification.

### Step 3: Trigger a Price Drop Event
1.  Since we cannot control the live price on the website, we can simulate a price drop directly in the database!
2.  Click **Verify Price Now** on your added product card to record the original price (£51.77) in the database.
3.  Open the SQLite database (located at `backend/monitor.db`) and update the `current_price` of the product to a higher number (e.g., `80.00`) to represent a previous high price.
4.  Set your target price in the database or UI to something above the real price (e.g., `55.00`).
5.  Click **Verify Price Now** (or **Scan All Now** in the header).
6.  The backend will scrape the real price (£51.77), realize it has "dropped" from £80.00 to £51.77 (which is below the target price of £55.00), write a warning to the logs, and dispatch a Discord message!

---

## 🛠️ Design Decisions & Trade-offs

*   **Why SQLite?** Used `sqlite3` to keep setup friction to zero. It stores data in a single local file (`monitor.db`) but supports full relational integrity (foreign keys on delete cascade) and parameterized queries to defend against SQL injections.
*   **Why FastAPI instead of Flask?** FastAPI utilizes asynchronous request handlers out of the box, offers superior speed benchmarks, and generates automatic documentation schemas.
*   **Why No Charting Library?** Utilizing Chart.js or similar increases initial load weight. Drawing the sparklines directly using dynamic SVG paths showcases mathematical mapping logic, custom styling, and raw browser canvas concepts.
*   **Scraper Brittleness Handling**: Standard scrapers break when web layouts change. The addition of a **Custom CSS Selector** field gives the application durability, allowing users to quickly update target selectors if a site changes its markup.

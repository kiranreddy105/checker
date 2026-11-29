"""Full-stack live browser end-to-end verification using real FastAPI + Vite + Playwright (Edge)."""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
import httpx
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
FRONTEND_DIR = ROOT / "frontend"


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait_http(url: str, timeout: float = 30.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = httpx.get(url, timeout=2.0)
            if r.status_code < 500:
                return
        except Exception:
            pass
        time.sleep(0.3)
    raise RuntimeError(f"Service did not become ready at {url}")


def _kill_proc(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        proc.terminate()


def main():
    tmp_dir = Path(tempfile.mkdtemp(prefix="sg_e2e_"))
    db_file = tmp_dir / "e2e.db"
    uploads_dir = tmp_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    sample_doc = tmp_dir / "sample_ieee_paper.txt"
    sample_doc.write_text(
        "I. INTRODUCTION\n\n"
        "Deep neural networks achieve 94.5% precision on scholarly text verification when equations like $E=mc^2$ remain intact.\n\n"
        "Research shows that 72% of naive rewrites alter technical coefficients unless tokens are protected [1].\n\n"
        "It is important to note that in order to validate integrity we evaluate internal overlap.\n\n"
        "It is important to note that in order to validate integrity we evaluate internal overlap.\n\n"
        "References\n"
        "[1] A. Researcher, \"Originality Benchmarks,\" IEEE Access, 2025.\n",
        encoding="utf-8",
    )

    backend_port = _free_port()
    frontend_port = _free_port()

    backend_env = os.environ.copy()
    backend_env["DATABASE_URL"] = f"sqlite:///{db_file}"
    backend_env["UPLOAD_DIR"] = str(uploads_dir)
    backend_env["RATE_LIMIT_ENABLED"] = "false"
    backend_env["DEBUG"] = "true"

    frontend_env = os.environ.copy()
    frontend_env["VITE_PROXY_TARGET"] = f"http://127.0.0.1:{backend_port}"

    backend_log = open(tmp_dir / "backend.log", "w", encoding="utf-8")
    frontend_log = open(tmp_dir / "frontend.log", "w", encoding="utf-8")

    backend_proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(backend_port)],
        cwd=str(BACKEND_DIR),
        env=backend_env,
        stdout=backend_log,
        stderr=subprocess.STDOUT,
    )
    vite_bin = FRONTEND_DIR / "node_modules" / "vite" / "bin" / "vite.js"
    frontend_proc = subprocess.Popen(
        ["node", str(vite_bin), "--port", str(frontend_port), "--host", "127.0.0.1", "--bypass-lock"],
        cwd=str(FRONTEND_DIR),
        env=frontend_env,
        stdout=frontend_log,
        stderr=subprocess.STDOUT,
    )

    console_errors = []
    server_500s = []

    try:
        _wait_http(f"http://127.0.0.1:{backend_port}/api/health", timeout=25)
        _wait_http(f"http://127.0.0.1:{frontend_port}/", timeout=35)
        base_url = f"http://127.0.0.1:{frontend_port}"

        with sync_playwright() as p:
            browser = p.chromium.launch(channel="msedge", headless=True)
            context = browser.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True)
            page = context.new_page()

            page.on("pageerror", lambda err: console_errors.append(f"PageError: {err}"))

            def _on_console(msg):
                if msg.type == "error":
                    print(f"[BROWSER ERROR] {msg.text}", flush=True)

            def _on_response(res):
                if res.status >= 400:
                    print(f"[HTTP {res.status}] {res.request.method} {res.url}", flush=True)
                if res.status >= 500:
                    server_500s.append(f"{res.status} {res.url}")

            page.on("console", _on_console)
            page.on("response", _on_response)

            # 1. Landing Page
            page.goto(base_url, wait_until="domcontentloaded")
            page.wait_for_selector("text=Write Original.", timeout=15000)
            print("[OK] Landing page loaded", flush=True)

            # 2. Protected route redirects unauthenticated user to /login
            page.goto(f"{base_url}/dashboard", wait_until="domcontentloaded")
            page.wait_for_url("**/login", timeout=10000)
            print("[OK] Protected route guard redirected to /login", flush=True)

            # 3. Register new account
            page.goto(f"{base_url}/register", wait_until="domcontentloaded")
            page.fill("#reg-name", "Dr. E2E Scholar")
            page.fill("#reg-email", "e2e@university.edu")
            page.fill("#reg-password", "StrongPass123")
            page.fill("#reg-confirm", "StrongPass123")
            page.locator("input[type='checkbox']").check()
            page.click("button[type='submit']")
            page.wait_for_url("**/dashboard", timeout=15000)
            page.wait_for_selector("text=Academic Integrity Workspace", timeout=15000)
            print("[OK] User registration -> Dashboard", flush=True)

            # 4. Upload document & Run Plagiarism Check
            page.goto(f"{base_url}/checker", wait_until="domcontentloaded")
            page.locator("input[type='file']").set_input_files(str(sample_doc))
            page.wait_for_selector("text=sample_ieee_paper.txt", timeout=15000)
            run_btn = page.get_by_role("button", name="Run Plagiarism Check")
            page.wait_for_function(
                "() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Run Plagiarism Check')); return b && !b.disabled; }",
                timeout=15000,
            )
            run_btn.click()
            page.wait_for_selector("text=Overall Similarity", timeout=20000)
            page.wait_for_selector("text=Limited Local & Private-Corpus Check", timeout=10000)
            print("[OK] Document upload + real backend plagiarism scan + honesty banner", flush=True)

            # 5. Inspect flagged passage -> Suggest Original Rewrite -> Accept & Save Version
            flagged_btn = page.locator("button:has-text('Click to inspect & improve')").first
            flagged_btn.click()
            page.get_by_role("button", name="Suggest Original Rewrite").click()
            page.wait_for_selector("text=Suggested Rewrite", timeout=10000)
            page.get_by_role("button", name="Accept & Save Version").click()
            page.wait_for_selector("text=Saved as Version", timeout=10000)
            print("[OK] Passage inspector AI rewrite & version save", flush=True)

            # 6. AI Text Humanizer
            page.goto(f"{base_url}/humanizer", wait_until="domcontentloaded")
            page.wait_for_selector("text=AI Text Humanizer", timeout=10000)
            page.locator("textarea").first.fill(
                "It is important to note that in order to improve clarity we utilize structured sentences."
            )
            page.get_by_role("button", name="Refine Writing").click()
            page.wait_for_function(
                "() => document.querySelectorAll('textarea')[1]?.value.length > 10",
                timeout=10000,
            )
            print("[OK] AI Text Humanizer Before/After", flush=True)

            # 7. Writing Assistant: Version History, Diff, Export PDF, Quality & Citations
            page.goto(f"{base_url}/assistant", wait_until="domcontentloaded")
            page.wait_for_selector("text=Versions (1)", timeout=15000)
            diff_btn = page.get_by_role("button", name="Highlight Diff")
            diff_btn.click()
            page.wait_for_selector("text=Comparing", timeout=10000)
            with page.expect_download() as dl_info:
                page.get_by_label("Export PDF").click()
            download = dl_info.value
            assert download.suggested_filename.endswith(".pdf")

            page.get_by_role("button", name="8-Dimension Writing Quality").click()
            page.wait_for_selector("text=Composite Writing Quality Score", timeout=10000)
            page.get_by_role("button", name="IEEE & Academic Citation Assistant").click()
            page.get_by_role("button", name="Scan Citations").click()
            page.wait_for_selector("text=Passages Potentially Needing Citations", timeout=10000)
            page.get_by_placeholder("Author(s)").fill("A. Scholar")
            page.get_by_placeholder("Year").fill("2026")
            page.get_by_placeholder("Paper / Book Title").fill("Verified Academic Integrity")
            page.get_by_role("button", name="Format Reference Entry").click()
            page.wait_for_selector("text=Verified Academic Integrity", timeout=10000)
            print("[OK] Writing Assistant, Version Diff, PDF Export, Quality & Citations", flush=True)

            # 8. Document History & Reports & Settings (including multilingual switch)
            page.goto(f"{base_url}/documents", wait_until="domcontentloaded")
            page.wait_for_selector("text=sample_ieee_paper.txt", timeout=10000)
            page.goto(f"{base_url}/reports", wait_until="domcontentloaded")
            page.wait_for_selector("text=sample_ieee_paper.txt", timeout=10000)
            page.goto(f"{base_url}/settings", wait_until="domcontentloaded")
            page.wait_for_selector("text=Personal Information", timeout=10000)
            page.get_by_role("button", name="hi", exact=True).click()
            page.wait_for_selector("text=खाता, प्रोफ़ाइल और गोपनीयता सेटिंग्स", timeout=10000)
            page.get_by_role("button", name="en", exact=True).click()
            page.wait_for_selector("text=Account, Profile & Privacy Settings", timeout=10000)
            print("[OK] Documents, Reports, Settings & i18n language switch verified", flush=True)

            # 9. Mobile Responsiveness Check (390x844)
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(f"{base_url}/dashboard", wait_until="domcontentloaded")
            page.wait_for_selector("text=Academic Integrity Workspace", timeout=10000)
            overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            assert overflow <= 4, f"Horizontal overflow on mobile: {overflow}px"
            menu_btn = page.get_by_label("Open navigation")
            assert menu_btn.is_visible()
            menu_btn.click()
            page.wait_for_selector("button[aria-label='Close navigation']", timeout=5000)
            page.get_by_label("Close navigation").click()
            print("[OK] Mobile responsiveness & drawer verified (390px viewport)", flush=True)

            # 10. Logout & verify session cleared
            page.set_viewport_size({"width": 1366, "height": 900})
            page.locator("button[title='Sign Out']").click()
            page.wait_for_url("**/login", timeout=10000)
            page.goto(f"{base_url}/dashboard", wait_until="domcontentloaded")
            page.wait_for_url("**/login", timeout=10000)
            print("[OK] Logout & protected route re-enforcement verified", flush=True)

            # 11. Re-login & permanently delete account without 401 logout/refresh errors
            auth_4xx_during_delete = []

            def _track_delete_4xx(res):
                if res.status >= 400 and ("/api/auth/" in res.url or "/api/users/" in res.url):
                    auth_4xx_during_delete.append(f"{res.status} {res.request.method} {res.url}")

            page.fill("#login-email", "e2e@university.edu")
            page.fill("#login-password", "StrongPass123")
            page.click("button[type='submit']")
            page.wait_for_url("**/dashboard", timeout=15000)
            page.goto(f"{base_url}/settings", wait_until="domcontentloaded")
            page.wait_for_selector("text=Personal Information", timeout=10000)
            page.get_by_role("button", name="Privacy & Data").click()
            page.get_by_placeholder("Type DELETE").fill("DELETE")
            page.on("response", _track_delete_4xx)
            page.get_by_role("button", name="Delete Account Permanently").click()
            page.wait_for_url(f"{base_url}/", timeout=10000)
            page.wait_for_timeout(400)
            token_after_delete = page.evaluate(
                "() => localStorage.getItem('sg_access_token') || sessionStorage.getItem('sg_access_token')"
            )
            assert token_after_delete is None, f"Token remained after delete: {token_after_delete}"
            assert not page.context.cookies(), f"Cookies remained after delete: {page.context.cookies()}"
            assert not auth_4xx_during_delete, f"Unexpected 4xx during account delete: {auth_4xx_during_delete}"
            print("[OK] Account deletion cleared session and redirected cleanly to /", flush=True)

            browser.close()

        assert not console_errors, f"Console/page errors detected: {console_errors}"
        assert not server_500s, f"HTTP 5xx errors detected: {server_500s}"
        print("\nALL E2E CHECKS PASSED CLEANLY!", flush=True)
    except Exception:
        backend_log.flush()
        frontend_log.flush()
        print("--- BACKEND LOG ---", flush=True)
        print((tmp_dir / "backend.log").read_text(encoding="utf-8", errors="ignore")[-2000:], flush=True)
        print("--- FRONTEND LOG ---", flush=True)
        print((tmp_dir / "frontend.log").read_text(encoding="utf-8", errors="ignore")[-2000:], flush=True)
        raise
    finally:
        _kill_proc(backend_proc)
        _kill_proc(frontend_proc)
        backend_log.close()
        frontend_log.close()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()

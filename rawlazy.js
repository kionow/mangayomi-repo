const mangayomiSources = [{
    "id": 465610368,
    "name": "RawLazy",
    "lang": "ja",
    "baseUrl": "https://rawlazy.io",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=rawlazy.io",
    "typeSource": "single",
    "version": "1.0.0",
    "sourceCodeLanguage": 1,
    "itemType": 0,
    "isManga": true,
    "isNsfw": true,
    "hasCloudflare": false,
    "notes": "Raw Japanese manga. Pages load through the site's admin-ajax image decoder. Some titles are adult; the source is tagged NSFW."
}];

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
const NONCE_TTL = 6 * 3600 * 1000;   // WordPress nonces for visitors last 12-24 h; refresh well before that.

// [genre page slug, category_id the site's "Load More" uses], checked on 2026-11-28.
const GENRES = [
    ["", "0", "All (latest updates)"],
    ["アクション", "55"], ["アドベンチャー", "88"], ["コメディ", "63"], ["ギャグ", "317"], ["ドラマ", "5888"],
    ["ヒューマンドラマ", "155"], ["ファンタジー", "398"], ["異世界", "78"], ["転生", "400"], ["魔法", "2076"],
    ["バトル", "57"], ["ラブコメ", "38"], ["恋愛", "49"], ["ラブストーリー", "324"], ["ハーレム", "26"],
    ["お色気", "5594"], ["学園", "34"], ["日常", "52"], ["グルメ", "322"], ["スポーツ", "44"], ["歴史", "94"],
    ["ホラー", "82"], ["ミステリー", "86"], ["サスペンス", "319"], ["SF", "397"], ["青年マンガ", "289"],
    ["少年マンガ", "5569"], ["少女マンガ", "453"], ["女性マンガ", "5576"], ["BL", "6845"], ["百合", "103"]
];

const CHALLENGE_RE = /cf-chl-|cf-turnstile|<title>\s*Just a moment|id="challenge-(?:running|form|error-text)"/i;

const text = (n, sel) => {
    try { return String((sel ? n?.selectFirst(sel) : n)?.text || "").replace(/\s+/g, " ").trim(); }
    catch { return ""; }
};
const attr = (n, k) => {
    try { return String(n?.attr(k) || "").trim(); }
    catch { return ""; }
};
// "キングダム (Raw - Free)" -> "キングダム"
const cleanTitle = t => String(t || "").replace(/\s*[(（]\s*raw\s*[-–—]?\s*free\s*[)）]\s*$/i, "").trim();
const form = data => Object.keys(data).map(k => `${encodeURIComponent(k)}=${encodeURIComponent(data[k])}`).join("&");

class DefaultExtension extends MProvider {
    get supportsLatest() { return true; }

    get client() { return this._client || (this._client = new Client()); }

    prefs() {
        try { return new SharedPreferences(); } catch { return null; }
    }

    pref(key) {
        try { return String(this.prefs()?.get(key) || "").trim(); }
        catch { return ""; }
    }

    get baseUrl() {
        const custom = this.pref("base_url").replace(/\/+$/, "");
        if (!custom) return (this.source.baseUrl || "https://rawlazy.io").replace(/\/+$/, "");
        if (!/^https?:\/\/[^\/\s]+$/i.test(custom))
            throw new Error("Enter the site address as a full https:// URL, e.g. https://rawlazy.io");
        return custom;
    }

    getHeaders(url) {
        let base;
        try { base = this.baseUrl; } catch { base = this.source.baseUrl || "https://rawlazy.io"; }
        return { "User-Agent": USER_AGENT, Referer: base + "/" };
    }

    getSourcePreferences() {
        return [{
            key: "base_url",
            editTextPreference: {
                title: "Site address",
                summary: "Leave blank for https://rawlazy.io. Change it if the site moves to a new domain.",
                value: "",
                dialogTitle: "Site address",
                dialogMessage: "Example: https://rawlazy.io"
            }
        }];
    }

    absolute(url) {
        const u = String(url || "").trim();
        if (!u) return "";
        if (/^https?:\/\//i.test(u)) return u;
        if (u.startsWith("//")) return "https:" + u;
        return this.baseUrl + (u.startsWith("/") ? "" : "/") + u;
    }

    // Site links are absolute; keep only the path so a changed site address still works.
    path(url) {
        const u = String(url || "").trim();
        const m = /^https?:\/\/[^\/]+(\/.*)$/i.exec(u);
        return m ? m[1] : u;
    }

    async viaWebview(url) {
        if (typeof evaluateJavascriptViaWebview !== "function") return null;
        const script = `(function(){if(!/just a moment/i.test(document.title)&&!document.querySelector("#challenge-running, #cf-chl-widget, .cf-turnstile, #challenge-form, #challenge-error-text"))window.flutter_inappwebview.callHandler("setResponse",document.documentElement.outerHTML);})()`;
        try { return await evaluateJavascriptViaWebview(url, this.getHeaders(url), [script], 60); }
        catch { return null; }
    }

    // One GET path for every page of the site: plain client first, WebView if a bot wall shows up.
    async read(path) {
        const url = this.absolute(path);
        let body = null, status = 0, lastError = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await this.client.get(url, this.getHeaders(url));
                status = res.statusCode;
                if (status >= 200 && status < 300) { body = res.body; break; }
                if (![408, 429, 500, 502, 503, 504].includes(status)) break;
            } catch (e) { lastError = e; }
            if (attempt === 0) await new Promise(r => setTimeout(r, 1000));
        }
        if (body === null || CHALLENGE_RE.test(body)) {
            if (status === 403 || status === 503 || (body !== null && CHALLENGE_RE.test(body))) {
                const html = await this.viaWebview(url);
                if (html && !CHALLENGE_RE.test(html)) body = html;
            }
        }
        if (body === null || CHALLENGE_RE.test(body)) {
            if (status === 404) throw new Error("Not found on RawLazy (HTTP 404).");
            if (status) throw new Error(`RawLazy request failed (HTTP ${status}). Open the site in WebView once, then retry.`);
            throw new Error(`Could not reach RawLazy${lastError ? ": " + (lastError.message || lastError) : "."}`);
        }
        return body;
    }

    nonceFrom(html) {
        return (/"nonce"\s*:\s*"([0-9a-f]+)"/i.exec(String(html || "")) || [])[1] || "";
    }

    rememberNonce(nonce) {
        try { const p = this.prefs(); p?.setString("ajax_nonce", nonce); p?.setString("ajax_nonce_at", String(Date.now())); } catch { }
    }

    async nonce(fresh = false) {
        if (!fresh) {
            const saved = this.pref("ajax_nonce");
            const at = Number(this.pref("ajax_nonce_at")) || 0;
            if (saved && Date.now() - at < NONCE_TTL) return saved;
        }
        const nonce = this.nonceFrom(await this.read("/"));
        if (!nonce) throw new Error("RawLazy changed its page layout (no request token found).");
        this.rememberNonce(nonce);
        return nonce;
    }

    // POST to the theme's admin-ajax handler; a stale token gets one refresh and retry.
    async ajax(data, nonce) {
        const url = this.baseUrl + "/wp-admin/admin-ajax.php";
        const headers = {
            ...this.getHeaders(url),
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            Origin: this.baseUrl
        };
        let token = nonce || await this.nonce();
        for (let attempt = 0; attempt < 2; attempt++) {
            const res = await this.client.post(url, headers, form({ action: "z_do_ajax", ...data, nonce: token }));
            const body = String(res.body || "").trim();
            if (res.statusCode >= 200 && res.statusCode < 300 && body !== "-1" && body !== "0") {
                try { return JSON.parse(body); }
                catch { throw new Error("RawLazy returned an unexpected response."); }
            }
            if (attempt === 0 && (res.statusCode === 403 || body === "-1")) { token = await this.nonce(true); continue; }
            throw new Error(`RawLazy request failed (HTTP ${res.statusCode}).`);
        }
    }

    parseCards(html) {
        const doc = new Document(String(html || ""));
        const list = [], seen = new Set();
        for (const card of doc.select(".entry-tag, .swiper-slide .entry")) {
            const a = card.selectFirst("h2.name a");
            const link = this.path(attr(a, "href"));
            if (!/\/manga-lazy\//.test(link) || seen.has(link)) continue;
            const name = cleanTitle(attr(a, "title") || attr(card.selectFirst("h2.name"), "title") || text(a));
            if (!name) continue;
            seen.add(link);
            const img = card.selectFirst("img");
            list.push({ name, link, imageUrl: this.absolute(attr(img, "data-src") || attr(img, "src")) });
        }
        return list;
    }

    async getPopular(page) {
        if (Number(page) > 1) return { list: [], hasNextPage: false };
        const res = await this.ajax({ _action: "load_top" });
        return { list: this.parseCards(res?.mes), hasNextPage: false };
    }

    async latest(page, categoryId) {
        const p = Math.max(1, Number(page) || 1);
        const res = await this.ajax({ _action: "loadmore_tr", p: String(p), category_id: String(categoryId || "0") });
        const list = this.parseCards(res?.mes);
        return { list, hasNextPage: list.length > 0 && String(res?.going) === "yes" };
    }

    getLatestUpdates(page) {
        return this.latest(page, "0");
    }

    async search(query, page, filters) {
        const q = String(query || "").trim().slice(0, 100);
        if (q) {
            // The site's search returns a single page of results.
            if (Number(page) > 1) return { list: [], hasNextPage: false };
            return { list: this.parseCards(await this.read("/?s_manga=" + encodeURIComponent(q))), hasNextPage: false };
        }
        const genre = (Array.isArray(filters) ? filters : []).find(f => f.type === "genre");
        const categoryId = genre?.values?.[genre.state]?.value ?? "0";
        return this.latest(page, categoryId);
    }

    getFilterList() {
        return [
            { type_name: "HeaderFilter", name: "Genre is ignored when you type a search." },
            {
                type_name: "SelectFilter", type: "genre", name: "Genre", state: 0,
                values: GENRES.map(([slug, id, label]) => ({ type_name: "SelectOption", name: label || slug, value: id }))
            }
        ];
    }

    async getDetail(url) {
        const path = this.path(url);
        if (!/\/manga-lazy\/[^\/?#]+/.test(path)) throw new Error("Bad RawLazy series URL.");
        const doc = new Document(await this.read(path));

        const name = cleanTitle(text(doc, ".bg-primary h1") || text(doc, "h1.font-bold"));
        if (!name) throw new Error("Could not find the series title on RawLazy.");

        const chapters = [], seen = new Set();
        for (const a of doc.select(".chapters-list a")) {
            const href = this.path(attr(a, "href"));
            if (!href || href === "/" || seen.has(href)) continue;
            seen.add(href);
            chapters.push({ name: text(a) || `Chapter ${chapters.length + 1}`, url: href, dateUpload: null, scanlator: null });
        }

        return {
            name,
            link: path,
            imageUrl: this.absolute(attr(doc.selectFirst(".bg-primary img.thumb") || doc.selectFirst("img.thumb"), "src")),
            description: text(doc, ".content-text"),
            author: "",
            genre: doc.select(".genres-wrap a").map(a => text(a)).filter(Boolean),
            status: 5,
            chapters
        };
    }

    async getPageList(url) {
        const path = this.path(url);
        if (!path || path === "/") throw new Error("Bad RawLazy chapter URL.");
        const html = await this.read(path);
        const postId = (/_action\s*:\s*['"]decode_images['"]\s*,\s*p\s*:\s*(\d+)/.exec(html) || [])[1];
        if (!postId) throw new Error("RawLazy changed its reader (no chapter id found).");
        const pageNonce = this.nonceFrom(html);
        if (pageNonce) this.rememberNonce(pageNonce);

        // The reader asks for images in batches, sending back what it has so far, until going != 1.
        let content = "", index = 0;
        for (let round = 0; round < 60; round++) {
            const res = await this.ajax({ _action: "decode_images", p: postId, img_index: String(index), content }, pageNonce || undefined);
            content += String(res?.mes || "");
            const next = parseInt(res?.img_index, 10);
            if (String(res?.going) !== "1" || !Number.isFinite(next) || next <= index) break;
            index = next;
        }

        const pages = [];
        for (const img of new Document(`<div>${content}</div>`).select("img")) {
            const src = attr(img, "data-src") || attr(img, "src");
            if (!src || src.startsWith("data:")) continue;
            const abs = this.absolute(src);
            if (!pages.includes(abs)) pages.push(abs);
        }
        if (!pages.length) throw new Error("No pages found. Open the chapter in WebView to check.");
        const headers = this.getHeaders(this.absolute(path));
        return pages.map(u => ({ url: u, headers }));
    }
}

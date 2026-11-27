const mangayomiSources = [{
    "id": 831378541,
    "name": "WeLoMa",
    "lang": "ja",
    "baseUrl": "https://weloma.net",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=weloma.net",
    "typeSource": "single",
    "version": "1.0.0",
    "sourceCodeLanguage": 1,
    "itemType": 0,
    "isManga": true,
    "isNsfw": true,
    "hasCloudflare": true,
    "notes": "Raw Japanese manga. Some titles are adult; the source is tagged NSFW."
}];

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
// The list page; the site also accepts its readable query parameters on this path.
const LIST_PATH = "/l/0OYCn";

const SORTS = [["views", "Most views"], ["last_update", "Last updated"], ["name", "A-Z"]];
const STATUSES = [["", "All"], ["2", "Ongoing"], ["1", "Completed"]];
// Genre names as the site's sidebar lists them (Nov 2026); the list page filters on these names.
const GENRES = [
    "Action", "Adult", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Gender Bender", "Harem",
    "Historical", "Horror", "Martial Art", "Mature", "Mecha", "Mystery", "Psychological", "Romance",
    "School Life", "Sci-fi", "Seinen", "Shoujo", "Shojou Ai", "Shounen", "Shounen Ai", "Slice of Life",
    "Sports", "Supernatural", "Tragedy", "Yuri", "Josei", "Smut", "One Shot", "Shotacon", "Shonen",
    "Isekai", "Gourmet", "Coming of Age", "Architecture", "Engineering", "Crafting", "Business",
    "Reincarnation", "Revenge", "Child Protagonist", "Healing", "Magic", "Parenting", "Modern Fantasy",
    "Otome Game", "Baseball", "Dark Fantasy", "Thriller", "Anthology", "Rivalry", "Medical", "Cooking",
    "Basketball", "Gore", "Shoujo Ai"
];

const CHALLENGE_RE = /cf-chl-|cf-turnstile|<title>\s*Just a moment|id="challenge-(?:running|form|error-text)"/i;
const TIME_UNITS = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 };
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const text = (n, sel) => {
    try { return String((sel ? n?.selectFirst(sel) : n)?.text || "").replace(/\s+/g, " ").trim(); }
    catch { return ""; }
};
const attr = (n, k) => {
    try { return String(n?.attr(k) || "").trim(); }
    catch { return ""; }
};

// QuickJS has no atob: decode base64 to bytes, then bytes to a UTF-8 string.
function b64decode(input) {
    const s = String(input || "").replace(/[^A-Za-z0-9+/]/g, "");
    const bytes = [];
    let buf = 0, bits = 0;
    for (const ch of s) {
        buf = (buf << 6) | B64.indexOf(ch);
        bits += 6;
        if (bits >= 8) { bits -= 8; bytes.push((buf >> bits) & 0xff); }
    }
    let out = "";
    for (let i = 0; i < bytes.length;) {
        const b = bytes[i++];
        let cp;
        if (b < 0x80) cp = b;
        else if (b >= 0xf0) cp = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
        else if (b >= 0xe0) cp = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
        else cp = ((b & 31) << 6) | (bytes[i++] & 63);
        out += String.fromCodePoint(cp);
    }
    return out;
}

function parseDate(value, now = Date.now()) {
    const s = String(value || "").trim().toLowerCase();
    if (!s) return null;
    if (/just now|^now$/.test(s)) return String(now);
    const rel = /(\d+|an?|one)\s*(second|minute|hour|day|week|month|year)s?\s*ago/.exec(s);
    if (rel) {
        const n = /^\d+$/.test(rel[1]) ? Number(rel[1]) : 1;
        return String(now - n * TIME_UNITS[rel[2]]);
    }
    const dmy = /(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(s);
    if (dmy) {
        const t = Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
        return Number.isFinite(t) ? String(t) : null;
    }
    const t = Date.parse(value);
    return Number.isFinite(t) ? String(t) : null;
}

class DefaultExtension extends MProvider {
    get supportsLatest() { return true; }

    get client() { return this._client || (this._client = new Client()); }

    pref(key) {
        try { return String(new SharedPreferences().get(key) || "").trim(); }
        catch { return ""; }
    }

    get baseUrl() {
        const custom = this.pref("base_url").replace(/\/+$/, "");
        if (!custom) return (this.source.baseUrl || "https://weloma.net").replace(/\/+$/, "");
        if (!/^https?:\/\/[^\/\s]+$/i.test(custom))
            throw new Error("Enter the site address as a full https:// URL, e.g. https://weloma.net");
        return custom;
    }

    getHeaders(url) {
        let base;
        try { base = this.baseUrl; } catch { base = this.source.baseUrl || "https://weloma.net"; }
        return { "User-Agent": USER_AGENT, Referer: base + "/" };
    }

    getSourcePreferences() {
        return [{
            key: "base_url",
            editTextPreference: {
                title: "Site address",
                summary: "Leave blank for https://weloma.net. Change it if the site moves to a new domain.",
                value: "",
                dialogTitle: "Site address",
                dialogMessage: "Example: https://weloma.net"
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

    async viaWebview(url) {
        if (typeof evaluateJavascriptViaWebview !== "function") return null;
        const script = `(function(){if(!/just a moment/i.test(document.title)&&!document.querySelector("#challenge-running, #cf-chl-widget, .cf-turnstile, #challenge-form, #challenge-error-text"))window.flutter_inappwebview.callHandler("setResponse",document.documentElement.outerHTML);})()`;
        try { return await evaluateJavascriptViaWebview(url, this.getHeaders(url), [script], 60); }
        catch { return null; }
    }

    // One fetch path for every page of the site: plain client first, WebView when Cloudflare steps in.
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
            if (status === 404) throw new Error("Not found on WeLoMa (HTTP 404).");
            if (status) throw new Error(`WeLoMa request failed (HTTP ${status}). Open the site in WebView once, then retry.`);
            throw new Error(`Could not reach WeLoMa${lastError ? ": " + (lastError.message || lastError) : "."}`);
        }
        return body;
    }

    parseList(html) {
        const doc = new Document(html);
        const list = [], seen = new Set();
        for (const card of doc.select(".thumb-item-flow")) {
            const a = card.selectFirst(".series-title a");
            const link = (attr(a, "href").match(/\/m\/[A-Za-z0-9]+/) || [])[0];
            if (!link || seen.has(link)) continue;
            const name = attr(a, "title") || text(a);
            if (!name) continue;
            seen.add(link);
            const style = attr(card.selectFirst(".img-in-ratio"), "style");
            const cover = (/url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(style) || [])[1] || attr(card.selectFirst("img"), "data-src") || attr(card.selectFirst("img"), "src");
            list.push({ name, link, imageUrl: this.absolute(cover) });
        }
        const pages = /Page\s*(\d+)\s*of\s*(\d+)/i.exec(html);
        const hasNextPage = list.length > 0 && !!pages && Number(pages[1]) < Number(pages[2]);
        return { list, hasNextPage };
    }

    async listing(params, page) {
        const p = Math.max(1, Number(page) || 1);
        const qs = params.concat([`page=${p}`]).join("&");
        return this.parseList(await this.read(`${LIST_PATH}?${qs}`));
    }

    getPopular(page) {
        return this.listing(["sort=views", "sort_type=DESC"], page);
    }

    getLatestUpdates(page) {
        return this.listing(["sort=last_update", "sort_type=DESC"], page);
    }

    search(query, page, filters) {
        const params = [];
        const q = String(query || "").trim().slice(0, 100);
        if (q) params.push("name=" + encodeURIComponent(q));

        const list = Array.isArray(filters) ? filters : [];
        const sort = list.find(f => f.type === "sort");
        const idx = sort?.state?.index ?? 0;
        params.push("sort=" + encodeURIComponent(sort?.values?.[idx]?.value ?? "views"));
        params.push("sort_type=" + (sort?.state?.ascending ? "ASC" : "DESC"));

        const status = list.find(f => f.type === "status");
        const statusValue = status?.values?.[status.state]?.value ?? "";
        if (statusValue) params.push("m_status=" + statusValue);

        const genres = list.find(f => f.type === "genres")?.state || [];
        const include = genres.filter(g => g.state === 1).map(g => g.value);
        const exclude = genres.filter(g => g.state === 2).map(g => g.value);
        // Comma-joined lists: encode each name, keep the commas.
        if (include.length) params.push("genre=" + include.map(encodeURIComponent).join(","));
        if (exclude.length) params.push("ungenre=" + exclude.map(encodeURIComponent).join(","));
        return this.listing(params, page);
    }

    getFilterList() {
        return [
            { type_name: "HeaderFilter", name: "Filters also apply when you type a search." },
            {
                type_name: "SortFilter", type: "sort", name: "Sort",
                state: { index: 0, ascending: false },
                values: SORTS.map(([v, l]) => ({ type_name: "SelectOption", name: l, value: v }))
            },
            {
                type_name: "SelectFilter", type: "status", name: "Status", state: 0,
                values: STATUSES.map(([v, l]) => ({ type_name: "SelectOption", name: l, value: v }))
            },
            {
                type_name: "GroupFilter", type: "genres", name: "Genres (tap: include / exclude)",
                state: GENRES.map(g => ({ type_name: "TriState", name: g, value: g, state: 0 }))
            }
        ];
    }

    async getDetail(url) {
        const path = (String(url || "").match(/\/m\/[A-Za-z0-9]+/) || [])[0];
        if (!path) throw new Error("Bad WeLoMa series URL.");
        const html = await this.read(path);
        const doc = new Document(html);

        const encTitle = attr(doc.selectFirst(".manga-info h3[data-enc]"), "data-enc");
        let name = encTitle ? b64decode(encTitle).trim() : "";
        if (!name) name = text(doc, ".breadcrumb-item.active") || attr(doc.selectFirst(".info-cover img"), "title");
        if (!name) throw new Error("Could not find the series title on WeLoMa.");

        let author = "", altNames = "", statusText = "";
        const genre = [];
        for (const li of doc.select(".manga-info li")) {
            const label = text(li, "b").toLowerCase();
            const value = text(li).replace(/^[^:]*:\s*/, "");
            if (label.startsWith("other name")) altNames = value;
            else if (label.startsWith("author")) author = li.select("a").map(a => text(a)).filter(v => v && v.toLowerCase() !== "updating").join(", ");
            else if (label.startsWith("genre")) for (const a of li.select("a")) { const g = text(a); if (g) genre.push(g); }
            else if (label.startsWith("status")) statusText = value.toLowerCase();
        }
        const status = /going|updating/.test(statusText) ? 0 : /complete/.test(statusText) ? 1 : 5;

        let description = text(doc, ".summary-content");
        if (altNames) description += (description ? "\n\n" : "") + "Other names: " + altNames;

        const now = Date.now();
        const chapters = [], seen = new Set();
        for (const a of doc.select("ul.list-chapters a")) {
            const href = (attr(a, "href").match(/\/c\/[A-Za-z0-9]+/) || [])[0];
            if (!href || seen.has(href)) continue;
            seen.add(href);
            chapters.push({
                name: attr(a, "title") || text(a, ".chapter-name") || `Chapter ${chapters.length + 1}`,
                url: href,
                dateUpload: parseDate(text(a, ".chapter-time"), now),
                scanlator: null
            });
        }

        return {
            name,
            link: path,
            imageUrl: this.absolute(attr(doc.selectFirst(".info-cover img"), "src")),
            description,
            author,
            genre,
            status,
            chapters
        };
    }

    async getPageList(url) {
        const path = (String(url || "").match(/\/c\/[A-Za-z0-9]+/) || [])[0];
        if (!path) throw new Error("Bad WeLoMa chapter URL.");
        const doc = new Document(await this.read(path));
        const pages = [];
        for (const img of doc.select("#chapter-images img, .chapter-content img.chapter-img")) {
            const enc = attr(img, "data-img");
            let src = enc ? b64decode(enc) : "";
            if (!/^(https?:)?\/\//i.test(src)) src = attr(img, "data-srcset") || attr(img, "data-src") || attr(img, "src");
            if (!src || src.startsWith("data:")) continue;
            const abs = this.absolute(src);
            if (!pages.includes(abs)) pages.push(abs);
        }
        if (!pages.length) throw new Error("No pages found. Open the chapter in WebView to check.");
        const headers = this.getHeaders(this.absolute(path));
        return pages.map(u => ({ url: u, headers }));
    }
}

const mangayomiSources = [{
    "id": 859191681,
    "name": "Asura Scans",
    "lang": "en",
    "baseUrl": "https://asurascans.com",
    "apiUrl": "https://api.asurascans.com",
    "iconUrl": "https://asurascans.com/icons/apple-touch-icon.png",
    "typeSource": "single",
    "version": "1.0.0",
    "sourceCodeLanguage": 1,
    "itemType": 0,
    "isManga": true,
    "isNsfw": false,
    "hasCloudflare": false,
    "notes": "Uses the site's own JSON API (api.asurascans.com)."
}];

const USER_AGENT = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36";
const PAGE_SIZE = 20;

// Values the site's own browse page sends to /api/series (BrowseFilters bundle, Nov 2026).
const SORTS = [["popular", "Popular"], ["latest", "Latest update"], ["rating", "Rating"], ["newest", "Newest"], ["title", "Title"]];
const STATUSES = [["all", "All"], ["ongoing", "Ongoing"], ["completed", "Completed"], ["hiatus", "Hiatus"], ["dropped", "Dropped"], ["axed", "Axed"]];
const TYPES = [["all", "All"], ["manhwa", "Manhwa"], ["manhua", "Manhua"], ["manga", "Manga"]];
// From /api/genres (Nov 2026).
const GENRES = [
    ["action", "Action"], ["adventure", "Adventure"], ["comedy", "Comedy"], ["crazy-mc", "Crazy MC"],
    ["dark-fantasy", "Dark Fantasy"], ["demon", "Demon"], ["drama", "Drama"], ["dungeons", "Dungeons"],
    ["fantasy", "Fantasy"], ["game", "Game"], ["genius-mc", "Genius MC"], ["isekai", "Isekai"],
    ["magic", "Magic"], ["martial-arts", "Martial Arts"], ["murim", "Murim"], ["mystery", "Mystery"],
    ["necromancer", "Necromancer"], ["overpowered", "Overpowered"], ["psychological", "Psychological"],
    ["regression", "Regression"], ["reincarnation", "Reincarnation"], ["revenge", "Revenge"],
    ["romance", "Romance"], ["school-life", "School Life"], ["sci-fi", "Sci-fi"], ["shoujo", "Shoujo"],
    ["shounen", "Shounen"], ["slice-of-life", "Slice of Life"], ["supernatural", "Supernatural"],
    ["system", "System"], ["tower", "Tower"], ["tragedy", "Tragedy"], ["transmigration", "Transmigration"],
    ["villain", "Villain"], ["violence", "Violence"]
];
const STATUS_CODES = { ongoing: 0, completed: 1, hiatus: 2, dropped: 3, axed: 3 };

const CHALLENGE_RE = /cf-chl-|cf-turnstile|<title>\s*Just a moment|id="challenge-(?:running|form|error-text)"/i;

const utf8Fix = body => {
    if (!/[\x80-\xff]/.test(body) || /[^\x00-\xff]/.test(body)) return body;
    try { return decodeURIComponent(body.replace(/[%\x80-\xff]/g, c => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))); }
    catch (_) { return body; }
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", "#39": "'" };
const htmlToText = html => String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) => {
        if (e[0] === "#") {
            const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) ? String.fromCharCode(code) : m;
        }
        return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const optionValue = (filter, fallback) => filter?.values?.[filter.state]?.value ?? fallback;

class DefaultExtension extends MProvider {
    get supportsLatest() { return true; }

    get client() { return this._client || (this._client = new Client()); }

    pref(key, fallback) {
        try {
            const v = new SharedPreferences().get(key);
            return v === undefined || v === null ? fallback : v;
        } catch { return fallback; }
    }

    get siteUrl() { return (this.source.baseUrl || "https://asurascans.com").replace(/\/+$/, ""); }
    get apiBase() { return (this.source.apiUrl || "https://api.asurascans.com").replace(/\/+$/, ""); }

    getHeaders(url) {
        return { "User-Agent": USER_AGENT, Referer: this.siteUrl + "/" };
    }

    apiHeaders() {
        return { ...this.getHeaders(), Accept: "application/json", Origin: this.siteUrl };
    }

    getSourcePreferences() {
        return [{
            key: "show_locked",
            checkBoxPreference: {
                title: "Show locked chapters",
                summary: "List early-access / premium chapters (marked with a lock). They cannot be read until they unlock.",
                value: false
            }
        }];
    }

    async viaWebview(url) {
        if (typeof evaluateJavascriptViaWebview !== "function") return null;
        const script = `(function(){var t=(document.body&&document.body.innerText)||"";if(/^\\s*[\\[{]/.test(t))window.flutter_inappwebview.callHandler("setResponse",t);})()`;
        try { return await evaluateJavascriptViaWebview(url, this.apiHeaders(), [script], 45); }
        catch { return null; }
    }

    async api(path) {
        const url = this.apiBase + path;
        let body = null, status = 0, lastError = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await this.client.get(url, this.apiHeaders());
                status = res.statusCode;
                if (status >= 200 && status < 300) { body = res.body; break; }
                if (![408, 429, 500, 502, 503, 504].includes(status)) break;
            } catch (e) { lastError = e; }
            if (attempt === 0) await new Promise(r => setTimeout(r, 1000));
        }
        if (body === null || CHALLENGE_RE.test(body)) {
            if (status === 403 || status === 503 || (body !== null && CHALLENGE_RE.test(body))) {
                const viaWv = await this.viaWebview(url);
                if (viaWv) body = viaWv;
            }
        }
        if (body === null || CHALLENGE_RE.test(body)) {
            if (status === 404) throw new Error("Not found on Asura Scans (HTTP 404). The series may have been removed or renamed.");
            if (status) throw new Error(`Asura Scans request failed (HTTP ${status}). Open the site in WebView once, then retry.`);
            throw new Error(`Could not reach Asura Scans${lastError ? ": " + (lastError.message || lastError) : "."}`);
        }
        try { return JSON.parse(utf8Fix(body)); }
        catch { throw new Error("Asura Scans returned an unexpected response. Open the site in WebView once, then retry."); }
    }

    card(s) {
        const link = s.public_url || (s.slug ? `/comics/${s.slug}` : "");
        return { name: String(s.title || "").trim(), link, imageUrl: s.cover || s.cover_url || "" };
    }

    // qs: query string without limit/offset, e.g. "sort=popular&order=desc".
    async listing(qs, page) {
        const p = Math.max(1, Number(page) || 1);
        const res = await this.api(`/api/series?${qs}&limit=${PAGE_SIZE}&offset=${(p - 1) * PAGE_SIZE}`);
        const seen = new Set();
        const list = [];
        for (const s of res?.data || []) {
            const c = this.card(s);
            if (!c.name || !c.link || seen.has(c.link)) continue;
            seen.add(c.link);
            list.push(c);
        }
        const meta = res?.meta || {};
        const total = Number(meta.total);
        // The API sends has_more:true while more remain and drops the field on the last page.
        const hasNextPage = list.length > 0 && (meta.has_more === true ||
            (meta.has_more === undefined && Number.isFinite(total) && total > 0 && p * PAGE_SIZE < total));
        return { list, hasNextPage };
    }

    getPopular(page) {
        return this.listing("sort=popular&order=desc", page);
    }

    getLatestUpdates(page) {
        return this.listing("sort=latest&order=desc", page);
    }

    search(query, page, filters) {
        // QuickJS has no URLSearchParams, so the query string is built by hand.
        const parts = [];
        const add = (k, v) => parts.push(`${k}=${encodeURIComponent(v)}`);
        const q = String(query || "").trim().slice(0, 100);
        if (q) add("search", q);

        const list = Array.isArray(filters) ? filters : [];
        const sort = list.find(f => f.type === "sort");
        const idx = sort?.state?.index ?? 0;
        add("sort", sort?.values?.[idx]?.value ?? "popular");
        add("order", sort?.state?.ascending ? "asc" : "desc");

        const status = optionValue(list.find(f => f.type === "status"), "all");
        if (status !== "all") add("status", status);
        const type = optionValue(list.find(f => f.type === "type"), "all");
        if (type !== "all") add("type", type);

        const genres = (list.find(f => f.type === "genres")?.state || [])
            .filter(g => g.state === true).map(g => g.value).filter(Boolean);
        // The API wants a plain comma-joined list: encode each value, keep the commas.
        if (genres.length) parts.push("genres=" + genres.map(encodeURIComponent).join(","));
        return this.listing(parts.join("&"), page);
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
                type_name: "SelectFilter", type: "type", name: "Type", state: 0,
                values: TYPES.map(([v, l]) => ({ type_name: "SelectOption", name: l, value: v }))
            },
            {
                type_name: "GroupFilter", type: "genres", name: "Genres",
                state: GENRES.map(([v, l]) => ({ type_name: "CheckBox", name: l, value: v, state: false }))
            }
        ];
    }

    seriesKey(url) {
        const key = /\/comics\/([^\/?#]+)/.exec(String(url || ""))?.[1];
        if (!key) throw new Error("Bad Asura Scans series URL.");
        return key;
    }

    isLocked(ch, now) {
        if (!ch?.is_premium) return false;
        const until = Date.parse(ch.early_access_until || "");
        return !Number.isFinite(until) || until > now;
    }

    async getDetail(url) {
        const key = this.seriesKey(url);
        const [detail, chapterRes] = await Promise.all([
            this.api(`/api/series/${encodeURIComponent(key)}`),
            this.api(`/api/series/${encodeURIComponent(key)}/chapters`)
        ]);
        const s = detail?.series || detail?.data || detail;
        if (!s?.title) throw new Error("Could not find this series on Asura Scans.");

        const showLocked = this.pref("show_locked", false) === true;
        const now = Date.now();
        const chapters = [];
        for (const ch of chapterRes?.data || []) {
            if (ch?.number === undefined || ch?.number === null) continue;
            const locked = this.isLocked(ch, now);
            if (locked && !showLocked) continue;
            const title = String(ch.title || "").trim();
            const date = Date.parse(ch.published_at || ch.created_at || "");
            chapters.push({
                name: `Chapter ${ch.number}${title ? " - " + title : ""}${locked ? " 🔒" : ""}`,
                url: `/comics/${key}/chapter/${ch.number}`,
                dateUpload: Number.isFinite(date) ? String(date) : null,
                scanlator: null
            });
        }

        let description = htmlToText(s.description);
        const alt = String(s.alternative_titles || (Array.isArray(s.alt_titles) ? s.alt_titles.join(" • ") : "")).trim();
        if (alt) description += (description ? "\n\n" : "") + "Alternative titles: " + alt;

        const genre = (s.genres || []).map(g => g?.name || g).filter(Boolean);
        if (s.type) genre.push(s.type.charAt(0).toUpperCase() + s.type.slice(1));

        return {
            name: String(s.title).trim(),
            link: s.public_url || `/comics/${key}`,
            imageUrl: s.cover || s.cover_url || "",
            description,
            author: String(s.author || "").trim(),
            artist: String(s.artist || "").trim(),
            genre,
            status: STATUS_CODES[String(s.status || "").toLowerCase()] ?? 5,
            chapters
        };
    }

    async getPageList(url) {
        const m = /\/comics\/([^\/?#]+)\/chapter\/([^\/?#]+)/.exec(String(url || ""));
        if (!m) throw new Error("Bad Asura Scans chapter URL.");
        const res = await this.api(`/api/series/${encodeURIComponent(m[1])}/chapters/${encodeURIComponent(m[2])}`);
        const data = res?.data || {};
        const pages = (data.chapter?.pages || [])
            .map(p => (typeof p === "string" ? p : p?.url) || "")
            .filter(Boolean)
            .map(u => /^https?:/i.test(u) ? u : u.startsWith("//") ? "https:" + u : this.siteUrl + (u.startsWith("/") ? "" : "/") + u);
        if (!pages.length) {
            if (data.is_locked || data.chapter?.is_premium) {
                const t = Date.parse(data.unlock_time || data.chapter?.early_access_until || "");
                const when = Number.isFinite(t) ? ` It unlocks around ${new Date(t).toISOString().replace("T", " ").slice(0, 16)} UTC.` : "";
                throw new Error(`This chapter is early access / premium on Asura Scans.${when}`);
            }
            throw new Error("No pages found for this chapter.");
        }
        const headers = this.getHeaders(this.siteUrl + url);
        return pages.map(u => ({ url: u, headers }));
    }
}

(() => {
    "use strict";
    if (window.__speedLoaded) return;
    window.__speedLoaded = true;

    const CFG = {
        DEBUG: false,
        WARM_INTERVAL_MS: 20000,
        ACTIVE_WINDOW_MS: 300000,
        HEDGE_MIN_MS: 2000,
        HEDGE_MAX_MS: 6000,
        SKIP_PREFLIGHT: true,
        MAX_CONTENTS: 14
    };

    const GEN = "https://generativelanguage.googleapis.com";
    const GEMINI_RE = /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/([^:/?]+):(streamGenerateContent|generateContent)/;
    const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
    const nativeFetch = window.fetch.bind(window);
    const debug = (...a) => { if (CFG.DEBUG) console.debug("[speed]", ...a); };
    const discard = r => { try { r.body?.cancel?.().catch(() => { }); } catch { } };

    let skipPreflight = CFG.SKIP_PREFLIGHT;
    try { if (localStorage.getItem("spd_nopf") === "1") skipPreflight = false; } catch { }

    let ewma = 0;
    const hedgeDelay = () => ewma ? Math.min(CFG.HEDGE_MAX_MS, Math.max(CFG.HEDGE_MIN_MS, ewma * 3)) : 4500;
    const recordLatency = ms => { ewma = ewma ? ewma * 0.7 + ms * 0.3 : ms; };

    let lastWarm = 0, lastActive = Date.now();
    const currentModel = () => window.ReasonModels?.getSelection?.().model || window.APP_CONFIG?.GEMINI_MODEL;
    const warm = force => {
        const key = window.APP_CONFIG?.GEMINI_API_KEY;
        const model = currentModel();
        const now = Date.now();
        if (!key || !model || (!force && now - lastWarm < 15000)) return;
        lastWarm = now;
        nativeFetch(`${GEN}/v1beta/models/${encodeURIComponent(model)}?key=${encodeURIComponent(key)}`, { method: "GET", cache: "no-store", credentials: "omit", priority: "low" })
            .then(discard).catch(() => { });
    };
    const touch = () => { lastActive = Date.now(); warm(false); };
    ["pointerdown", "keydown", "focusin", "touchstart"].forEach(t => document.addEventListener(t, touch, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", () => { if (!document.hidden) warm(true); });
    document.addEventListener("modelselectionchange", () => warm(true));
    window.addEventListener("online", () => warm(true));
    window.addEventListener("pageshow", e => { if (e.persisted) warm(true); });
    setInterval(() => { if (!document.hidden && Date.now() - lastActive < CFG.ACTIVE_WINDOW_MS) warm(true); }, CFG.WARM_INTERVAL_MS);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => warm(true), { once: true });
    else warm(true);
    setTimeout(() => warm(true), 1500);

    async function post(url, body, signal) {
        const json = JSON.stringify(body);
        const asJson = () => nativeFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: json, signal, priority: "high" });
        if (!skipPreflight) return asJson();
        try {
            const r = await nativeFetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: json, signal, priority: "high" });
            if (r.status !== 400 && r.status !== 415) return r;
            discard(r);
        } catch (e) {
            if (signal?.aborted || e?.name === "AbortError") throw e;
        }
        const r2 = await asJson();
        if (r2.ok) {
            skipPreflight = false;
            try { localStorage.setItem("spd_nopf", "1"); } catch { }
        }
        return r2;
    }

    function hedged(url, body, signal, allowHedge) {
        return new Promise((resolve, reject) => {
            const controllers = [];
            let done = false, pending = 0, hedgeStarted = false, timer = null, lastResponse = null;
            const finish = (fn, value, winner) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                controllers.forEach(c => { if (c !== winner) c.abort(); });
                fn(value);
            };
            const startHedge = () => {
                if (hedgeStarted || done) return;
                hedgeStarted = true;
                debug("hedge");
                launch();
            };
            const launch = () => {
                const c = new AbortController();
                controllers.push(c);
                pending++;
                if (signal) {
                    if (signal.aborted) c.abort(signal.reason);
                    else signal.addEventListener("abort", () => c.abort(signal.reason), { once: true });
                }
                post(url, body, c.signal).then(r => {
                    pending--;
                    if (done) return discard(r);
                    if (r.ok || !RETRYABLE.has(r.status)) return finish(resolve, r, c);
                    lastResponse = r;
                    if (!pending && (hedgeStarted || !allowHedge)) finish(resolve, r, c);
                    else if (!pending) startHedge();
                }).catch(e => {
                    pending--;
                    if (done) return;
                    if (signal?.aborted) return finish(reject, e);
                    if (!hedgeStarted && allowHedge) return startHedge();
                    if (!pending) finish(lastResponse ? resolve : reject, lastResponse || e);
                });
            };
            launch();
            if (allowHedge) timer = setTimeout(startHedge, hedgeDelay());
        });
    }

    async function send(url, body, signal) {
        const t0 = performance.now();
        const r = await hedged(url, body, signal, url.includes(":streamGenerateContent"));
        if (r.ok) recordLatency(performance.now() - t0);
        return r;
    }

    const isFreshUserTurn = c => c?.role === "user" && !c.parts?.some(p => p.functionResponse);

    function trimContents(body) {
        const list = body.contents;
        if (!Array.isArray(list) || list.length <= CFG.MAX_CONTENTS) return;
        let cut = list.length - CFG.MAX_CONTENTS;
        while (cut < list.length && !isFreshUserTurn(list[cut])) cut++;
        if (cut > 0 && cut < list.length) body.contents = list.slice(cut);
    }

    async function prepare(body) {
        trimContents(body);
        const now = new Date();
        const si = body.systemInstruction?.parts?.[0];
        if (si?.text) si.text = si.text.replace(/Current date and time\(by timezone\): [\s\S]*$/, `Current date: ${now.toLocaleDateString(undefined, { dateStyle: "full" })}.`);

        const last = body.contents?.[body.contents.length - 1];
        if (!isFreshUserTurn(last)) return;
        const part = last.parts?.find(p => typeof p.text === "string" && !p.text.startsWith("[Plik:"));
        if (!part) return;
        part.text += `\n[Local time: ${now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}]`;
    }

    window.fetch = function (input, init) {
        const url = typeof input === "string" ? input : input?.url;
        if (!url || !GEMINI_RE.test(url) || String(init?.method || "GET").toUpperCase() !== "POST" || typeof init?.body !== "string") return nativeFetch(input, init);
        let body;
        try { body = JSON.parse(init.body); } catch { return nativeFetch(input, init); }
        if (body?.generationConfig?.responseModalities) return nativeFetch(input, init);
        return (async () => { await prepare(body); return send(url, body, init.signal); })();
    };
})();
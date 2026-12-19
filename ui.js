/*ui.js*/
const MAX_ATTACHMENTS = 50, ATTACH_MAX_BYTES = 18 * 1024 * 1024, TEXT_FILE_CHARS = 60000;
const TEXT_EXT = /\.(txt|md|csv|tsv|json|xml|html?|css|js|mjs|jsx|ts|tsx|py|java|c|cpp|h|cs|go|rs|php|rb|sh|sql|ya?ml|toml|ini|log|tex)$/i;
const ATTACH_ICONS = { video: "video", pdf: "file-pdf", text: "file-lines", binary: "file" };
const CLOSE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

const fileButton = $("fileButton"), imageInput = $("imageInput"), imagePreview = $("imagePreview");
const gallery = el("div", { className: "att-gallery" });
document.body.append(gallery);
let galleryIndex = 0;

const fileKind = f =>
    f.type.startsWith("image/") ? "image" :
    f.type.startsWith("video/") ? "video" :
    f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? "pdf" :
    f.type.startsWith("text/") || TEXT_EXT.test(f.name) ? "text" :
    "binary";

function readAsDataURL(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); }); }
async function prepareImage(file) {
    const original = async () => ({ dataUrl: await readAsDataURL(file), type: file.type });
    if (file.type === "image/gif" || file.size < 500_000) return original();
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        if (scale === 1 && file.size < 1_500_000) { bitmap.close?.(); return original(); }
        const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
        const canvas = el("canvas", { width: w, height: h }), ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(bitmap, 0, 0, w, h); bitmap.close?.();
        return { dataUrl: canvas.toDataURL("image/jpeg", 0.88), type: "image/jpeg" };
    } catch { return original(); }
}

async function prepareAttachment(file, kind) {
    const a = { id: newMediaId(), file, kind, name: file.name || kind };
    if (kind === "text") { a.text = (await file.text()).slice(0, TEXT_FILE_CHARS); a.mime = "text/plain"; a.bytes = a.text.length; return a; }
    const r = kind === "image"
        ? await prepareImage(file)
        : { dataUrl: await readAsDataURL(file), type: kind === "pdf" ? "application/pdf" : (file.type || "application/octet-stream") };
    return Object.assign(a, { dataUrl: r.dataUrl, mime: r.type, bytes: r.dataUrl.length * .75 });
}
async function addFiles(files) {
    const skipped = [];
    for (const file of files) {
        const kind = fileKind(file);
        if (!kind) { skipped.push(`${file.name} (nieobsługiwany typ)`); continue; }
        if (attachments.length >= MAX_ATTACHMENTS) { skipped.push(`${file.name} (limit ${MAX_ATTACHMENTS})`); continue; }
        try {
            const a = await prepareAttachment(file, kind);
            if (attachments.reduce((s, x) => s + x.bytes, a.bytes) > ATTACH_MAX_BYTES) { skipped.push(`${file.name} (za duży)`); continue; }
            attachments.push(a); renderAttachments();
        } catch { skipped.push(`${file.name} (błąd odczytu)`); }
    }
    if (skipped.length) addAIMessage(`**Pominięto:** ${skipped.join(", ")}.`);
}

function attTile(a, cls = "", removable = false, index = -1) {
    const tile = el("div", { className: `att ${cls}`.trim() });
    if (a.kind === "image") tile.append(el("img", { src: a.dataUrl, alt: a.name }));
    else if (a.kind === "video") { const v = el("video", { src: a.dataUrl, muted: true, loop: true, playsInline: true }); v.play().catch(() => { }); tile.append(v); }
    else { tile.classList.add("att-file"); tile.append(el("i", { className: `fa-solid fa-${ATTACH_ICONS[a.kind] || "file"}` })); if (!cls) tile.append(el("span", { textContent: a.name })); }
    if (removable) tile.append(el("button", { className: "att-remove", type: "button", title: "Usuń", textContent: "×", onclick: e => { e.stopPropagation(); removeAttachment(a.id); } }));
    if (index >= 0) tile.addEventListener("click", e => { if (!e.target.closest(".att-remove")) openGallery(index); });
    return tile;
}
function renderAttachments() {
    const n = attachments.length;
    imagePreview.replaceChildren();
    imagePreview.classList.toggle("active", n > 0);
    if (n <= 2) attachments.forEach((a, i) => imagePreview.append(attTile(a, "", true, i)));
    else imagePreview.append(
        attTile(attachments[0], "", true, 0),
        attTile(attachments[1], "round", true, 1),
        el("button", { className: "att-more", type: "button", title: "Pokaż wszystkie", innerHTML: CLOSE_SVG, onclick: e => { e.stopPropagation(); openGallery(Math.min(2, n - 1)); } })
    );
    if (gallery.classList.contains("active")) {
        if (n) openGallery(Math.min(galleryIndex, n - 1));
        else closeGallery();
    }
    updateInput();
}
function closeGallery() {
    gallery.classList.remove("active");
    document.body.classList.remove("gallery-open");
    gallery.replaceChildren();
}
function openGallery(index = 0) {
    const n = attachments.length;
    if (!n) return;
    galleryIndex = Math.max(0, Math.min(n - 1, index));

    const viewer = el("div", { className: "att-viewer" });
    const handle = el("div", { className: "att-handle" });
    const stage = el("div", { className: "att-stage" });
    const thumbsBar = el("div", { className: "att-thumbs-bar" });
    const thumbs = el("div", { className: "att-thumbs" });

    attachments.forEach(a => {
        const slide = el("div", { className: "att-slide" });
        if (a.kind === "image") slide.append(el("img", { src: a.dataUrl, alt: a.name }));
        else if (a.kind === "video") { const v = el("video", { src: a.dataUrl, controls: true, playsInline: true, loop: true }); slide.append(v); }
        else if (a.kind === "text") { const textBox = el("div", { className: "att-slide-text" }); textBox.textContent = a.text || ""; slide.append(textBox); }
        else { const fileView = el("div", { className: "att-slide-file" }); fileView.append(el("i", { className: `fa-solid fa-${ATTACH_ICONS[a.kind] || "file"}` }), el("span", { textContent: a.name })); slide.append(fileView); }
        stage.append(slide);
    });

    const setActive = i => {
        galleryIndex = i;
        thumbEls.forEach((t, idx) => t.classList.toggle("active", idx === i));
        const activeThumb = thumbEls[i];
        if (activeThumb) {
            const targetLeft = activeThumb.offsetLeft - (thumbs.clientWidth - activeThumb.offsetWidth) / 2;
            thumbs.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
        }
    };

    const thumbEls = attachments.map((a, i) => {
        const thumb = el("div", { className: "att-thumb" + (i === galleryIndex ? " active" : "") });
        if (a.kind === "image") thumb.append(el("img", { src: a.dataUrl, alt: a.name }));
        else if (a.kind === "video") thumb.append(el("video", { src: a.dataUrl, muted: true, loop: true, playsInline: true }));
        else if (a.kind === "text") { const ext = (a.name.split(".").pop() || "TXT").toUpperCase().slice(0, 4); thumb.append(el("div", { className: "att-thumb-ext", textContent: ext })); }
        else thumb.append(el("div", { className: "att-thumb-icon", innerHTML: `<i class="fa-solid fa-${ATTACH_ICONS[a.kind] || "file"}"></i>` }));
        thumb.addEventListener("click", () => { stage.scrollTo({ left: i * stage.clientWidth, behavior: "smooth" }); setActive(i); });
        thumbs.append(thumb);
        return thumb;
    });

    thumbsBar.append(el("div", { className: "att-divider" }), thumbs, el("div", { className: "att-divider" }));
    viewer.append(handle, stage, thumbsBar);

    let ticking = false;
    stage.addEventListener("scroll", () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
            ticking = false;
            const w = stage.clientWidth || 1;
            const i = Math.max(0, Math.min(n - 1, Math.round(stage.scrollLeft / w)));
            if (i !== galleryIndex) setActive(i);
        });
    }, { passive: true });

    let drag = null;
    stage.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") return; drag = { x: e.clientX, left: stage.scrollLeft }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener("pointermove", e => { if (!drag) return; stage.scrollLeft = drag.left - (e.clientX - drag.x); });
    const endDragGallery = e => { if (!drag) return; drag = null; try { stage.releasePointerCapture(e.pointerId); } catch { } };
    stage.addEventListener("pointerup", endDragGallery);
    stage.addEventListener("pointercancel", endDragGallery);

    gallery.replaceChildren(
        el("button", { className: "att-close", type: "button", title: "Zamknij", textContent: "✕" }),
        viewer
    );
    gallery.classList.add("active");
    document.body.classList.add("gallery-open");

    requestAnimationFrame(() => {
        stage.scrollLeft = galleryIndex * stage.clientWidth;
        setActive(galleryIndex);
    });
}
const removeAttachment = id => { const i = attachments.findIndex(a => a.id === id); if (i >= 0) { attachments.splice(i, 1); renderAttachments(); } };
const clearAttachments = () => { attachments.length = 0; closeGallery(); renderAttachments(); };

gallery.addEventListener("click", e => { if (e.target === gallery || e.target.closest(".att-close")) closeGallery(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeGallery(); });
imageInput?.addEventListener("change", async () => { const files = [...imageInput.files]; imageInput.value = ""; await addFiles(files); });

/* ====================== ROZMIAR INPUTA / KOMPOZYTOR ====================== */
let textMovedUp = false;
let normalInputHeight;

function updateInput() {
    const value = input.value, hasPreview = imagePreview.classList.contains("active");
    if (!value) { textMovedUp = false; modal.classList.remove("written", "expanded"); input.style.height = "26px"; modal.style.height = hasPreview ? "158px" : "84.5px"; if (attachments.length) modal.classList.add("written"); return; }
    modal.classList.add("written");
    const fit = () => { input.style.height = "auto"; return input.scrollHeight; };
    const size = h => h + 78 + (hasPreview ? 68 : 0);
    if (!textMovedUp) {
        const s = getComputedStyle(input), span = el("span", { textContent: value.split("\n")[0] });
        Object.assign(span.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre", fontFamily: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight, letterSpacing: s.letterSpacing });
        document.body.append(span);
        const width = span.offsetWidth;
        span.remove();
        if (width >= input.clientWidth * 0.45) { textMovedUp = true; modal.classList.add("expanded"); modal.style.height = Math.max(120, size(Math.min(fit(), 147))) + "px"; }
    }
    const scrollH = fit();
    if (modal.classList.contains("fullscreen")) { input.style.height = "80vh"; return; }
    const h = Math.min(scrollH, 147);
    input.style.height = h + "px";
    if (textMovedUp) modal.style.height = Math.max(120, size(h)) + "px";
    else if (scrollH > 28 || value.includes("\n")) { modal.classList.add("expanded"); modal.style.height = size(h) + "px"; }
    else { modal.classList.remove("expanded"); modal.style.height = hasPreview ? "158px" : "84.5px"; }
}
function resetComposer() { textMovedUp = false; normalInputHeight = undefined; input.value = ""; modal.classList.remove("fullscreen", "dragging", "written", "expanded"); Object.assign(modal.style, { top: "", bottom: "", height: "" }); input.style.height = "26px"; updateInput(); }
input.addEventListener("input", updateInput);

/* ====================== DRAG (modal) ====================== */
let startY = 0, startHeight = 0, grabOffset = 0, dragging = false, fromFullscreen = false, draggedDown = false;
dragLine.style.touchAction = "none";
dragLine.addEventListener("pointerdown", e => {
    dragging = true; draggedDown = false; startY = e.clientY; startHeight = modal.offsetHeight;
    fromFullscreen = modal.classList.contains("fullscreen");
    const r = dragLine.getBoundingClientRect(); grabOffset = e.clientY - (r.top + r.height / 2);
    modal.classList.add("dragging"); dragLine.setPointerCapture(e.pointerId);
});
dragLine.addEventListener("pointermove", e => {
    if (!dragging) return;
    if (fromFullscreen) {
        if (e.clientY > startY + 10) draggedDown = true;
        const oneLineTop = innerHeight - MODAL_BOTTOM - 84.5;
        const top = Math.min(e.clientY - grabOffset + 14, oneLineTop);
        modal.classList.remove("fullscreen");
        Object.assign(modal.style, { bottom: "auto", top: top + "px" });
        if (top < oneLineTop) { modal.style.height = innerHeight - top - MODAL_BOTTOM + "px"; if (normalInputHeight !== undefined) input.style.height = normalInputHeight + "px"; }
        else { modal.style.height = "84.5px"; modal.classList.remove("expanded"); input.style.height = "26px"; }
    } else {
        if (e.clientY > startY) container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
        Object.assign(modal.style, { top: "auto", bottom: MODAL_BOTTOM + "px", height: Math.min(innerHeight, Math.max(84.5, startHeight + startY - e.clientY)) + "px" });
    }
});
const endDrag = e => {
    if (!dragging) return;
    dragging = false;
    try { dragLine.releasePointerCapture(e.pointerId); } catch { }
    modal.classList.remove("dragging");
    if (fromFullscreen && draggedDown) {
        modal.classList.remove("fullscreen");
        Object.assign(modal.style, { top: "auto", bottom: MODAL_BOTTOM + "px" });
        input.style.height = "auto"; updateInput(); return;
    }
    const finalHeight = modal.offsetHeight;
    if (finalHeight > innerHeight * 0.3) {
        normalInputHeight = input.offsetHeight;
        modal.style.height = finalHeight + "px";
        requestAnimationFrame(() => { modal.classList.add("fullscreen"); requestAnimationFrame(() => { Object.assign(modal.style, { height: "", top: "", bottom: "" }); input.style.height = "80vh"; }); });
    } else {
        modal.classList.remove("fullscreen");
        Object.assign(modal.style, { top: "auto", bottom: MODAL_BOTTOM + "px", height: modal.classList.contains("expanded") ? Math.min(input.scrollHeight, 147) + 78 + "px" : "84.5px" });
        setTimeout(() => { if (!modal.classList.contains("fullscreen") && !modal.classList.contains("dragging")) { modal.style.height = ""; updateInput(); } }, 0);
    }
};
dragLine.addEventListener("pointerup", endDrag);
dragLine.addEventListener("pointercancel", endDrag);

/* ====================== HISTORIA CZATÓW ====================== */
const CHAT_STORAGE_KEY = "chat_saved_conversations_v1";
const NEW_CHAT_TITLE = "Nowa rozmowa";
let savedChats = [];
let activeChatId = null;
let historyList = null;
let armedItem = null;
let historyQuery = "";
let historySearchInput = null;

const chatMediaIds = chat => (chat?.messages || []).flatMap(m => [...mediaList(m).map(x => x.id), ...(m.images || []).map(i => i.id)]).filter(Boolean);

function loadSavedChats() {
    const parsed = readJSON(CHAT_STORAGE_KEY, []);
    savedChats = Array.isArray(parsed) ? parsed.filter(chat => chat && typeof chat.id === "string" && Array.isArray(chat.messages) && chat.messages.length) : [];
}
function persistSavedChats() { writeJSON(CHAT_STORAGE_KEY, savedChats); scheduleZipSave(); }
function getActiveChat() { return savedChats.find(chat => chat.id === activeChatId) || null; }
function createNewChat() {
    const chat = { id: crypto.randomUUID?.() || "chat_" + Date.now(), title: NEW_CHAT_TITLE, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
    savedChats.unshift(chat); activeChatId = chat.id;
    return chat;
}
function saveConversationMessage(role, text, extra) {
    let chat = getActiveChat(); if (!chat) chat = createNewChat();
    chat.messages.push({ role, text: String(text ?? ""), createdAt: Date.now(), ...extra });
    chat.updatedAt = Date.now();
    if (role === "user" && chat.title === NEW_CHAT_TITLE) chat.title = String(text ?? "").trim().slice(0, 40) || (extra?.media ? "Załącznik" : NEW_CHAT_TITLE);
    persistSavedChats(); renderChatHistory();
}
function startDraftChat() {
    activeChatId = null; chatHistory.length = 0; lastImage = null;
    container.replaceChildren(); revokeChatUrls();
    renderChatHistory();
}
function disarmDelete() { armedItem?.classList.remove("show-delete"); armedItem = null; }
function armDelete(item) { if (armedItem && armedItem !== item) disarmDelete(); item.classList.add("show-delete"); armedItem = item; }
function removeChat(id, item) {
    if (isGenerating && id === activeChatId) return;
    let finished = false;
    const finish = () => {
        if (finished) return; finished = true;
        armedItem = null;
        deleteMedia(chatMediaIds(savedChats.find(c => c.id === id)));
        savedChats = savedChats.filter(c => c.id !== id);
        persistSavedChats();
        if (id === activeChatId) startDraftChat(); else renderChatHistory();
    };
    item.classList.add("removing");
    item.addEventListener("animationend", finish, { once: true });
    setTimeout(finish, 450);
}
function attachHistoryItem(item, preview, del, chat) {
    let timer = null, sx = 0, sy = 0, longPressed = false;
    const cancel = () => { clearTimeout(timer); timer = null; };
    preview.addEventListener("pointerdown", e => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        sx = e.clientX; sy = e.clientY; longPressed = false; cancel();
        timer = setTimeout(() => { timer = null; longPressed = true; armDelete(item); try { navigator.vibrate?.(15); } catch { } }, LONG_PRESS_MS);
    });
    preview.addEventListener("pointermove", e => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) cancel(); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(t => preview.addEventListener(t, cancel));
    preview.addEventListener("contextmenu", e => e.preventDefault());
    const open = () => { if (longPressed) { longPressed = false; return; } if (armedItem) disarmDelete(); switchChat(chat.id); };
    preview.addEventListener("click", open);
    preview.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
        else if (e.key === "Delete") { e.preventDefault(); armDelete(item); del.focus(); }
    });
    del.addEventListener("click", e => { e.stopPropagation(); removeChat(chat.id, item); });
}

/* ---- wyszukiwanie w historii ---- */
const normText = s => String(s || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const wordsOf = s => normText(s).split(/[^a-z0-9]+/).filter(Boolean);
function editDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i]; let min = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
            cur[j] = v; if (v < min) min = v;
        }
        if (min > max) return max + 1;
        prev2 = prev; prev = cur;
    }
    return prev[b.length];
}
function tokenScore(q, w) {
    if (w === q) return 1;
    if (w.startsWith(q)) return .92;
    if (q.length >= 3 && w.includes(q)) return .75;
    const max = q.length <= 3 ? 0 : q.length <= 6 ? 1 : 2;
    if (!max) return 0;
    let best = max + 1;
    for (let L = q.length - 1; L <= q.length + 1; L++) {
        if (L < 1) continue;
        const d = editDistance(q, w.slice(0, L), max);
        if (d < best) best = d;
    }
    return best <= max ? .8 - best * .15 : 0;
}
const searchIndex = new Map();
function chatIndex(chat) {
    const stamp = `${chat.updatedAt}:${chat.messages.length}:${chat.title}`;
    const cached = searchIndex.get(chat.id);
    if (cached?.stamp === stamp) return cached;
    const body = new Set();
    outer: for (const m of chat.messages) {
        if (m.text === "[Attachments]") continue;
        for (const w of wordsOf(m.text)) { if (w.length > 1) body.add(w); if (body.size >= 5000) break outer; }
    }
    const entry = { stamp, title: [...new Set(wordsOf(chat.title))], body };
    searchIndex.set(chat.id, entry);
    return entry;
}
function scoreChat(chat, tokens) {
    const idx = chatIndex(chat);
    let total = 0;
    for (const q of tokens) {
        let best = 0;
        for (const w of idx.title) { const s = tokenScore(q, w) * 1.2; if (s > best) best = s; if (best >= 1.2) break; }
        if (best < .85) {
            let bodyBest = idx.body.has(q) ? 1 : 0;
            if (!bodyBest) for (const w of idx.body) { const s = tokenScore(q, w); if (s > bodyBest) bodyBest = s; if (bodyBest >= .92) break; }
            best = Math.max(best, bodyBest * .7);
        }
        if (!best) return 0;
        total += best;
    }
    return total / tokens.length;
}
function searchChats(query) {
    const tokens = wordsOf(query);
    if (!tokens.length) return null;
    return savedChats
        .map(chat => ({ chat, score: scoreChat(chat, tokens) }))
        .filter(r => r.score > 0)
        .sort((a, b) => b.score - a.score || b.chat.updatedAt - a.chat.updatedAt)
        .map(r => r.chat);
}
let historySearching = false;
function ensureHistorySearch() {
    if (historySearchInput) return historySearchInput;
    const panel = $("chatHistory");
    const field = el("input", { type: "text", autocomplete: "off", spellcheck: false, enterKeyHint: "search" });
    field.setAttribute("autocapitalize", "off");
    field.setAttribute("autocorrect", "off");
    field.setAttribute("aria-label", "Szukaj w rozmowach");
    field.style.cssText = "position:absolute;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;caret-color:transparent;pointer-events:none;z-index:-1";
    let frame = 0;
    field.addEventListener("input", () => { historyQuery = field.value; cancelAnimationFrame(frame); frame = requestAnimationFrame(renderChatHistory); });
    field.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); const first = searchChats(historyQuery)?.[0]; if (first) switchChat(first.id); else field.blur(); }
        else if (e.key === "Escape") { e.stopPropagation(); closeHistorySearch(); }
    });
    panel.append(field);
    historySearchInput = field;
    return field;
}
function openHistorySearch() {
    const field = ensureHistorySearch();
    historySearching = true;
    field.value = ""; historyQuery = "";
    renderChatHistory();
    field.focus({ preventScroll: true });
}
function closeHistorySearch() {
    if (!historySearching) return;
    historySearching = false;
    if (historySearchInput) { historySearchInput.value = ""; historySearchInput.blur(); }
    if (historyQuery) { historyQuery = ""; renderChatHistory(); }
}
function connectHistorySearch() {
    const panel = $("chatHistory"); if (!panel) return;
    const button = [...panel.querySelectorAll(".chat-box")].find(b => b.textContent.trim().toLowerCase() === "search");
    if (!button) { console.warn("Nie znaleziono przycisku Search."); return; }
    button.addEventListener("click", openHistorySearch);
    new MutationObserver(() => { if (historySearching && !panel.classList.contains("active")) closeHistorySearch(); }).observe(panel, { attributes: true, attributeFilter: ["class"] });
}
function renderChatHistory() {
    const panel = $("chatHistory"); if (!panel) return;
    if (!historyList) historyList = panel.querySelector(".history");
    if (!historyList) { console.error("Nie znaleziono elementu .history w #chatHistory"); return; }
    armedItem = null;
    historyList.replaceChildren();
    const found = searchChats(historyQuery);
    const chats = found || [...savedChats].sort((a, b) => b.updatedAt - a.updatedAt);
    if (found && !found.length) historyList.append(el("p", { className: "history-empty", textContent: "Brak wyników" }));
    chats.forEach(chat => {
        const item = el("div", { className: "history-item" });
        const preview = el("p", { className: "history-chat-preview", textContent: "• " + (chat.title || NEW_CHAT_TITLE) });
        preview.style.cursor = "pointer"; preview.setAttribute("role", "button"); preview.tabIndex = 0;
        if (chat.id === activeChatId) preview.classList.add("selected");
        const del = el("button", { className: "history-delete", type: "button", textContent: "Usuń" });
        item.append(preview, del);
        attachHistoryItem(item, preview, del, chat);
        historyList.append(item);
    });
}
function renderStoredMessage(message) {
    if (message.role === "model") {
        if (message.text?.trim()) addAIMessage(message.text);
        (message.images || []).forEach(restoreImageCard);
    } else addUserMessage(message.text === "[Attachments]" ? "" : message.text, mediaList(message));
}
function storedHistoryTurn(message) {
    const media = mediaList(message);
    if (message.role === "model") {
        const text = [message.text?.trim(), ...(message.images || []).map(i => `[Wygenerowano obraz: ${String(i.prompt || "").slice(0, 120)}]`)].filter(Boolean).join("\n");
        return { role: "model", parts: [{ text: text || "[…]" }] };
    }
    const text = message.text && message.text !== "[Attachments]" ? message.text : "";
    const note = media.length ? `[Użytkownik załączył: ${media.map(m => m.name || "plik").join(", ")}]` : "";
    return { role: "user", parts: [{ text: [text, note].filter(Boolean).join("\n") || "[…]" }] };
}
function renderActiveChat() {
    const chat = getActiveChat(); if (!chat) return;
    container.replaceChildren(); revokeChatUrls(); chatHistory.length = 0; lastImage = null;
    autoStickUntil = Date.now() + 3000;
    chat.messages.forEach(message => { renderStoredMessage(message); chatHistory.push(storedHistoryTurn(message)); });
    renderChatHistory();
    requestAnimationFrame(() => scrollToBottom(false));
}
function switchChat(chatId) {
    if (isGenerating) return;
    if (chatId === activeChatId) { window.closeHistory?.(); return; }
    const chat = savedChats.find(item => item.id === chatId); if (!chat) return;
    activeChatId = chat.id; renderActiveChat(); window.closeHistory?.();
}
function initializeChatHistory() {
    loadSavedChats();
    if (savedChats.length) { savedChats.sort((a, b) => b.updatedAt - a.updatedAt); activeChatId = savedChats[0].id; renderActiveChat(); }
    else startDraftChat();
    const newChatButton = [...document.querySelectorAll("#chatHistory .chat-box")].find(button => button.textContent.trim().toLowerCase() === "new chat");
    if (newChatButton) newChatButton.onclick = () => {
        if (isGenerating) return;
        if (activeChatId) startDraftChat();
        window.closeHistory?.();
    };
    document.addEventListener("pointerdown", e => { if (armedItem && !armedItem.contains(e.target)) disarmDelete(); }, true);
}

/* ====================== KOPIA ZIP ====================== */
const ZIP_DB_NAME = "backup_db", ZIP_STORE_NAME = "handles", ZIP_HANDLE_KEY = "main_backup";
let zipFileHandle = null, zipSaveTimer = null, zipSaving = false, zipSaveAgain = false;
async function loadJSZip() { if (window.JSZip) return window.JSZip; return new Promise((resolve, reject) => { const script = document.createElement("script"); script.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"; script.onload = () => resolve(window.JSZip); script.onerror = () => reject(new Error("Nie udało się załadować biblioteki JSZip.")); document.head.appendChild(script); }); }
function openZipDatabase() { return new Promise((resolve, reject) => { const request = indexedDB.open(ZIP_DB_NAME, 1); request.onupgradeneeded = () => { const db = request.result; if (!db.objectStoreNames.contains(ZIP_STORE_NAME)) db.createObjectStore(ZIP_STORE_NAME); }; request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
async function saveZipHandle(handle) { const db = await openZipDatabase(); return new Promise((resolve, reject) => { const transaction = db.transaction(ZIP_STORE_NAME, "readwrite"); transaction.objectStore(ZIP_STORE_NAME).put(handle, ZIP_HANDLE_KEY); transaction.oncomplete = () => { db.close(); resolve(); }; transaction.onerror = () => { db.close(); reject(transaction.error); }; }); }
async function loadZipHandle() { const db = await openZipDatabase(); return new Promise((resolve, reject) => { const transaction = db.transaction(ZIP_STORE_NAME, "readonly"); const request = transaction.objectStore(ZIP_STORE_NAME).get(ZIP_HANDLE_KEY); request.onsuccess = () => { db.close(); resolve(request.result || null); }; request.onerror = () => { db.close(); reject(request.error); }; }); }
async function checkZipPermission(handle, ask = false) { const options = { mode: "readwrite" }; let permission = await handle.queryPermission(options); if (permission !== "granted" && ask) permission = await handle.requestPermission(options); return permission === "granted"; }
async function writeZipBackup() {
    if (!zipFileHandle) return;
    if (zipSaving) { zipSaveAgain = true; return; }
    zipSaving = true;
    try {
        do {
            zipSaveAgain = false;
            const allowed = await checkZipPermission(zipFileHandle);
            if (!allowed) { console.warn("ZIP Sync: przeglądarka wymaga ponownego zezwolenia."); break; }
            const JSZip = await loadJSZip(); const zip = new JSZip();
            const backup = { version: 1, exportedAt: new Date().toISOString(), activeChatId, chats: savedChats };
            zip.file("chats.json", JSON.stringify(backup, null, 2));
            zip.file("backup-info.txt", "TexableMonk Chat Backup\nHistoria rozmów aplikacji.");
            const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
            const writable = await zipFileHandle.createWritable(); await writable.write(blob); await writable.close();
            console.log("ZIP Sync: kopia została zaktualizowana.");
        } while (zipSaveAgain);
    } catch (error) { console.error("ZIP Sync error:", error); }
    finally { zipSaving = false; if (zipSaveAgain) { zipSaveAgain = false; scheduleZipSave(); } }
}
function scheduleZipSave() { if (!zipFileHandle) return; clearTimeout(zipSaveTimer); zipSaveTimer = setTimeout(() => { writeZipBackup(); }, 1000); }
async function syncZipBackup() {
    try {
        if (!window.isSecureContext || typeof window.showSaveFilePicker !== "function") { alert("Ta przeglądarka lub podgląd HTML nie obsługuje zapisu do wybranego pliku. Otwórz aplikację w obsługiwanej przeglądarce, np. Chrome."); return; }
        if (!zipFileHandle) { zipFileHandle = await window.showSaveFilePicker({ suggestedName: "TexableMonk_Backup.zip", types: [{ description: "Kopia zapasowa ZIP", accept: { "application/zip": [".zip"] } }] }); await saveZipHandle(zipFileHandle); }
        const allowed = await checkZipPermission(zipFileHandle, true);
        if (!allowed) { alert("Nie przyznano dostępu do pliku ZIP."); return; }
        await writeZipBackup();
        console.log("ZIP Sync: połączono z plikiem.");
    } catch (error) { if (error.name !== "AbortError") { console.error("Nie udało się uruchomić ZIP Sync:", error); alert("Nie udało się połączyć z plikiem ZIP."); } }
}
async function restoreZipHandle() { try { zipFileHandle = await loadZipHandle(); if (!zipFileHandle) return; const allowed = await checkZipPermission(zipFileHandle); if (allowed) scheduleZipSave(); else console.log("ZIP Sync: kliknij Sync, aby ponownie zezwolić na zapis."); } catch (error) { console.warn("Nie udało się przywrócić pliku ZIP:", error); } }
function connectZipSyncButton() {
    const candidates = document.querySelectorAll("#chatHistory button, #chatHistory [role='button'], #chatHistory .chat-box, .chat-box button, .chat-box [role='button'], button");
    const syncButton = [...candidates].find(element => element.textContent.trim().toLowerCase() === "sync");
    if (!syncButton) { console.warn("ZIP Sync: nie znaleziono przycisku Sync."); return; }
    if (syncButton.dataset.zipSyncConnected === "true") return;
    syncButton.dataset.zipSyncConnected = "true";
    syncButton.addEventListener("click", syncZipBackup);
}

/* ====================== GESTY PANELU HISTORII ====================== */
document.addEventListener("DOMContentLoaded", () => {
    const panel = document.getElementById("chatHistory");
    const backdrop = document.getElementById("historyBackdrop");
    if (!panel || !backdrop) return;
    let startX = 0, currentX = 0, dragging = false, opened = panel.classList.contains("active"), pointerId = null, gestureStarted = false;
    function isBackground(target) {
        if (!(target instanceof Element)) return false;
        if (panel.contains(target)) return !target.closest(".chat-box, button, input, textarea, a");
        return !target.closest(".model, .model-menu, footer, .modal, button, input, textarea, a, .user-message, .message");
    }
    function open() { opened = true; panel.classList.remove("dragging"); panel.style.transform = ""; panel.style.transition = ""; backdrop.style.opacity = ""; panel.classList.add("active"); backdrop.classList.add("active"); document.body.classList.add("history-open"); }
    function close() { opened = false; panel.classList.remove("dragging", "active"); panel.style.transform = ""; panel.style.transition = ""; backdrop.classList.remove("active"); backdrop.style.opacity = ""; document.body.classList.remove("history-open"); disarmDelete(); }
    function down(e) { if (!isBackground(e.target)) return; if (e.pointerType === "mouse" && e.button !== 0) return; startX = e.clientX; currentX = 0; pointerId = e.pointerId; dragging = true; gestureStarted = false; }
    function move(e) {
        if (!dragging || e.pointerId !== pointerId) return;
        const dx = e.clientX - startX; if (Math.abs(dx) < 8) return;
        if (!opened && dx < 0) return; if (opened && dx > 0) return;
        gestureStarted = true;
        const width = panel.offsetWidth;
        currentX = opened ? Math.max(-width, Math.min(0, dx)) : Math.max(0, Math.min(width, dx));
        panel.classList.add("dragging");
        panel.style.transform = opened ? `translate3d(${currentX}px, 0, 0)` : `translate3d(calc(-100% + ${currentX}px), 0, 0)`;
        backdrop.classList.add("active");
        backdrop.style.opacity = opened ? 1 - Math.abs(currentX) / width : currentX / width;
    }
    function up(e) {
        if (!dragging || e.pointerId !== pointerId) return;
        dragging = false; pointerId = null;
        if (gestureStarted) {
            const threshold = panel.offsetWidth * 0.25;
            if (Math.abs(currentX) > threshold) { opened ? close() : open(); }
            else { opened ? open() : close(); }
        }
        gestureStarted = false;
    }
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    backdrop.addEventListener("click", close);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && opened) close(); });
    window.openHistory = open;
    window.closeHistory = close;
    window.toggleHistory = () => opened ? close() : open();
});

/* ====================== INICJALIZACJA UI (po chat.js) ====================== */
initializeChatHistory();
connectHistorySearch();
connectZipSyncButton();
restoreZipHandle();
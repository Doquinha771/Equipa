/* Equipa — gerador de etiquetas QR.
 * Por que existia "tela branca": a impressão usava window.print() sobre a janela
 * animada do app; o Chrome imprimia o primeiro quadro da animação (opacidade 0).
 * Agora a impressão monta uma página própria (iframe) só com as etiquetas, sem
 * animações nem o resto do app, e a prévia aparece na tela antes de imprimir.
 *
 * 1.4.0: a IMAGEM do QR já traz o prefixo e o número embaixo (ex.: "CB-" "12"),
 * com margem branca de leitura (quiet zone) — o celular reconhece mais rápido e
 * a etiqueta continua identificável mesmo recortada ou baixada como PNG. */
"use strict";
const EquipaLabels = (() => {
  /* Folha A4 (210×297 mm), margem de 8 mm.
   * dir "row": imagem à esquerda (img = altura em mm); "col": imagem em cima (img = largura em mm). */
  const LAYOUTS = {
    small: { label: "Pequena · 21 por folha", cols: 3, rows: 7, w: 64, h: 38, dir: "row", img: 33 },
    medium: { label: "Média · 12 por folha", cols: 3, rows: 4, w: 64, h: 66, dir: "col", img: 42 },
    large: { label: "Grande · 4 por folha", cols: 2, rows: 2, w: 96, h: 136, dir: "col", img: 84 }
  };
  /* Proporção da imagem (altura ÷ largura): QR + margem + faixa do número. */
  const QR_PX = 480, QUIET = 0.08, BAND = 0.3;
  const IMG_W = Math.round(QR_PX * (1 + 2 * QUIET)), IMG_H = IMG_W + Math.round(IMG_W * BAND);
  const RATIO = IMG_H / IMG_W;

  /** "CB-12" → { prefix: "CB-", number: "12" }; "DUO" → { prefix: "", number: "DUO" }. */
  function splitCode(code) {
    const s = clean(code);
    const m = s.match(/^(.*?)(\d+)$/);
    return m && m[1] ? { prefix: m[1], number: m[2] } : { prefix: "", number: s };
  }

  const cache = new Map();
  /** QR puro (sem margem), gerado pelo qrcodejs num canvas fora da tela. */
  async function rawQrCanvas(text, px) {
    await ensureQRCodeLib();
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden";
    document.body.append(el);
    try {
      new window.QRCode(el, { text, width: px, height: px, correctLevel: window.QRCode.CorrectLevel.M });
      const c = qs("canvas", el);
      if (c) return c;
      const src = await new Promise(r => requestAnimationFrame(() => r(qs("img", el)?.src || "")));
      if (!src) throw new Error("Não foi possível gerar o QR Code.");
      const img = new Image(); img.src = src; await img.decode();
      return img;
    } finally { el.remove(); }
  }
  /** Só o QR, com margem branca (usado onde o número já aparece ao lado). */
  async function qrDataURL(text, px = 360) {
    const key = `q|${px}|${text}`;
    if (cache.has(key)) return cache.get(key);
    const src = await rawQrCanvas(text, px);
    const q = Math.round(px * QUIET), c = document.createElement("canvas");
    c.width = c.height = px + 2 * q;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(src, q, q, px, px);
    const url = c.toDataURL("image/png"); cache.set(key, url); return url;
  }
  /** Imagem da etiqueta: QR + margem + prefixo e número centralizados embaixo. */
  async function qrLabelDataURL(item) {
    const text = qrUrl(item.qr_token), key = `l|${text}|${item.code}`;
    if (cache.has(key)) return cache.get(key);
    const src = await rawQrCanvas(text, QR_PX);
    const q = Math.round(QR_PX * QUIET), c = document.createElement("canvas");
    c.width = IMG_W; c.height = IMG_H;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(src, q, q, QR_PX, QR_PX);
    // Faixa do número: prefixo menor + número grande na mesma linha de base.
    const { prefix, number } = splitCode(item.code);
    const band = IMG_H - IMG_W, maxW = IMG_W - 2 * q, base = IMG_W + band * 0.64;
    let big = band * 0.78, small = big * 0.55;
    const font = (size, weight) => `${weight} ${Math.round(size)}px Arial, Helvetica, sans-serif`;
    const measure = () => { ctx.font = font(small, 700); const pw = prefix ? ctx.measureText(prefix).width : 0; ctx.font = font(big, 800); return pw + ctx.measureText(number).width + (prefix ? small * 0.12 : 0); };
    for (let w = measure(); w > maxW && big > 18; w = measure()) { big *= 0.92; small = big * 0.55; }
    const total = measure();
    let x = (IMG_W - total) / 2;
    ctx.fillStyle = "#111"; ctx.textBaseline = "alphabetic";
    if (prefix) { ctx.font = font(small, 700); ctx.fillStyle = "#444"; ctx.fillText(prefix, x, base); x += ctx.measureText(prefix).width + small * 0.12; ctx.fillStyle = "#111"; }
    ctx.font = font(big, 800); ctx.fillText(number, x, base);
    const url = c.toDataURL("image/png");
    cache.set(key, url);
    return url;
  }
  async function withQrs(items, onProgress) {
    const out = [];
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (!d.qr_token) continue;
      out.push({ ...d, qr: await qrLabelDataURL(d) });
      if (i % 10 === 0) { onProgress?.(i + 1, items.length); await sleep(0); }
    }
    return out;
  }
  const sideText = (d, o) => [o.school ? `<small>${esc(o.school)}</small>` : "", o.model && d.model ? `<span>${esc(d.model)}</span>` : "", o.cart && d.cart ? `<span>${esc(d.cart)}</span>` : ""].join("");
  const labelInner = (d, o) => { const t = sideText(d, o); return `<img src="${d.qr}" alt="Nº ${esc(d.code)}">${t ? `<div class="t">${t}</div>` : ""}`; };
  /** HTML de impressão (A4 em milímetros). Usado na prévia e no iframe de impressão. */
  function sheetCss(L, forPrint) {
    const imgCss = L.dir === "row" ? `height:${L.img}mm;width:${(L.img / RATIO).toFixed(2)}mm` : `width:${L.img}mm;height:${(L.img * RATIO).toFixed(2)}mm`;
    return `@page{size:A4;margin:8mm}*{box-sizing:border-box}${forPrint ? "html,body{margin:0;background:#fff}" : ""}
      .pg{width:194mm;display:grid;grid-template-columns:repeat(${L.cols},${L.w}mm);grid-auto-rows:${L.h}mm;gap:0 1mm;justify-content:center;align-content:start;page-break-after:always;break-after:page;${forPrint ? "height:281mm;" : ""}}
      .pg:last-child{page-break-after:auto;break-after:auto}
      .lb{display:flex;${L.dir === "col" ? "flex-direction:column;justify-content:center;text-align:center;" : "justify-content:flex-start;"}align-items:center;gap:${L.dir === "col" ? 1.5 : 2.5}mm;padding:2mm 2.5mm;border:.3mm dashed #b9b2a6;border-radius:2mm;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#111;background:#fff}
      .lb img{${imgCss};flex:none;image-rendering:pixelated;display:block}
      .lb .t{display:flex;flex-direction:column;min-width:0;gap:.8mm;${L.dir === "col" ? "align-items:center;" : ""}}
      .lb small{font-size:2.4mm;letter-spacing:.2mm;color:#555;font-weight:700;text-transform:uppercase}
      .lb span{font-size:${L.dir === "col" && L.img > 60 ? 4 : 2.7}mm;color:#333;line-height:1.2;overflow-wrap:anywhere}`;
  }
  function pagesHtml(rows, L, o) {
    const per = L.cols * L.rows, pages = [];
    for (let i = 0; i < rows.length; i += per) pages.push(`<div class="pg">${rows.slice(i, i + per).map(d => `<div class="lb">${labelInner(d, o)}</div>`).join("")}</div>`);
    return pages.join("");
  }
  /** Imprime numa página própria, sem o app por trás (evita a tela branca). */
  async function printRows(rows, L, o) {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.append(frame);
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas Equipa</title><style>${sheetCss(L, true)}</style></head><body>${pagesHtml(rows, L, o)}</body></html>`);
    doc.close();
    await Promise.all([...doc.images].map(img => img.decode().catch(() => {})));
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  }
  async function pdfRows(rows, L, o, filename) {
    await ensureJsPDF();
    const pdf = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    const per = L.cols * L.rows, gx = 1, totalW = L.cols * L.w + (L.cols - 1) * gx, x0 = (210 - totalW) / 2, y0 = 8;
    const iw = L.dir === "row" ? L.img / RATIO : L.img, ih = L.dir === "row" ? L.img : L.img * RATIO;
    rows.forEach((d, i) => {
      if (i && i % per === 0) pdf.addPage();
      const p = i % per, x = x0 + (p % L.cols) * (L.w + gx), y = y0 + Math.floor(p / L.cols) * L.h;
      pdf.setDrawColor(185, 178, 166); pdf.setLineDashPattern([1, 1], 0); pdf.roundedRect(x + .5, y + .5, L.w - 1, L.h - 1, 2, 2);
      const lines = [o.school ? String(o.school).toUpperCase() : "", o.model && d.model ? String(d.model) : "", o.cart && d.cart ? String(d.cart) : ""].filter(Boolean);
      pdf.setFont("helvetica", "normal"); pdf.setTextColor(50);
      if (L.dir === "col") {
        const lh = L.img > 60 ? 5.5 : 3.6, blockH = ih + (lines.length ? 1.5 + lines.length * lh : 0), top = y + (L.h - blockH) / 2;
        pdf.addImage(d.qr, "PNG", x + (L.w - iw) / 2, top, iw, ih);
        pdf.setFontSize(L.img > 60 ? 12 : 8);
        lines.forEach((t, k) => pdf.text(t.slice(0, 60), x + L.w / 2, top + ih + 1.5 + lh * (k + .8), { align: "center", maxWidth: L.w - 5 }));
      } else {
        const iy = y + (L.h - ih) / 2;
        pdf.addImage(d.qr, "PNG", x + 2.5, iy, iw, ih);
        const tx = x + 2.5 + iw + 2.5, tw = L.w - iw - 7.5;
        pdf.setFontSize(7.5);
        lines.forEach((t, k) => pdf.text(t.slice(0, 60), tx, y + L.h / 2 - (lines.length - 1) * 2.2 + k * 4.4, { maxWidth: tw }));
      }
    });
    pdf.save(`${safeFileName(filename)}.pdf`);
  }
  /** Interpreta "1-30, 45, CB-1-CB-10" em números do inventário. */
  function parseRanges(text, devices) {
    const byNorm = new Map(devices.map(d => [norm(d.code), d])), out = new Set();
    for (const part of String(text || "").split(/[,;\s]+/).filter(Boolean)) {
      const m = part.match(/^(.*?)(\d+)\s*[-–a]\s*(?:\1)?(\d+)$/i);
      if (m) {
        const [, pre, a, b] = m, lo = Math.min(+a, +b), hi = Math.max(+a, +b);
        if (hi - lo > 2000) continue;
        for (let n = lo; n <= hi; n++) for (const v of [`${pre}${n}`, `${pre}${String(n).padStart(a.length, "0")}`]) { const d = byNorm.get(norm(v)); if (d) out.add(String(d.id)); }
      } else { const d = byNorm.get(norm(part)); if (d) out.add(String(d.id)); }
    }
    return [...out];
  }

  /**
   * Gerador: escolha quais equipamentos (filtros, clique, Shift+clique, arrasto,
   * intervalo digitado), veja a prévia real das folhas e imprima ou baixe em PDF.
   * `preselect` = equipamentos já escolhidos.
   */
  async function open(preselect = null, title = "Etiquetas QR") {
    const m = openSheet({ size: "full", className: "labels-sheet", title: esc(title), subtitle: "Escolha os equipamentos, confira a prévia e imprima.", body: loadingState("Carregando equipamentos…") });
    let devices, map;
    try { [devices, map] = await Promise.all([loadDevices({ force: true }), loadCartMap().catch(() => ({ carts: [], byCode: new Map() }))]); }
    catch (error) { setSheet(m, { body: emptyState("Não foi possível carregar.", errText(error), "warn") }); return; }
    if (!m.isConnected) return;
    devices = devices.filter(d => d.qr_token).map(d => ({ ...d, cart: cartName(map.byCode.get(norm(d.code))) })).sort((a, b) => numSort(modelKey(a), modelKey(b)) || numSort(a.code, b.code));
    const pre = preselect ? new Set(preselect.map(d => String(d.id || d.equipment_id))) : null;
    const sel = new Set(pre ? devices.filter(d => pre.has(String(d.id))).map(d => String(d.id)) : []);
    // Equipamentos recém-cadastrados podem ainda não estar no cache: entram direto.
    if (preselect) for (const d of preselect) if (d.qr_token && !devices.some(x => String(x.id) === String(d.id))) { devices.push({ ...d, cart: "" }); sel.add(String(d.id)); }
    const opt = { layout: "small", model: true, cart: false, school: "" };
    const ui = { model: "", cart: "", loc: "", q: "" };
    const models = [...new Set(devices.map(modelKey))].sort(numSort), locs = [...new Set(devices.map(d => d.location_text).filter(Boolean))].sort(numSort);
    setSheet(m, { body: `<div class="lb-grid">
        <section class="lb-pick">
          <div class="toolbar toolbar-tight toolbar-wrap"><label class="search">${icon("search", 18)}<input id="lb-q" type="search" placeholder="Número" autocomplete="off"></label>
            <select id="lb-model"><option value="">Todos os modelos</option>${models.map(x => `<option>${esc(x)}</option>`).join("")}</select>
            <select id="lb-cart"><option value="">Todos os carrinhos</option><option value="__none">Sem carrinho</option>${map.carts.map(c => `<option>${esc(cartName(c))}</option>`).join("")}</select>
            ${locs.length ? `<select id="lb-loc"><option value="">Todos os locais</option>${locs.map(x => `<option>${esc(x)}</option>`).join("")}</select>` : ""}</div>
          <form class="lb-range" id="lb-range-form" autocomplete="off"><label class="search">${icon("select", 18)}<input id="lb-range" placeholder="Marcar por intervalo: 1-30, 45, CB-1-CB-12"></label><button class="btn" type="submit">Marcar</button></form>
          <div class="row-between"><span class="hint">${icon("select", 14)}<span>Clique para marcar · <b>Shift</b>+clique marca o intervalo · arraste o cursor para marcar vários.</span></span><span class="row-wrap"><button class="btn btn-sm" type="button" id="lb-all">Marcar visíveis</button><button class="btn btn-sm btn-ghost" type="button" id="lb-none">Limpar</button></span></div>
          <div class="lb-slots" id="lb-slots" tabindex="0" aria-label="Equipamentos para etiqueta"></div>
        </section>
        <aside class="lb-side">
          <fieldset class="field"><legend>Tamanho</legend><div class="chips-radio">${Object.entries(LAYOUTS).map(([k, L]) => `<label class="chip-radio"><input type="radio" name="lb-layout" value="${k}" ${k === opt.layout ? "checked" : ""}><span>${L.label}</span></label>`).join("")}</div></fieldset>
          <label class="check"><input type="checkbox" id="lb-o-model" checked><span>Mostrar o modelo</span></label>
          <label class="check"><input type="checkbox" id="lb-o-cart"><span>Mostrar o carrinho</span></label>
          <label class="field"><span>Texto extra (opcional)</span><input id="lb-o-school" maxlength="30" placeholder="Ex.: E.E. Amador"></label>
          <div class="lb-count" id="lb-count"></div>
          <div class="lb-preview-wrap"><div class="lb-preview" id="lb-preview"></div></div>
        </aside></div>`,
      foot: `<span class="foot-info" id="lb-foot"></span><button class="btn" type="button" id="lb-pdf">${icon("download", 17)}<span>Baixar PDF</span></button><button class="btn btn-primary btn-lg" type="button" id="lb-print">${icon("file", 17)}<span>Imprimir</span></button>` });
    const slots = qs("#lb-slots", m);
    const visible = () => devices.filter(d => (!ui.model || modelKey(d) === ui.model) && (!ui.cart || (ui.cart === "__none" ? !d.cart : d.cart === ui.cart)) && (!ui.loc || d.location_text === ui.loc) && (!ui.q || norm(d.code).includes(norm(ui.q))));
    const chosen = () => devices.filter(d => sel.has(String(d.id)));
    let previewSeq = 0, anchor = null;
    const paintPreview = async () => {
      const L = LAYOUTS[opt.layout], list = chosen(), per = L.cols * L.rows, sheets = Math.ceil(list.length / per);
      qs("#lb-count", m).innerHTML = `<b>${list.length}</b> etiqueta${list.length === 1 ? "" : "s"} · <b>${sheets}</b> folha${sheets === 1 ? "" : "s"} A4`;
      qs("#lb-foot", m).textContent = list.length ? `${list.length} etiqueta(s)` : "Nenhuma escolhida";
      qs("#lb-print", m).disabled = qs("#lb-pdf", m).disabled = !list.length;
      const host = qs("#lb-preview", m), s = ++previewSeq;
      if (!list.length) { host.innerHTML = `<p class="lane-empty">Escolha os equipamentos para ver a prévia.</p>`; return; }
      host.innerHTML = loadingState("Gerando prévia…");
      const rows = await withQrs(list.slice(0, per));
      if (s !== previewSeq || !host.isConnected) return;
      host.innerHTML = `<style>${sheetCss(L, false).replace(/@page\{[^}]*\}/, "")}</style>${pagesHtml(rows, L, opt)}${sheets > 1 ? `<p class="hint center">Prévia da 1ª folha de ${sheets}.</p>` : ""}`;
    };
    /* Por modelo, para achar rápido; cada grupo tem "marcar grupo". */
    const paint = () => {
      const list = visible(), groups = new Map();
      list.forEach(d => { const k = modelKey(d); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); });
      slots.innerHTML = list.length ? [...groups].map(([k, items]) => {
        const on = items.filter(d => sel.has(String(d.id))).length;
        return `<section class="lb-group"><header class="lb-group-head"><b>${esc(k)}</b><small>${on}/${items.length}</small><button type="button" class="btn btn-sm btn-ghost" data-no-marquee data-lb-group="${esc(k)}">${on === items.length ? "Desmarcar grupo" : "Marcar grupo"}</button></header>
          <div class="slots">${items.map(d => `<button type="button" class="slot ${sel.has(String(d.id)) ? "picked" : "s-available"}" data-id="${esc(d.id)}" title="${esc(d.model || "")}${d.cart ? ` · ${esc(d.cart)}` : ""}">${icon("qr", 16)}<span>${esc(d.code)}</span></button>`).join("")}</div></section>`;
      }).join("") : `<p class="lane-empty">Nada com esses filtros.</p>`;
      paintPreview();
    };
    slots.addEventListener("click", e => {
      const g = e.target.closest("[data-lb-group]");
      if (g) { const ids = visible().filter(d => modelKey(d) === g.dataset.lbGroup).map(d => String(d.id)); toggleMany(sel, ids); return paint(); }
      const b = e.target.closest("[data-id]"); if (!b) return;
      const order = visible().map(d => String(d.id)), id = b.dataset.id;
      if (e.shiftKey && anchor && order.includes(anchor)) {
        const [i, j] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
        order.slice(i, j + 1).forEach(x => sel.add(x));
      } else if (sel.has(id)) sel.delete(id); else sel.add(id);
      anchor = id; paint();
    });
    slots.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); visible().forEach(d => sel.add(String(d.id))); paint(); }
      if (e.key === "Escape" && sel.size) { e.stopPropagation(); sel.clear(); paint(); }
    });
    enableMarquee(slots, { onSelect: (els, { additive }) => { const ids = els.map(el => el.dataset.id); if (additive) ids.forEach(id => sel.add(id)); else toggleMany(sel, ids); anchor = ids.at(-1); paint(); } });
    qs("#lb-range-form", m).addEventListener("submit", e => {
      e.preventDefault();
      const ids = parseRanges(qs("#lb-range", m).value, devices);
      if (!ids.length) return notify("Nenhum número desse intervalo tem QR no inventário.", "warning");
      ids.forEach(id => sel.add(id)); paint(); notify(`${ids.length} marcado(s).`, "success");
    });
    const bindSel = (id, k) => qs(id, m)?.addEventListener("change", e => { ui[k] = e.target.value; paint(); });
    bindSel("#lb-model", "model"); bindSel("#lb-cart", "cart"); bindSel("#lb-loc", "loc");
    let t; qs("#lb-q", m).addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { ui.q = e.target.value; paint(); }, 120); });
    qs("#lb-all", m).addEventListener("click", () => { visible().forEach(d => sel.add(String(d.id))); paint(); });
    qs("#lb-none", m).addEventListener("click", () => { sel.clear(); paint(); });
    qsa('input[name="lb-layout"]', m).forEach(r => r.addEventListener("change", () => { opt.layout = r.value; paintPreview(); }));
    qs("#lb-o-model", m).addEventListener("change", e => { opt.model = e.target.checked; paintPreview(); });
    qs("#lb-o-cart", m).addEventListener("change", e => { opt.cart = e.target.checked; paintPreview(); });
    qs("#lb-o-school", m).addEventListener("input", e => { opt.school = clean(e.target.value); clearTimeout(t); t = setTimeout(paintPreview, 250); });
    const run = async (btn, fn) => {
      const list = chosen(); if (!list.length) return;
      if (list.length > 2000) return notify("Gere até 2.000 etiquetas por vez (filtre por modelo ou carrinho).", "warning");
      setBusy(btn, true, "Gerando QR…");
      try { const rows = await withQrs(list, (i, n) => { btn.lastChild.textContent = `Gerando ${i}/${n}…`; }); await fn(rows); }
      catch (error) { notify(errText(error), "error"); }
      finally { setBusy(btn, false); }
    };
    qs("#lb-print", m).addEventListener("click", e => run(e.currentTarget, rows => printRows(rows, LAYOUTS[opt.layout], opt)));
    qs("#lb-pdf", m).addEventListener("click", e => run(e.currentTarget, async rows => { await pdfRows(rows, LAYOUTS[opt.layout], opt, `Equipa-etiquetas-${ui.model || ui.cart || "selecao"}`); notify(`${rows.length} etiqueta(s) em PDF.`, "success"); }));
    paint();
  }
  /** Imprime direto uma etiqueta grande (botão "Imprimir" da ficha do equipamento ou do carrinho). */
  async function printOne(item) {
    try { const rows = await withQrs([item]); await printRows(rows, LAYOUTS.large, { model: true, cart: false, school: "" }); }
    catch (error) { notify(errText(error), "error"); }
  }
  /** Baixa a imagem do QR (com prefixo e número embaixo) em PNG. */
  async function downloadPng(item) {
    try {
      const url = await qrLabelDataURL(item);
      // Sem fetch(data:): a CSP do site só libera conexões ao Supabase e ao CDN.
      const bin = atob(url.split(",")[1]), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: "image/png" });
      downloadBlob(blob, `${safeFileName(`QR-${item.code}`)}.png`);
    } catch (error) { notify(errText(error), "error"); }
  }
  return { open, printOne, downloadPng, qrDataURL, qrLabelDataURL, splitCode };
})();

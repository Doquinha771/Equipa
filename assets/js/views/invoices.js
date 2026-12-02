/* Equipa 1.4.0 — Notas fiscais e garantia (só administração).
 *  - EquipaDocs: nota fiscal e vencimento da garantia de equipamentos e carrinhos
 *    (tabelas equipa_equipment_docs e equipa_cart_docs).
 *  - Aba "Notas fiscais": lista, indicadores de garantia, cadastro, vínculo com
 *    equipamentos (por intervalo "1-30") e carrinhos.
 *  - Scanner: lê o código de barras / QR da nota (chave de acesso de 44 dígitos),
 *    confere o dígito verificador e abre a nota direto nesta aba.
 * Dados: migration 20261201010000_equipa_1_4_0_notas_fiscais.sql. */
"use strict";

/* ===================== Chave de acesso (NF-e / NFC-e) ===================== */
const NfeKey = (() => {
  /** Dígito verificador da chave (módulo 11, pesos 2 a 9 da direita para a esquerda). */
  function valid(k) {
    if (!/^\d{44}$/.test(k)) return false;
    let sum = 0, w = 2;
    for (let i = 42; i >= 0; i--) { sum += Number(k[i]) * w; w = w === 9 ? 2 : w + 1; }
    const r = sum % 11;
    return (r < 2 ? 0 : 11 - r) === Number(k[43]);
  }
  /** Acha uma chave válida em qualquer texto lido: código de barras, URL do QR ou OCR. */
  function find(text) {
    const s = String(text || "");
    const q = s.match(/(?:chNFe=|[?&]p=)(\d{44})/i);
    if (q && valid(q[1])) return q[1];
    // Junta grupos "3524 1012 3456…" (a chave impressa vem em blocos de 4).
    const compact = s.replace(/(\d)[\s.\-/]+(?=\d)/g, "$1");
    for (const m of compact.matchAll(/\d{44,}/g)) for (let i = 0; i + 44 <= m[0].length; i++) { const k = m[0].slice(i, i + 44); if (valid(k)) return k; }
    return null;
  }
  /** O que a chave já diz sobre a nota. */
  function parse(k) {
    return { access_key: k, issuer_cnpj: k.slice(6, 20), model: k.slice(20, 22) === "65" ? "NFC-e" : "NF-e",
      series: String(Number(k.slice(22, 25))), number: String(Number(k.slice(25, 34))),
      issue_month: `20${k.slice(2, 4)}-${k.slice(4, 6)}` };
  }
  const format = k => String(k || "").replace(/(\d{4})(?=\d)/g, "$1 ");
  return { valid, find, parse, format };
})();
const fmtCnpj = v => { const d = String(v || "").replace(/\D/g, ""); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : v || ""; };
const fmtMoney = v => v == null || v === "" ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const daysUntil = d => d ? Math.ceil((new Date(`${d}T23:59:59`).getTime() - Date.now()) / 86400000) : null;
/** Situação da garantia, sempre com texto (cor nunca sozinha). */
function warrantyPill(date) {
  const n = daysUntil(date);
  if (n == null) return `<span class="pill">Sem garantia informada</span>`;
  if (n < 0) return pill("overdue", `Vencida em ${dateOnly(`${date}T12:00:00`)}`);
  if (n <= 90) return pill("maintenance", `Vence em ${n} dia${n === 1 ? "" : "s"}`);
  return pill("available", `Até ${dateOnly(`${date}T12:00:00`)}`);
}

/* ===================== Dados ===================== */
const EquipaDocs = (() => {
  let missing = false;
  const isMissing = e => /PGRST205|42P01|PGRST202|does not exist|schema cache/i.test(`${e?.code} ${e?.message}`);
  const guard = ({ data, error }) => { if (error) { if (isMissing(error)) { missing = true; return null; } throw error; } return data; };
  async function invoices() { return guard(await supabase.from("equipa_invoices").select("*").order("issue_date", { ascending: false }).limit(2000)) || []; }
  async function equipmentDocs() { return guard(await supabase.from("equipa_equipment_docs").select("equipment_id,invoice_id,invoice_number,warranty_until,na").limit(10000)) || []; }
  async function cartDocs() { return guard(await supabase.from("equipa_cart_docs").select("cart_id,invoice_id,invoice_number,serial_number,warranty_until,na").limit(1000)) || []; }
  async function equipmentDoc(id) { if (!isAdmin() || missing) return null; return guard(await supabase.from("equipa_equipment_docs").select("invoice_id,invoice_number,warranty_until,na").eq("equipment_id", id).maybeSingle()); }
  async function cartDoc(id) { if (!isAdmin() || missing || id == null) return null; return guard(await supabase.from("equipa_cart_docs").select("invoice_id,invoice_number,serial_number,warranty_until,na").eq("cart_id", Number(id)).maybeSingle()); }
  /** Liga o número digitado a uma nota já cadastrada (se houver). */
  async function invoiceIdFor(number) {
    if (!clean(number)) return null;
    const rows = guard(await supabase.from("equipa_invoices").select("id").eq("number", clean(number)).limit(1)) || [];
    return rows[0]?.id || null;
  }
  /** Grava NF/garantia de vários equipamentos. `patch` só com os campos a mudar. */
  async function saveEquipment(ids, patch) {
    if (!ids.length || !Object.keys(patch).length) return;
    if ("invoice_number" in patch && !("invoice_id" in patch)) patch.invoice_id = await invoiceIdFor(patch.invoice_number);
    // Mescla com o que já existe para não apagar o campo que não foi preenchido.
    const current = new Map();
    for (let i = 0; i < ids.length; i += 200) (guard(await supabase.from("equipa_equipment_docs").select("equipment_id,invoice_id,invoice_number,warranty_until,na").in("equipment_id", ids.slice(i, i + 200))) || []).forEach(r => current.set(String(r.equipment_id), r));
    if (missing) throw new Error("Falta aplicar a migration de notas fiscais no Supabase (supabase/README.md, seção 1.4.0).");
    const rows = ids.map(id => ({ invoice_id: null, invoice_number: null, warranty_until: null, na: [], ...(current.get(String(id)) || {}), ...patch, equipment_id: id }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabase.from("equipa_equipment_docs").upsert(rows.slice(i, i + 200), { onConflict: "equipment_id" });
      if (error) throw error;
    }
  }
  async function saveCart(cartId, patch) {
    if (cartId == null) return;
    if ("invoice_number" in patch && !("invoice_id" in patch)) patch.invoice_id = await invoiceIdFor(patch.invoice_number);
    const { error } = await supabase.from("equipa_cart_docs").upsert({ ...patch, cart_id: Number(cartId) }, { onConflict: "cart_id" });
    if (error) { if (isMissing(error)) throw new Error("Falta aplicar a migration de notas fiscais no Supabase (supabase/README.md, seção 1.4.0)."); throw error; }
  }
  /** Campos de NF e garantia para os formulários (equipamento, grupo e carrinho). */
  function fields(doc = {}, { serial = null, keep = "" } = {}) {
    return `<div class="grid-2 docs-fields">
      <label class="field"><span>Nota fiscal</span><input name="doc_invoice" maxlength="20" inputmode="numeric" value="${esc(doc?.invoice_number || "")}" placeholder="${esc(keep || "Nº da nota")}" list="doc-invoices"></label>
      <label class="field"><span>Garantia até</span><input name="doc_warranty" type="date" value="${esc(doc?.warranty_until || "")}"></label>
      ${serial !== null ? `<label class="field"><span>Nº de série</span><input name="doc_serial" maxlength="120" value="${esc(serial || "")}" placeholder="${esc(keep)}"></label>` : ""}
    </div><datalist id="doc-invoices"></datalist>`;
  }
  /** Preenche a lista de notas já cadastradas (sugestões do campo "Nota fiscal"). */
  async function fillDatalist(root) {
    const dl = qs("#doc-invoices", root); if (!dl) return;
    try { const list = await invoices(); dl.innerHTML = list.map(n => `<option value="${esc(n.number)}">${esc([n.issuer_name, n.issue_date && dateOnly(`${n.issue_date}T12:00:00`)].filter(Boolean).join(" · "))}</option>`).join(""); } catch {}
  }
  /** Lê os campos; `onlyFilled` para edição em grupo (vazio = não muda). */
  function read(form, { onlyFilled = false } = {}) {
    const val = el => el && !el.disabled ? clean(el.value) : "";
    const out = {}, nf = val(form.elements.doc_invoice), w = val(form.elements.doc_warranty);
    if (!onlyFilled || nf) out.invoice_number = nf || null;
    if (!onlyFilled || w) out.warranty_until = w || null;
    if (form.elements.doc_serial && (!onlyFilled || val(form.elements.doc_serial))) out.serial_number = val(form.elements.doc_serial) || null;
    return out;
  }
  return { invoices, equipmentDocs, cartDocs, equipmentDoc, cartDoc, saveEquipment, saveCart, fields, fillDatalist, read, isMissing, get missing() { return missing; } };
})();

/* ===================== Pendências e "N/A" (1.4.0) =====================
 * Falta informação? O site AVISA e deixa salvar; o item fica marcado em laranja
 * ("Pendente: série, nota fiscal…") até alguém completar. Campos que podem não
 * existir de verdade aceitam "N/A" (não se aplica) — aí deixam de ser pendência.
 * As marcações N/A ficam na coluna `na` das tabelas de documentos. */
const EquipaPending = (() => {
  // [campo, rótulo, aceita N/A, nomes possíveis do campo nos formulários]
  const RULES = {
    equipment: [["location_text", "Local", false], ["school_group", "Tipo", false], ["operating_system", "Plataforma", true, ["operating_system"]], ["serial_number", "Nº de série", true, ["serial_number"]], ["asset_tag", "Patrimônio", true, ["asset_tag"]], ["invoice", "Nota fiscal", true, ["doc_invoice"]], ["warranty", "Garantia", true, ["doc_warranty"]]],
    cart: [["location_text", "Local", false], ["capacity", "Vagas", true, ["capacity"]], ["serial_number", "Nº de série", true, ["doc_serial"]], ["invoice", "Nota fiscal", true, ["doc_invoice"]], ["warranty", "Garantia", true, ["doc_warranty"]]],
    invoice: [["issuer_name", "Emitente", false], ["issuer_cnpj", "CNPJ", true, ["issuer_cnpj"]], ["issue_date", "Emissão", false], ["total_value", "Valor", true, ["total_value"]], ["warranty", "Garantia", true, ["warranty_until"]], ["access_key", "Chave de acesso", true, ["access_key"]]]
  };
  const has = v => v != null && String(v).trim() !== "" && String(v).trim() !== "—";
  function value(kind, k, rec = {}, doc = null) {
    if (k === "invoice") return doc?.invoice_number || doc?.invoice_id;
    if (k === "warranty") return kind === "invoice" ? rec.warranty_until : doc?.warranty_until;
    if (kind === "cart" && k === "serial_number") return doc?.serial_number;
    if (kind === "cart" && k === "location_text") return rec.location_text;
    return rec[k];
  }
  /** Lista do que falta (ignora o que está marcado como N/A). */
  function list(kind, rec, doc = null) {
    const na = new Set((kind === "invoice" ? rec?.na : doc?.na) || []);
    return RULES[kind].filter(([k]) => !na.has(k) && !has(value(kind, k, rec || {}, doc))).map(([key, label]) => ({ key, label }));
  }
  const isNa = (kind, key, rec, doc) => ((kind === "invoice" ? rec?.na : doc?.na) || []).includes(key);
  /** Selo laranja. short = "2 pendentes"; senão "Pendente: série, nota fiscal". */
  const badge = (items, short = false) => !items?.length ? "" : `<span class="pill pill-pending" title="Pendente: ${esc(items.map(i => i.label).join(", "))}">${short ? `${items.length} pendente${items.length > 1 ? "s" : ""}` : `Pendente: ${esc(items.slice(0, 3).map(i => i.label.toLowerCase()).join(", "))}${items.length > 3 ? "…" : ""}`}</span>`;
  /** Coloca o botão "N/A" ao lado dos campos que aceitam e liga/desliga o campo. */
  function attachNa(form, kind, naList = []) {
    const na = new Set(naList || []);
    for (const [key, , allow, names = []] of RULES[kind]) {
      if (!allow) continue;
      const input = names.map(n => form.elements[n]).find(Boolean); if (!input || input.dataset.naBound) continue;
      input.dataset.naBound = "1";
      const holder = input.closest("label.field, fieldset.field, .field"); const title = holder?.querySelector(":scope > span, :scope > legend"); if (!title) continue;
      title.insertAdjacentHTML("beforeend", `<label class="na-toggle" title="Marque se essa informação não existe para este item"><input type="checkbox" data-na="${key}" ${na.has(key) ? "checked" : ""}><span>N/A</span></label>`);
      const box = title.querySelector(`[data-na="${key}"]`);
      const apply = () => { input.disabled = box.checked; input.placeholder = box.checked ? "Não se aplica" : (input.dataset.ph ??= input.placeholder || ""); holder.classList.toggle("is-na", box.checked); };
      input.dataset.ph = input.placeholder || "";
      box.addEventListener("change", apply); apply();
    }
  }
  const readNa = form => qsa("[data-na]", form).filter(i => i.checked).map(i => i.dataset.na);
  /** Depois de salvar: avisa o que ficou pendente (não bloqueia nada). */
  function warnSaved(items, what) {
    if (!items?.length) return;
    notify(`${what} salvo, mas com ${items.length} pendência${items.length > 1 ? "s" : ""}: ${items.map(i => i.label.toLowerCase()).join(", ")}. Fica marcado em laranja até completar (ou marque N/A se não existir).`, "warning");
  }
  return { RULES, list, isNa, badge, attachNa, readNa, warnSaved };
})();

/* ===================== Aba Notas fiscais ===================== */
async function renderInvoices(gen) {
  setTitle("Notas fiscais", "Compras, equipamentos vinculados e garantia");
  const s = state.invoices ||= { q: "", filter: "" };
  qs("#view").innerHTML = `<div class="mv-head"><label class="search">${icon("search", 18)}<input id="inv-q" type="search" value="${esc(s.q)}" placeholder="Número, emitente, CNPJ ou chave" autocomplete="off"></label>
      <div class="mv-actions"><button class="btn" type="button" id="inv-scan">${icon("scan", 18)}<span>Escanear</span></button><button class="btn" type="button" id="inv-batch">${icon("layers", 18)}<span>Várias de uma vez</span></button><button class="btn btn-primary" type="button" id="inv-new">${icon("plus", 18)}<span>Cadastrar nota</span></button></div></div>
    <div class="mv-filters"><div class="segmented segmented-lg" role="tablist" aria-label="Ver"><button type="button" role="tab" data-itab="list" class="${s.tab !== "cabinet" ? "on" : ""}">${icon("receipt", 17)}<span>Notas</span></button><button type="button" role="tab" data-itab="cabinet" class="${s.tab === "cabinet" ? "on" : ""}">${icon("box", 17)}<span>Armário por PC</span></button></div></div>
    <section class="kpis kpis-4" id="inv-kpis"></section>
    <div id="inv-body">${loadingState()}</div>`;
  qs("#inv-new").addEventListener("click", () => openInvoiceWizard());
  qs("#inv-batch").addEventListener("click", () => openInvoiceBatch());
  qs("#inv-scan").addEventListener("click", () => scanInvoice({ onKey: p => openInvoiceWizard({ prefill: p }) }));
  let list = [], eqDocs = [], cDocs = [], devices = [], carts = [];
  try {
    [list, eqDocs, cDocs, devices, carts] = await Promise.all([EquipaDocs.invoices(), EquipaDocs.equipmentDocs(), EquipaDocs.cartDocs(), loadDevices().catch(() => []), loadCartMap().then(m => m.carts).catch(() => [])]);
  } catch (error) { if (alive(gen)) qs("#inv-body").innerHTML = emptyState("Não foi possível carregar.", errText(error), "warn"); return; }
  if (!alive(gen)) return;
  if (EquipaDocs.missing) {
    qs("#inv-kpis").remove();
    qs("#inv-body").innerHTML = `<section class="card">${emptyState("Falta atualizar o banco", "Rode no Supabase → SQL Editor o arquivo supabase/migrations/20261201010000_equipa_1_4_0_notas_fiscais.sql. Depois disso esta aba guarda as notas e a garantia de cada equipamento e carrinho.", "file")}</section>`;
    return;
  }
  const devById = new Map(devices.map(d => [String(d.id), d])), cartById = new Map(carts.map(c => [String(c.cart_id), c]));
  const linked = inv => ({ eq: eqDocs.filter(x => String(x.invoice_id) === String(inv.id) || (!x.invoice_id && x.invoice_number && x.invoice_number === inv.number)), carts: cDocs.filter(x => String(x.invoice_id) === String(inv.id) || (!x.invoice_id && x.invoice_number && x.invoice_number === inv.number)) });
  // Garantias (equipamentos e carrinhos com data), para os indicadores.
  // Sem data própria, vale a garantia da nota (mesma regra do Armário).
  const invW = x => x.warranty_until || list.find(n => String(n.id) === String(x.invoice_id) || (!x.invoice_id && x.invoice_number && n.number === x.invoice_number))?.warranty_until;
  const wDates = [...eqDocs, ...cDocs].map(x => daysUntil(invW(x))).filter(n => n != null);
  qs("#inv-kpis").innerHTML = [
    ["total", list.length, "Notas fiscais", "cadastradas", "file"],
    ["in_use", eqDocs.filter(x => x.invoice_number || x.invoice_id).length, "Equipamentos com NF", `de ${devices.length} no inventário`, "laptop"],
    ["maintenance", wDates.filter(n => n >= 0 && n <= 90).length, "Garantia vencendo", "nos próximos 90 dias", "clock"],
    ["overdue", wDates.filter(n => n < 0).length, "Garantia vencida", "equipamentos e carrinhos", "warn"]
  ].map(([k, n, l, sub, ic]) => `<button type="button" class="kpi kpi-${k}" data-f="${k}"><span class="kpi-top"><span class="kpi-ic">${icon(ic, 18)}</span><span class="kpi-label">${l}</span></span><b>${n}</b><small>${sub}</small></button>`).join("");
  /* ---------- Armário: cada PC com a sua nota guardada ---------- */
  const docOf = new Map(eqDocs.map(x => [String(x.equipment_id), x])), invById = new Map(list.map(n => [String(n.id), n]));
  const invOf = d => { const doc = docOf.get(String(d.id)); if (!doc) return null; return invById.get(String(doc.invoice_id)) || (doc.invoice_number ? list.find(n => n.number === doc.invoice_number) : null) || null; };
  const CAB = [["", "Todos"], ["with", "Com nota"], ["without", "Sem nota"], ["soon", "Garantia vencendo"], ["over", "Garantia vencida"]];
  const cabState = d => { const doc = docOf.get(String(d.id)), w = daysUntil(doc?.warranty_until || invOf(d)?.warranty_until); return { doc, has: !!(doc?.invoice_number || doc?.invoice_id), w }; };
  const paintCabinet = () => {
    const f = s.cab || "";
    const all = smartFilter(devices, s.q, d => [d.code, d.model, docOf.get(String(d.id))?.invoice_number, invOf(d)?.issuer_name]);
    const rows = all.filter(d => { const c = cabState(d); return !f || (f === "with" ? c.has : f === "without" ? !c.has : f === "soon" ? c.w != null && c.w >= 0 && c.w <= 90 : c.w != null && c.w < 0); });
    const counts = Object.fromEntries(CAB.map(([k]) => [k, all.filter(d => { const c = cabState(d); return !k || (k === "with" ? c.has : k === "without" ? !c.has : k === "soon" ? c.w != null && c.w >= 0 && c.w <= 90 : c.w != null && c.w < 0); }).length]));
    const groups = new Map(); rows.forEach(d => { const k = modelKey(d); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); });
    qs("#inv-body").innerHTML = `<div class="chips" role="group" aria-label="Filtro do armário">${CAB.map(([k, l]) => `<button type="button" class="chip ${f === k ? "on" : ""}" data-cab="${k}">${l}<b>${counts[k]}</b></button>`).join("")}</div>
      ${groups.size ? [...groups].map(([k, items]) => { const withNf = items.filter(d => cabState(d).has).length; return `<section class="group cab-group"><header class="group-head"><span class="group-label"><b>${esc(k)}</b><small>${withNf} de ${items.length} com nota guardada</small></span></header>
        <div class="cab-grid">${items.sort((a, b) => numSort(a.code, b.code)).map(d => { const c = cabState(d), inv = invOf(d), tone = !c.has ? "empty" : c.w == null ? "nw" : c.w < 0 ? "over" : c.w <= 90 ? "soon" : "ok";
          return `<button type="button" class="drawer d-${tone}" data-drawer="${esc(d.id)}" title="Nº ${esc(d.code)}${c.has ? ` · nota Nº ${esc(c.doc.invoice_number || inv?.number || "")}` : " · sem nota"}">
            <span class="drawer-num">${esc(d.code)}</span>
            <span class="drawer-nf">${c.has ? `${icon("receipt", 12)}NF ${esc(c.doc.invoice_number || inv?.number || "?")}` : (c.doc?.na || []).includes("invoice") ? "N/A (sem nota)" : "sem nota"}</span>
            <span class="drawer-w">${!c.has ? "" : c.w == null ? "sem garantia" : c.w < 0 ? "garantia vencida" : c.w <= 90 ? `vence em ${c.w} d` : `até ${esc(dateOnly(`${c.doc?.warranty_until || inv?.warranty_until}T12:00:00`))}`}</span></button>`; }).join("")}</div></section>`; }).join("") : `<section class="card">${emptyState("Nenhum computador com esse filtro.", "", "box")}</section>`}
      <div class="legend"><span class="lg cab-lg d-ok">Garantia em dia</span><span class="lg cab-lg d-soon">Vence em até 90 dias</span><span class="lg cab-lg d-over">Garantia vencida</span><span class="lg cab-lg d-empty">Sem nota</span></div>`;
    qsa("[data-cab]").forEach(b => b.addEventListener("click", () => { s.cab = b.dataset.cab; paintCabinet(); }));
    qsa("[data-drawer]").forEach(b => b.addEventListener("click", () => { const d = devById.get(b.dataset.drawer), inv = d && invOf(d); if (inv) openInvoice(inv, { eqDocs, cDocs, devById, cartById }); else openDevice(b.dataset.drawer); }));
  };
  const paint = () => {
    if (s.tab === "cabinet") return paintCabinet();
    const found = smartFilter(list, s.q, n => [n.number, n.series, n.issuer_name, n.issuer_cnpj, fmtCnpj(n.issuer_cnpj), n.access_key, n.notes]);
    const nPend = found.filter(n => EquipaPending.list("invoice", n).length).length;
    const rows = s.filter === "pending" ? found.filter(n => EquipaPending.list("invoice", n).length) : found;
    qs("#inv-body").innerHTML = `<div class="chips" role="group" aria-label="Filtro das notas"><button type="button" class="chip ${s.filter !== "pending" ? "on" : ""}" data-if="">Todas<b>${found.length}</b></button><button type="button" class="chip chip-pend ${s.filter === "pending" ? "on" : ""}" data-if="pending">Pendentes<b>${nPend}</b></button></div>` + (rows.length ? `<section class="card inv-table">
        <div class="inv-row inv-head" aria-hidden="true"><span>Nota</span><span>Emitente</span><span>Emissão</span><span class="num">Valor</span><span>Garantia</span><span>Vinculados</span></div>
        ${rows.map(n => { const l = linked(n); return `<button type="button" class="inv-row" data-inv="${esc(n.id)}">
          <span class="inv-num"><b>Nº ${esc(n.number)} ${EquipaPending.badge(EquipaPending.list("invoice", n), true)}</b><small>${n.series ? `Série ${esc(n.series)}` : ""}${n.access_key ? `${n.series ? " · " : ""}chave ${esc(n.access_key.slice(-6))}` : ""}</small></span>
          <span class="inv-who"><b>${esc(n.issuer_name || "Emitente não informado")}</b><small>${esc(fmtCnpj(n.issuer_cnpj) || "—")}</small></span>
          <span>${n.issue_date ? esc(dateOnly(`${n.issue_date}T12:00:00`)) : "—"}</span>
          <span class="num">${esc(fmtMoney(n.total_value))}</span>
          <span>${warrantyPill(n.warranty_until)}</span>
          <span class="inv-links">${l.eq.length ? `${icon("laptop", 14)}${l.eq.length}` : ""}${l.carts.length ? `${icon("cart", 14)}${l.carts.length}` : ""}${!l.eq.length && !l.carts.length ? `<span class="muted">nenhum</span>` : ""}</span>
        </button>`; }).join("")}</section>` : `<section class="card">${emptyState(list.length ? "Nada com esse filtro." : "Nenhuma nota fiscal ainda", list.length ? "Tente o número, o CNPJ ou o nome do emitente." : "Escaneie o código de barras da nota ou cadastre à mão.", "file")}</section>`);
    qsa("[data-if]").forEach(b => b.addEventListener("click", () => { s.filter = b.dataset.if; paint(); }));
    qsa("[data-inv]").forEach(b => b.addEventListener("click", () => openInvoice(list.find(n => String(n.id) === b.dataset.inv), { eqDocs, cDocs, devById, cartById })));
  };
  qsa("[data-itab]").forEach(b => b.addEventListener("click", () => { s.tab = b.dataset.itab; qsa("[data-itab]").forEach(x => x.classList.toggle("on", x === b)); qs("#inv-q").placeholder = s.tab === "cabinet" ? "Número do PC, modelo ou nota" : "Número, emitente, CNPJ ou chave"; paint(); }));
  let t; qs("#inv-q").addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { s.q = e.target.value; paint(); }, 160); });
  paint();
  if (s.tab === "cabinet") qs("#inv-q").placeholder = "Número do PC, modelo ou nota";
  // Pedido vindo do scanner: abre a nota (nova ou existente) assim que a aba carrega.
  if (state.invoices.pending) { const p = state.invoices.pending; state.invoices.pending = null; const found = list.find(n => n.access_key && n.access_key === p.access_key); if (found) openInvoice(found, { eqDocs, cDocs, devById, cartById }); else openInvoiceWizard({ prefill: p }); }
}

/** Ficha da nota: dados, equipamentos (por intervalo) e carrinhos vinculados. */
async function openInvoice(inv, ctx = null) {
  if (!isAdmin()) return;
  ctx ||= { eqDocs: await EquipaDocs.equipmentDocs().catch(() => []), cDocs: await EquipaDocs.cartDocs().catch(() => []), devById: new Map((await loadDevices().catch(() => [])).map(d => [String(d.id), d])), cartById: new Map(((await loadCartMap().catch(() => ({ carts: [] }))).carts).map(c => [String(c.cart_id), c])) };
  const v = { ...(ctx.prefill || {}), ...(inv || {}) };
  const isLinked = x => inv && (String(x.invoice_id) === String(inv.id) || (!x.invoice_id && x.invoice_number && x.invoice_number === inv.number));
  const eqIds = new Set(ctx.eqDocs.filter(isLinked).map(x => String(x.equipment_id)));
  const cartIds = new Set(ctx.cDocs.filter(isLinked).map(x => String(x.cart_id)));
  const startEq = new Set(eqIds), startCarts = new Set(cartIds);
  const devices = [...ctx.devById.values()], carts = [...ctx.cartById.values()];
  const m = openSheet({ size: "lg", title: inv ? `Nota fiscal Nº ${esc(inv.number)}` : "Nova nota fiscal", subtitle: v.access_key ? `${esc(v.model || "NF-e")} · chave ${esc(NfeKey.format(v.access_key))}` : "Preencha o que estiver na nota. Só o número é obrigatório.",
    body: `<form id="inv-form" class="form" autocomplete="off">
      ${ctx.prefill?.access_key ? `<div class="callout callout-ok">${icon("check", 18)}<span>Chave lida e conferida. Número, série e CNPJ já vieram da chave; complete o emitente, a data e a garantia.</span></div>` : ""}
      <div class="inv-form-grid">
        <label class="field"><span>Número *</span><input name="number" required maxlength="20" inputmode="numeric" value="${esc(v.number || "")}"></label>
        <label class="field"><span>Série</span><input name="series" maxlength="5" value="${esc(v.series || "")}"></label>
        <label class="field"><span>Emissão</span><input name="issue_date" type="date" value="${esc(v.issue_date || (v.issue_month ? `${v.issue_month}-01` : ""))}"></label>
        <label class="field"><span>Valor total (R$)</span><input name="total_value" inputmode="decimal" value="${v.total_value != null ? esc(String(v.total_value).replace(".", ",")) : ""}" placeholder="0,00"></label>
        <label class="field span-2"><span>Emitente</span><input name="issuer_name" maxlength="160" value="${esc(v.issuer_name || "")}" placeholder="Ex.: Positivo Tecnologia S.A."></label>
        <label class="field"><span>CNPJ do emitente</span><input name="issuer_cnpj" maxlength="18" value="${esc(fmtCnpj(v.issuer_cnpj))}" placeholder="00.000.000/0000-00"></label>
        <label class="field"><span>Garantia até</span><input name="warranty_until" type="date" value="${esc(v.warranty_until || "")}"></label>
        <label class="field span-4"><span>Chave de acesso (44 dígitos)</span><input name="access_key" maxlength="60" inputmode="numeric" value="${esc(NfeKey.format(v.access_key || ""))}" placeholder="Opcional — o scanner preenche"></label>
        <label class="field span-4"><span>Observações</span><textarea name="notes" rows="2" maxlength="1200">${esc(v.notes || "")}</textarea></label>
      </div>
      <section class="inv-link">
        <div class="section-head"><h3>${icon("laptop", 16)} Equipamentos desta nota <b id="inv-eq-n">${eqIds.size}</b></h3><label class="check"><input type="checkbox" id="inv-apply-w" checked><span>Aplicar a garantia da nota a eles</span></label></div>
        <div class="lb-range"><label class="search">${icon("select", 18)}<input id="inv-range" placeholder="Adicionar por número: 1-30, 45, PD-01-PD-12"></label><button class="btn" type="button" id="inv-add">Adicionar</button></div>
        <div class="ce-chips" id="inv-eq"></div>
      </section>
      ${carts.length ? `<section class="inv-link"><div class="section-head"><h3>${icon("cart", 16)} Carrinhos desta nota</h3></div><div class="chips-radio">${carts.map(c => `<label class="chip-radio"><input type="checkbox" data-cart="${esc(c.cart_id)}" ${cartIds.has(String(c.cart_id)) ? "checked" : ""}><span>${esc(cartName(c))}</span></label>`).join("")}</div></section>` : ""}
    </form>`,
    foot: `${inv ? `<button class="btn btn-ghost danger" type="button" id="inv-del">${icon("trash", 17)}<span>Excluir nota</span></button>` : ""}<button class="btn" type="button" data-close>Cancelar</button><button class="btn btn-primary" type="submit" form="inv-form">Salvar nota</button>` });
  const form = qs("#inv-form", m);
  EquipaPending.attachNa(form, "invoice", v.na);
  const paintEq = () => {
    const list = [...eqIds].map(id => ctx.devById.get(id)).filter(Boolean).sort((a, b) => numSort(a.code, b.code));
    qs("#inv-eq-n", m).textContent = list.length;
    qs("#inv-eq", m).innerHTML = list.length ? list.map(d => `<button type="button" class="t-item t-item-x" data-rm="${esc(d.id)}" title="Tirar Nº ${esc(d.code)} desta nota">${esc(d.code)}<i>${icon("x", 11)}</i></button>`).join("") : `<p class="lane-empty">Nenhum equipamento vinculado. Digite os números acima.</p>`;
    qsa("[data-rm]", m).forEach(b => b.addEventListener("click", () => { eqIds.delete(b.dataset.rm); paintEq(); }));
  };
  const byCode = new Map(devices.map(d => [norm(d.code), d]));
  const addRange = () => {
    const codes = expandCodes(qs("#inv-range", m).value), unknown = [];
    codes.forEach(c => { const d = byCode.get(norm(c)); if (d) eqIds.add(String(d.id)); else unknown.push(c); });
    qs("#inv-range", m).value = ""; paintEq();
    if (unknown.length) notify(`Não estão no inventário: ${unknown.slice(0, 8).join(", ")}${unknown.length > 8 ? "…" : ""}.`, "warning");
  };
  qs("#inv-add", m).addEventListener("click", addRange);
  qs("#inv-range", m).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); addRange(); } });
  paintEq();
  qs("#inv-del", m)?.addEventListener("click", async () => {
    if (!await confirmAction({ title: `Excluir a nota Nº ${inv.number}?`, message: "A nota sai da lista. Os equipamentos e carrinhos continuam, só perdem o vínculo com ela (a data de garantia de cada um é mantida).", confirmText: "Excluir nota", danger: true })) return;
    const { error } = await supabase.from("equipa_invoices").delete().eq("id", inv.id);
    if (error) return notify(errText(error), "error");
    // Quem só tinha o número digitado (sem vínculo) também perde a referência.
    await supabase.from("equipa_equipment_docs").update({ invoice_number: null }).eq("invoice_number", inv.number).is("invoice_id", null);
    await supabase.from("equipa_cart_docs").update({ invoice_number: null }).eq("invoice_number", inv.number).is("invoice_id", null);
    notify("Nota excluída.", "success"); m.close(); if (state.view === "invoices") refreshView();
  });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(form), b = qs('.sheet-foot [type="submit"]', m);
    const key = form.elements.access_key.disabled ? "" : clean(f.get("access_key")).replace(/\D/g, "");
    if (key && !NfeKey.valid(key)) return notify("A chave de acesso não confere (44 dígitos com dígito verificador). Confira ou deixe em branco.", "warning");
    const cnpj = clean(f.get("issuer_cnpj")).replace(/\D/g, "");
    if (cnpj && cnpj.length !== 14) return notify("O CNPJ precisa ter 14 dígitos.", "warning");
    const value = clean(f.get("total_value")).replace(/\./g, "").replace(",", ".");
    if (value && !Number.isFinite(Number(value))) return notify("Valor inválido. Use o formato 1.234,56.", "warning");
    const row = { number: clean(f.get("number")), series: clean(f.get("series")) || null, issue_date: f.get("issue_date") || null, total_value: value ? Number(value) : null,
      issuer_name: clean(f.get("issuer_name")) || null, issuer_cnpj: cnpj || null, warranty_until: f.get("warranty_until") || null, access_key: key || null, notes: clean(f.get("notes")) || null, na: EquipaPending.readNa(form) };
    if (!row.number) return form.reportValidity();
    setBusy(b, true, "Salvando…");
    try {
      const res = inv ? await supabase.from("equipa_invoices").update(row).eq("id", inv.id).select("id").single() : await supabase.from("equipa_invoices").insert(row).select("id").single();
      if (res.error) throw /23505|duplicate/i.test(`${res.error.code} ${res.error.message}`) ? new Error("Já existe uma nota com essa chave de acesso.") : res.error;
      const id = res.data?.id ?? inv?.id;
      const applyW = qs("#inv-apply-w", m).checked && row.warranty_until;
      const eqPatch = { invoice_id: id, invoice_number: row.number, ...(applyW ? { warranty_until: row.warranty_until } : {}) };
      await EquipaDocs.saveEquipment([...eqIds], eqPatch);
      const removed = [...startEq].filter(x => !eqIds.has(x));
      if (removed.length) await EquipaDocs.saveEquipment(removed, { invoice_id: null, invoice_number: null });
      const nowCarts = new Set(qsa("[data-cart]", m).filter(c => c.checked).map(c => c.dataset.cart));
      for (const c of nowCarts) await EquipaDocs.saveCart(c, { invoice_id: id, invoice_number: row.number, ...(applyW ? { warranty_until: row.warranty_until } : {}) });
      for (const c of [...startCarts].filter(x => !nowCarts.has(x))) await EquipaDocs.saveCart(c, { invoice_id: null, invoice_number: null });
      notify(`Nota Nº ${row.number} salva${eqIds.size ? ` com ${eqIds.size} equipamento(s)` : ""}.`, "success");
      EquipaPending.warnSaved(EquipaPending.list("invoice", row), `Nota Nº ${row.number}`);
      m.close(); if (state.view === "invoices") refreshView(); else navigate("invoices");
    } catch (error) { notify(error.message && !error.code ? error.message : errText(error), "error"); }
    finally { setBusy(b, false); }
  });
}

/* ===================== Scanner da nota fiscal ===================== */
/** Lê a chave pelo código de barras (CODE-128), pelo QR da NFC-e, por foto/OCR ou digitada.
 *  Achou uma chave válida → vai direto para a aba Notas fiscais com a nota aberta. */
/** continuous: a câmera fica aberta e cada nota lida entra na lista (cadastro em lote). */
async function scanInvoice({ onKey = null, continuous = false, onDone = null } = {}) {
  if (!isAdmin()) return notify("Apenas administradores cadastram notas fiscais.", "error");
  EquipaCamera.close?.();
  const back = document.createElement("div");
  back.className = "overlay cam-overlay";
  back.innerHTML = `<section class="sheet cam" role="dialog" aria-modal="true" aria-label="Escanear nota fiscal">
    <header class="cam-head"><button type="button" class="icon-btn" data-close aria-label="Fechar">${icon("x", 22)}</button><div><h2>${continuous ? "Escanear várias notas" : "Escanear nota fiscal"}</h2><p id="nf-sub">${continuous ? "Passe uma nota atrás da outra; cada leitura entra na lista" : "Mire no código de barras da DANFE ou no QR da nota"}</p></div><span style="width:40px"></span></header>
    <div class="cam-stage" id="nf-stage"><video playsinline muted autoplay></video><div class="cam-frame cam-frame-wide nf-frame"><i></i><i></i><i></i><i></i></div><div class="cam-msg" id="nf-msg" hidden></div></div>
    <div class="cam-panel"><div class="cam-actions">
      <button type="button" class="btn btn-ghost cam-side" id="nf-photo">${icon("file", 20)}<span>Foto</span></button>
      <button type="button" class="cam-shutter" id="nf-read" aria-label="Ler os números da chave"><span>${icon("text", 26)}</span></button>
      <button type="button" class="btn btn-ghost cam-side" id="nf-type">${icon("edit", 20)}<span>Digitar</span></button></div>
      ${continuous ? `<button type="button" class="btn btn-primary btn-lg btn-block cam-done" id="nf-finish">Concluir <b id="nf-count">0</b> nota(s)</button>` : `<p class="cam-tip">Código de barras e QR: automático. Sem leitura? Toque no botão do meio para ler os números da chave impressos embaixo do código.</p>`}</div>
    <input type="file" accept="image/*" capture="environment" id="nf-file" hidden></section>`;
  document.body.append(back); trapDialog(back);
  const video = qs("video", back), msg = qs("#nf-msg", back);
  let stream = null, raf = 0, stopped = false, busy = false, last = 0;
  const stop = (finish = true) => { if (stopped) return; stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); back.remove(); if (continuous && finish) onDone?.(); };
  const seen = new Set();
  qs("#nf-finish", back)?.addEventListener("click", () => stop());
  qs("[data-close]", back).addEventListener("click", stop);
  back.addEventListener("keydown", e => { if (e.key === "Escape") stop(); });
  const flash = (t, k = "warn") => { msg.hidden = false; msg.className = `cam-msg ${k}`; msg.textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => { msg.hidden = true; }, 2800); };
  const done = key => {
    if (stopped) return;
    if (continuous) {
      // Em sequência: mesma nota de novo não entra duas vezes; a câmera continua aberta.
      if (seen.has(key)) { if (Date.now() - (done.lastDup || 0) > 2500) { done.lastDup = Date.now(); flash("Essa nota já está na lista."); } return; }
      seen.add(key);
      const r = onKey?.(NfeKey.parse(key)) || {};
      try { navigator.vibrate?.(40); } catch {}
      flash(r.text || `Nota Nº ${NfeKey.parse(key).number} na lista`, r.ok === false ? "warn" : "ok");
      const cnt = qs("#nf-count", back); if (cnt) cnt.textContent = seen.size;
      return;
    }
    try { navigator.vibrate?.(40); } catch {}
    stop(false);
    if (onKey) return onKey(NfeKey.parse(key));
    state.invoices ||= { q: "", filter: "" };
    state.invoices.pending = NfeKey.parse(key);
    notify(`Chave lida: nota Nº ${state.invoices.pending.number}.`, "success");
    navigate("invoices");
  };
  const tryText = text => { const k = NfeKey.find(text); if (k) { done(k); return true; } return false; };
  const detector = "BarcodeDetector" in window ? await (async () => { try { const f = await window.BarcodeDetector.getSupportedFormats(); return new window.BarcodeDetector({ formats: ["code_128", "qr_code", "itf", "pdf417", "data_matrix"].filter(x => f.includes(x)) }); } catch { return null; } })() : null;
  let jsQR = null; ensureJsQRLib().then(l => { jsQR = l; }).catch(() => {});
  const c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
  const detect = async src => {
    try {
      if (detector) { const r = await detector.detect(src); for (const x of r || []) if (tryText(x.rawValue)) return true; }
      if (jsQR) {
        const w = src.videoWidth || src.width, h = src.videoHeight || src.height; if (!w || !h) return false;
        const s = Math.min(1, 800 / w); c.width = w * s; c.height = h * s; ctx.drawImage(src, 0, 0, c.width, c.height);
        const q = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (q?.data && tryText(q.data)) return true;
      }
    } catch {}
    return false;
  };
  const ocr = async source => {
    if (busy) return; busy = true; flash("Lendo os números…", "");
    try {
      let canvas = source;
      if (!canvas) { canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight; canvas.getContext("2d").drawImage(video, 0, 0); }
      const text = await EquipaCamera.readText(canvas);
      if (!tryText(text)) flash("Não achei uma chave de 44 dígitos válida. Aproxime da chave impressa ou digite.");
    } catch (error) { flash(error.message || "Falha ao ler."); }
    finally { busy = false; }
  };
  qs("#nf-read", back).addEventListener("click", () => ocr());
  qs("#nf-photo", back).addEventListener("click", () => qs("#nf-file", back).click());
  qs("#nf-file", back).addEventListener("change", async e => {
    const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
    const img = await createImageBitmap(file).catch(() => null); if (!img) return flash("Não foi possível abrir a foto.");
    const cv = document.createElement("canvas"), k = Math.min(1, 2400 / Math.max(img.width, img.height)); cv.width = img.width * k; cv.height = img.height * k; cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    if (!(await detect(cv))) ocr(cv);
  });
  qs("#nf-type", back).addEventListener("click", () => {
    const sh = openSheet({ size: "sm", title: "Digitar a nota", subtitle: "A chave de acesso (44 dígitos) preenche tudo. Sem ela, digite só o número da nota.",
      body: `<form id="nf-typed" class="form" autocomplete="off"><label class="field"><span>Chave de acesso ou número</span><input name="v" inputmode="numeric" maxlength="60" required placeholder="3524 1012 3456 …"></label></form>`,
      foot: `<button class="btn" type="button" data-close>Cancelar</button><button class="btn btn-primary" type="submit" form="nf-typed">Continuar</button>` });
    setTimeout(() => qs('[name="v"]', sh)?.focus(), 60);
    qs("#nf-typed", sh).addEventListener("submit", e => {
      e.preventDefault();
      const v = qs('[name="v"]', sh).value, k = NfeKey.find(v), digits = v.replace(/\D/g, "");
      if (k) { sh.close(); return done(k); }
      if (digits.length >= 44) return notify("Essa chave não confere (dígito verificador). Confira os números.", "warning");
      if (!digits.length || digits.length > 9) return notify("Digite a chave de 44 dígitos ou o número da nota (até 9 dígitos).", "warning");
      if (continuous) { sh.close(); onKey?.({ number: String(Number(digits)) }); flash(`Nota Nº ${Number(digits)} na lista`, "ok"); return; }
      sh.close(); stop(false);
      if (onKey) return onKey({ number: String(Number(digits)) });
      state.invoices ||= { q: "", filter: "" }; state.invoices.pending = { number: String(Number(digits)) };
      navigate("invoices");
    });
  });
  const tick = async now => {
    if (stopped) return; raf = requestAnimationFrame(tick);
    if (busy || now - last < 120 || video.readyState < 2 || tick.running) return;
    last = now; tick.running = true;
    await detect(video).finally(() => { tick.running = false; });
  };
  if (!navigator.mediaDevices?.getUserMedia) { qs("#nf-sub", back).textContent = "Câmera indisponível neste navegador — use Foto ou Digitar."; qs("#nf-stage", back).classList.add("off"); return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return; }
    video.srcObject = stream; await video.play();
    const track = stream.getVideoTracks()[0];
    if (track.getCapabilities?.().focusMode?.includes?.("continuous")) track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
    raf = requestAnimationFrame(tick);
  } catch { qs("#nf-sub", back).textContent = "Sem permissão para a câmera — use Foto ou Digitar."; qs("#nf-stage", back).classList.add("off"); }
}

/* ===================== Cadastro de nota em etapas (1.4.0) =====================
 * Igual aos outros cadastros do site: uma etapa por vez, botões Voltar/Continuar
 * embaixo, tela de "pronto" no fim.
 *   1. Ler a nota   — escanear, digitar a chave ou preencher à mão
 *   2. Dados        — número, emitente, data, valor e garantia (atalhos 1/2/3 anos)
 *   3. O que veio   — equipamentos (clique, arrasto, intervalo) e carrinhos
 *   4. Conferir     — resumo e salvar
 */
const NF_STEPS = [["read", "Ler a nota", "scan"], ["data", "Dados", "file"], ["items", "O que veio", "laptop"], ["check", "Conferir", "check"]];
async function openInvoiceWizard({ prefill = null } = {}) {
  if (!isAdmin()) return notify("Apenas administradores cadastram notas fiscais.", "error");
  const m = openSheet({ size: "lg", className: "nf-wizard", title: "Cadastrar nota fiscal", subtitle: "Siga as etapas. Só o número da nota é obrigatório.", body: loadingState() });
  let devices = [], carts = [], invoices = [];
  try { [devices, carts, invoices] = await Promise.all([loadDevices().catch(() => []), loadCartMap().then(x => x.carts).catch(() => []), EquipaDocs.invoices()]); }
  catch (error) { setSheet(m, { body: emptyState("Não foi possível carregar.", errText(error), "warn") }); return; }
  if (!m.isConnected) return;
  if (EquipaDocs.missing) { setSheet(m, { body: emptyState("Falta atualizar o banco", "Aplique a migration de notas fiscais no Supabase (supabase/README.md, seção 1.4.0).", "warn") }); return; }
  devices = devices.slice().sort((a, b) => numSort(modelKey(a), modelKey(b)) || numSort(a.code, b.code));
  const byCode = new Map(devices.map(d => [norm(d.code), d])), byId = new Map(devices.map(d => [String(d.id), d]));
  const v = { number: "", series: "", issue_date: "", total_value: "", issuer_name: "", issuer_cnpj: "", warranty_until: "", access_key: "", notes: "", ...(prefill || {}) };
  if (v.issue_month && !v.issue_date) v.issue_date = `${v.issue_month}-01`;
  const sel = new Set(), cartSel = new Set();
  const ui = { step: prefill?.access_key || prefill?.number ? "data" : "read", q: "", model: "", applyW: true, anchor: null };
  /* Emitente já usado antes: o nome vem sozinho pelo CNPJ. */
  const knownIssuer = cnpj => invoices.find(n => n.issuer_cnpj && n.issuer_cnpj === cnpj && n.issuer_name)?.issuer_name || "";
  if (v.issuer_cnpj && !v.issuer_name) v.issuer_name = knownIssuer(v.issuer_cnpj);
  const existing = k => k && invoices.find(n => n.access_key === k);

  const stepper = () => `<ol class="nf-steps">${NF_STEPS.map(([k, l, ic], i) => { const cur = NF_STEPS.findIndex(s => s[0] === ui.step); return `<li class="${i < cur ? "done" : i === cur ? "on" : ""}"><span>${i < cur ? icon("check", 14) : i + 1}</span>${l}</li>`; }).join("")}</ol>`;
  const field = (name, label, attrs = "", cls = "") => `<label class="field ${cls}"><span>${label}</span><input name="${name}" value="${esc(v[name] ?? "")}" ${attrs}></label>`;
  const addYears = (iso, y) => { const d = new Date(`${iso || new Date().toISOString().slice(0, 10)}T12:00:00`); d.setFullYear(d.getFullYear() + y); return d.toISOString().slice(0, 10); };

  /* ---------- Etapa 1: ler a nota ---------- */
  const paintRead = () => {
    setSheet(m, { body: `${stepper()}
      <div class="nf-choices">
        <button type="button" class="nf-choice primary" id="nf-c-scan">${icon("scan", 26)}<b>Escanear</b><small>Código de barras da DANFE ou QR da NFC-e. Preenche número, série, CNPJ e mês.</small></button>
        <form class="nf-choice" id="nf-c-key" autocomplete="off">${icon("text", 26)}<b>Digitar a chave</b><small>Os 44 dígitos que ficam embaixo do código de barras.</small>
          <input name="key" inputmode="numeric" maxlength="60" placeholder="3525 1181 2437 …"><button class="btn btn-sm" type="submit">Usar chave</button></form>
        <button type="button" class="nf-choice" id="nf-c-hand">${icon("edit", 26)}<b>Preencher à mão</b><small>Sem chave? Digite só o número e o que quiser da nota.</small></button>
      </div>
      <button type="button" class="nf-batch-link" id="nf-c-batch">${icon("layers", 18)}<span><b>Tem várias notas?</b> Cadastre todas de uma vez: escaneando em sequência, soltando os arquivos XML ou colando as chaves.</span>${icon("chevron", 16)}</button>`, foot: `<button class="btn" type="button" data-close>Cancelar</button>` });
    qs("#nf-c-scan", m).addEventListener("click", () => scanInvoice({ onKey: p => useKey(p) }));
    qs("#nf-c-hand", m).addEventListener("click", () => go("data"));
    qs("#nf-c-batch", m).addEventListener("click", () => { m.close(); openInvoiceBatch(); });
    qs("#nf-c-key", m).addEventListener("submit", e => {
      e.preventDefault();
      const raw = qs('[name="key"]', m).value, k = NfeKey.find(raw);
      if (!k) return notify(raw.replace(/\D/g, "").length >= 44 ? "Essa chave não confere (dígito verificador). Confira os números." : "A chave tem 44 dígitos. Confira ou use “Preencher à mão”.", "warning");
      useKey(NfeKey.parse(k));
    });
  };
  const useKey = p => {
    const found = existing(p.access_key);
    if (found) { m.close(); notify(`A nota Nº ${found.number} já está cadastrada. Abrindo.`, "info"); return openInvoice(found); }
    Object.assign(v, p);
    if (p.issue_month) v.issue_date = `${p.issue_month}-01`;
    if (p.issuer_cnpj && !v.issuer_name) v.issuer_name = knownIssuer(p.issuer_cnpj);
    go("data");
  };

  /* ---------- Etapa 2: dados ---------- */
  const readData = () => { const f = qs("#nf-data", m); if (!f) return; for (const k of ["number", "series", "issue_date", "total_value", "issuer_name", "issuer_cnpj", "warranty_until", "notes"]) if (f.elements[k]) v[k] = f.elements[k].disabled ? "" : f.elements[k].value; v.na = EquipaPending.readNa(f); };
  const paintData = () => {
    v.issuer_cnpj = fmtCnpj(String(v.issuer_cnpj || "").replace(/\D/g, "")) || v.issuer_cnpj || "";
    setSheet(m, { body: `${stepper()}
      ${v.access_key ? `<div class="callout callout-ok">${icon("check", 18)}<span>Chave conferida. Número, série, CNPJ e mês da emissão já vieram dela.</span></div>` : ""}
      <form id="nf-data" class="form" autocomplete="off">
        <div class="inv-form-grid">
          ${field("number", "Número da nota *", 'required maxlength="20" inputmode="numeric" placeholder="Ex.: 12345"')}
          ${field("series", "Série", 'maxlength="5" placeholder="Ex.: 1"')}
          ${field("issue_date", "Data de emissão", 'type="date"')}
          ${field("total_value", "Valor total (R$)", 'inputmode="decimal" placeholder="0,00"')}
          ${field("issuer_cnpj", "CNPJ do emitente", 'maxlength="18" inputmode="numeric" placeholder="00.000.000/0000-00"')}
          ${field("issuer_name", "Emitente (loja ou fabricante)", 'maxlength="160" list="nf-issuers" placeholder="Ex.: Positivo Tecnologia S.A."', "span-3")}
        </div>
        <datalist id="nf-issuers">${[...new Set(invoices.map(n => n.issuer_name).filter(Boolean))].map(n => `<option value="${esc(n)}">`).join("")}</datalist>
        <fieldset class="field nf-warranty"><legend>Garantia até</legend>
          <div class="row-wrap"><input name="warranty_until" type="date" value="${esc(v.warranty_until)}"><span class="chips chips-tight">${[1, 2, 3].map(y => `<button type="button" class="chip" data-years="${y}">${y} ano${y > 1 ? "s" : ""} da emissão</button>`).join("")}<button type="button" class="chip" data-years="0">Sem garantia</button></span></div>
          <small class="hint">${icon("info", 14)} A garantia vai para todos os equipamentos e carrinhos desta nota (dá para desligar na próxima etapa).</small></fieldset>
        <label class="field"><span>Observações</span><textarea name="notes" rows="2" maxlength="1200" placeholder="Ex.: pregão, contrato, ponto de contato do suporte">${esc(v.notes)}</textarea></label>
      </form>`,
      foot: `<button class="btn" type="button" id="nf-back">${icon("chevron", 16)}<span>Voltar</span></button><span class="foot-info"></span><button class="btn btn-primary btn-lg" type="submit" form="nf-data">Continuar</button>` });
    const f = qs("#nf-data", m);
    // A chave fica no passo 1; aqui vai um campo escondido só para o N/A dela.
    f.insertAdjacentHTML("beforeend", `<label class="field nf-key-na"><span>Chave de acesso</span><input name="access_key" value="${esc(v.access_key ? NfeKey.format(v.access_key) : "")}" readonly placeholder="Sem chave (lida no passo 1)"></label>`);
    EquipaPending.attachNa(f, "invoice", v.na);
    qs("#nf-back", m).addEventListener("click", () => { readData(); go("read"); });
    f.elements.issuer_cnpj.addEventListener("input", e => {
      const d = e.target.value.replace(/\D/g, "").slice(0, 14);
      if (d.length === 14) { e.target.value = fmtCnpj(d); if (!f.elements.issuer_name.value) f.elements.issuer_name.value = knownIssuer(d); }
    });
    qsa("[data-years]", m).forEach(b => b.addEventListener("click", () => {
      const y = Number(b.dataset.years);
      f.elements.warranty_until.value = y ? addYears(f.elements.issue_date.value, y) : "";
      qsa("[data-years]", m).forEach(x => x.classList.toggle("on", x === b));
    }));
    f.addEventListener("submit", e => {
      e.preventDefault(); readData();
      if (!clean(v.number)) return f.elements.number.focus();
      const cnpj = v.issuer_cnpj.replace(/\D/g, "");
      if (cnpj && cnpj.length !== 14) { notify("O CNPJ precisa ter 14 dígitos (ou deixe em branco).", "warning"); return f.elements.issuer_cnpj.focus(); }
      const val = clean(v.total_value).replace(/\./g, "").replace(",", ".");
      if (val && !Number.isFinite(Number(val))) { notify("Valor inválido. Use o formato 1.234,56.", "warning"); return f.elements.total_value.focus(); }
      if (v.warranty_until && v.issue_date && v.warranty_until < v.issue_date) { notify("A garantia termina antes da emissão. Confira as datas.", "warning"); return f.elements.warranty_until.focus(); }
      const pend = EquipaPending.list("invoice", v);
      if (pend.length) notify(`Faltando: ${pend.map(x => x.label.toLowerCase()).join(", ")}. Pode seguir — a nota fica marcada como pendente até completar (ou marque N/A).`, "warning");
      go("items");
    });
    setTimeout(() => (clean(v.number) ? f.elements.issuer_name : f.elements.number)?.focus(), 60);
  };

  /* ---------- Etapa 3: o que veio na nota ---------- */
  const paintItems = () => {
    const models = [...new Set(devices.map(modelKey))];
    setSheet(m, { body: `${stepper()}
      <div class="nf-items">
        <section class="nf-pick">
          <div class="toolbar toolbar-tight"><label class="search">${icon("search", 18)}<input id="nf-q" type="search" placeholder="Número" value="${esc(ui.q)}" autocomplete="off"></label>
            <select id="nf-model"><option value="">Todos os modelos</option>${models.map(x => `<option ${ui.model === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
          <form class="lb-range" id="nf-range" autocomplete="off"><label class="search">${icon("select", 18)}<input placeholder="Marcar por intervalo: 1-30, PD-01-PD-12"></label><button class="btn" type="submit">Marcar</button></form>
          <p class="hint">${icon("select", 14)}<span>Clique para marcar · <b>Shift</b>+clique marca o intervalo · arraste o cursor para marcar vários.</span></p>
          <div class="lb-slots" id="nf-slots" tabindex="0"></div>
        </section>
        <aside class="nf-side">
          <div class="ce-cap"><b id="nf-n">0</b><span>equipamento(s) nesta nota</span></div>
          <div class="ce-chips" id="nf-chosen"></div>
          ${carts.length ? `<div class="field"><span>Carrinhos desta nota</span><div class="chips-radio">${carts.map(c => `<label class="chip-radio"><input type="checkbox" data-cart="${esc(c.cart_id)}" ${cartSel.has(String(c.cart_id)) ? "checked" : ""}><span>${esc(cartName(c))}</span></label>`).join("")}</div></div>` : ""}
          ${v.warranty_until ? `<label class="check"><input type="checkbox" id="nf-applyw" ${ui.applyW ? "checked" : ""}><span>Aplicar a garantia (até ${esc(dateOnly(`${v.warranty_until}T12:00:00`))}) a todos eles</span></label>` : ""}
          <p class="hint">${icon("info", 14)} Pode pular esta etapa e vincular depois, na ficha da nota.</p>
        </aside>
      </div>`,
      foot: `<button class="btn" type="button" id="nf-back">${icon("chevron", 16)}<span>Voltar</span></button><span class="foot-info" id="nf-foot"></span><button class="btn btn-primary btn-lg" type="button" id="nf-next">Continuar</button>` });
    const slots = qs("#nf-slots", m);
    const visible = () => devices.filter(d => (!ui.model || modelKey(d) === ui.model) && (!ui.q || norm(d.code).includes(norm(ui.q))));
    const paint = () => {
      const groups = new Map(); visible().forEach(d => { const k = modelKey(d); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); });
      slots.innerHTML = groups.size ? [...groups].map(([k, items]) => { const on = items.filter(d => sel.has(String(d.id))).length; return `<section class="lb-group"><header class="lb-group-head"><b>${esc(k)}</b><small>${on}/${items.length}</small><button type="button" class="btn btn-sm btn-ghost" data-no-marquee data-grp="${esc(k)}">${on === items.length ? "Desmarcar grupo" : "Marcar grupo"}</button></header>
        <div class="slots">${items.map(d => `<button type="button" class="slot ${sel.has(String(d.id)) ? "picked" : "s-available"}" data-id="${esc(d.id)}" title="${esc(d.model || "")}">${icon("laptop", 16)}<span>${esc(d.code)}</span></button>`).join("")}</div></section>`; }).join("") : `<p class="lane-empty">Nenhum equipamento com esse filtro.</p>`;
      const chosen = [...sel].map(id => byId.get(id)).filter(Boolean).sort((a, b) => numSort(a.code, b.code));
      qs("#nf-n", m).textContent = chosen.length;
      qs("#nf-chosen", m).innerHTML = chosen.length ? `${chosen.slice(0, 40).map(d => `<button type="button" class="t-item t-item-x" data-rm="${esc(d.id)}">${esc(d.code)}<i>${icon("x", 11)}</i></button>`).join("")}${chosen.length > 40 ? `<span class="t-item more">+${chosen.length - 40}</span>` : ""}` : `<p class="lane-empty">Nenhum marcado ainda.</p>`;
      qs("#nf-foot", m).textContent = chosen.length || cartSel.size ? `${chosen.length} equipamento(s)${cartSel.size ? ` · ${cartSel.size} carrinho(s)` : ""}` : "Nada vinculado (opcional)";
      qsa("[data-rm]", m).forEach(b => b.addEventListener("click", () => { sel.delete(b.dataset.rm); paint(); }));
    };
    slots.addEventListener("click", e => {
      const g = e.target.closest("[data-grp]");
      if (g) { toggleMany(sel, visible().filter(d => modelKey(d) === g.dataset.grp).map(d => String(d.id))); return paint(); }
      const b = e.target.closest("[data-id]"); if (!b) return;
      const order = visible().map(d => String(d.id)), id = b.dataset.id;
      if (e.shiftKey && ui.anchor && order.includes(ui.anchor)) { const [i, j] = [order.indexOf(ui.anchor), order.indexOf(id)].sort((x, y) => x - y); order.slice(i, j + 1).forEach(x => sel.add(x)); }
      else if (sel.has(id)) sel.delete(id); else sel.add(id);
      ui.anchor = id; paint();
    });
    enableMarquee(slots, { onSelect: (els, { additive }) => { const ids = els.map(el => el.dataset.id); if (additive) ids.forEach(id => sel.add(id)); else toggleMany(sel, ids); paint(); } });
    let t; qs("#nf-q", m).addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { ui.q = e.target.value; paint(); }, 120); });
    qs("#nf-model", m).addEventListener("change", e => { ui.model = e.target.value; paint(); });
    qs("#nf-range", m).addEventListener("submit", e => {
      e.preventDefault();
      const input = qs("input", e.currentTarget), unknown = [];
      expandCodes(input.value).forEach(c => { const d = byCode.get(norm(c)); if (d) sel.add(String(d.id)); else unknown.push(c); });
      input.value = ""; paint();
      if (unknown.length) notify(`Não estão no inventário: ${unknown.slice(0, 8).join(", ")}${unknown.length > 8 ? "…" : ""}.`, "warning");
    });
    qsa("[data-cart]", m).forEach(c => c.addEventListener("change", () => { if (c.checked) cartSel.add(c.dataset.cart); else cartSel.delete(c.dataset.cart); paint(); }));
    qs("#nf-applyw", m)?.addEventListener("change", e => { ui.applyW = e.target.checked; });
    qs("#nf-back", m).addEventListener("click", () => go("data"));
    qs("#nf-next", m).addEventListener("click", () => go("check"));
    paint();
  };

  /* ---------- Etapa 4: conferir e salvar ---------- */
  const paintCheck = () => {
    const chosen = [...sel].map(id => byId.get(id)).filter(Boolean).sort((a, b) => numSort(a.code, b.code));
    const byModel = [...chosen.reduce((acc, d) => acc.set(modelKey(d), (acc.get(modelKey(d)) || 0) + 1), new Map())];
    const val = clean(v.total_value).replace(/\./g, "").replace(",", ".");
    const rows = [["Nota", `Nº ${v.number}${v.series ? ` · série ${v.series}` : ""}`], ["Emitente", [v.issuer_name, fmtCnpj(v.issuer_cnpj.replace(/\D/g, ""))].filter(Boolean).join(" · ")], ["Emissão", v.issue_date && dateOnly(`${v.issue_date}T12:00:00`)], ["Valor", val ? fmtMoney(Number(val)) : ""], ["Chave de acesso", v.access_key && NfeKey.format(v.access_key)], ["Observações", v.notes]].filter(([, x]) => x);
    const pend = EquipaPending.list("invoice", v);
    setSheet(m, { body: `${stepper()}
      ${pend.length ? `<div class="callout callout-pending">${icon("warn", 18)}<span><b>Vai salvar com pendência:</b> ${esc(pend.map(x => x.label.toLowerCase()).join(", "))}. Pode completar depois na ficha da nota.</span></div>` : ""}
      <div class="nf-review">
        <dl class="info">${rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${esc(x)}</dd></div>`).join("")}<div><dt>Garantia</dt><dd>${v.warranty_until ? warrantyPill(v.warranty_until) : "Não informada"}</dd></div></dl>
        <section class="card nf-review-items"><header class="card-head"><h2>${icon("laptop", 16)} ${chosen.length} equipamento(s)${cartSel.size ? ` · ${cartSel.size} carrinho(s)` : ""}</h2>${v.warranty_until && (chosen.length || cartSel.size) ? `<span class="count">${ui.applyW ? "recebem a garantia da nota" : "garantia não aplicada"}</span>` : ""}</header>
          <div class="storage-pad">${byModel.length ? `<div class="ce-mix">${byModel.map(([k, n]) => `<span>${icon("laptop", 13)} ${n} × ${esc(k)}</span>`).join("")}</div><p class="hint">Nº ${esc(compactCodes(chosen.map(d => d.code)))}</p>` : `<p class="hint">Nenhum equipamento vinculado. Dá para vincular depois, na ficha da nota.</p>`}
          ${cartSel.size ? `<div class="ce-mix">${[...cartSel].map(id => carts.find(c => String(c.cart_id) === id)).filter(Boolean).map(c => `<span>${icon("cart", 13)} ${esc(cartName(c))}</span>`).join("")}</div>` : ""}</div></section>
      </div>`,
      foot: `<button class="btn" type="button" id="nf-back">${icon("chevron", 16)}<span>Voltar</span></button><span class="foot-info"></span><button class="btn btn-primary btn-lg" type="button" id="nf-save">${icon("check", 18)}<span>Salvar nota</span></button>` });
    qs("#nf-back", m).addEventListener("click", () => go("items"));
    qs("#nf-save", m).addEventListener("click", async e => {
      const b = e.currentTarget; setBusy(b, true, "Salvando…"); m.dataset.locked = "1";
      try {
        const cnpj = v.issuer_cnpj.replace(/\D/g, "");
        const row = { number: clean(v.number), series: clean(v.series) || null, issue_date: v.issue_date || null, total_value: val ? Number(val) : null,
          issuer_name: clean(v.issuer_name) || null, issuer_cnpj: cnpj || null, warranty_until: v.warranty_until || null, access_key: v.access_key || null, notes: clean(v.notes) || null, na: v.na || [] };
        const res = await supabase.from("equipa_invoices").insert(row).select("id").single();
        if (res.error) throw /23505|duplicate/i.test(`${res.error.code} ${res.error.message}`) ? new Error("Já existe uma nota com essa chave de acesso.") : res.error;
        const id = res.data.id, w = ui.applyW && row.warranty_until ? { warranty_until: row.warranty_until } : {};
        EquipaPending.warnSaved(EquipaPending.list("invoice", row), `Nota Nº ${row.number}`);
        if (chosen.length) await EquipaDocs.saveEquipment(chosen.map(d => d.id), { invoice_id: id, invoice_number: row.number, ...w });
        for (const c of cartSel) await EquipaDocs.saveCart(c, { invoice_id: id, invoice_number: row.number, ...w });
        delete m.dataset.locked;
        setSheet(m, { title: "Nota cadastrada", subtitle: "",
          body: `<div class="done"><span class="done-ic">${icon("check", 30)}</span><h3>Nota Nº ${esc(row.number)} salva</h3><p>${chosen.length ? `${chosen.length} equipamento(s) vinculado(s)` : "Sem equipamentos vinculados"}${cartSel.size ? ` · ${cartSel.size} carrinho(s)` : ""}${row.warranty_until ? ` · garantia até ${esc(dateOnly(`${row.warranty_until}T12:00:00`))}` : ""}</p></div>`,
          foot: `<button class="btn" type="button" id="nf-list">${icon("receipt", 17)}<span>Ver notas fiscais</span></button><button class="btn btn-primary btn-lg" type="button" id="nf-again">${icon("plus", 17)}<span>Cadastrar outra nota</span></button>` });
        qs("#nf-list", m).addEventListener("click", () => { m.close(); navigate("invoices"); });
        qs("#nf-again", m).addEventListener("click", () => { m.close(); openInvoiceWizard(); });
        if (state.view === "invoices") refreshView();
      } catch (error) { delete m.dataset.locked; setBusy(b, false); notify(error.message && !error.code ? error.message : errText(error), "error"); }
    });
  };

  const go = step => { ui.step = step; ({ read: paintRead, data: paintData, items: paintItems, check: paintCheck })[step](); };
  go(ui.step);
}

/* ===================== Cadastro em lote (várias notas de uma vez) =====================
 * Junta notas por três caminhos — scanner em sequência, arquivos XML da NF-e e
 * chaves coladas — numa tabela só. Cada linha pode ganhar o intervalo de
 * equipamentos da nota; "Aplicar a todas" preenche garantia e emitente.
 * Um clique salva tudo (notas já cadastradas são puladas, nunca duplicadas). */

/** Lê o XML da NF-e/NFC-e (o que o fornecedor manda ou o portal da Fazenda baixa). Tudo no navegador. */
function parseNfeXml(text) {
  const doc = new DOMParser().parseFromString(String(text || ""), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return null;
  const inf = doc.getElementsByTagName("infNFe")[0]; if (!inf) return null;
  const g = (tag, root = doc) => root?.getElementsByTagName(tag)[0]?.textContent?.trim() || "";
  const ide = doc.getElementsByTagName("ide")[0], emit = doc.getElementsByTagName("emit")[0];
  const fromId = (inf.getAttribute("Id") || "").replace(/\D/g, ""), key = NfeKey.valid(fromId) ? fromId : (NfeKey.valid(g("chNFe")) ? g("chNFe") : "");
  const items = [...doc.getElementsByTagName("det")].map(d => ({ name: g("xProd", d), qty: Math.round(Number(g("qCom", d)) || 0) })).filter(x => x.name);
  const total = Number(g("vNF", doc.getElementsByTagName("ICMSTot")[0]) || g("vNF"));
  return { access_key: key, number: String(Number(g("nNF", ide)) || ""), series: String(Number(g("serie", ide)) || ""), issue_date: (g("dhEmi", ide) || g("dEmi", ide)).slice(0, 10),
    issuer_cnpj: g("CNPJ", emit), issuer_name: g("xFant", emit) || g("xNome", emit), total_value: Number.isFinite(total) && total > 0 ? total : null,
    notes: items.length ? `Itens: ${items.slice(0, 6).map(x => `${x.qty || 1}× ${x.name}`).join("; ")}${items.length > 6 ? `; +${items.length - 6} item(ns)` : ""}`.slice(0, 1200) : "",
    units: items.reduce((n, x) => n + (x.qty || 0), 0) };
}

async function openInvoiceBatch() {
  if (!isAdmin()) return notify("Apenas administradores cadastram notas fiscais.", "error");
  const m = openSheet({ size: "full", className: "nf-batch", title: "Cadastrar várias notas", subtitle: "Junte as notas, confira na tabela e salve todas de uma vez.", body: loadingState() });
  let devices = [], invoices = [];
  try { [devices, invoices] = await Promise.all([loadDevices().catch(() => []), EquipaDocs.invoices()]); }
  catch (error) { setSheet(m, { body: emptyState("Não foi possível carregar.", errText(error), "warn") }); return; }
  if (!m.isConnected) return;
  if (EquipaDocs.missing) { setSheet(m, { body: emptyState("Falta atualizar o banco", "Aplique a migration de notas fiscais no Supabase (supabase/README.md, seção 1.4.0).", "warn") }); return; }
  const byCode = new Map(devices.map(d => [norm(d.code), d]));
  const knownKeys = new Set(invoices.map(n => n.access_key).filter(Boolean));
  const issuerOf = cnpj => invoices.find(n => n.issuer_cnpj === cnpj && n.issuer_name)?.issuer_name || rows.find(r => r.issuer_cnpj === cnpj && r.issuer_name)?.issuer_name || "";
  const rows = [];
  const blank = { access_key: "", number: "", series: "", issue_date: "", issuer_cnpj: "", issuer_name: "", total_value: null, warranty_until: "", range: "", notes: "" };
  /** Adiciona uma nota à lista; devolve { ok, text } para o scanner mostrar. */
  const add = (p, source) => {
    if (p.access_key && rows.some(r => r.access_key === p.access_key)) return { ok: false, text: `Nota Nº ${p.number} já está na lista` };
    const r = { ...blank, ...p, source, uid: uid() };
    if (r.access_key && !r.issue_date) { const k = NfeKey.parse(r.access_key); r.issue_date = `${k.issue_month}-01`; }
    if (r.issuer_cnpj && !r.issuer_name) r.issuer_name = issuerOf(r.issuer_cnpj);
    r.exists = !!(r.access_key && knownKeys.has(r.access_key));
    rows.push(r); paint();
    return { ok: !r.exists, text: r.exists ? `Nota Nº ${r.number} já estava cadastrada (será pulada)` : `Nota Nº ${r.number} na lista (${rows.length})` };
  };
  const readRows = () => qsa("[data-row]", m).forEach(tr => {
    const r = rows.find(x => x.uid === tr.dataset.row); if (!r) return;
    qsa("[data-k]", tr).forEach(inp => { r[inp.dataset.k] = inp.value; });
  });
  const valueOf = v => { if (v == null || v === "") return null; if (typeof v === "number") return v; const n = Number(String(v).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
  const problems = r => {
    const out = [];
    if (r.exists) return ["já cadastrada"];
    if (!clean(r.number)) out.push("sem número");
    const c = String(r.issuer_cnpj || "").replace(/\D/g, ""); if (c && c.length !== 14) out.push("CNPJ incompleto");
    if (Number.isNaN(valueOf(r.total_value))) out.push("valor inválido");
    if (r.warranty_until && r.issue_date && r.warranty_until < r.issue_date) out.push("garantia antes da emissão");
    const unknown = expandCodes(r.range || "").filter(c => !byCode.has(norm(c))); if (unknown.length) out.push(`fora do inventário: ${unknown.slice(0, 3).join(", ")}${unknown.length > 3 ? "…" : ""}`);
    return out;
  };

  setSheet(m, { body: `<div class="nf-sources">
      <button type="button" class="nf-choice primary" id="nb-scan">${icon("scan", 24)}<b>Escanear em sequência</b><small>A câmera fica aberta: passe uma nota atrás da outra.</small></button>
      <label class="nf-choice nf-drop" id="nb-drop">${icon("upload", 24)}<b>Arquivos XML das notas</b><small>Arraste aqui ou escolha vários .xml de uma vez. Já vem emitente, data, valor e produtos.</small><input type="file" id="nb-files" accept=".xml,text/xml,application/xml" multiple hidden></label>
      <form class="nf-choice" id="nb-paste" autocomplete="off">${icon("text", 24)}<b>Colar chaves</b><small>Uma chave de 44 dígitos por linha (de uma planilha, e-mail ou do portal).</small><textarea rows="2" placeholder="3525 1181 …&#10;3525 1181 …"></textarea><button class="btn btn-sm" type="submit">Adicionar</button></form>
    </div>
    <section class="card nb-apply"><b>${icon("layers", 16)} Aplicar a todas</b>
      <span class="chips chips-tight">${[1, 2, 3].map(y => `<button type="button" class="chip" data-all-years="${y}">Garantia ${y} ano${y > 1 ? "s" : ""}</button>`).join("")}</span>
      <label class="field-inline"><span>Até</span><input type="date" id="nb-all-w"></label>
      <label class="field-inline nb-all-issuer"><span>Emitente</span><input id="nb-all-issuer" maxlength="160" placeholder="Só nas que estão sem emitente"></label>
      <button type="button" class="btn btn-sm" id="nb-all-go">Aplicar</button></section>
    <section class="card nb-assign" id="nb-assign">
      <header class="card-head"><h2>${icon("laptop", 16)} De qual PC é cada nota</h2><span class="count" id="nb-next"></span></header>
      <div class="storage-pad">
        <p class="hint">${icon("info", 14)}<span>Clique nos computadores <b>na ordem das notas</b>: cada clique vai para a próxima nota sem PC. Clicar de novo num PC já usado tira ele da nota. Ou digite o intervalo e distribua de uma vez.</span></p>
        <div class="nb-assign-bar"><form class="lb-range" id="nb-order" autocomplete="off"><label class="search">${icon("select", 18)}<input placeholder="PCs na ordem das notas: 1-30, PD-01-PD-12"></label><button class="btn" type="submit">Distribuir em ordem</button></form>
          <select id="nb-model"><option value="">Todos os modelos</option>${[...new Set(devices.map(modelKey))].sort(numSort).map(x => `<option>${esc(x)}</option>`).join("")}</select>
          <button type="button" class="btn btn-ghost" id="nb-clear-pcs">Limpar PCs</button></div>
        <div class="slots nb-pcs" id="nb-pcs"></div>
      </div></section>
    <section class="card nb-table" id="nb-table"></section>`,
    foot: `<button class="btn" type="button" data-close>Cancelar</button><span class="foot-info" id="nb-foot"></span><button class="btn btn-primary btn-lg" type="button" id="nb-save" disabled>${icon("check", 18)}<span>Salvar notas</span></button>` });

  const paint = () => {
    const host = qs("#nb-table", m); if (!host) return;
    if (!rows.length) { host.innerHTML = emptyState("Nenhuma nota na lista ainda", "Escaneie, solte os arquivos XML ou cole as chaves acima.", "receipt"); }
    else host.innerHTML = `<div class="nb-row nb-head" aria-hidden="true"><span>Nota</span><span>Emitente</span><span>Emissão</span><span>Valor (R$)</span><span>Garantia até</span><span>Equipamentos desta nota</span><span></span></div>
      ${rows.map(r => { const pr = problems(r); return `<div class="nb-row ${r.exists ? "is-skip" : pr.length ? "is-bad" : ""} ${nextRow() === r ? "is-next" : ""}" data-row="${esc(r.uid)}">
        <span class="nb-num"><input data-k="number" value="${esc(r.number)}" placeholder="Nº *" inputmode="numeric" maxlength="20"><small>${r.series ? `Série ${esc(r.series)} · ` : ""}${esc({ scan: "escaneada", xml: "XML", paste: "chave colada" }[r.source] || "")}</small></span>
        <span class="nb-issuer"><input data-k="issuer_name" value="${esc(r.issuer_name)}" placeholder="Emitente" maxlength="160"><small>${esc(fmtCnpj(r.issuer_cnpj) || "sem CNPJ")}</small></span>
        <span><input data-k="issue_date" type="date" value="${esc(r.issue_date)}"></span>
        <span><input data-k="total_value" inputmode="decimal" value="${r.total_value == null || r.total_value === "" ? "" : esc(typeof r.total_value === "number" ? r.total_value.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : r.total_value)}" placeholder="0,00"></span>
        <span><input data-k="warranty_until" type="date" value="${esc(r.warranty_until)}"></span>
        <span class="nb-range"><input data-k="range" value="${esc(r.range)}" placeholder="Ex.: 1-30, PD-01-PD-12"><small>${r.units ? `${r.units} unidade(s) na nota · ` : ""}${expandCodes(r.range || "").filter(c => byCode.has(norm(c))).length} vinculado(s)</small></span>
        <span class="nb-state">${r.exists ? pill("unavailable", "Já cadastrada") : pr.length ? `<span class="pill pill-overdue" title="${esc(pr.join(" · "))}">${esc(pr[0])}</span>` : EquipaPending.list("invoice", { ...r, total_value: r.total_value === "" ? null : r.total_value }).length ? EquipaPending.badge(EquipaPending.list("invoice", { ...r, total_value: r.total_value === "" ? null : r.total_value }), true) : pill("available", "Pronta")}<button type="button" class="icon-btn" data-del="${esc(r.uid)}" aria-label="Tirar da lista">${icon("x", 16)}</button></span>
      </div>`; }).join("")}`;
    paintPcs();
    const ready = rows.filter(r => !r.exists && !problems(r).length).length, bad = rows.filter(r => !r.exists && problems(r).length).length, skip = rows.filter(r => r.exists).length;
    qs("#nb-foot", m).textContent = rows.length ? `${ready} pronta(s)${bad ? ` · ${bad} com pendência` : ""}${skip ? ` · ${skip} já cadastrada(s)` : ""}` : "";
    const save = qs("#nb-save", m); save.disabled = !ready || bad > 0;
    save.lastChild.textContent = ready ? `Salvar ${ready} nota${ready === 1 ? "" : "s"}` : "Salvar notas";
    qsa("[data-del]", m).forEach(b => b.addEventListener("click", () => { readRows(); rows.splice(rows.findIndex(r => r.uid === b.dataset.del), 1); paint(); }));
    qsa("[data-row] [data-k]", m).forEach(inp => inp.addEventListener("change", () => { readRows(); paint(); }));
  };

  /* ---------- De qual PC é cada nota (na ordem) ---------- */
  const assignable = () => rows.filter(r => !r.exists);
  const nextRow = () => assignable().find(r => !clean(r.range));
  const usedBy = () => { const map = new Map(); rows.forEach(r => expandCodes(r.range || "").forEach(c => map.set(norm(c), r))); return map; };
  let pcModel = "";
  function paintPcs() {
    const host = qs("#nb-pcs", m); if (!host) return;
    const box = qs("#nb-assign", m); box.hidden = !assignable().length;
    const used = usedBy(), nx = nextRow();
    qs("#nb-next", m).textContent = nx ? `Próxima: nota Nº ${nx.number || "sem número"}` : assignable().length ? "Todas as notas têm PC" : "";
    host.innerHTML = devices.filter(d => !pcModel || modelKey(d) === pcModel).map(d => { const r = used.get(norm(d.code)); return `<button type="button" class="slot ${r ? "picked" : "s-available"}" data-pc="${esc(d.code)}" title="${esc(d.model || "")}${r ? ` · nota Nº ${esc(r.number)}` : ""}"><span>${esc(d.code)}</span><small>${r ? `NF ${esc(r.number || "?")}` : "livre"}</small></button>`; }).join("") || `<p class="lane-empty">Nenhum computador com esse filtro.</p>`;
  }
  qs("#nb-pcs", m).addEventListener("click", e => {
    const b = e.target.closest("[data-pc]"); if (!b) return;
    readRows();
    const code = b.dataset.pc, owner = usedBy().get(norm(code));
    if (owner) { owner.range = expandCodes(owner.range).filter(c => norm(c) !== norm(code)).join(", "); return paint(); }
    const r = nextRow();
    if (!r) return notify("Todas as notas já têm PC. Tire um PC de alguma nota ou adicione mais notas.", "warning");
    r.range = code; paint();
  });
  qs("#nb-model", m).addEventListener("change", e => { pcModel = e.target.value; paintPcs(); });
  qs("#nb-clear-pcs", m).addEventListener("click", () => { readRows(); assignable().forEach(r => { r.range = ""; }); paint(); });
  qs("#nb-order", m).addEventListener("submit", e => {
    e.preventDefault(); readRows();
    const input = qs("input", e.currentTarget), codes = expandCodes(input.value).filter(c => byCode.has(norm(c)));
    const used = usedBy(), free = codes.filter(c => !used.has(norm(c)));
    const targets = assignable().filter(r => !clean(r.range));
    if (!targets.length) return notify("Todas as notas já têm PC.", "warning");
    targets.forEach((r, i) => { if (free[i]) r.range = byCode.get(norm(free[i])).code; });
    input.value = ""; paint();
    const n = Math.min(targets.length, free.length);
    notify(`${n} nota(s) receberam PC na ordem${free.length < targets.length ? ` · faltam ${targets.length - free.length} PC(s) para as outras notas` : free.length > targets.length ? ` · sobraram ${free.length - targets.length} PC(s)` : ""}.`, free.length < targets.length ? "warning" : "success");
  });

  /* Fontes */
  qs("#nb-scan", m).addEventListener("click", () => { readRows(); scanInvoice({ continuous: true, onKey: p => add(p, "scan"), onDone: () => paint() }); });
  const readFiles = async files => {
    readRows();
    let ok = 0, bad = [];
    for (const f of [...files]) {
      if (f.size > 2 * 1024 * 1024) { bad.push(f.name); continue; }
      const p = parseNfeXml(await f.text().catch(() => ""));
      if (p && (p.number || p.access_key)) { add(p, "xml"); ok++; } else bad.push(f.name);
    }
    notify(`${ok} nota(s) lida(s) dos arquivos${bad.length ? ` · não reconhecidos: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? "…" : ""}` : ""}.`, bad.length ? "warning" : "success");
  };
  const drop = qs("#nb-drop", m), files = qs("#nb-files", m);
  files.addEventListener("change", () => { readFiles(files.files); files.value = ""; });
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); readFiles(e.dataTransfer.files); });
  qs("#nb-paste", m).addEventListener("submit", e => {
    e.preventDefault(); readRows();
    const ta = qs("textarea", e.currentTarget), lines = ta.value.split(/\n+/).map(clean).filter(Boolean);
    let ok = 0; const bad = [];
    for (const l of lines) { const k = NfeKey.find(l); if (k) { add(NfeKey.parse(k), "paste"); ok++; } else bad.push(l.slice(0, 14)); }
    ta.value = bad.join("\n");
    notify(`${ok} chave(s) adicionada(s)${bad.length ? ` · ${bad.length} não conferem (ficaram no campo para corrigir)` : ""}.`, bad.length ? "warning" : "success");
  });
  /* Aplicar a todas */
  const addYears = (iso, y) => { const d = new Date(`${iso}T12:00:00`); d.setFullYear(d.getFullYear() + y); return d.toISOString().slice(0, 10); };
  qsa("[data-all-years]", m).forEach(b => b.addEventListener("click", () => {
    readRows(); const y = Number(b.dataset.allYears); let n = 0;
    rows.forEach(r => { if (!r.exists && r.issue_date) { r.warranty_until = addYears(r.issue_date, y); n++; } });
    paint(); notify(`Garantia de ${y} ano(s) a partir da emissão em ${n} nota(s)${n < rows.filter(r => !r.exists).length ? " (as sem data de emissão ficaram de fora)" : ""}.`, "success");
  }));
  qs("#nb-all-go", m).addEventListener("click", () => {
    readRows();
    const w = qs("#nb-all-w", m).value, iss = clean(qs("#nb-all-issuer", m).value);
    rows.forEach(r => { if (r.exists) return; if (w) r.warranty_until = w; if (iss && !clean(r.issuer_name)) r.issuer_name = iss; });
    paint();
  });

  /* Salvar tudo */
  qs("#nb-save", m).addEventListener("click", async e => {
    readRows();
    const todo = rows.filter(r => !r.exists && !problems(r).length);
    if (!todo.length) return;
    const b = e.currentTarget; setBusy(b, true, `Salvando ${todo.length}…`); m.dataset.locked = "1";
    try {
      const payload = todo.map(r => ({ number: clean(r.number), series: clean(r.series) || null, issue_date: r.issue_date || null, total_value: valueOf(r.total_value),
        issuer_name: clean(r.issuer_name) || null, issuer_cnpj: String(r.issuer_cnpj || "").replace(/\D/g, "") || null, warranty_until: r.warranty_until || null,
        access_key: r.access_key || null, notes: clean(r.notes) || null }));
      const saved = [];
      for (let i = 0; i < payload.length; i += 100) {
        const res = await supabase.from("equipa_invoices").insert(payload.slice(i, i + 100)).select("id,number,access_key");
        if (res.error) throw /23505|duplicate/i.test(`${res.error.code} ${res.error.message}`) ? new Error("Uma das notas já foi cadastrada por outra pessoa agora. Atualize e tente de novo.") : res.error;
        saved.push(...(res.data || []));
      }
      // Vincula os equipamentos de cada nota (com a garantia dela).
      let linked = 0;
      for (let i = 0; i < todo.length; i++) {
        const r = todo[i], row = saved[i]; if (!row) continue;
        const ids = expandCodes(r.range || "").map(c => byCode.get(norm(c))?.id).filter(Boolean);
        if (ids.length) { await EquipaDocs.saveEquipment(ids, { invoice_id: row.id, invoice_number: row.number, ...(r.warranty_until ? { warranty_until: r.warranty_until } : {}) }); linked += ids.length; }
      }
      delete m.dataset.locked;
      setSheet(m, { title: "Notas cadastradas", subtitle: "",
        body: `<div class="done"><span class="done-ic">${icon("check", 30)}</span><h3>${saved.length} nota${saved.length === 1 ? "" : "s"} salva${saved.length === 1 ? "" : "s"}</h3><p>${linked ? `${linked} equipamento(s) vinculado(s)` : "Sem equipamentos vinculados (dá para vincular na ficha de cada nota)"}${rows.some(r => r.exists) ? ` · ${rows.filter(r => r.exists).length} já cadastrada(s) foram puladas` : ""}</p>${(n => n ? `<div class="callout callout-pending">${icon("warn", 18)}<span><b>${n} nota(s) com pendência</b> (ex.: emitente, valor ou garantia). Elas aparecem em laranja no filtro “Pendentes” da lista.</span></div>` : "")(payload.filter(x => EquipaPending.list("invoice", x).length).length)}</div>`,
        foot: `<button class="btn" type="button" id="nb-list">${icon("receipt", 17)}<span>Ver notas fiscais</span></button><button class="btn btn-primary btn-lg" type="button" id="nb-again">${icon("plus", 17)}<span>Cadastrar mais notas</span></button>` });
      qs("#nb-list", m).addEventListener("click", () => { m.close(); navigate("invoices"); });
      qs("#nb-again", m).addEventListener("click", () => { m.close(); openInvoiceBatch(); });
      if (state.view === "invoices") refreshView();
    } catch (error) { delete m.dataset.locked; setBusy(b, false); notify(error.message && !error.code ? error.message : errText(error), "error"); }
  });
  paint();
}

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
  async function equipmentDocs() { return guard(await supabase.from("equipa_equipment_docs").select("equipment_id,invoice_id,invoice_number,warranty_until").limit(10000)) || []; }
  async function cartDocs() { return guard(await supabase.from("equipa_cart_docs").select("cart_id,invoice_id,invoice_number,serial_number,warranty_until").limit(1000)) || []; }
  async function equipmentDoc(id) { if (!isAdmin() || missing) return null; return guard(await supabase.from("equipa_equipment_docs").select("invoice_id,invoice_number,warranty_until").eq("equipment_id", id).maybeSingle()); }
  async function cartDoc(id) { if (!isAdmin() || missing || id == null) return null; return guard(await supabase.from("equipa_cart_docs").select("invoice_id,invoice_number,serial_number,warranty_until").eq("cart_id", Number(id)).maybeSingle()); }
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
    for (let i = 0; i < ids.length; i += 200) (guard(await supabase.from("equipa_equipment_docs").select("equipment_id,invoice_id,invoice_number,warranty_until").in("equipment_id", ids.slice(i, i + 200))) || []).forEach(r => current.set(String(r.equipment_id), r));
    if (missing) throw new Error("Falta aplicar a migration de notas fiscais no Supabase (supabase/README.md, seção 1.4.0).");
    const rows = ids.map(id => ({ invoice_id: null, invoice_number: null, warranty_until: null, ...(current.get(String(id)) || {}), ...patch, equipment_id: id }));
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
    const out = {}, nf = clean(form.elements.doc_invoice?.value), w = clean(form.elements.doc_warranty?.value);
    if (!onlyFilled || nf) out.invoice_number = nf || null;
    if (!onlyFilled || w) out.warranty_until = w || null;
    if (form.elements.doc_serial && (!onlyFilled || clean(form.elements.doc_serial.value))) out.serial_number = clean(form.elements.doc_serial.value) || null;
    return out;
  }
  return { invoices, equipmentDocs, cartDocs, equipmentDoc, cartDoc, saveEquipment, saveCart, fields, fillDatalist, read, isMissing, get missing() { return missing; } };
})();

/* ===================== Aba Notas fiscais ===================== */
async function renderInvoices(gen) {
  setTitle("Notas fiscais", "Compras, equipamentos vinculados e garantia");
  const s = state.invoices ||= { q: "", filter: "" };
  qs("#view").innerHTML = `<div class="mv-head"><label class="search">${icon("search", 18)}<input id="inv-q" type="search" value="${esc(s.q)}" placeholder="Número, emitente, CNPJ ou chave" autocomplete="off"></label>
      <div class="mv-actions"><button class="btn" type="button" id="inv-new">${icon("plus", 18)}<span>Nova nota</span></button><button class="btn btn-primary" type="button" id="inv-scan">${icon("scan", 18)}<span>Escanear nota fiscal</span></button></div></div>
    <section class="kpis kpis-4" id="inv-kpis"></section>
    <div id="inv-body">${loadingState()}</div>`;
  qs("#inv-new").addEventListener("click", () => openInvoice(null));
  qs("#inv-scan").addEventListener("click", () => scanInvoice());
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
  const wDates = [...eqDocs, ...cDocs].map(x => daysUntil(x.warranty_until)).filter(n => n != null);
  qs("#inv-kpis").innerHTML = [
    ["total", list.length, "Notas fiscais", "cadastradas", "file"],
    ["in_use", eqDocs.filter(x => x.invoice_number || x.invoice_id).length, "Equipamentos com NF", `de ${devices.length} no inventário`, "laptop"],
    ["maintenance", wDates.filter(n => n >= 0 && n <= 90).length, "Garantia vencendo", "nos próximos 90 dias", "clock"],
    ["overdue", wDates.filter(n => n < 0).length, "Garantia vencida", "equipamentos e carrinhos", "warn"]
  ].map(([k, n, l, sub, ic]) => `<button type="button" class="kpi kpi-${k}" data-f="${k}"><span class="kpi-top"><span class="kpi-ic">${icon(ic, 18)}</span><span class="kpi-label">${l}</span></span><b>${n}</b><small>${sub}</small></button>`).join("");
  const paint = () => {
    const rows = smartFilter(list, s.q, n => [n.number, n.series, n.issuer_name, n.issuer_cnpj, fmtCnpj(n.issuer_cnpj), n.access_key, n.notes]);
    qs("#inv-body").innerHTML = rows.length ? `<section class="card inv-table">
        <div class="inv-row inv-head" aria-hidden="true"><span>Nota</span><span>Emitente</span><span>Emissão</span><span class="num">Valor</span><span>Garantia</span><span>Vinculados</span></div>
        ${rows.map(n => { const l = linked(n); return `<button type="button" class="inv-row" data-inv="${esc(n.id)}">
          <span class="inv-num"><b>Nº ${esc(n.number)}</b><small>${n.series ? `Série ${esc(n.series)}` : ""}${n.access_key ? `${n.series ? " · " : ""}chave ${esc(n.access_key.slice(-6))}` : ""}</small></span>
          <span class="inv-who"><b>${esc(n.issuer_name || "Emitente não informado")}</b><small>${esc(fmtCnpj(n.issuer_cnpj) || "—")}</small></span>
          <span>${n.issue_date ? esc(dateOnly(`${n.issue_date}T12:00:00`)) : "—"}</span>
          <span class="num">${esc(fmtMoney(n.total_value))}</span>
          <span>${warrantyPill(n.warranty_until)}</span>
          <span class="inv-links">${l.eq.length ? `${icon("laptop", 14)}${l.eq.length}` : ""}${l.carts.length ? `${icon("cart", 14)}${l.carts.length}` : ""}${!l.eq.length && !l.carts.length ? `<span class="muted">nenhum</span>` : ""}</span>
        </button>`; }).join("")}</section>` : `<section class="card">${emptyState(list.length ? "Nada com essa busca." : "Nenhuma nota fiscal ainda", list.length ? "Tente o número, o CNPJ ou o nome do emitente." : "Escaneie o código de barras da nota ou cadastre à mão.", "file")}</section>`;
    qsa("[data-inv]").forEach(b => b.addEventListener("click", () => openInvoice(list.find(n => String(n.id) === b.dataset.inv), { eqDocs, cDocs, devById, cartById })));
  };
  let t; qs("#inv-q").addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { s.q = e.target.value; paint(); }, 160); });
  paint();
  // Pedido vindo do scanner: abre a nota (nova ou existente) assim que a aba carrega.
  if (state.invoices.pending) { const p = state.invoices.pending; state.invoices.pending = null; const found = list.find(n => n.access_key && n.access_key === p.access_key); openInvoice(found || null, { eqDocs, cDocs, devById, cartById, prefill: found ? null : p }); }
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
    const key = clean(f.get("access_key")).replace(/\D/g, "");
    if (key && !NfeKey.valid(key)) return notify("A chave de acesso não confere (44 dígitos com dígito verificador). Confira ou deixe em branco.", "warning");
    const cnpj = clean(f.get("issuer_cnpj")).replace(/\D/g, "");
    if (cnpj && cnpj.length !== 14) return notify("O CNPJ precisa ter 14 dígitos.", "warning");
    const value = clean(f.get("total_value")).replace(/\./g, "").replace(",", ".");
    if (value && !Number.isFinite(Number(value))) return notify("Valor inválido. Use o formato 1.234,56.", "warning");
    const row = { number: clean(f.get("number")), series: clean(f.get("series")) || null, issue_date: f.get("issue_date") || null, total_value: value ? Number(value) : null,
      issuer_name: clean(f.get("issuer_name")) || null, issuer_cnpj: cnpj || null, warranty_until: f.get("warranty_until") || null, access_key: key || null, notes: clean(f.get("notes")) || null };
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
      m.close(); if (state.view === "invoices") refreshView(); else navigate("invoices");
    } catch (error) { notify(error.message && !error.code ? error.message : errText(error), "error"); }
    finally { setBusy(b, false); }
  });
}

/* ===================== Scanner da nota fiscal ===================== */
/** Lê a chave pelo código de barras (CODE-128), pelo QR da NFC-e, por foto/OCR ou digitada.
 *  Achou uma chave válida → vai direto para a aba Notas fiscais com a nota aberta. */
async function scanInvoice() {
  if (!isAdmin()) return notify("Apenas administradores cadastram notas fiscais.", "error");
  EquipaCamera.close?.();
  const back = document.createElement("div");
  back.className = "overlay cam-overlay";
  back.innerHTML = `<section class="sheet cam" role="dialog" aria-modal="true" aria-label="Escanear nota fiscal">
    <header class="cam-head"><button type="button" class="icon-btn" data-close aria-label="Fechar">${icon("x", 22)}</button><div><h2>Escanear nota fiscal</h2><p id="nf-sub">Mire no código de barras da DANFE ou no QR da nota</p></div><span style="width:40px"></span></header>
    <div class="cam-stage" id="nf-stage"><video playsinline muted autoplay></video><div class="cam-frame cam-frame-wide nf-frame"><i></i><i></i><i></i><i></i></div><div class="cam-msg" id="nf-msg" hidden></div></div>
    <div class="cam-panel"><div class="cam-actions">
      <button type="button" class="btn btn-ghost cam-side" id="nf-photo">${icon("file", 20)}<span>Foto</span></button>
      <button type="button" class="cam-shutter" id="nf-read" aria-label="Ler os números da chave"><span>${icon("text", 26)}</span></button>
      <button type="button" class="btn btn-ghost cam-side" id="nf-type">${icon("edit", 20)}<span>Digitar</span></button></div>
      <p class="cam-tip">Código de barras e QR: automático. Sem leitura? Toque no botão do meio para ler os números da chave impressos embaixo do código.</p></div>
    <input type="file" accept="image/*" capture="environment" id="nf-file" hidden></section>`;
  document.body.append(back); trapDialog(back);
  const video = qs("video", back), msg = qs("#nf-msg", back);
  let stream = null, raf = 0, stopped = false, busy = false, last = 0;
  const stop = () => { if (stopped) return; stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); back.remove(); };
  qs("[data-close]", back).addEventListener("click", stop);
  back.addEventListener("keydown", e => { if (e.key === "Escape") stop(); });
  const flash = (t, k = "warn") => { msg.hidden = false; msg.className = `cam-msg ${k}`; msg.textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => { msg.hidden = true; }, 2800); };
  const done = key => {
    if (stopped) return;
    try { navigator.vibrate?.(40); } catch {}
    stop();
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
      sh.close(); stop();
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

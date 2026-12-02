/* Equipa — tela Início (1.4.0: painel de equipamentos).
 * Responde "o que preciso saber e fazer agora?": ações rápidas, indicadores,
 * situação do inventário, quem está com o quê, atividade do dia, disponibilidade
 * por modelo e carrinhos. Contagens saem do inventário já em cache (loadDevices),
 * então o painel abre com poucas consultas ao servidor. */
"use strict";

/* ===================== Início ===================== */
function greeting() { const h = new Date().getHours(); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; }
/* Situações na ordem fixa dos gráficos (cor = situação, sempre com rótulo e número). */
const HOME_STATES = [["available", "Disponíveis"], ["in_use", "Em uso"], ["maintenance", "Manutenção"], ["unavailable", "Indisponíveis"]];
const pctOf = (n, total) => total ? Math.round(n * 100 / total) : 0;

/** Anel de situação: segmentos com 2px de folga; o centro mostra a % disponível. */
function statusRing(counts, total) {
  const r = 52, c = 2 * Math.PI * r, gap = total > 1 ? 2 : 0;
  let off = 0;
  const segs = HOME_STATES.map(([k, label]) => {
    const n = counts[k] || 0; if (!n) return "";
    const len = Math.max(0, n / total * c - gap);
    const seg = `<circle class="ring-seg s-${k}" r="${r}" cx="64" cy="64" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"><title>${label}: ${n} (${pctOf(n, total)}%)</title></circle>`;
    off += n / total * c; return seg;
  }).join("");
  return `<svg class="ring" viewBox="0 0 128 128" role="img" aria-label="${HOME_STATES.map(([k, l]) => `${l}: ${counts[k] || 0}`).join(", ")}"><circle class="ring-track" r="${r}" cx="64" cy="64"/><g transform="rotate(-90 64 64)">${segs}</g>
    <text x="64" y="62" class="ring-big">${pctOf(counts.available || 0, total)}%</text><text x="64" y="80" class="ring-small">disponível</text></svg>`;
}
/** Barra empilhada horizontal por situação (2px entre segmentos). */
function stateBar(counts, total) {
  return `<div class="hbar" role="img" aria-label="${HOME_STATES.map(([k, l]) => `${l}: ${counts[k] || 0}`).join(", ")}">${HOME_STATES.map(([k, l]) => counts[k] ? `<i class="s-${k}" style="flex:${counts[k]}" title="${l}: ${counts[k]}"></i>` : "").join("")}${!total ? "<i></i>" : ""}</div>`;
}

async function renderHome(gen) {
  const admin = isAdmin();
  setTitle(`${greeting()}, ${firstName()}`, new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date()));
  const [devices, open, home, overdueRes, map, doneToday] = await Promise.all([
    loadDevices().catch(() => []),
    loadOpenWithdrawals().catch(() => []),
    supabase.rpc("home_withdrawals", { p_query: null }),
    supabase.rpc("overdue_withdrawals_count"),
    loadCartMap().catch(() => ({ carts: [], byCode: new Map() })),
    loadReturnedToday().catch(() => [])
  ]);
  if (!alive(gen)) return;

  /* ---- Contagens ---- */
  const total = devices.length, counts = {};
  devices.forEach(d => { counts[d.status] = (counts[d.status] || 0) + 1; });
  const lateIds = new Set(); open.filter(w => w.overdue).forEach(w => w.pending.forEach(i => lateIds.add(String(i.equipment_id))));
  const overdue = Number(overdueRes?.data || 0);
  const codesOf = new Map(open.map(w => [String(w.id), w.pending.map(i => i.equipments?.code).filter(Boolean).sort(numSort)]));
  const startOf = new Map(open.map(w => [String(w.id), w.withdrawn_at]));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const outToday = open.filter(w => new Date(w.withdrawn_at) >= today);
  const itemsOutToday = outToday.reduce((n, w) => n + (w.withdrawal_items || []).length, 0) + doneToday.filter(w => new Date(w.withdrawn_at) >= today).reduce((n, w) => n + (w.withdrawal_items || []).length, 0);
  const itemsBackToday = doneToday.reduce((n, w) => n + (w.withdrawal_items || []).length, 0);

  /* ---- Fora agora ---- */
  const isLate = r => !r.returned_at && r.status !== "returned" && r.due_at && new Date(r.due_at).getTime() < Date.now();
  const rows = (home?.data || []).filter(r => r.status !== "returned" && !r.returned_at)
    .sort((a, b) => (isLate(b) - isLate(a)) || new Date(a.due_at || 8.64e15) - new Date(b.due_at || 8.64e15)).slice(0, 7);
  const usedPct = r => { const s = startOf.get(String(r.withdrawal_id)) || r.withdrawn_at; if (!s || !r.due_at) return null; const a = new Date(s).getTime(), b = new Date(r.due_at).getTime(); return b > a ? Math.max(0, Math.min(100, Math.round((Date.now() - a) * 100 / (b - a)))) : 100; };

  /* ---- Por modelo ---- */
  const models = groupDevices(devices).slice(0, 8).map(g => { const c = {}; g.items.forEach(d => { c[d.status] = (c[d.status] || 0) + 1; }); return { name: g.model, total: g.items.length, c, group: g.items[0]?.school_group }; });

  /* ---- Carrinhos ---- */
  const byCode = new Map(devices.map(d => [norm(d.code), d]));
  const carts = map.carts.slice(0, 8).map(c => {
    const ds = (c.equipment_codes || []).map(code => byCode.get(norm(code))).filter(Boolean), cc = {};
    ds.forEach(d => { cc[d.status] = (cc[d.status] || 0) + 1; });
    return { c, n: ds.length, cap: Number(c.capacity) || ds.length, cc };
  });

  /* ---- Layout (1.4.0): resumo + ações · 4 indicadores · Fora agora | Inventário · Modelos | Carrinhos ---- */
  const share = n => total ? Math.round(n * 100 / total) : 0;
  const kpi = (key, n, label, sub, ic, bar = null) => `<button type="button" class="kpi kpi-${key} ${key === "overdue" && n ? "alert" : ""}" data-stat="${key}"><span class="kpi-top"><span class="kpi-ic">${icon(ic, 18)}</span><span class="kpi-label">${label}</span></span><b>${Number(n).toLocaleString("pt-BR")}</b><small>${sub}</small>${bar == null ? "" : `<span class="kpi-bar"><i style="width:${bar}%"></i></span>`}</button>`;
  const quick = (id, ic, label, cls = "") => `<button type="button" class="btn ${cls}" id="${id}">${icon(ic, 18)}<span>${label}</span></button>`;
  const fact = (n, label) => `<span class="sum-fact"><b>${Number(n).toLocaleString("pt-BR")}</b>${label}</span>`;

  qs("#view").innerHTML = `
    <div class="dash-head">
      <div class="dash-summary">${fact(total, "no inventário")}${fact(open.length, open.length === 1 ? "comanda aberta" : "comandas abertas")}${fact(itemsOutToday, "retirados hoje")}${fact(itemsBackToday, "devolvidos hoje")}</div>
      <div class="dash-actions">${quick("a-cam", "camera", "Câmera", "btn-ghost")}${admin ? quick("a-add", "plus", "Cadastrar") : quick("a-list", "cart", "Carrinhos")}${quick("a-back", "back", "Receber")}${quick("a-out", "out", "Retirar", "btn-primary")}</div>
    </div>

    <section class="kpis kpis-4" aria-label="Situação agora">
      ${kpi("available", counts.available || 0, "Disponíveis", `${share(counts.available || 0)}% do inventário`, "check", share(counts.available || 0))}
      ${kpi("in_use", counts.in_use || 0, "Em uso", `${share(counts.in_use || 0)}% do inventário`, "out", share(counts.in_use || 0))}
      ${kpi("overdue", overdue, "Atrasadas", overdue ? `${lateIds.size} equipamento(s) fora do prazo` : "Tudo dentro do prazo", "clock")}
      ${kpi("maintenance", counts.maintenance || 0, "Manutenção", (counts.unavailable || 0) ? `+ ${counts.unavailable} indisponível(is)` : "Nenhum indisponível", "tool", share(counts.maintenance || 0))}
    </section>

    <div class="dash-grid">
      <section class="card dash-out">
        <header class="card-head"><h2>Fora agora</h2><button type="button" class="link" id="see-moves">Abrir Controle</button></header>
        ${rows.length ? `<div class="dt" role="table" aria-label="Comandas abertas">
          <div class="dt-row dt-head" role="row"><span>Responsável</span><span>Equipamentos</span><span>Prazo</span></div>
          ${rows.map(r => {
            const late = isLate(r), n = Number(r.pending_count || r.total_count || 1), codes = codesOf.get(String(r.withdrawal_id)) || [], p = usedPct(r);
            return `<button type="button" class="dt-row ${late ? "is-late" : ""}" role="row" data-w="${esc(r.withdrawal_id)}">
              <span class="dt-who"><span class="row-dot"></span><span><b>${esc(r.custodian_name || r.responsible_name || "Não identificado")}</b><small>${esc([r.class_name, r.destination].filter(Boolean).join(" · ") || "Sem turma")}</small></span></span>
              <span class="dt-codes"><span class="t-items">${codes.slice(0, 4).map(c => `<span class="t-item">${esc(c)}</span>`).join("")}${(codes.length || n) > 4 ? `<span class="t-item more">+${(codes.length || n) - 4}</span>` : ""}</span></span>
              <span class="dt-due"><b class="${late ? "danger" : ""}">${esc(relativeDue(r.due_at))}</b>${p == null ? "" : `<span class="t-bar ${late ? "late" : ""}"><i style="width:${p}%"></i></span>`}</span>
            </button>`;
          }).join("")}</div>` : emptyState("Nenhum equipamento fora", "Quando alguém retirar, a comanda aparece aqui.", "check")}
      </section>

      <section class="card dash-status">
        <header class="card-head"><h2>Inventário</h2><span class="count">${total}</span></header>
        <div class="dash-status-body">${total ? statusRing(counts, total) : ""}
          <ul class="dash-legend">${HOME_STATES.map(([k, l]) => `<li><i class="s-${k}"></i><span>${l}</span><b>${counts[k] || 0}</b><small>${pctOf(counts[k] || 0, total)}%</small></li>`).join("")}</ul></div>
      </section>

      <section class="card dash-models">
        <header class="card-head"><h2>Disponibilidade por modelo</h2><button type="button" class="link" id="see-devices">Ver equipamentos</button></header>
        ${models.length ? `<div class="dt" role="table" aria-label="Disponibilidade por modelo">
          <div class="dt-row dt-head dt-models" role="row"><span>Modelo</span><span>Situação</span><span class="num">Livres</span><span class="num">Total</span></div>
          ${models.map(m => `<button type="button" class="dt-row dt-models" role="row" data-model="${esc(m.name)}">
            <span class="model-name">${groupIcon(m.group, 18)}<b>${esc(m.name)}</b></span>
            ${stateBar(m.c, m.total)}
            <span class="num"><b>${m.c.available || 0}</b></span><span class="num muted">${m.total}</span></button>`).join("")}
          </div><div class="legend dash-key">${HOME_STATES.map(([k, l]) => `<span class="lg s-${k}">${l}</span>`).join("")}</div>` : emptyState("Sem equipamentos cadastrados.", "", "devices")}
      </section>

      <section class="card dash-carts">
        <header class="card-head"><h2>Carrinhos</h2>${map.carts.length ? `<button type="button" class="link" id="see-carts">Abrir</button>` : ""}</header>
        ${carts.length ? `<div class="cart-rows">${carts.map(({ c, n, cap, cc }) => `<button type="button" class="cart-row" data-cart="${esc(c.cart_id)}">
            <span class="cart-num">${esc(c.cart_number)}</span>
            <span class="cart-info"><b>${esc(cartName(c))}</b><small>${esc(c.location_text || "Sem local")}</small>${stateBar(cc, n)}</span>
            <span class="model-num"><b>${cc.available || 0}</b>/${cap}</span></button>`).join("")}</div>` : emptyState("Nenhum carrinho cadastrado.", "", "cart")}
      </section>
    </div>`;

  qs("#a-out").addEventListener("click", () => openCounter());
  qs("#a-back").addEventListener("click", openReturnPicker);
  qs("#a-cam").addEventListener("click", () => EquipaCamera.open({ mode: "find" }));
  qs("#a-add")?.addEventListener("click", () => EquipaRegister.open());
  qs("#a-list")?.addEventListener("click", () => navigate("carts"));
  qs("#see-moves")?.addEventListener("click", () => navigate("moves"));
  qs("#see-devices")?.addEventListener("click", () => { state.devices.status = ""; state.devices.q = ""; navigate("devices"); });
  qs("#see-carts")?.addEventListener("click", () => { state.carts.open = null; navigate("carts"); });
  qsa("[data-w]").forEach(b => b.addEventListener("click", () => openWithdrawal(b.dataset.w)));
  qsa("[data-model]").forEach(b => b.addEventListener("click", () => { state.devices.q = b.dataset.model; state.devices.status = ""; navigate("devices"); }));
  qsa("[data-cart]").forEach(b => b.addEventListener("click", () => { state.carts.open = b.dataset.cart; navigate("carts"); }));
  qsa("[data-stat]").forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.stat;
    if (k === "overdue") { state.moves.tab = "now"; return navigate("moves"); }
    state.devices.status = k === "total" ? "" : k; state.devices.q = ""; navigate("devices");
  }));
}

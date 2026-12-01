/* Equipa 1.4.0 — tela Armazenamento (só administração).
 * Igual à do Presença+: quanto do limite do banco está em uso, como o espaço está
 * alocado, em quanto tempo enche (no ritmo real e em cenários), prévia do que pode
 * ser liberado, limpeza manual com confirmação, regras e histórico.
 * Dados: RPC equipa_storage_manage (migration 20261201000000_equipa_1_4_0_patch_notes.sql). */
"use strict";

const STORAGE_TABLES = {
  withdrawals: "Retiradas", withdrawal_items: "Itens das retiradas", audit_events: "Auditoria",
  equipment_units: "Equipamentos", equipment_history: "Histórico dos equipamentos", equipment_variants: "Variantes de modelo",
  equipment_model_catalog: "Catálogo de modelos", equipment_locations: "Locais", equipment_carts: "Carrinhos",
  equipment_cart_items: "Vagas dos carrinhos", maintenance_events: "Manutenções", reservations: "Reservas",
  profiles: "Contas", legal_acceptances: "Aceites dos termos", equipment_usage_monthly: "Uso mensal",
  equipa_operation_receipts: "Recibos de operação", equipa_model_profiles: "Fichas de modelo", equipa_settings: "Configurações",
  equipa_storage_cleanups: "Limpezas", equipa_storage_policy: "Regras de armazenamento"
};
/* Grupos da barra de alocação: cada tabela cai no primeiro grupo que casar. */
const STORAGE_GROUPS = [
  ["Retiradas e devoluções", "use", /^(withdrawal|reservation|equipa_operation_receipts)/],
  ["Auditoria", "fix", /^audit_events$/],
  ["Equipamentos e carrinhos", "ok", /^(equipment|maintenance|equipa_model)/],
  ["Contas", "accent", /^(profiles|legal_acceptances)$/],
  ["Outros", "off", /./]
];
const mbOf = b => (Number(b) || 0) / 1048576;
const fmtMB = b => { const v = mbOf(b); return `${v.toLocaleString("pt-BR", { maximumFractionDigits: v >= 100 ? 0 : 1 })} MB`; };
const fmtNum = v => Number(v || 0).toLocaleString("pt-BR");
function yearsLabel(years) {
  if (!Number.isFinite(years) || years > 99) return "mais de 99 anos";
  if (years <= 0) return "já chegou";
  if (years < 1) { const m = Math.max(1, Math.round(years * 12)); return `${m} ${m === 1 ? "mês" : "meses"}`; }
  const total = Math.round(years * 12), y = Math.floor(total / 12), m = total % 12;
  return `${y} ${y === 1 ? "ano" : "anos"}${m ? ` e ${m} ${m === 1 ? "mês" : "meses"}` : ""}`;
}

async function renderStorage(gen) {
  setTitle("Armazenamento", "Espaço do banco de dados e limpeza automática");
  const { data, error } = await supabase.rpc("equipa_storage_manage", { p_action: "status", p_args: {} });
  if (!alive(gen)) return;
  if (error) {
    const missing = /PGRST202|42883|could not find the function/i.test(`${error.code} ${error.message}`);
    qs("#view").innerHTML = missing
      ? `<section class="card storage-setup">${emptyState("Falta atualizar o banco", "Rode no Supabase → SQL Editor o arquivo supabase/migrations/20261201000000_equipa_1_4_0_patch_notes.sql. Depois disso esta tela mostra o uso do banco, a previsão e a limpeza automática.", "storage")}</section>`
      : emptyState("Não foi possível carregar.", errText(error), "warn");
    return;
  }
  paintStorage(data || {}, gen);
}

function paintStorage(st, gen) {
  const u = st.usage || {}, pol = st.policy || {}, pre = st.preview || {}, rate = u.rate || {};
  const pct = Number(u.percent) || 0, trigger = Number(pol.trigger_percent) || 80;
  const tone = pct >= trigger ? "late" : pct >= trigger - 20 ? "fix" : "ok";
  const toneLabel = { ok: "Espaço tranquilo", fix: "Ficando cheio", late: "Acima do gatilho: a limpeza automática vai agir" }[tone];

  /* ---- Alocação por grupo ---- */
  const tables = (u.tables || []).map(t => ({ ...t, bytes: Number(t.bytes) || 0 }));
  const groups = STORAGE_GROUPS.map(([label, color, re]) => ({ label, color, re, bytes: 0 }));
  for (const t of tables) groups.find(g => g.re.test(t.name)).bytes += t.bytes;
  const tablesSum = tables.reduce((n, t) => n + t.bytes, 0), system = Math.max(0, (Number(u.bytes) || 0) - tablesSum);
  const alloc = [...groups.filter(g => g.bytes > 0), { label: "Sistema do Supabase (login, índices internos)", color: "line", bytes: system }].filter(g => g.bytes > 0);
  const limit = Number(u.limit_bytes) || 500 * 1048576;
  const allocBar = `<div class="alloc-bar" role="img" aria-label="Uso por área">${alloc.map(g => `<i class="ac-${g.color}" style="width:${(g.bytes * 100 / limit).toFixed(2)}%" title="${esc(g.label)} · ${fmtMB(g.bytes)}"></i>`).join("")}<b class="alloc-trigger" style="left:${trigger}%" title="Gatilho da limpeza: ${trigger}%"></b></div>`;
  const allocLegend = `<ul class="alloc-legend">${alloc.map(g => `<li><i class="ac-${g.color}"></i><span>${esc(g.label)}</span><b>${fmtMB(g.bytes)}</b><small>${(g.bytes * 100 / Math.max(1, Number(u.bytes))).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</small></li>`).join("")}<li class="free"><i></i><span>Livre até o limite</span><b>${fmtMB(Math.max(0, limit - (Number(u.bytes) || 0)))}</b><small></small></li></ul>`;

  /* ---- Previsão ---- */
  const usedMB = mbOf(u.bytes), limitMB = mbOf(limit), triggerMB = limitMB * trigger / 100;
  const wb = Number(rate.withdrawal_bytes) || 2048, ib = Number(rate.item_bytes) || 1024, ab = Number(rate.audit_bytes) || 768;
  const itemsPer = Number(rate.withdrawals_total) ? Number(rate.items_total) / Number(rate.withdrawals_total) : 1.5;
  const auditPer = Number(rate.withdrawals_30d) ? Number(rate.audit_30d) / Number(rate.withdrawals_30d) : 3;
  // Ritmo real: o que entrou nos últimos 30 dias, projetado para um ano.
  const yearReal = (Number(rate.withdrawals_30d) * wb + Number(rate.items_30d) * ib + Number(rate.audit_30d) * ab) * 365 / 30 / 1048576;
  // Auditoria antiga é apagada pela limpeza: só conta o que fica dentro do prazo.
  const auditKeep = Math.min(1, (Number(pol.audit_days) || 180) / 365);
  const perDayMB = perDay => perDay * (wb + itemsPer * ib) / 1048576;
  const scenarioYear = perDay => perDayMB(perDay) * 200 + perDay * auditPer * ab * 200 / 1048576 * auditKeep;
  const until = (target, perYear) => perYear > 0 ? (target - usedMB) / perYear : Infinity;
  const fmt = v => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 });
  const forecastNow = yearReal > 0.001
    ? `<p class="forecast-main">No ritmo dos últimos 30 dias (<b>${fmtNum(rate.withdrawals_30d)}</b> retiradas, <b>${fmtNum(rate.items_30d)}</b> equipamentos retirados e <b>${fmtNum(rate.audit_30d)}</b> registros de auditoria), o banco cresce cerca de <b>${yearReal < 0.1 ? "menos de 0,1" : fmt(yearReal)} MB por ano</b>.</p>
       <ul class="forecast-list"><li><b>${yearsLabel(until(triggerMB, yearReal))}</b><span>até ${trigger}% (${fmt(triggerMB)} MB), quando a limpeza automática começa</span></li><li><b>${yearsLabel(until(limitMB, yearReal))}</b><span>até encher de vez (${fmt(limitMB)} MB), se nada for limpo</span></li></ul>`
    : `<p class="forecast-main">Ainda não há retiradas suficientes nos últimos 30 dias para medir o ritmo. Veja os cenários abaixo.</p>`;
  const scenarios = [["Tranquilo", 20], ["Normal", 100], ["Muito movimento", 250]].map(([name, perDay]) => {
    const y = scenarioYear(perDay);
    return `<tr><td>${name}</td><td class="num">${perDay}</td><td class="num">${fmt(y)} MB</td><td class="num">${yearsLabel(until(triggerMB, y))}</td></tr>`;
  }).join("");

  const hist = st.history || [];
  qs("#view").innerHTML = `<div class="storage-page">
    <section class="card storage-gauge tone-${tone}" aria-labelledby="st-title">
      <p class="eyebrow">Uso do banco de dados</p>
      <h2 id="st-title"><b>${pct.toLocaleString("pt-BR")}%</b><span>${fmtMB(u.bytes)} de ${fmtMB(limit)}</span></h2>
      <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${Math.min(100, pct)}%"></i><b style="left:${trigger}%" title="Gatilho: ${trigger}%"></b></div>
      <p class="storage-state">${toneLabel}</p>
      <p class="hint">A verificação roda todo dia às 03:20. Acima de <b>${trigger}%</b> ela apaga a auditoria com mais de <b>${fmtNum(pol.audit_days)}</b> dias${Number(pol.history_days) ? ` e as retiradas devolvidas há mais de <b>${fmtNum(pol.history_days)}</b> dias` : ""}. ${pol.auto_enabled ? "" : "<b>A limpeza automática está desligada.</b>"}${st.cron === false ? " <b>O agendador (pg_cron) não está ativo no Supabase.</b>" : ""}</p>
      <div class="storage-facts"><div><b>${fmtNum(rate.equipments)}</b><span>equipamentos</span></div><div><b>${fmtNum(rate.withdrawals_total)}</b><span>retiradas guardadas</span></div><div><b>${fmtNum(rate.audit_total)}</b><span>registros de auditoria</span></div><div><b>${fmtNum(rate.users)}</b><span>contas</span></div></div>
    </section>

    <section class="card storage-alloc" aria-labelledby="st-alloc">
      <header class="card-head"><h2 id="st-alloc">${icon("layers", 17)} Como o espaço está alocado</h2><span class="count">limite ${fmtMB(limit)}</span></header>
      <div class="storage-pad">${allocBar}${allocLegend}</div>
    </section>

    <section class="card storage-forecast" aria-labelledby="st-fc">
      <header class="card-head"><h2 id="st-fc">${icon("clock", 17)} Estimativa: em quanto tempo o banco enche</h2></header>
      <div class="storage-pad">${forecastNow}
        <h3 class="sub-title">Cenários com 200 dias letivos por ano</h3>
        <table class="table"><thead><tr><th>Ritmo</th><th class="num">Retiradas por dia</th><th class="num">Crescimento por ano</th><th class="num">Tempo até ${trigger}%</th></tr></thead><tbody>${scenarios}</tbody></table>
        <p class="hint">Conta usada (medida no seu banco): cada retirada ocupa cerca de ${fmtNum(Math.round(wb))} bytes, cada equipamento retirado ${fmtNum(Math.round(ib))} bytes e cada registro de auditoria ${fmtNum(Math.round(ab))} bytes; em média ${itemsPer.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} equipamento(s) por retirada. A auditoria antiga é apagada pela limpeza, então o tempo real tende a ser maior.</p>
      </div>
    </section>

    <section class="card storage-preview" aria-labelledby="st-pre">
      <header class="card-head"><h2 id="st-pre">${icon("refresh", 17)} Pode ser liberado agora</h2></header>
      <div class="storage-pad"><ul class="storage-list">
        <li><b>${fmtNum(pre.audit)}</b><span>registros de auditoria com mais de ${fmtNum(pol.audit_days)} dias</span></li>
        <li><b>${fmtNum(pre.history)}</b><span>${Number(pol.history_days) ? `retiradas devolvidas há mais de ${fmtNum(pol.history_days)} dias` : "retiradas antigas (desligado: o histórico de retiradas é mantido)"}</span></li>
        <li><b>${fmtNum(pre.other)}</b><span>registros de limpezas com mais de 2 anos</span></li></ul>
        <p class="hint">Equipamentos, carrinhos, contas, retiradas em aberto e manutenções abertas nunca são removidos.</p>
        <button class="btn btn-danger btn-block" type="button" id="st-run">${icon("trash", 17)}<span>Liberar espaço agora</span></button></div>
    </section>

    <section class="card" aria-labelledby="st-pol">
      <header class="card-head"><h2 id="st-pol">${icon("gear", 17)} Regras da limpeza</h2></header>
      <form id="st-policy" class="storage-pad form" autocomplete="off">
        <div class="grid-2">
          <label class="field"><span>Limite do plano (MB)</span><input name="limit_mb" type="number" min="50" max="100000" value="${esc(pol.limit_mb ?? 500)}" required></label>
          <label class="field"><span>Limpar quando passar de (%)</span><input name="trigger_percent" type="number" min="50" max="95" value="${esc(trigger)}" required></label>
          <label class="field"><span>Guardar auditoria por (dias)</span><input name="audit_days" type="number" min="30" max="3650" value="${esc(pol.audit_days ?? 180)}" required></label>
          <label class="field"><span>Guardar retiradas devolvidas por (dias, 0 = sempre)</span><input name="history_days" type="number" min="0" max="7300" value="${esc(pol.history_days ?? 0)}" required></label>
        </div>
        <label class="check"><input type="checkbox" name="auto_enabled" ${pol.auto_enabled !== false ? "checked" : ""}><span>Limpeza automática ligada</span></label>
        <div class="row-between"><span class="hint">Retiradas: 0 ou de 365 a 7300 dias.</span><button class="btn btn-primary" type="submit">Salvar regras</button></div>
      </form>
    </section>

    <section class="card storage-tables" aria-labelledby="st-tab">
      <header class="card-head"><h2 id="st-tab">${icon("sheet", 17)} O que mais ocupa espaço</h2></header>
      <div class="storage-pad"><ul class="class-bars">${tables.slice(0, 10).map(t => `<li><span>${esc(STORAGE_TABLES[t.name] || t.name)}</span><span class="num">${fmtMB(t.bytes)} <small>· ${fmtNum(t.rows)} linhas</small></span><i style="--w:${(t.bytes * 100 / Math.max(1, tables[0]?.bytes || 1)).toFixed(1)}%"></i></li>`).join("")}</ul></div>
    </section>

    <section class="card" aria-labelledby="st-hist">
      <header class="card-head"><h2 id="st-hist">${icon("clock", 17)} Últimas limpezas</h2></header>
      ${hist.length ? `<div class="storage-pad"><table class="table"><thead><tr><th>Data</th><th>Origem</th><th class="num">Uso antes</th><th class="num">Removidos</th></tr></thead><tbody>${hist.map(h => `<tr><td>${esc(dt(h.ran_at))}</td><td>${h.trigger === "auto" ? "Automática" : "Manual"}</td><td class="num">${String(h.percent_before).replace(".", ",")}%</td><td class="num">${fmtNum(h.audit_removed)} auditorias · ${fmtNum(h.history_removed)} retiradas · ${fmtNum(h.other_removed)} outros</td></tr>`).join("")}</tbody></table></div>` : emptyState("Nenhuma limpeza feita ainda.", "Ela só acontece quando o banco passa do gatilho ou quando a administração pede.", "check")}
    </section>
  </div>`;

  qs("#st-policy").addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), b = qs('#st-policy [type="submit"]');
    const hd = Number(f.get("history_days"));
    if (hd && hd < 365) return notify("Guarde as retiradas por pelo menos 365 dias (ou 0 para nunca apagar).", "warning");
    setBusy(b, true, "Salvando…");
    const { error } = await supabase.rpc("equipa_storage_manage", { p_action: "policy", p_args: { limit_mb: f.get("limit_mb"), trigger_percent: f.get("trigger_percent"), audit_days: f.get("audit_days"), history_days: f.get("history_days"), auto_enabled: f.get("auto_enabled") === "on" ? "true" : "false" } });
    setBusy(b, false);
    if (error) return notify(errText(error), "error");
    notify("Regras de armazenamento salvas.", "success"); renderStorage(gen);
  });
  qs("#st-run").addEventListener("click", () => {
    const m = openSheet({ size: "sm", title: "Liberar espaço agora?", body: `<p class="lead">Os registros listados em “Pode ser liberado agora” serão <b>apagados para sempre</b>. Equipamentos, contas e retiradas em aberto não são afetados.</p><form id="st-confirm" class="form" autocomplete="off"><label class="field"><span>Digite LIBERAR para confirmar</span><input name="confirm" required autocomplete="off"></label></form>`,
      foot: `<button class="btn" type="button" data-close>Cancelar</button><button class="btn btn-danger" type="submit" form="st-confirm">Liberar espaço</button>` });
    qs("#st-confirm", m).addEventListener("submit", async e => {
      e.preventDefault();
      const v = clean(new FormData(e.currentTarget).get("confirm")).toUpperCase();
      if (v !== "LIBERAR") return notify("Digite LIBERAR para confirmar.", "warning");
      const b = qs('.sheet-foot [type="submit"]', m); setBusy(b, true, "Liberando…");
      const { data, error } = await supabase.rpc("equipa_storage_manage", { p_action: "run", p_args: { confirm: "LIBERAR" } });
      setBusy(b, false);
      if (error) return notify(errText(error), "error");
      m.close();
      notify(`Espaço liberado: ${fmtNum(data?.audit)} auditorias, ${fmtNum(data?.history)} registros de retiradas e ${fmtNum(data?.other)} outros. O número em MB cai aos poucos, conforme o banco reaproveita o espaço.`, "success");
      renderStorage(gen);
    });
  });
}

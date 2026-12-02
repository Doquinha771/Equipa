/* Equipa — tela Relatórios.
 * Indicadores agregados no PostgreSQL e exportação CSV. */
"use strict";

/* ===================== Relatórios ===================== */
function reportLocalDate(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
function reportDateOffset(d, n) {
  const copy = new Date(d); copy.setDate(copy.getDate() + n); return copy;
}
function reportDateRange(start, finish) {
  if (!start || !finish || start > finish || finish > reportLocalDate(new Date())) return null;
  const a = new Date(`${start}T00:00:00`), z = reportDateOffset(new Date(`${finish}T00:00:00`), 1);
  const days = Math.round((Date.parse(`${finish}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
  return Number.isFinite(a.getTime()) && Number.isFinite(z.getTime()) && reportLocalDate(a) === start && reportLocalDate(reportDateOffset(z, -1)) === finish && days >= 1 && days <= 370 ? { a, z, days } : null;
}
/* Relatórios (1.4.0): painel organizado em faixas — filtros numa linha, indicadores
 * do período, atividade por dia (com eixo, média e pico), inventário e ranking. */
async function renderReports(gen) {
  const end = new Date(), from = reportDateOffset(end, -29);
  qs("#view").innerHTML = `<section class="card rp-filters">
      <div class="chips" role="group" aria-label="Período">${[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [365, "12 meses"]].map(([n, l]) => `<button type="button" class="chip ${n === 30 ? "on" : ""}" data-days="${n}">${l}</button>`).join("")}</div>
      <div class="rp-fields">
        <label class="field"><span>De</span><input id="rp-from" type="date" value="${reportLocalDate(from)}"></label>
        <label class="field"><span>Até</span><input id="rp-to" type="date" max="${reportLocalDate(end)}" value="${reportLocalDate(end)}"></label>
        <label class="field"><span>Turma</span><input id="rp-class" placeholder="Todas"></label>
        <label class="field"><span>Tipo</span><select id="rp-group">${groupOptions("", "Todos")}</select></label>
        <div class="rp-buttons"><button class="btn" id="rp-export" type="button">${icon("download", 18)}<span>Exportar CSV</span></button><button class="btn btn-primary" id="rp-go" type="button">${icon("refresh", 18)}<span>Atualizar</span></button></div>
      </div></section>
    <div id="rp-body">${loadingState("Calculando…")}</div>`;
  qs("#rp-go").addEventListener("click", () => loadReports(gen));
  qsa("[data-days]").forEach(b => b.addEventListener("click", () => {
    const n = Number(b.dataset.days), today = new Date(); qs("#rp-to").value = reportLocalDate(today); qs("#rp-from").value = reportLocalDate(reportDateOffset(today, 1 - n));
    qsa("[data-days]").forEach(x => x.classList.toggle("on", x === b)); loadReports(gen);
  }));
  ["#rp-from", "#rp-to", "#rp-group"].forEach(sel => qs(sel).addEventListener("change", () => { qsa("[data-days]").forEach(x => x.classList.remove("on")); loadReports(gen); }));
  qs("#rp-class").addEventListener("keydown", e => { if (e.key === "Enter") loadReports(gen); });
  qs("#rp-export").addEventListener("click", exportReport);
  await loadReports(gen);
}
async function loadReports(gen) {
  const host = qs("#rp-body"); if (!host) return;
  const start = qs("#rp-from").value, finish = qs("#rp-to").value;
  const request = Symbol("report"); host.reportRequest = request;
  const range = reportDateRange(start, finish);
  if (!range) { host.innerHTML = emptyState("Período inválido", "Selecione até 370 dias, sem datas futuras.", "warn"); return; }
  const { a, z } = range;
  host.innerHTML = loadingState("Calculando…");
  let data, error, sum = null;
  try {
    const [dash, totals] = await Promise.all([
      supabase.rpc("equipa_admin_report_dashboard", { p_from: a.toISOString(), p_to: z.toISOString(), p_class: clean(qs("#rp-class").value).toLowerCase() || null, p_group: qs("#rp-group").value || null, p_status: null }),
      supabase.rpc("equipa_admin_reports", { p_from: a.toISOString(), p_to: z.toISOString() })
    ]);
    ({ data, error } = dash); sum = totals?.error ? null : totals?.data || null;
  } catch (e) { error = e; }
  if (!alive(gen) || host.reportRequest !== request) return;
  if (error || !data) { host.innerHTML = emptyState("Relatório indisponível", errText(error || new Error("Sem dados.")), "warn"); return; }

  const inv = data.inventory || {}, total = Number(inv.total || 0);
  const pct = v => total ? Math.round(Number(v || 0) * 100 / total) : 0;
  const fmt = v => Number(v || 0).toLocaleString("pt-BR");
  const avg = data.avg_minutes == null ? null : Number(data.avg_minutes);
  const avgTxt = avg != null && Number.isFinite(avg) ? (avg >= 90 ? `${Math.floor(avg / 60)}h${String(Math.round(avg % 60)).padStart(2, "0")}` : `${Math.round(avg)} min`) : "—";
  const top = (data.top_equipment || []).slice(0, 10), topMax = Math.max(1, ...top.map(x => Number(x.uses || 0)));

  /* Atividade por dia: até 60 colunas; eixo com o pico e a metade, linha da média. */
  const days = Math.min(60, range.days), base = reportDateOffset(z, -days);
  const byDay = new Map((data.activity_days || []).map(x => [String(x.day), Number(x.total || 0)]));
  const list = Array.from({ length: days }, (_, i) => reportLocalDate(reportDateOffset(base, i)));
  const values = list.map(d => byDay.get(d) || 0), sumAct = values.reduce((n, v) => n + v, 0);
  const max = Math.max(1, ...values), mean = sumAct / Math.max(1, days), peakIdx = values.indexOf(Math.max(...values));
  const step = Math.max(1, Math.ceil(days / 8));
  const dLabel = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const chart = `<div class="col-chart" role="img" aria-label="Retiradas por dia, ${days} dias, pico de ${max}">
      <div class="col-axis"><span>${max}</span><span>${Math.round(max / 2)}</span><span>0</span></div>
      <div class="col-plot"><i class="col-grid" style="bottom:100%"></i><i class="col-grid" style="bottom:50%"></i>
        ${mean ? `<i class="col-mean" style="bottom:${(mean / max * 100).toFixed(1)}%" title="Média: ${mean.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia"><em>média ${mean.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</em></i>` : ""}
        <div class="col-bars">${values.map((n, i) => `<span class="${i === peakIdx && n ? "peak" : ""}" title="${dLabel(list[i])}: ${n} retirada(s)"><i style="height:${n ? Math.max(3, n / max * 100).toFixed(1) : 0}%"></i></span>`).join("")}</div>
      </div>
      <div class="col-x">${list.map((d, i) => `<span>${(days - 1 - i) % step === 0 ? dLabel(d) : ""}</span>`).join("")}</div>
    </div>`;

  const used = Number(sum?.used_equipment || 0), useRate = total ? Math.round(used * 100 / total) : 0;
  const kpi = (key, value, label, sub, ic) => `<div class="kpi kpi-${key}"><span class="kpi-top"><span class="kpi-ic">${icon(ic, 18)}</span><span class="kpi-label">${label}</span></span><b>${value}</b><small>${sub}</small></div>`;
  host.innerHTML = `<section class="kpis" aria-label="Indicadores do período">
      ${kpi("total", fmt(sum?.withdrawals ?? sumAct), "Retiradas", `${(sumAct / Math.max(1, days)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia em média`, "out")}
      ${kpi("in_use", fmt(used), "Equipamentos usados", `${useRate}% do inventário`, "laptop")}
      ${kpi("available", avgTxt, "Tempo médio de uso", "por retirada", "clock")}
      ${kpi("maintenance", fmt(sum?.damaged), "Devolvidos com avaria", `${fmt(data.maintenance_open)} manutenção(ões) aberta(s)`, "tool")}
      ${kpi("overdue", fmt(sum?.late_open), "Atrasadas em aberto", "agora", "warn")}
    </section>
    <div class="rp-grid">
      <section class="card rp-activity"><header class="card-head"><h2>Retiradas por dia</h2><span class="count">${days < range.days ? `últimos ${days} dias` : `${days} dia(s)`}</span></header>
        <div class="rp-pad">${sumAct ? chart : emptyState("Sem retiradas no período.", "", "chart")}
          ${sumAct ? `<div class="rp-facts"><div><b>${fmt(sumAct)}</b><span>no total</span></div><div><b>${mean.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</b><span>média por dia</span></div><div><b>${max}</b><span>pico · ${dLabel(list[peakIdx])}</span></div><div><b>${values.filter(v => !v).length}</b><span>dias sem retirada</span></div></div>` : ""}</div></section>
      <section class="card rp-inventory"><header class="card-head"><h2>Inventário agora</h2><span class="count">${fmt(total)}</span></header>
        <div class="rp-pad"><div class="hbar hbar-lg" role="img" aria-label="Distribuição do inventário">${["available", "in_use", "maintenance", "unavailable"].map(k => Number(inv[k]) ? `<i class="s-${k}" style="flex:${Number(inv[k])}" title="${statusLabel(k)}: ${fmt(inv[k])}"></i>` : "").join("")}</div>
          <ul class="dash-legend">${["available", "in_use", "maintenance", "unavailable"].map(k => `<li><i class="s-${k}"></i><span>${statusLabel(k)}</span><b>${fmt(inv[k])}</b><small>${pct(inv[k])}%</small></li>`).join("")}</ul>
          <div class="rp-rate"><span>Taxa de uso no período</span><b>${useRate}%</b><span class="t-bar"><i style="width:${useRate}%"></i></span><small>${fmt(used)} de ${fmt(total)} equipamentos saíram pelo menos uma vez.</small></div></div></section>
      <section class="card rp-top"><header class="card-head"><h2>Mais usados</h2><span class="count">top ${top.length}</span></header>
        ${top.length ? `<ol class="rank-bars">${top.map((x, i) => `<li><span class="rank">${i + 1}</span><b>Nº ${esc(x.code || "?")}</b><span class="rank-bar"><i style="width:${(Number(x.uses || 0) / topMax * 100).toFixed(1)}%"></i></span><span class="rank-n">${fmt(x.uses)}</span></li>`).join("")}</ol>` : emptyState("Sem movimentações no período.", "", "chart")}</section>
      <section class="card rp-returns"><header class="card-head"><h2>Devoluções</h2></header>
        <div class="rp-pad"><ul class="storage-list">
          <li><b>${fmt(sum?.returned)}</b><span>itens devolvidos no período</span></li>
          <li><b>${fmt(sum?.damaged)}</b><span>voltaram com avaria</span></li>
          <li><b>${fmt(sum?.late_open)}</b><span>retiradas atrasadas ainda em aberto</span></li>
          <li><b>${fmt(data.maintenance_open)}</b><span>manutenções abertas</span></li></ul></div></section>
    </div>`;
}
async function exportReport() {
  const start = qs("#rp-from")?.value, finish = qs("#rp-to")?.value || start;
  try {
    const range = reportDateRange(start, finish);
    if (!range) throw new Error("Selecione um período válido de até 370 dias.");
    const { data, error } = await supabase.rpc("equipa_admin_reports", { p_from: range.a.toISOString(), p_to: range.z.toISOString() });
    if (error) throw error;
    const lines = [["Métrica", "Valor"], ["Retiradas", data?.withdrawals ?? 0], ["Equipamentos utilizados", data?.used_equipment ?? 0], ["Itens devolvidos", data?.returned ?? 0], ["Com avaria", data?.damaged ?? 0], ["Retiradas atrasadas em aberto", data?.late_open ?? 0], ["Manutenções abertas", data?.maintenance_open ?? 0], ["Duração média (min)", data?.avg_minutes ?? ""]];
    downloadBlob(new Blob(["\uFEFF" + lines.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n")], { type: "text/csv;charset=utf-8;" }), `Equipa-relatorio-${start}-${finish}.csv`);
    notify("Relatório exportado.", "success");
  } catch (error) { notify(errText(error), "error"); }
}

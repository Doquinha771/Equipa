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
async function renderReports(gen) {
  const end = new Date(), from = reportDateOffset(end, -29);
  qs("#view").innerHTML = `<div class="toolbar toolbar-wrap"><label class="field field-inline"><span>De</span><input id="rp-from" type="date" value="${reportLocalDate(from)}"></label><label class="field field-inline"><span>Até</span><input id="rp-to" type="date" max="${reportLocalDate(end)}" value="${reportLocalDate(end)}"></label>
    <label class="field field-inline"><span>Turma</span><input id="rp-class" placeholder="Todas"></label><label class="field field-inline"><span>Tipo</span><select id="rp-group">${groupOptions("", "Todos")}</select></label>
    <div class="toolbar-end"><button class="btn" id="rp-export" type="button">${icon("download", 18)}<span>Exportar</span></button><button class="btn btn-primary" id="rp-go" type="button">${icon("refresh", 18)}<span>Atualizar</span></button></div></div><div id="rp-body">${loadingState("Calculando…")}</div>`;
  qs("#rp-go").addEventListener("click", () => loadReports(gen));
  // Atalhos de período, incluindo o dia atual.
  qs("#view .toolbar").insertAdjacentHTML("beforebegin", `<div class="chips" role="group" aria-label="Período">${[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [365, "12 meses"]].map(([n, l]) => `<button type="button" class="chip ${n === 30 ? "on" : ""}" data-days="${n}">${l}</button>`).join("")}</div>`);
  qsa("[data-days]").forEach(b => b.addEventListener("click", () => {
    const n = Number(b.dataset.days), today = new Date(); qs("#rp-to").value = reportLocalDate(today); qs("#rp-from").value = reportLocalDate(reportDateOffset(today, 1 - n));
    qsa("[data-days]").forEach(x => x.classList.toggle("on", x === b)); loadReports(gen);
  }));
  ["#rp-from", "#rp-to", "#rp-group"].forEach(sel => qs(sel).addEventListener("change", () => { qsa("[data-days]").forEach(x => x.classList.remove("on")); loadReports(gen); }));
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
  let data, error;
  try {
    ({ data, error } = await supabase.rpc("equipa_admin_report_dashboard", { p_from: a.toISOString(), p_to: z.toISOString(), p_class: clean(qs("#rp-class").value).toLowerCase() || null, p_group: qs("#rp-group").value || null, p_status: null }));
  } catch (e) { error = e; }
  if (!alive(gen) || host.reportRequest !== request) return;
  if (error || !data) { host.innerHTML = emptyState("Relatório indisponível", errText(error || new Error("Sem dados.")), "warn"); return; }
  const inv = data.inventory || {}, total = Number(inv.total || 0);
  const pct = v => total ? Math.round(Number(v || 0) * 100 / total) : 0;
  const days = Math.min(60, range.days), base = reportDateOffset(z, -days);
  const byDay = new Map((data.activity_days || []).map(x => [String(x.day), Number(x.total || 0)]));
  const list = Array.from({ length: days }, (_, i) => reportLocalDate(reportDateOffset(base, i)));
  const max = Math.max(1, ...byDay.values());
  const avg = data.avg_minutes == null ? null : Number(data.avg_minutes);
  const top = (data.top_equipment || []).slice(0, 8);
  host.innerHTML = `<section class="stats stats-4">
      <div class="stat stat-available"><b>${Number(inv.available || 0)}</b><span>Disponíveis · ${pct(inv.available)}%</span></div>
      <div class="stat stat-in_use"><b>${Number(inv.in_use || 0)}</b><span>Em uso · ${pct(inv.in_use)}%</span></div>
      <div class="stat stat-maintenance"><b>${Number(data.maintenance_open || 0)}</b><span>Manutenções abertas</span></div>
      <div class="stat"><b>${avg != null && Number.isFinite(avg) ? `${Math.round(avg)} min` : "—"}</b><span>Tempo médio de uso</span></div></section>
    <section class="card"><header class="card-head"><h2>Distribuição do inventário</h2><span class="count">${total}</span></header>
      <div class="stackbar">${[["available", inv.available], ["in_use", inv.in_use], ["maintenance", inv.maintenance], ["unavailable", inv.unavailable]].map(([k, v]) => pct(v) ? `<i class="s-${k}" style="width:${pct(v)}%" title="${statusLabel(k)}: ${Number(v || 0)}"></i>` : "").join("")}</div>
      <div class="legend">${["available", "in_use", "maintenance", "unavailable"].map(k => `<span class="lg s-${k}">${statusLabel(k)} · ${Number(inv[k] || 0)}</span>`).join("")}</div></section>
    <div class="grid-2 grid-wide"><section class="card"><header class="card-head"><h2>Atividade por dia</h2><small class="hint">últimos ${days} dias</small></header><div class="bars">${list.map(d => { const n = byDay.get(d) || 0; return `<span title="${d.slice(8, 10)}/${d.slice(5, 7)}: ${n}"><i style="height:${n ? Math.max(6, Math.round(n / max * 100)) : 0}%"></i></span>`; }).join("")}</div></section>
    <section class="card"><header class="card-head"><h2>Mais usados</h2></header>${top.length ? `<div class="rows">${top.map((x, i) => `<div class="row"><span class="rank">${i + 1}</span><span class="row-main"><b>Nº ${esc(x.code || "?")}</b></span><span class="row-side">${Number(x.uses || 0)} retirada(s)</span></div>`).join("")}</div>` : emptyState("Sem movimentações no período.", "", "chart")}</section></div>`;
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

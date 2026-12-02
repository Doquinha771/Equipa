// Patch Notes 1.4.0: QR com número, seleção com cursor, leitura rápida, retirados,
// fila de acesso, sem e-mail de confirmação, exclusão real e armazenamento.
import assert from 'node:assert/strict';
import { read, js } from './_modules.mjs';
const labels = js('tools/labels'), camera = js('tools/camera'), client = js('supabase'), auth = js('core/auth');
const control = js('views/control'), storage = js('views/storage'), shell = js('core/shell'), dev = js('views/devices');
const sql = read('supabase/migrations/20261201000000_equipa_1_4_0_patch_notes.sql');
const index = read('index.html'), config = js('config');

// Versão
assert.match(config, /version: "1\.4\.0"/);
assert(!/\?v=1\.3\.0/.test(index), 'index.html sem cache da 1.3.0');
assert.match(index, /views\/storage\.js\?v=1\.4\.0/);

// QR: imagem com prefixo e número embaixo, margem branca, PNG sem fetch(data:)
assert.match(labels, /function splitCode/);
assert.match(labels, /qrLabelDataURL/);
assert.match(labels, /QUIET = 0\.08/, 'QR precisa de margem branca');
assert(!/fetch\(url\)/.test(labels), 'A CSP bloqueia fetch de data: URL');
assert.match(dev, /EquipaLabels\.qrLabelDataURL/, 'Ficha mostra o QR com número');

// Seleção com o cursor na impressão
assert.match(labels, /e\.shiftKey && anchor/, 'Shift+clique marca intervalo');
assert.match(labels, /enableMarquee\(slots/, 'Arrastar marca vários');
assert.match(labels, /parseRanges/, 'Marcar por intervalo digitado');

// Leitura mais rápida
assert.match(camera, /idx\.qr\.get\(token\)/);
assert.match(camera, /tick\.running/, 'Uma leitura por vez');
assert.match(camera, /scanFlip/, 'Alterna quadro inteiro e recorte');

// Retirados
assert.match(control, /itemsHtml/); assert.match(control, /data-layout="items"/); assert.match(control, /t-bar/);

// Fila de acesso: 429/503 repetidos; 502/504 só em leitura
assert.match(client, /function queuedFetch/);
assert.match(client, /response\.status === 429 \|\| response\.status === 503/);
assert.match(client, /safe: this\.method === "GET" \|\| this\.method === "HEAD"/);
assert(!/await fetchWithTimeout\(`\$\{API_URL\}\/rest\/v1\/rpc/.test(client), 'RPC passa pela fila');

// Sem e-mail de confirmação
assert(!/forgot-resend/.test(auth), 'Sem reenviar confirmação');
assert.match(sql, /update auth\.users set email_confirmed_at = now\(\)/);

// Exclusão real e armazenamento
assert.match(sql, /private\.equipa_purge_rows/);
assert.match(sql, /exception when others then/, 'Falha numa trava vira arquivamento, nunca erro geral');
assert.match(sql, /'emprestado'/); assert.match(sql, /'manutenção aberta'/);
assert.match(sql, /public\.equipa_storage_manage/);
assert.match(sql, /revoke all on function private\.equipa_purge_rows/);
assert.match(sql, /'LIBERAR'/);
assert.match(shell, /storage: \{ label: "Armazenamento"/);
assert.match(storage, /rpc\("equipa_storage_manage"/);
assert.match(storage, /yearsLabel/);
// Notas fiscais, garantia e travas de administração
const inv = js('views/invoices'), carts = js('views/carts'), sqlNf = read('supabase/migrations/20261201010000_equipa_1_4_0_notas_fiscais.sql');
assert.match(inv, /function valid\(k\)/, 'Chave de acesso confere o dígito verificador');
assert.match(inv, /chNFe=\|\[\?&\]p=/, 'Lê a chave no QR da NFC-e');
assert.match(inv, /navigate\("invoices"\)/, 'Scanner leva direto para a aba Notas fiscais');
assert(!/prompt\(/.test(inv), 'Sem caixas nativas do navegador');
assert.match(shell, /invoices: \{ label: "Notas fiscais", ic: "receipt", admin: true \}/);
assert.match(dev, /EquipaDocs\.fields\(/, 'Equipamento tem NF e garantia');
assert.match(carts, /EquipaDocs\.fields\(doc \|\| \{\}, \{ serial:/, 'Carrinho tem NF, série e garantia');
assert.match(carts, /Apenas administradores criam ou editam carrinhos/);
for (const t of ['equipa_invoices', 'equipa_equipment_docs', 'equipa_cart_docs']) assert.match(sqlNf, new RegExp(`alter table public\.${t} enable row level security`));
assert.match(sqlNf, /equipa_units_admin_guard before insert or update or delete on public\.equipment_units/);
assert.match(sqlNf, /equipa_carts_admin_guard/);
assert.match(sqlNf, /'code', 'variant_id', 'serial_number'/, 'Retirada/devolução (situação) continua livre; cadastro não');
// Cadastro de nota em etapas (igual aos outros cadastros)
assert.match(inv, /async function openInvoiceWizard/, 'Cadastro de nota em etapas');
for (const st of ['"read", "Ler a nota"', '"data", "Dados"', '"items", "O que veio"', '"check", "Conferir"']) assert(inv.includes(st), 'Etapa ausente: ' + st);
assert.match(inv, /scanInvoice\(\{ onKey/, 'Scanner devolve a chave para o cadastro');
assert.match(client, /upsert\(value, options = \{\}\)/, 'Cliente tem upsert (vínculo de NF/garantia)');
assert.match(client, /resolution=merge-duplicates/);
// Várias notas de uma vez + PC de cada nota na ordem + Armário por PC
assert.match(inv, /function parseNfeXml/, 'Lê o XML da NF-e');
assert.match(inv, /async function openInvoiceBatch/, 'Cadastro em lote');
assert.match(inv, /continuous: true/, 'Scanner em sequência');
assert.match(inv, /Distribuir em ordem/, 'Distribui um PC por nota, na ordem');
assert.match(inv, /const nextRow = \(\) =>/, 'Clique no PC vai para a próxima nota sem PC');
assert.match(inv, /Armário por PC/, 'Subaba Armário');
// Pendências: avisa, deixa salvar, marca em laranja; N/A onde faz sentido
assert.match(inv, /const EquipaPending = /, 'Regras de pendência');
for (const k of ['equipment', 'cart', 'invoice']) assert(inv.includes(k + ': [['), 'Regras para ' + k);
assert.match(inv, /function attachNa/, 'Botão N/A nos formulários');
assert.match(inv, /function warnSaved/, 'Aviso ao salvar com pendência');
assert.match(dev, /callout-pending/, 'Ficha do PC mostra a pendência');
assert.match(dev, /\["pending", "Pendentes"/, 'Filtro Pendentes em Equipamentos');
assert.match(carts, /EquipaPending\.attachNa\(form, "cart"/, 'Carrinho tem N/A');
const sqlPend = read('supabase/migrations/20261201020000_equipa_1_4_0_pendencias.sql');
assert.match(sqlPend, /add column if not exists na text\[\]/);
// Controle com muitos retirados: lista por computador em blocos
assert.match(control, /itemsLimit/);
console.log('Patch Notes 1.4.0 — aprovada.');

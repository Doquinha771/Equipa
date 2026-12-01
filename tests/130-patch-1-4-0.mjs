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
console.log('Patch Notes 1.4.0 — aprovada.');

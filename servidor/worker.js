/* Desenrasca: servidor de avisos (Cloudflare Worker, plano gratuito).
   O que faz:
   - Guarda, para cada aparelho, a inscrição de push e um resumo mínimo (próximos itens) e os horários escolhidos.
   - A cada 10 minutos (Cron), vê se chegou um horário calmo e manda um push vazio ao iPhone.
   - O service worker do app busca o texto em /msg e mostra o aviso.
   Configuração no painel do Cloudflare:
   - KV namespace ligado com o nome  DESENRASCA
   - Variável  CHAVE    (segredo): uma frase que só vocês dois sabem
   - Variável  ASSUNTO  : mailto:seu-email@exemplo.com  (exigido pela Apple no push; fica só no seu Cloudflare)
   - Cron Trigger: a cada 10 minutos (veja o passo a passo) */

const JANELAS = ['manha', 'tarde', 'noite'];
const TOLERANCIA_MIN = 30;   // se o Cron atrasar, ainda avisa até 30 min depois do horário
const LONGE_H = 10;          // "faz um tempo que você não abre o app"

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, x-chave',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...CORS } });
const texto = (t, status = 200) => new Response(t, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS } });

/* ---------- utilidades ---------- */
const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = s => b64u(new TextEncoder().encode(s));
const minDe = h => { const [a, b] = String(h || '0:0').split(':').map(Number); return a * 60 + (b || 0); };
const fmtH = h => { const [a, b] = String(h).split(':'); return (+a) + 'h' + (b && b !== '00' ? b : ''); };
const lista2 = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];
const somaDia = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

function agoraEm(tz) {
  let f;
  try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  catch (e) { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  const p = Object.fromEntries(f.formatToParts(new Date()).map(x => [x.type, x.value]));
  return { d: `${p.year}-${p.month}-${p.day}`, m: Number(p.hour) * 60 + Number(p.minute) };
}

/* ---------- chaves VAPID (criadas sozinhas na primeira vez) ---------- */
async function vapid(env) {
  let v = await env.DESENRASCA.get('vapid', 'json');
  if (v) return v;
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey)));
  const jwk = await crypto.subtle.exportKey('jwk', par.privateKey);
  v = { pub, jwk };
  await env.DESENRASCA.put('vapid', JSON.stringify(v));
  return v;
}

async function jwtVapid(aud, sub, v) {
  const h = enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const p = enc(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub }));
  const chave = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chave, new TextEncoder().encode(h + '.' + p)));
  return h + '.' + p + '.' + b64u(sig);
}

/* Push sem conteúdo: o app busca o texto em /msg. Assim não há criptografia de payload para errar. */
async function enviarPush(env, sub, v) {
  const aud = new URL(sub.endpoint).origin;
  const t = await jwtVapid(aud, env.ASSUNTO || 'mailto:avisos@example.com', v);
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { TTL: '3600', Urgency: 'normal', Authorization: `vapid t=${t}, k=${v.pub}` },
  });
  return r.status;
}

/* ---------- texto dos avisos (mesma lógica do app) ---------- */
function montaMsg(id, snap, tipos, hoje, amanha) {
  if (!snap) {
    const t = { manha: 'Resumo do dia', tarde: 'Amanhã e o que pede atenção', noite: 'Fechar o dia sem pressa' }[id] || 'Desenrasca';
    return { t, c: 'Dê uma olhada no Desenrasca, sem pressa.' };
  }
  const urg = tipos.urg ? (snap.urg || []) : [];
  const ord = (a, b) => (a.h || '').localeCompare(b.h || '');
  const evH = tipos.comp ? (snap.ev || []).filter(e => e.d === hoje).sort(ord) : [];
  const evA = tipos.comp ? (snap.ev || []).filter(e => e.d === amanha).sort(ord) : [];
  const gh = tipos.gh ? (snap.gh || 0) : 0;
  const ev2 = a => a.slice(0, 2).map(e => (e.h ? fmtH(e.h) + ' ' : '') + e.t);
  const U = () => urg.length ? (urg.length === 1 ? 'Para olhar primeiro: ' + urg[0] + '.' : urg.length + ' coisas para olhar primeiro.') : '';
  const G = () => gh ? (gh === 1 ? 'Um fantasminha por vir, ainda não confirmado.' : gh + ' fantasminhas por vir, ainda não confirmados.') : '';
  const E = (a, q) => a.length ? q + ': ' + lista2(ev2(a)) + (a.length > 2 ? ' e mais ' + (a.length - 2) : '') + '.' : '';
  let P = [], t = '';
  if (id === 'manha') { t = 'Resumo do dia'; P = [U(), E(evH, 'Hoje'), G()]; }
  else if (id === 'tarde') { t = 'Amanhã e o que pede atenção'; P = [E(evA, 'Amanhã'), U(), G()]; }
  else if (id === 'noite') { t = 'Fechar o dia sem pressa'; P = [E(evA, 'Amanhã')]; if (P[0]) P.push('O resto pode esperar.'); }
  P = P.filter(Boolean);
  return P.length ? { t, c: P.join(' ') } : null;
}

/* ---------- rotina do Cron ---------- */
async function rodaCron(env) {
  const v = await vapid(env);
  let cursor;
  do {
    const lista = await env.DESENRASCA.list({ prefix: 'dev:', cursor });
    cursor = lista.list_complete ? undefined : lista.cursor;
    for (const k of lista.keys) {
      const dev = await env.DESENRASCA.get(k.name, 'json');
      if (!dev || !dev.sub || !dev.cfg || !dev.cfg.on) continue;
      const { d: hoje, m } = agoraEm(dev.tz);
      const amanha = somaDia(hoje, 1);
      const longe = Date.now() - (dev.ult || 0) >= LONGE_H * 3600e3;
      let mudou = false;
      for (const id of JANELAS) {
        const j = dev.cfg.j && dev.cfg.j[id];
        if (!j || !j.on) continue;
        const h = minDe(j.h);
        if (m < h || m >= h + TOLERANCIA_MIN) continue;
        const chave = hoje + '|' + id;
        if ((dev.enviados || {})[chave] || (dev.vistos || []).includes(chave)) continue;
        let msg = montaMsg(id, dev.modo === 'resumo' ? dev.snap : null, dev.cfg.tipos || {}, hoje, amanha);
        if (dev.cfg.tipos && dev.cfg.tipos.quieto && longe) {
          msg = msg ? { ...msg, t: 'Passando só para lembrar' } : { t: 'Passando só para lembrar', c: 'Está tudo calmo e guardado. Nada urgente por enquanto.' };
        }
        if (!msg) continue;
        await env.DESENRASCA.put('msg:' + dev.id, JSON.stringify({ ...msg, k: chave }), { expirationTtl: 3600 });
        const st = await enviarPush(env, dev.sub, v);
        dev.enviados = dev.enviados || {};
        dev.enviados[chave] = st;
        mudou = true;
        if (st === 404 || st === 410) { await env.DESENRASCA.delete(k.name); mudou = false; break; }
      }
      if (mudou) {
        for (const c of Object.keys(dev.enviados)) if (c.slice(0, 10) < somaDia(hoje, -2)) delete dev.enviados[c];
        await env.DESENRASCA.put(k.name, JSON.stringify(dev));
      }
    }
  } while (cursor);
}

/* ---------- rotas ---------- */

/* ---------- agenda em formato .ics ---------- */
const NOMES_CAL = { pessoal: 'Pessoal', trabalho: 'Trabalho', casal: 'Casal', dele: 'Dele' };
const icsTxt = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function dtUtc(data, hora) { // horário de Brasília (UTC-3, sem horário de verão)
  const [y, m, d] = data.split('-').map(Number); const [h, mi] = String(hora || '0:0').split(':').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d, h + 3, mi || 0));
  return x.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}
function montaIcs(eventos, cal) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Desenrasca//PT', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Desenrasca', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const agora = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  for (const e of eventos) {
    if (!e || !e.data || !e.titulo || (cal && e.cal !== cal)) continue;
    L.push('BEGIN:VEVENT', 'UID:' + String(e.id) + '@desenrasca', 'DTSTAMP:' + agora);
    if (e.hora) {
      L.push('DTSTART:' + dtUtc(e.data, e.hora));
      const fim = e.fim || (() => { const [h, m] = e.hora.split(':').map(Number); return String((h + 1) % 24).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0'); })();
      L.push('DTEND:' + dtUtc(e.data, fim < e.hora ? '23:59' : fim));
    } else {
      const n = new Date(e.data + 'T12:00:00Z'); n.setUTCDate(n.getUTCDate() + 1);
      L.push('DTSTART;VALUE=DATE:' + e.data.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + n.toISOString().slice(0, 10).replace(/-/g, ''));
    }
    L.push('SUMMARY:' + icsTxt(e.titulo), 'CATEGORIES:' + icsTxt(NOMES_CAL[e.cal] || e.cal || ''), 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (url.pathname === '/') return texto('Desenrasca: servidor de avisos no ar.');
    /* Calendário para assinar no iPhone / Google Agenda (só leitura). O link leva a chave: não compartilhe. */
    if (url.pathname === '/agenda.ics' && req.method === 'GET') {
      if (!env.CHAVE || url.searchParams.get('k') !== env.CHAVE) return texto('Chave incorreta.', 401);
      const d = (await env.DESENRASCA.get('dados', 'json')) || { data: {} };
      const cal = url.searchParams.get('cal');
      return new Response(montaIcs((d.data && d.data.eventos) || [], cal), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-cache', ...CORS } });
    }
    if (!env.CHAVE || req.headers.get('x-chave') !== env.CHAVE) return texto('Chave incorreta.', 401);
    try {
      if (url.pathname === '/vapid' && req.method === 'GET') return texto((await vapid(env)).pub);

      if (url.pathname === '/msg' && req.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        const m = await env.DESENRASCA.get('msg:' + id, 'json');
        return json(m || { t: 'Desenrasca', c: 'Dê uma olhada no resumo, sem pressa.' });
      }

      if (url.pathname === '/sync' && req.method === 'POST') {
        const b = await req.json();
        if (!b.id || !b.sub || !b.sub.endpoint || !/^https:\/\//.test(b.sub.endpoint)) return texto('Pedido inválido.', 400);
        const antigo = (await env.DESENRASCA.get('dev:' + b.id, 'json')) || {};
        const dev = {
          id: String(b.id).slice(0, 64), sub: b.sub, tz: String(b.tz || 'America/Sao_Paulo'),
          modo: b.modo === 'resumo' ? 'resumo' : 'generico',
          cfg: { on: !!(b.cfg && b.cfg.on), j: (b.cfg && b.cfg.j) || {}, tipos: (b.cfg && b.cfg.tipos) || {} },
          snap: b.modo === 'resumo' ? (b.snap || null) : null,
          vistos: Array.isArray(b.vistos) ? b.vistos.slice(0, 20) : [],
          enviados: antigo.enviados || {}, ult: Date.now(),
        };
        await env.DESENRASCA.put('dev:' + dev.id, JSON.stringify(dev));
        return json({ ok: true });
      }

      /* Dados compartilhados entre os aparelhos (tarefas, compras, agenda...). Controle de versão simples. */
      if (url.pathname === '/dados' && req.method === 'GET') {
        const d = (await env.DESENRASCA.get('dados', 'json')) || { ver: 0, data: null };
        return json(d);
      }
      if (url.pathname === '/dados' && req.method === 'PUT') {
        const b = await req.json();
        const atual = (await env.DESENRASCA.get('dados', 'json')) || { ver: 0, data: null };
        if (Number(b.ver) !== atual.ver) return json(atual, 409);
        const novo = { ver: atual.ver + 1, data: b.data || {} };
        await env.DESENRASCA.put('dados', JSON.stringify(novo));
        return json({ ver: novo.ver });
      }

      if (url.pathname === '/teste' && req.method === 'POST') {
        const b = await req.json();
        const dev = await env.DESENRASCA.get('dev:' + b.id, 'json');
        if (!dev) return texto('Aparelho não encontrado.', 404);
        await env.DESENRASCA.put('msg:' + dev.id, JSON.stringify({ t: 'Teste do Desenrasca', c: 'Funcionou. Os avisos chegam por aqui, nos horários que você escolheu.' }), { expirationTtl: 600 });
        const st = await enviarPush(env, dev.sub, await vapid(env));
        return json({ ok: st >= 200 && st < 300, status: st });
      }

      if (url.pathname === '/apaga' && req.method === 'POST') {
        const b = await req.json();
        await env.DESENRASCA.delete('dev:' + b.id);
        return json({ ok: true });
      }
    } catch (e) {
      return texto('Erro: ' + (e && e.message ? e.message : e), 500);
    }
    return texto('Não encontrado.', 404);
  },

  async scheduled(evento, env, ctx) {
    ctx.waitUntil(rodaCron(env));
  },
};

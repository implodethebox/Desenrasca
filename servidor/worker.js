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
/* Anúncio: vai uma vez para cada aparelho com avisos ligados, entre 9h e 21h no fuso dele.
   Para um anúncio novo, troque o id. Para nenhum, ponha null. */
const ANUNCIO = { id: '2026-12-02-novidades', t: 'Desenrasca', c: 'Acompanhe as novidades do app' };

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, x-chave',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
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
    const t = { manha: 'Hoje', tarde: 'Amanhã', noite: 'Amanhã' }[id] || 'Desenrasca';
    return { t, c: 'Abra o Desenrasca.' };
  }
  const urg = tipos.urg ? (snap.urg || []) : [];
  const ord = (a, b) => (a.h || '').localeCompare(b.h || '');
  const evH = tipos.comp ? (snap.ev || []).filter(e => e.d === hoje).sort(ord) : [];
  const evA = tipos.comp ? (snap.ev || []).filter(e => e.d === amanha).sort(ord) : [];
  const gh = tipos.gh ? (snap.gh || 0) : 0;
  const ev3 = a => a.map(e => (e.h ? fmtH(e.h) + ' ' : '') + e.t);
  const cap = (a, n) => a.length > n ? a.slice(0, n).concat('+' + (a.length - n)) : a;
  const U = () => cap(urg, 3);
  const G = () => gh ? [gh + (gh === 1 ? ' fantasminha' : ' fantasminhas')] : [];
  const E = a => cap(ev3(a), 3);
  let P = [], t = '';
  if (id === 'manha') { t = evH.length ? 'Hoje' : (urg.length ? 'Urgente' : 'Hoje'); P = [...E(evH), ...U(), ...G()]; }
  else if (id === 'tarde') { t = evA.length ? 'Amanhã' : (urg.length ? 'Urgente' : 'Amanhã'); P = [...E(evA), ...U(), ...G()]; }
  else if (id === 'noite') { t = 'Amanhã'; P = E(evA); }
  return P.length ? { t, c: P.join(' · ') } : null;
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
      if (ANUNCIO && !(dev.anuncios || []).includes(ANUNCIO.id) && m >= 9 * 60 && m < 21 * 60) {
        await env.DESENRASCA.put('msg:' + dev.id, JSON.stringify({ t: ANUNCIO.t, c: ANUNCIO.c, k: 'anuncio|' + ANUNCIO.id }), { expirationTtl: 3600 });
        const st = await enviarPush(env, dev.sub, v);
        if (st === 404 || st === 410) { await env.DESENRASCA.delete(k.name); continue; }
        dev.anuncios = [...(dev.anuncios || []), ANUNCIO.id].slice(-10);
        await env.DESENRASCA.put(k.name, JSON.stringify(dev));
        continue; // os avisos normais deste aparelho ficam para o próximo ciclo
      }
      for (const id of JANELAS) {
        const j = dev.cfg.j && dev.cfg.j[id];
        if (!j || !j.on) continue;
        const h = minDe(j.h);
        if (m < h || m >= h + TOLERANCIA_MIN) continue;
        const chave = hoje + '|' + id;
        if ((dev.enviados || {})[chave] || (dev.vistos || []).includes(chave)) continue;
        let msg = montaMsg(id, dev.modo === 'resumo' ? dev.snap : null, dev.cfg.tipos || {}, hoje, amanha);
        if (dev.cfg.tipos && dev.cfg.tipos.quieto && longe) {
          msg = msg ? { ...msg, t: 'Lembrete' } : { t: 'Calmo', c: 'Nada urgente.' };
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
const NOMES_CAL = { pessoal: 'Mariana', trabalho: 'Trabalho da Mariana', casal: 'Casal', dele: 'Pedro', trabalhop: 'Trabalho do Pedro' };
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

/* ---------- Google Agenda nos dois sentidos ----------
   Variáveis extras no Cloudflare: GOOGLE_CLIENT_ID (texto) e GOOGLE_CLIENT_SECRET (secret).
   Guarda no KV: g:tok:<conta> (acesso de cada conta Google), g:mapa (qual agenda do app = qual agenda do Google), g:sync (vínculo evento do app <-> evento do Google). */
const TZ = 'America/Sao_Paulo';
const G_API = 'https://www.googleapis.com/calendar/v3';
const gPag = (t, c) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:system-ui;max-width:30rem;margin:12vh auto;padding:0 20px;color:#3b362f;background:#ebe5da"><h2>${t}</h2><p>${c}</p>`;
const redirGoogle = url => url.origin + '/google/volta';

async function gToken(env, conta) {
  const t = await env.DESENRASCA.get('g:tok:' + conta, 'json');
  if (!t || !t.refresh) throw new Error('Conta Google "' + conta + '" não conectada.');
  if (t.acesso && t.exp > Date.now() + 60000) return t.acesso;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: t.refresh, grant_type: 'refresh_token' }),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('O Google recusou renovar o acesso de "' + conta + '" (' + (j.error || r.status) + '). Conecte de novo.');
  t.acesso = j.access_token; t.exp = Date.now() + (j.expires_in || 3600) * 1000;
  await env.DESENRASCA.put('g:tok:' + conta, JSON.stringify(t));
  return t.acesso;
}
async function gReq(env, conta, path, opt = {}) {
  const r = await fetch(G_API + path, { ...opt, headers: { authorization: 'Bearer ' + (await gToken(env, conta)), 'content-type': 'application/json' } });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Google ' + r.status + ': ' + ((j.error && j.error.message) || '')); e.status = r.status; throw e; }
  return j;
}

const somaD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const hashEv = e => JSON.stringify([e.titulo || '', e.data || '', e.hora || '', e.fim || '']);
function evParaG(e) {
  const g = { summary: e.titulo, extendedProperties: { private: { desenrasca: String(e.id) } } };
  if (e.hora) {
    let fim = e.fim;
    if (!fim) { const [h, m] = e.hora.split(':').map(Number); fim = h >= 23 ? '23:59' : String(h + 1).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0'); }
    if (fim <= e.hora) fim = '23:59';
    g.start = { dateTime: `${e.data}T${e.hora}:00`, timeZone: TZ };
    g.end = { dateTime: `${e.data}T${fim}:00`, timeZone: TZ };
  } else { g.start = { date: e.data }; g.end = { date: somaD(e.data, 1) }; }
  return g;
}
function partesTz(iso) {
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(iso)) return { d: iso.slice(0, 10), h: iso.slice(11, 16) }; // sem fuso: já é hora local
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { d: `${p.year}-${p.month}-${p.day}`, h: `${p.hour}:${p.minute}` };
}
function gParaEv(g, cal, id) {
  const e = { id, cal, titulo: g.summary || '(sem título)', data: '', hora: '', fim: '' };
  if (g.start && g.start.date) e.data = g.start.date;
  else if (g.start && g.start.dateTime) {
    const a = partesTz(g.start.dateTime); e.data = a.d; e.hora = a.h;
    if (g.end && g.end.dateTime) { const b = partesTz(g.end.dateTime); if (b.d === a.d) e.fim = b.h; }
  }
  return e;
}

async function gListaEventos(env, conta, calId, de, ate) {
  const out = []; let pag = '';
  for (let i = 0; i < 6; i++) {
    const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'false', maxResults: '250', timeMin: de + 'T00:00:00Z', timeMax: ate + 'T00:00:00Z' });
    if (pag) q.set('pageToken', pag);
    const j = await gReq(env, conta, `/calendars/${encodeURIComponent(calId)}/events?` + q);
    out.push(...(j.items || []).filter(x => x.status !== 'cancelled'));
    pag = j.nextPageToken; if (!pag) break;
  }
  return out;
}

/* Economia de KV (limite diário do plano gratuito): o "lock" agora fica na memória do Worker (antes eram 1 escrita + 1 exclusão no KV a cada conferência),
   e a conferência pode ser pulada se a última foi há pouco tempo (só leitura, que é barata). */
let gOcupadoAte = 0;
async function rodaGoogle(env, folga) {
  if (Date.now() < gOcupadoAte) return { ok: true, ocupado: true };
  if (folga) { const u = await env.DESENRASCA.get('g:ult', 'json'); if (u && Date.now() - u.ult < folga) return { ok: true, recente: true }; }
  gOcupadoAte = Date.now() + 55000;
  try { return await rodaGoogle2(env); } finally { gOcupadoAte = 0; }
}
/* Agenda tirada da sincronização (ou trocada): os eventos que vieram do Google saem do app e o vínculo é desfeito.
   Nada é apagado no Google. Eventos criados no app ficam no app. */
async function limpaSoltas(env) {
  const mapa = (await env.DESENRASCA.get('g:mapa', 'json')) || {};
  const sync = (await env.DESENRASCA.get('g:sync', 'json')) || {};
  const ids = []; let mudou = false;
  for (const [id, rec] of Object.entries(sync)) {
    const m = mapa[rec.cal];
    if (m && m.conta === rec.conta && m.calId === rec.calId) continue;
    delete sync[id]; mudou = true;
    if (id === 'g' + rec.gid) ids.push(id);
  }
  if (mudou) await env.DESENRASCA.put('g:sync', JSON.stringify(sync));
  if (ids.length) {
    const atual = (await env.DESENRASCA.get('dados', 'json')) || { ver: 0, data: null };
    const eventos = ((atual.data || {}).eventos || []).filter(e => !ids.includes(String(e.id)));
    await env.DESENRASCA.put('dados', JSON.stringify({ ver: atual.ver + 1, data: { ...(atual.data || {}), eventos } }));
  }
  return ids.length;
}
async function rodaGoogle2(env) {
  await limpaSoltas(env);
  const mapa = (await env.DESENRASCA.get('g:mapa', 'json')) || {};
  const cals = Object.keys(mapa).filter(k => mapa[k] && mapa[k].conta && mapa[k].calId);
  if (!cals.length) return { ok: true, nada: true };
  const d0 = (await env.DESENRASCA.get('dados', 'json')) || { ver: 0, data: null };
  const data = d0.data || {};
  let eventos = Array.isArray(data.eventos) ? data.eventos.map(e => ({ ...e })) : [];
  const sync = (await env.DESENRASCA.get('g:sync', 'json')) || {};
  const sync0 = JSON.stringify(sync);
  const hoje = new Date().toISOString().slice(0, 10), de = somaD(hoje, -14), ate = somaD(hoje, 180);
  const r = { criadosG: 0, alteradosG: 0, apagadosG: 0, novosApp: 0, alteradosApp: 0, apagadosApp: 0, erros: [] };
  let mudouApp = false;

  for (const cal of cals) {
    const { conta, calId } = mapa[cal];
    try {
      const gs = await gListaEventos(env, conta, calId, de, ate);
      const porGid = new Map(gs.map(g => [g.id, g]));
      const gidsVistos = new Set();
      // 1) eventos do app nesta agenda
      for (const e of [...eventos].filter(x => x.cal === cal && x.data >= de && x.data <= ate)) {
        const rec = sync[e.id];
        if (!rec || rec.calId !== calId || rec.conta !== conta) {
          const g = await gReq(env, conta, `/calendars/${encodeURIComponent(calId)}/events`, { method: 'POST', body: JSON.stringify(evParaG(e)) });
          sync[e.id] = { cal, conta, calId, gid: g.id, h: hashEv(e) }; gidsVistos.add(g.id); r.criadosG++; continue;
        }
        gidsVistos.add(rec.gid);
        const g = porGid.get(rec.gid);
        if (!g) { eventos = eventos.filter(x => x.id !== e.id); delete sync[e.id]; r.apagadosApp++; mudouApp = true; continue; }
        const hApp = hashEv(e), hG = hashEv(gParaEv(g, cal, e.id));
        if (hApp === hG) { rec.h = hApp; continue; }
        if (hApp !== rec.h && hG === rec.h) {
          await gReq(env, conta, `/calendars/${encodeURIComponent(calId)}/events/${rec.gid}`, { method: 'PATCH', body: JSON.stringify(evParaG(e)) });
          rec.h = hApp; r.alteradosG++;
        } else { // o Google mudou (ou os dois mudaram: vale o Google)
          const n = gParaEv(g, cal, e.id), i = eventos.findIndex(x => x.id === e.id);
          eventos[i] = { ...eventos[i], titulo: n.titulo, data: n.data, hora: n.hora, fim: n.fim };
          rec.h = hG; r.alteradosApp++; mudouApp = true;
        }
      }
      // 2) eventos do Google que o app ainda não conhece
      const conhecidos = new Set(Object.values(sync).filter(x => x.calId === calId && x.conta === conta).map(x => x.gid));
      for (const g of gs) {
        if (conhecidos.has(g.id)) continue;
        const priv = g.extendedProperties && g.extendedProperties.private && g.extendedProperties.private.desenrasca;
        if (priv && eventos.some(x => String(x.id) === priv)) { sync[priv] = { cal, conta, calId, gid: g.id, h: hashEv(gParaEv(g, cal, priv)) }; continue; }
        const id = 'g' + g.id, e = gParaEv(g, cal, id);
        if (!e.data) continue;
        eventos.push(e); sync[id] = { cal, conta, calId, gid: g.id, h: hashEv(e) }; r.novosApp++; mudouApp = true;
      }
      // 3) apagados no app: some do Google
      for (const [id, rec] of Object.entries(sync)) {
        if (rec.cal !== cal || rec.calId !== calId) continue;
        if (!eventos.some(x => x.id === id)) {
          try { await gReq(env, conta, `/calendars/${encodeURIComponent(calId)}/events/${rec.gid}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
          delete sync[id]; r.apagadosG++;
        }
      }
    } catch (e) { r.erros.push(cal + ': ' + (e && e.message ? e.message : e)); }
  }
  if (JSON.stringify(sync) !== sync0) await env.DESENRASCA.put('g:sync', JSON.stringify(sync)); // só grava se algo mudou
  if (mudouApp) {
    const atual = (await env.DESENRASCA.get('dados', 'json')) || { ver: 0, data: null };
    if (atual.ver === d0.ver) await env.DESENRASCA.put('dados', JSON.stringify({ ver: atual.ver + 1, data: { ...(atual.data || {}), eventos } }));
    else r.erros.push('O app mudou durante a conferência; tento de novo no próximo ciclo.');
  }
  r.ult = Date.now();
  await env.DESENRASCA.put('g:ult', JSON.stringify(r));
  return { ok: !r.erros.length, ...r };
}

async function rotasGoogle(req, env, url, ctx) {
  const p = url.pathname;
  if (p === '/google/entrar') { // abre no navegador: /google/entrar?k=CHAVE&conta=nome
    if (url.searchParams.get('k') !== env.CHAVE) return new Response(gPag('Chave incorreta', 'Abra o link pelo app.'), { status: 401, headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return new Response(gPag('Falta configurar o Google', 'Crie as variáveis GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no Cloudflare.'), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    const conta = (url.searchParams.get('conta') || 'principal').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'principal';
    const st = b64u(crypto.getRandomValues(new Uint8Array(18)));
    await env.DESENRASCA.put('g:st:' + st, JSON.stringify({ conta }), { expirationTtl: 600 });
    const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirGoogle(url), response_type: 'code', scope: 'https://www.googleapis.com/auth/calendar', access_type: 'offline', prompt: 'consent', state: st });
    return Response.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + q, 302);
  }
  if (p === '/google/volta') {
    const st = url.searchParams.get('state'), code = url.searchParams.get('code');
    const s = st && (await env.DESENRASCA.get('g:st:' + st, 'json'));
    const h = { 'content-type': 'text/html; charset=utf-8' };
    if (!s || !code) return new Response(gPag('Não deu certo', 'O Google não confirmou a conexão (' + (url.searchParams.get('error') || 'pedido expirado') + '). Volte ao app e tente de novo.'), { status: 400, headers: h });
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirGoogle(url), grant_type: 'authorization_code' }) });
    const j = await r.json();
    if (!r.ok || !j.refresh_token) return new Response(gPag('Não deu certo', 'O Google não entregou o acesso (' + (j.error || r.status) + '). Tente de novo.'), { status: 400, headers: h });
    await env.DESENRASCA.put('g:tok:' + s.conta, JSON.stringify({ refresh: j.refresh_token, acesso: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }));
    const contas = (await env.DESENRASCA.get('g:contas', 'json')) || [];
    if (!contas.includes(s.conta)) { contas.push(s.conta); await env.DESENRASCA.put('g:contas', JSON.stringify(contas)); }
    await env.DESENRASCA.delete('g:st:' + st);
    return new Response(gPag('Conta Google conectada ✓', 'Pode fechar esta página e voltar ao Desenrasca.'), { headers: h });
  }
  // abaixo, chamadas do app (precisam da chave no cabeçalho)
  if (req.headers.get('x-chave') !== env.CHAVE) return texto('Chave incorreta.', 401);
  if (p === '/google/estado' && req.method === 'GET') {
    const contas = (await env.DESENRASCA.get('g:contas', 'json')) || [], calendarios = {}, erros = {};
    for (const c of contas) {
      try { const j = await gReq(env, c, '/users/me/calendarList?minAccessRole=writer'); calendarios[c] = (j.items || []).map(x => ({ id: x.id, nome: x.summaryOverride || x.summary })); }
      catch (e) { erros[c] = e.message; }
    }
    return json({ configurado: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), contas, calendarios, erros, mapa: (await env.DESENRASCA.get('g:mapa', 'json')) || {}, ult: await env.DESENRASCA.get('g:ult', 'json') });
  }
  if (p === '/google/mapa' && req.method === 'POST') {
    const b = await req.json(), mapa = {};
    for (const k of ['pessoal', 'trabalho', 'casal', 'dele', 'trabalhop']) { const m = b && b[k]; if (m && m.conta && m.calId) mapa[k] = { conta: String(m.conta), calId: String(m.calId), nome: String(m.nome || '') }; }
    await env.DESENRASCA.put('g:mapa', JSON.stringify(mapa));
    return json({ ok: true, removidos: await limpaSoltas(env) });
  }
  if (p === '/google/sincronizar' && req.method === 'POST') return json(await rodaGoogle(env));
  if (p === '/google/desconectar' && req.method === 'POST') {
    const b = await req.json(); const conta = String(b.conta || '');
    await env.DESENRASCA.delete('g:tok:' + conta);
    const contas = ((await env.DESENRASCA.get('g:contas', 'json')) || []).filter(c => c !== conta);
    await env.DESENRASCA.put('g:contas', JSON.stringify(contas));
    const mapa = (await env.DESENRASCA.get('g:mapa', 'json')) || {};
    for (const k of Object.keys(mapa)) if (mapa[k].conta === conta) delete mapa[k];
    await env.DESENRASCA.put('g:mapa', JSON.stringify(mapa));
    await limpaSoltas(env);
    return json({ ok: true });
  }
  return null;
}

export default {
  async fetch(req, env, ctx) {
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
    if (url.pathname.startsWith('/google/')) {
      if (!env.CHAVE) return texto('Chave incorreta.', 401);
      try { const r = await rotasGoogle(req, env, url, ctx); if (r) return r; } catch (e) { return texto('Erro: ' + (e && e.message ? e.message : e), 500); }
      return texto('Não encontrado.', 404);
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
          enviados: antigo.enviados || {}, anuncios: antigo.anuncios || [], ult: Date.now(),
        };
        /* Só grava se algo mudou de verdade (o horário "ult" sozinho não conta, a não ser que esteja velho: 3 h). */
        const { ult: _u1, ...a1 } = antigo, { ult: _u2, ...a2 } = dev;
        if (!antigo.ult || Date.now() - antigo.ult > 3 * 3600e3 || JSON.stringify(a1) !== JSON.stringify(a2)) await env.DESENRASCA.put('dev:' + dev.id, JSON.stringify(dev));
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
        if (ctx && ctx.waitUntil) ctx.waitUntil(rodaGoogle(env, 60000).catch(() => {}));
        return json({ ver: novo.ver });
      }

      /* PDFs anexados nas fichas da Cola rápida (até 10 MB cada), guardados no KV para os dois aparelhos. */
      const mArq = url.pathname.match(/^\/arq\/([a-z0-9]{4,40})$/);
      if (mArq) {
        const k = 'arq:' + mArq[1];
        if (req.method === 'PUT') {
          const buf = await req.arrayBuffer();
          if (buf.byteLength > 10 * 1024 * 1024) return texto('Arquivo grande demais (máximo 10 MB).', 413);
          await env.DESENRASCA.put(k, buf);
          return json({ ok: true });
        }
        if (req.method === 'GET') {
          const buf = await env.DESENRASCA.get(k, 'arrayBuffer');
          if (!buf) return texto('Não encontrado.', 404);
          return new Response(buf, { headers: { 'content-type': 'application/pdf', ...CORS } });
        }
        if (req.method === 'DELETE') { await env.DESENRASCA.delete(k); return json({ ok: true }); }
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
    ctx.waitUntil(rodaGoogle(env, 25 * 60e3).catch(() => {})); // o Cron confere o Google no máximo a cada ~30 min
  },
};

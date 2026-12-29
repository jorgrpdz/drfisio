/* Actualiza los datos del Panel DrFisio.
   Uso:
     PANEL_PW=... node actualizar.js rango index.html
       -> imprime el rango de fechas a pedir al calendario (startTime y endTime)
     PANEL_PW=... node actualizar.js construir index.html salida.html eventos1.json [eventos2.json ...]
       -> escribe salida.html con los datos recalculados y cifrados de nuevo
   Cada eventosN.json es la respuesta de list_events (un objeto con "events"). */
const fs = require("fs"), crypto = require("crypto");
const TZ = "America/Guayaquil";
const BASE = "Fuente: calendario DrFisio. Una cita = un evento del calendario; el mismo paciente a la misma hora cuenta una vez. Nuevo = primera vez que el paciente aparece en el calendario (empieza el 20 oct 2025). Una sola cita = una única cita en ese período. Semanas de lunes a domingo, cortadas al cambiar de mes. Citas sin nombre («Paciente», «Domicilio») cuentan cada una como paciente distinto.";
const argv = process.argv.slice(2);
let contactosCsv = null;
const ci = argv.indexOf("--contactos");
if (ci >= 0) { contactosCsv = argv[ci + 1]; argv.splice(ci, 2); }
const [cmd, htmlPath, outPath, ...evFiles] = argv;
const PW = process.env.PANEL_PW;
if (!PW) { console.error("Falta PANEL_PW"); process.exit(1); }
const html = fs.readFileSync(htmlPath, "utf8");
const m = html.match(/const PAYLOAD = (\{[^\n]*?\});/);
if (!m) { console.error("No encontré PAYLOAD en la página"); process.exit(1); }
const P = JSON.parse(m[1]);
const key = (salt) => crypto.pbkdf2Sync(PW, salt, P.iter, 32, "sha256");
function decrypt() {
  const ct = Buffer.from(P.ct, "base64"), d = crypto.createDecipheriv("aes-256-gcm", key(Buffer.from(P.salt, "base64")), Buffer.from(P.iv, "base64"));
  d.setAuthTag(ct.subarray(ct.length - 16));
  return JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString("utf8"));
}
const data = decrypt();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const curMes = today.slice(0, 7);
const nextMonth = (mes) => { const y = +mes.slice(0, 4), mm = +mes.slice(5, 7); return mm === 12 ? (y + 1) + "-01" : y + "-" + String(mm + 1).padStart(2, "0"); };
if (cmd === "rango") {
  console.log(JSON.stringify({ startTime: data.meta.corte + "T00:00:00", endTime: nextMonth(curMes) + "-01T00:00:00" }));
  process.exit(0);
}
if (cmd !== "construir") { console.error("Comando desconocido"); process.exit(1); }
const cs = html.indexOf("var Calc = (function"), ce = html.indexOf("</script>", cs);
const Calc = new Function(html.slice(cs, ce) + "\nreturn Calc;")();
let events = [];
for (const f of evFiles) { const j = JSON.parse(fs.readFileSync(f, "utf8")); events = events.concat(j.events || []); }
const meta = data.meta;
const r = Calc.rowsFrom(events, meta, Date.now());
const first = Calc.firstMap(r.past, meta);
const byMes = {}; data.reportes.forEach((d) => { byMes[d.mes] = d; });
const changed = [];
for (let mes = meta.corte.slice(0, 7); mes <= curMes; mes = nextMonth(mes)) {
  const isCur = mes === curMes, d = Calc.month(mes, r.past, first, isCur ? today : null);
  if (!d) continue;
  if (isCur) {
    d.enCurso = true; d.corte = today;
    d.porVenir = r.fut.filter((x) => x.d.slice(0, 7) === mes).length;
    if (d.semanas.length) d.semanas[d.semanas.length - 1].enCurso = true;
  }
  d.notas = BASE + (isCur ? " Mes en curso: cuenta solo las citas ya pasadas; las agendadas para el resto del mes aparecen aparte." : "");
  byMes[mes] = d; changed.push(mes + ": " + d.citas + " citas, " + d.pacientes + " pacientes, " + d.nuevos + " nuevos");
}
delete meta.gset;
const curStart = curMes + "-01";
if (meta.corte < curStart) {
  meta.ultimas = meta.ultimas || {}; meta.visitas = meta.visitas || {};
  r.past.forEach((x) => {
    if (x.d >= curStart || x.k.indexOf("__") === 0) return;
    if (!meta.primeras[x.k] || x.d < meta.primeras[x.k]) meta.primeras[x.k] = x.d;
    if (!meta.ultimas[x.k] || x.d > meta.ultimas[x.k]) meta.ultimas[x.k] = x.d;
    meta.visitas[x.k] = (meta.visitas[x.k] || 0) + 1;
  });
  meta.corte = curStart;
}
/* ---- Pacientes por recuperar ---- */
const ult = Object.assign({}, meta.ultimas || {}), vis = Object.assign({}, meta.visitas || {});
r.past.forEach((x) => { if (x.k.indexOf("__") === 0 || x.d < meta.corte) return; if (!ult[x.k] || x.d > ult[x.k]) ult[x.k] = x.d; vis[x.k] = (vis[x.k] || 0) + 1; });
const futuros = {}; r.fut.forEach((x) => { futuros[x.k] = 1; });
function parseCsv(s) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
if (contactosCsv) {
  const rows = parseCsv(fs.readFileSync(contactosCsv, "utf8"));
  const h = rows[0].map((x) => Calc.norm(x));
  const iN = h.findIndex((x) => x.indexOf("nombre") >= 0), iT = h.findIndex((x) => x.indexOf("celular") >= 0 || x.indexOf("telefono") >= 0 || x.indexOf("whatsapp") >= 0);
  if (iN >= 0 && iT >= 0) data.contactos = rows.slice(1).filter((x) => (x[iN] || "").trim()).map((x) => [x[iN].trim(), (x[iT] || "").trim()]);
}
function lev(a, b) {
  const m = a.length, n = b.length, d = []; for (let i = 0; i <= m; i++) { d[i] = [i]; } for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
const tokOk = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && a[0] === b[0] && 1 - lev(a, b) / Math.max(a.length, b.length) >= 0.7);
const contactos = (data.contactos || []).map((c) => ({ nombre: c[0], tel: c[1], toks: Calc.norm(c[0]).split(" ").filter(Boolean) }));
// Pacientes registrados en la Matriz con otro nombre (apellido de casada, nombre completo distinto)
const ALIAS_CONTACTO = { "jennifer paez": "jennifer rossana flores zambrano", "jennifer de paez": "jennifer rossana flores zambrano", "mariuxi gallardo": "maria auxiliadora gallardo menendez" };
const sinH = (w) => w.replace(/h/g, "");
function buscar(k) {
  if (ALIAS_CONTACTO[k]) k = ALIAS_CONTACTO[k];
  const kt = k.split(" ").filter((w) => w.length > 1);
  if (!kt.length || kt.length === 1 && kt[0].length < 4) return null;
  const ok = (w, t) => tokOk(w, t) || (w.length >= 4 && sinH(w) === sinH(t));
  let hits = contactos.filter((c) => kt.every((w) => c.toks.some((t) => ok(w, t))));
  if (!hits.length && kt.length >= 3) // nombre del medio que falta en la Matriz (p. ej. "Julio Cesar Zurita" vs "Julio Zurita")
    hits = contactos.filter((c) => ok(kt[0], c.toks[0]) && ok(kt[kt.length - 1], c.toks[c.toks.length - 1]) && c.toks.length >= 2);
  return hits.length === 1 ? hits[0] : null;
}
function wa(tel) {
  const s = String(tel || "").trim();
  const d = s.replace(/\D/g, "");
  if (s.startsWith("+") && d.length >= 8 && d.length <= 15) return d; // número internacional (+1, +57, …)
  if (d.length === 10 && d.slice(0, 2) === "09") return "593" + d.slice(1);
  if (d.length === 9 && d[0] === "9") return "593" + d;
  if (d.length === 12 && d.slice(0, 4) === "5939") return d;
  return null;
}
const capW = (s) => s.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const hoyMs = Date.parse(today + "T00:00:00Z");
const lista = [];
Object.keys(ult).forEach((k) => {
  if (futuros[k] || /^(esposa|esposo|hijo|hija|mama|papa|suegra|primo|hermano|socio|abuelo) /.test(k)) return;
  const dias = Math.round((hoyMs - Date.parse(ult[k] + "T00:00:00Z")) / 864e5);
  if (dias < 30 || dias > 180) return;
  lista.push({ k, nombre: capW(k), ultima: ult[k], dias, citas: vis[k] || 0, c: buscar(k) });
});
/* Un contacto se asigna a un solo paciente: gana el que coincide en el primer nombre (empates se mantienen). */
const score = (x) => x.c ? (x.c.toks[0] === x.k.split(" ")[0] ? 10 : 0) + x.k.split(" ").length : -1;
const best = new Map();
lista.forEach((x) => { if (x.c) best.set(x.c, Math.max(best.get(x.c) || 0, score(x))); });
lista.forEach((x) => {
  if (x.c && score(x) < best.get(x.c)) x.c = null;
  x.completo = x.c ? x.c.nombre.replace(/\s+/g, " ") : ""; x.tel = x.c ? x.c.tel : ""; x.wa = x.c ? wa(x.c.tel) : null;
  delete x.c; delete x.k;
});
lista.sort((a, b) => a.dias - b.dias);
data.recuperar = { corte: today, lista };
changed.push("Por recuperar: " + lista.length + " pacientes (" + lista.filter((x) => x.wa).length + " con WhatsApp)");

data.reportes = Object.keys(byMes).sort().map((k) => byMes[k]);
data.meta = meta;
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(salt), iv);
const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(data), "utf8")), c.final(), c.getAuthTag()]);
const NP = { actualizado: new Date().toISOString(), salt: salt.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64"), iter: P.iter, corte: today };
fs.writeFileSync(outPath, html.replace(m[1], () => JSON.stringify(NP)));
console.log("Listo. Meses recalculados:\n" + changed.join("\n"));

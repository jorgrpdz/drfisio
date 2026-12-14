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
const [cmd, htmlPath, outPath, ...evFiles] = process.argv.slice(2);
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
  r.past.forEach((x) => { if (x.d < curStart && x.k.indexOf("__") !== 0 && (!meta.primeras[x.k] || x.d < meta.primeras[x.k])) meta.primeras[x.k] = x.d; });
  meta.corte = curStart;
}
data.reportes = Object.keys(byMes).sort().map((k) => byMes[k]);
data.meta = meta;
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(salt), iv);
const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(data), "utf8")), c.final(), c.getAuthTag()]);
const NP = { actualizado: new Date().toISOString(), salt: salt.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64"), iter: P.iter, corte: today };
fs.writeFileSync(outPath, html.replace(m[1], () => JSON.stringify(NP)));
console.log("Listo. Meses recalculados:\n" + changed.join("\n"));

"""Actualiza las finanzas del Panel DrFisio desde el Excel de caja.
Uso: PANEL_PW=... python3 finanzas.py pagina_entrada.html pagina_salida.html caja.xlsx
Recalcula los meses de la caja desde diciembre 2026 (los anteriores quedan como estaban)."""
import openpyxl,collections,re,unicodedata,difflib,calendar,json,sys
from datetime import date,datetime,timedelta
MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']
DL=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']; DC=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom']
SHEETS={'SEPT':(2026,9),'OCT':(2026,10),'NOV':(2026,11),'DIC':(2026,12)}
PFX={'ENE':1,'FEB':2,'MAR':3,'ABR':4,'MAY':5,'JUN':6,'JUL':7,'AGO':8,'SEP':9,'OCT':10,'NOV':11,'DIC':12}
def sheet_months(path):
    wb=openpyxl.load_workbook(path,data_only=True); out={}
    for ws in wb.worksheets:
        k=norm(ws.title).upper()[:3]
        if k not in PFX: continue
        ys=collections.Counter(r[0].year for r in ws.iter_rows(values_only=True) if r and isinstance(r[0],datetime))
        if ys: out[ws.title]=(ys.most_common(1)[0][0],PFX[k])
    SHEETS.update(out); return out
def norm(s):
    s=unicodedata.normalize('NFKD',str(s or '')).encode('ascii','ignore').decode().lower()
    return re.sub(r'\s+',' ',re.sub(r'[^a-z0-9 ]',' ',s)).strip()
def num(v):
    if isinstance(v,(int,float)): return float(v)
    try: return float(str(v).replace(',','.').replace('$','').strip())
    except: return 0.0
def cat(c):
    n=norm(c)
    if ('media' in n and 'compres' in n) or 'banda' in n: return 'Otros'  # productos: medias de compresión y bandas elásticas
    if 'domicilio' in n: return 'A domicilio'
    if 'paquete' in n: return 'Paquetes'
    n=re.sub(r'^pago ','',n)
    if n.startswith('semana'): return 'Sesiones sueltas'
    if 'consulta in' in n: return 'Consulta inicial'
    m=re.match(r'(\d+) sesion',n)
    if m: return 'Paquetes' if int(m.group(1))>=5 else 'Sesiones sueltas'
    if n.startswith('consulta inicial'): return 'Consulta inicial'
    return 'Sesiones sueltas'  # todo lo demás cuenta como sesión suelta
def meth(m):
    n=norm(m)
    if n.startswith('tarjeta'): return 'Tarjeta'
    if n.startswith('efectivo'): return 'Efectivo'
    return 'Transferencia'
def title(s):
    s=re.sub(r'\s+',' ',str(s).strip())
    return ' '.join(w.upper() if '.' in w else w[:1].upper()+w[1:].lower() for w in s.split(' '))
def rows_of(path,sheet,last=None):
    wb=openpyxl.load_workbook(path,data_only=True); ws=wb[sheet]; y,m=SHEETS[sheet]
    out=[];fixed=[]
    for i,r in enumerate(ws.iter_rows(min_row=1,values_only=True),1):
        if not isinstance(r[0],datetime): continue
        ing=num(r[3])
        if ing<=0: continue
        d=r[0].date()
        if (d.year,d.month)!=(y,m):
            pm=(y,m-1) if m>1 else (y-1,12)
            if (d.year,d.month)==pm:
                try: d2=date(y,m,d.day)
                except ValueError: d2=None
                if d2: fixed.append((i,d,d2)); d=d2
        if (d.year,d.month)!=(y,m): continue
        if last and d>last: continue
        out.append({'d':d,'con':r[1],'pac':r[2],'ing':ing,'met':meth(r[5]),'resp':title(r[8]) if r[8] else 'Sin dato','fac':bool(re.match(r'\s*\d',str(r[9] or '')))})
    return out,fixed
def unify(rows):
    names=collections.Counter(norm(r['pac']) for r in rows if norm(r['pac']))
    canon={}
    order=sorted(names,key=lambda x:(-names[x],x))
    for n in order:
        if n in canon: continue
        canon[n]=n
        for o in order:
            if o not in canon and o[0]==n[0] and difflib.SequenceMatcher(None,n,o).ratio()>=0.85: canon[o]=n
    disp={}
    for r in rows:
        k=canon.get(norm(r['pac']))
        r['k']=k
        if k and k not in disp: disp[k]=title(r['pac'])
    return disp
def joinl(a): return a[0] if len(a)==1 else ', '.join(a[:-1])+' y '+a[-1]
def money(x): return ('%d'%x) if abs(x-round(x))<0.005 else ('%.2f'%x).replace('.',',')
def pct(a,b): return ('%.1f'%(a/b*100)).replace('.',',')+' %' if b else '—'
def block(rs,a,b,disp,ntop):
    ing=sum(r['ing'] for r in rs); n=len(rs)
    pk={r['k'] for r in rs if r['k']}
    days=collections.defaultdict(lambda:[0,0])
    for r in rs: days[r['d']][0]+=r['ing']; days[r['d']][1]+=1
    met=collections.Counter(); cats=collections.defaultdict(lambda:[0,0]); resp=collections.Counter(); top=collections.Counter()
    for r in rs:
        met[r['met']]+=r['ing']; c=cat(r['con']); cats[c][0]+=r['ing']; cats[c][1]+=1; resp[r['resp']]+=r['ing']
        if r['k']: top[r['k']]+=r['ing']
    best=max(days.values(),key=lambda v:v[0])[0] if days else 0
    bd=[d for d,v in sorted(days.items()) if v[0]==best]
    pq=cats.get('Paquetes',[0,0]); ef=met.get('Efectivo',0)
    return {'monto':round(ing,2),'cobros':n,'ticket':round(ing/n,2) if n else 0,'pacientes':len(pk),'promDia':round(ing/len(days),2) if days else 0,
     'metodos':[{'nombre':k,'monto':round(v,2)} for k,v in sorted(met.items(),key=lambda x:-x[1])],
     'categorias':[{'nombre':k,'monto':round(v[0],2),'cobros':v[1]} for k,v in sorted(cats.items(),key=lambda x:-x[1][0])],
     'responsables':[{'nombre':k,'monto':round(v,2)} for k,v in sorted(resp.items(),key=lambda x:-x[1])],
     'topPacientes':[{'nombre':disp[k],'monto':round(v,2)} for k,v in sorted(top.items(),key=lambda x:-x[1])[:ntop]],
     'mejorDia':{'etiqueta':joinl(['%s %d %s'%(DL[d.weekday()],d.day,MES[d.month-1]) for d in bd]),'monto':round(best,2),'cobros':sum(days[d][1] for d in bd)} if bd else None,
     'extras':[{'titulo':'Cobros con factura','valor':'%d de %d (%s)'%(sum(r['fac'] for r in rs),n,pct(sum(r['fac'] for r in rs),n))},
               {'titulo':'Paquetes cobrados','valor':'%d ($%s)'%(pq[1],money(pq[0]))},
               {'titulo':'Cobrado en efectivo','valor':pct(ef,ing)}],'_days':days}
def month(path,sheet,last=None):
    y,m=SHEETS[sheet]
    rows,fixed=rows_of(path,sheet,last)
    disp=unify(rows)
    end=date(y,m,calendar.monthrange(y,m)[1])
    if last and last<end: end=last
    mb=block(rows,date(y,m,1),end,disp,5)
    sem=[];x=date(y,m,1)
    while x<=end:
        we=min(x+timedelta(6-x.weekday()),end)
        wr=[r for r in rows if x<=r['d']<=we]
        if not wr: x=we+timedelta(1); continue
        wb=block(wr,x,we,disp,3)
        full=(we-x).days>=6 or (x.weekday()==0 and we.weekday()>=5)
        dl=[];z=x
        while z<=we: dl.append({'etiqueta':'%s %d'%(DC[z.weekday()],z.day),'monto':round(wb['_days'][z][0],2) if z in wb['_days'] else 0}); z+=timedelta(1)
        del wb['_days']
        lab='%d %s'%(x.day,MES[x.month-1]) if x==we else '%d–%d %s'%(x.day,we.day,MES[we.month-1])
        sem.append(dict({'etiqueta':lab,'desde':x.isoformat(),'hasta':we.isoformat(),'parcial':not full},**wb,dias=dl))
        x=we+timedelta(1)
    del mb['_days']
    bw=max(sem,key=lambda s:s['monto'])
    doc={'mes':'%04d-%02d'%(y,m),'ingresos':mb.pop('monto')}
    doc.update(mb); doc['semanas']=sem; doc['mejorSemana']={'etiqueta':bw['etiqueta'],'monto':bw['monto'],'cobros':bw['cobros']}
    return doc,fixed
import os,base64
from datetime import timezone
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes
DESDE=(2026,9)
NOTA=('Fuente: hoja de caja (REGISTRO MENSUAL DE CAJA DR FISIOTERAPIA). Solo ingresos; egresos fuera. '
 'Paquetes = cobros de paquete o de 5 sesiones o más (incluye mitades de paquete). Otros = venta de productos (medias de compresión y bandas elásticas); cualquier otro servicio cuenta como sesión suelta. Tarjeta de crédito y débito se agrupan. '
 'Semanas de lunes a domingo, cortadas al cambio de mes.')
def main():
    src,dst,xlsx=sys.argv[1:4]; pw=os.environ['PANEL_PW'].encode()
    html=open(src,encoding='utf-8').read()
    m=re.search(r'const PAYLOAD = (\{[^\n]*?\});',html)
    P=json.loads(m.group(1)); b=base64.b64decode
    k=PBKDF2HMAC(algorithm=hashes.SHA256(),length=32,salt=b(P['salt']),iterations=P['iter']).derive(pw)
    data=json.loads(AESGCM(k).decrypt(b(P['iv']),b(P['ct']),None))
    from zoneinfo import ZoneInfo
    today=datetime.now(ZoneInfo('America/Guayaquil')).date()
    fins={f['mes']:f for f in data['finanzas']}; hechos=[]
    for sheet,(y,mm) in sheet_months(xlsx).items():
        if (y,mm)<DESDE or (y,mm)>(today.year,today.month): continue
        cur=(y,mm)==(today.year,today.month)
        doc,fixed=month(xlsx,sheet,today if cur else None)
        if not doc['cobros']: continue
        nota=NOTA
        if fixed: nota+=' Fechas corregidas en el Excel (estaban con el mes anterior): '+', '.join('fila %d %s→%s'%(i,a.strftime('%d/%m'),c.strftime('%d/%m')) for i,a,c in fixed)+'.'
        if cur:
            doc['enCurso']=True; nota+=' Mes en curso: incluye los cobros registrados hasta hoy.'
            if doc['semanas']: doc['semanas'][-1]['enCurso']=True
        doc['notas']=nota; fins[doc['mes']]=doc; hechos.append('%s: $%s en %d cobros'%(doc['mes'],money(doc['ingresos']),doc['cobros']))
    data['finanzas']=[fins[k] for k in sorted(fins)]
    salt=os.urandom(16); iv=os.urandom(12)
    k=PBKDF2HMAC(algorithm=hashes.SHA256(),length=32,salt=salt,iterations=P['iter']).derive(pw)
    ct=AESGCM(k).encrypt(iv,json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),None)
    e=lambda x:base64.b64encode(x).decode()
    P.update({'actualizado':datetime.now(timezone.utc).isoformat(),'salt':e(salt),'iv':e(iv),'ct':e(ct)})
    open(dst,'w',encoding='utf-8').write(html.replace(m.group(1),json.dumps(P),1))
    print('Finanzas recalculadas: '+('; '.join(hechos) or 'ninguna'))
if __name__=='__main__': main()

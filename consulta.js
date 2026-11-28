/* Consultas del bot (como los formularios de Meta).
   POST /api/consulta      -> el bot guarda la consulta (o marca que envió el WhatsApp)
   GET  /api/consulta?clave=XXXX -> lista para consultas.html
   La clave se configura en Vercel → Settings → Environment Variables → CONSULTAS_CLAVE */
const URL_DB = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const CLAVE = process.env.CONSULTAS_CLAVE;
const MAX = 1000;

async function redis(cmd){
  const r = await fetch(URL_DB, { method:"POST", headers:{ Authorization:`Bearer ${TOKEN}`, "Content-Type":"application/json" }, body:JSON.stringify(cmd) });
  if(!r.ok) throw new Error("Redis " + r.status);
  return (await r.json()).result;
}
const txt = (v, n) => String(v == null ? "" : v).slice(0, n);

export default async function handler(req, res){
  res.setHeader("Cache-Control", "no-store");
  if(!URL_DB || !TOKEN) return res.status(500).json({ error:"Falta conectar Upstash en Vercel → Storage" });
  try{
    if(req.method === "POST"){
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const id = txt(b.id, 20);
      if(!/^[a-z0-9]{6,20}$/.test(id)) return res.status(400).json({ error:"Dato inválido" });
      const key = `consulta:${id}`;
      const previo = await redis(["GET", key]);
      if(previo){
        if(b.whatsapp){ const c = JSON.parse(previo); c.whatsapp = true; await redis(["SET", key, JSON.stringify(c)]); }
        return res.status(204).end();
      }
      const tel = txt(b.telefono, 30).replace(/[^\d+ ()-]/g, "");
      if(tel.replace(/\D/g, "").length < 8) return res.status(400).json({ error:"Falta el teléfono" });
      const c = {
        id, fecha: new Date().toISOString(),
        prop: txt(b.prop, 60), propiedad: txt(b.propiedad, 160), tipo: b.tipo === "Venta" ? "Venta" : "Alquiler",
        respuestas: Array.isArray(b.respuestas) ? b.respuestas.slice(0, 6).map(x => [txt(x && x[0], 40), txt(x && x[1], 120)]) : [],
        nombre: txt(b.nombre, 80), telefono: tel, whatsapp: !!b.whatsapp
      };
      await redis(["SET", key, JSON.stringify(c)]);
      await redis(["LPUSH", "consultas", id]);
      await redis(["LTRIM", "consultas", "0", String(MAX - 1)]);
      return res.status(204).end();
    }
    if(!CLAVE) return res.status(500).json({ error:"Falta configurar CONSULTAS_CLAVE en Vercel" });
    if(String(req.query.clave || "") !== CLAVE) return res.status(401).json({ error:"Clave incorrecta" });
    const ids = await redis(["LRANGE", "consultas", "0", String(MAX - 1)]) || [];
    if(!ids.length) return res.status(200).json([]);
    const crudo = await redis(["MGET", ...ids.map(i => `consulta:${i}`)]) || [];
    return res.status(200).json(crudo.filter(Boolean).map(x => JSON.parse(x)));
  }catch(e){
    return res.status(500).json({ error:"No se pudo procesar la consulta" });
  }
}

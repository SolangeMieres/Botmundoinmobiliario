/* Contador de pasos del bot (embudo). Usa Upstash Redis conectado desde Vercel → Storage.
   Registrar: el bot llama a /api/evento?prop=virasoro-8b&paso=entro&flujo=comprar&desde=instagram
   Las consultas que no vienen de un anuncio se cuentan como prop=general.
   Ver números: abrir /api/evento?prop=general, /api/evento?prop=virasoro-8b o /api/evento?prop=todas */
const PROPS = ["general", "virasoro-8b", "virasoro-9a", "virasoro-10a", "san-jose", "ph-floresta"];
const PASOS = ["entro", "eligio", "pago", "mudanza", "nombre", "whatsapp"];
const NOMBRES = {
  entro:"1. Entraron al bot",
  eligio:"2. Eligieron tipo de consulta",
  pago:"3. Respondieron opción de compra",
  mudanza:"4. Respondieron mudanza",
  nombre:"5. Completaron la consulta (nombre)",
  whatsapp:"6. Tocaron Enviar por WhatsApp"
};
const FLUJOS = ["tasar", "alquilar", "comprar", "publicada", "anuncio", "otra"];
const ORIGENES = ["instagram", "facebook", "google", "web", "cartel", "anuncio"];

const URL_DB = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...partes){
  const r = await fetch(`${URL_DB}/${partes.map(encodeURIComponent).join("/")}`, { headers:{ Authorization:`Bearer ${TOKEN}` } });
  if(!r.ok) throw new Error("Redis " + r.status);
  return (await r.json()).result;
}

async function leer(clave){
  const crudo = await redis("hgetall", clave) || [];
  const m = {}; for(let i=0;i<crudo.length;i+=2) m[crudo[i]] = Number(crudo[i+1]);
  return m;
}

export default async function handler(req, res){
  res.setHeader("Cache-Control", "no-store");
  if(!URL_DB || !TOKEN) return res.status(500).json({ error:"Falta conectar Upstash en Vercel → Storage" });
  const prop = String(req.query.prop || "").toLowerCase();
  const paso = String(req.query.paso || "").toLowerCase();
  const flujo = String(req.query.flujo || "").toLowerCase();
  const desde = String(req.query.desde || "").toLowerCase();
  try{
    if(paso){
      if(!PROPS.includes(prop) || !PASOS.includes(paso)) return res.status(400).json({ error:"Dato inválido" });
      const hoy = new Date().toLocaleDateString("sv-SE", { timeZone:"America/Argentina/Buenos_Aires" });
      const claves = [`embudo:${prop}`, `embudo:${prop}:${hoy}`];
      if(FLUJOS.includes(flujo)) claves.push(`embudo:${prop}:flujo:${flujo}`);
      if(ORIGENES.includes(desde)) claves.push(`embudo:${prop}:desde:${desde}`);
      await Promise.all(claves.map(c => redis("hincrby", c, paso, "1")));
      return res.status(204).end();
    }
    const lista = prop === "todas" ? PROPS : (PROPS.includes(prop) ? [prop] : []);
    if(!lista.length) return res.status(400).json({ error:"Usá ?prop=general, ?prop=virasoro-8b o ?prop=todas" });
    const salida = {};
    for(const p of lista){
      const total = await leer(`embudo:${p}`);
      const bloque = { total: Object.fromEntries(PASOS.map(k=>[NOMBRES[k], total[k] || 0])) };
      const porTipo = {}, porOrigen = {};
      for(const f of FLUJOS){ const m = await leer(`embudo:${p}:flujo:${f}`); if(Object.keys(m).length) porTipo[f] = m; }
      for(const o of ORIGENES){ const m = await leer(`embudo:${p}:desde:${o}`); if(Object.keys(m).length) porOrigen[o] = m; }
      if(Object.keys(porTipo).length) bloque.por_tipo_de_consulta = porTipo;
      if(Object.keys(porOrigen).length) bloque.por_origen = porOrigen;
      salida[p] = bloque;
    }
    return res.status(200).json(salida);
  }catch(e){
    return res.status(500).json({ error:"No se pudo leer el contador" });
  }
}

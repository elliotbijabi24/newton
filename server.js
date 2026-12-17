const express=require('express'),helmet=require('helmet'),rateLimit=require('express-rate-limit'),cookieParser=require('cookie-parser'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),{Pool}=require('pg'),path=require('path'),fs=require('fs'),crypto=require('crypto');
const E=process.env,PORT=E.PORT||3000,PROD=E.NODE_ENV==='production',SECRET=E.JWT_SECRET||crypto.randomBytes(32).toString('hex');
if(!E.JWT_SECRET)console.warn('JWT_SECRET manquant');
/* ---------- Base de données (Postgres, ou mémoire en local) ---------- */
const pool=E.DATABASE_URL?new Pool({connectionString:E.DATABASE_URL,ssl:/localhost|127\.0\.0\.1/.test(E.DATABASE_URL)?false:{rejectUnauthorized:false}}):null;
const M={u:[],p:{}};
const db=pool?{
 async by(k,v){const r=await pool.query(`select * from users where lower(${k==='email'?'email':'username'})=lower($1)`,[v]);return r.rows[0]},
 async add(u){await pool.query('insert into users(username,email,pw,fn,ln,goal,ac,verified,code,code_exp) values($1,$2,$3,$4,$5,$6,$7,false,$8,$9)',[u.username,u.email,u.pw,u.fn,u.ln,u.goal,u.ac,u.code,u.code_exp])},
 async upd(un,f){const ks=Object.keys(f);await pool.query(`update users set ${ks.map((k,i)=>k+'=$'+(i+2)).join(',')} where username=$1`,[un,...ks.map(k=>f[k])])},
 async getP(un){const r=await pool.query('select data from progress where username=$1',[un]);return r.rows[0]&&r.rows[0].data},
 async setP(un,d){await pool.query('insert into progress(username,data) values($1,$2) on conflict(username) do update set data=$2',[un,d])}
}:{
 async by(k,v){return M.u.find(u=>String(u[k==='email'?'email':'username']).toLowerCase()===String(v).toLowerCase())},
 async add(u){M.u.push({...u,verified:false})},async upd(un,f){Object.assign(M.u.find(u=>u.username===un),f)},
 async getP(un){return M.p[un]},async setP(un,d){M.p[un]=d}};
async function init(){if(!pool){console.warn('DATABASE_URL absent : stockage en mémoire (données perdues au redémarrage).');return}
 await pool.query('create table if not exists users(username text primary key,email text unique not null,pw text not null,fn text,ln text,goal text,ac text,verified boolean default false,code text,code_exp bigint)');
 await pool.query('create table if not exists progress(username text primary key,data jsonb)')}
/* ---------- Utilitaires ---------- */
const app=express();app.set('trust proxy',1);app.use(helmet({contentSecurityPolicy:false}));app.use(express.json({limit:'200kb'}));app.use(cookieParser());
const lim=(n,m)=>rateLimit({windowMs:m*60e3,max:n,standardHeaders:true,legacyHeaders:false,message:{error:'Trop de requêtes, réessaie plus tard.'}});
const code6=()=>String(100000+Math.floor(Math.random()*900000)),pub=u=>({username:u.username,fn:u.fn,ln:u.ln,goal:u.goal,ac:u.ac});
const sign=(res,u)=>res.cookie('mf',jwt.sign({u:u.username},SECRET,{expiresIn:'30d'}),{httpOnly:true,sameSite:'lax',secure:PROD,maxAge:30*864e5});
const auth=async(req,res,next)=>{try{const t=jwt.verify(req.cookies.mf,SECRET),u=await db.by('username',t.u);if(!u||!u.verified)throw 0;req.user=u;next()}catch(e){res.status(401).json({error:'Non connecté'})}};
async function mail(to,code,sub){if(!E.RESEND_API_KEY)return false;try{const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+E.RESEND_API_KEY,'content-type':'application/json'},body:JSON.stringify({from:E.EMAIL_FROM||'Mon Français <onboarding@resend.dev>',to,subject:sub,html:`<p>Ton code Mon Français : <b style="font-size:22px">${code}</b></p><p>Valable 15 minutes.</p>`})});return r.ok}catch(e){return false}}
async function sendCode(u,sub){const code=code6();await db.upd(u.username,{code,code_exp:Date.now()+15*60e3});const sent=await mail(u.email,code,sub);return{demoCode:!sent&&E.DEMO_CODES!=='false'?code:undefined}}
/* ---------- API : comptes ---------- */
app.get('/api/health',(q,r)=>r.json({ok:true}));
app.get('/api/config',(q,r)=>r.json({tts:!!E.ELEVENLABS_API_KEY,ai:!!E.ANTHROPIC_API_KEY,email:!!E.RESEND_API_KEY}));
const al=lim(20,15);
app.post('/api/register',al,async(q,r)=>{try{const b=q.body||{},un=String(b.username||'').trim(),em=String(b.email||'').trim();
 if(!/^[A-Za-z0-9_]{3,20}$/.test(un))return r.json({error:'Username : 3 à 20 lettres, chiffres ou _'});
 if(!/^\S+@\S+\.\S+$/.test(em))return r.json({error:'Email invalide'});
 if(String(b.pw||'').length<8)return r.json({error:'Mot de passe : min 8 caractères'});
 if(b.pw!==b.pw2)return r.json({error:'Les mots de passe diffèrent'});
 if(await db.by('username',un))return r.json({error:'Username déjà pris'});if(await db.by('email',em))return r.json({error:'Email déjà utilisé'});
 const code=code6();await db.add({username:un,email:em,pw:await bcrypt.hash(b.pw,10),fn:String(b.fn||'').slice(0,40),ln:String(b.ln||'').slice(0,60),goal:String(b.goal||'').slice(0,300),ac:b.ac==='Belgique'?'Belgique':'France',code,code_exp:Date.now()+15*60e3});
 const sent=await mail(em,code,'Ton code de vérification — Mon Français');r.json({username:un,demoCode:!sent&&E.DEMO_CODES!=='false'?code:undefined})}catch(e){console.error(e);r.status(500).json({error:'Erreur serveur'})}});
app.post('/api/verify',al,async(q,r)=>{try{const u=await db.by('username',String(q.body.username||''));if(!u||u.code!==String(q.body.code||'').trim()||Number(u.code_exp)<Date.now())return r.json({error:'Code incorrect ou expiré'});
 await db.upd(u.username,{verified:true,code:null});sign(r,u);r.json({user:pub(u),progress:await db.getP(u.username)||null})}catch(e){r.status(500).json({error:'Erreur serveur'})}});
app.post('/api/login',al,async(q,r)=>{try{const id=String(q.body.id||''),u=await db.by('username',id)||await db.by('email',id);if(!u||!await bcrypt.compare(String(q.body.pw||''),u.pw))return r.json({error:'Identifiants incorrects'});
 if(!u.verified){const c=await sendCode(u,'Ton code de vérification — Mon Français');return r.json({needVerify:true,username:u.username,...c})}
 sign(r,u);r.json({user:pub(u),progress:await db.getP(u.username)||null})}catch(e){r.status(500).json({error:'Erreur serveur'})}});
app.post('/api/forgot',al,async(q,r)=>{try{const u=await db.by('email',String(q.body.email||''));if(!u)return r.json({error:'Email inconnu'});const c=code6();await db.upd(u.username,{code:c,code_exp:Date.now()+15*60e3});if(!await mail(u.email,c,'Réinitialiser ton mot de passe — Mon Français'))return r.json({error:'Envoi d’email indisponible pour le moment.'});r.json({})}catch(e){r.status(500).json({error:'Erreur serveur'})}});
app.post('/api/reset',al,async(q,r)=>{try{const u=await db.by('email',String(q.body.email||''));if(!u||u.code!==String(q.body.code||'').trim()||Number(u.code_exp)<Date.now())return r.json({error:'Code incorrect ou expiré'});
 if(String(q.body.pw||'').length<8)return r.json({error:'Mot de passe : min 8 caractères'});await db.upd(u.username,{pw:await bcrypt.hash(q.body.pw,10),code:null,verified:true});r.json({ok:true})}catch(e){r.status(500).json({error:'Erreur serveur'})}});
app.get('/api/me',async(q,r)=>{try{const t=jwt.verify(q.cookies.mf,SECRET),u=await db.by('username',t.u);if(!u||!u.verified)throw 0;r.json({user:pub(u),progress:await db.getP(u.username)||null})}catch(e){r.json({user:null})}});
app.post('/api/logout',(q,r)=>{r.clearCookie('mf');r.json({ok:true})});
app.post('/api/progress',auth,lim(120,15),async(q,r)=>{const d=q.body&&q.body.data;if(!d||typeof d!=='object')return r.status(400).json({error:'Données invalides'});delete d.key;delete d.el;await db.setP(q.user.username,d);r.json({ok:true})});
/* ---------- API : professeur IA (Anthropic) ---------- */
const TCH={lea:'Léa Moreau, jeune professeure de Paris, chaleureuse, patiente, drôle',hugo:'Hugo Van den Berg, professeur belge de Bruxelles, strict mais juste, académique, enseigne septante/nonante/kot',camille:'Camille Deschamps, professeure de la Sorbonne, élégante, très exigeante, en français uniquement',leo:'Léo, jeune Parisien cool qui parle en vrai argot (t’as, j’sais pas, ouf, daron, grave, verlan)'};
app.post('/api/chat',auth,lim(60,15),async(q,r)=>{try{if(!E.ANTHROPIC_API_KEY)return r.json({});const b=q.body||{},k=TCH[b.teacher]?b.teacher:'lea';
 let ms=(Array.isArray(b.messages)?b.messages:[]).slice(-12).map(m=>({role:m.role==='assistant'?'assistant':'user',content:String(m.content||'').slice(0,1000)})).filter(m=>m.content);while(ms.length&&ms[0].role!=='user')ms.shift();if(!ms.length)return r.json({});
 const system=`Tu es ${TCH[k]}, professeur de français d’un élève (${q.user.fn||q.user.username}) qui vise le niveau C2. Style demandé : ${String(b.style||'France').slice(0,30)}. Réponds en ${b.lang==='en'?'anglais':'français'}. Conversation libre sur n’importe quel sujet : corrige gentiment les fautes, enseigne un mot nouveau tiré de la conversation, ne répète jamais une formule, pose toujours une question en retour. Réponses courtes (4 phrases max). Souviens-toi : ${(Array.isArray(b.mem)?b.mem:[]).slice(-6).join(' | ').slice(0,500)}. Erreurs récurrentes à reprendre : ${(Array.isArray(b.mist)?b.mist:[]).slice(-6).join(', ').slice(0,200)}.`;
 const x=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':E.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify({model:E.ANTHROPIC_MODEL||'claude-sonnet-5-5',max_tokens:500,system,messages:ms})});
 const j=await x.json();r.json({text:j.content&&j.content[0]&&j.content[0].text})}catch(e){console.error(e);r.json({})}});
/* ---------- API : voix réelles (ElevenLabs) ---------- */
app.post('/api/tts',auth,lim(100,15),async(q,r)=>{try{const id=E['EL_VOICE_'+String(q.body.teacher||'').toUpperCase()];if(!E.ELEVENLABS_API_KEY||!id)return r.status(501).end();
 const x=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+encodeURIComponent(id),{method:'POST',headers:{'xi-api-key':E.ELEVENLABS_API_KEY,'content-type':'application/json',accept:'audio/mpeg'},body:JSON.stringify({text:String(q.body.text||'').slice(0,700),model_id:'eleven_multilingual_v2',voice_settings:{stability:.45,similarity_boost:.8,style:.3}})});
 if(!x.ok)return r.status(502).end();r.set('content-type','audio/mpeg');r.send(Buffer.from(await x.arrayBuffer()))}catch(e){r.status(502).end()}});
/* ---------- API : dictionnaire (Wiktionnaire FR) ---------- */
const strip=h=>String(h).replace(/<[^>]+>/g,'').replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ').trim();
app.get('/api/dict/:w',lim(60,5),async(q,r)=>{try{const w=String(q.params.w).slice(0,60),x=await fetch('https://fr.wiktionary.org/api/rest_v1/page/definition/'+encodeURIComponent(w),{headers:{'user-agent':'MonFrancais/1.0'}});if(!x.ok)return r.json({defs:[]});const j=await x.json(),defs=[];
 (j.fr||[]).forEach(e=>(e.definitions||[]).slice(0,3).forEach(d=>{const t=strip(d.definition);if(t)defs.push({pos:e.partOfSpeech||'',def:t})}));r.json({defs:defs.slice(0,6)})}catch(e){r.json({defs:[]})}});
/* ---------- Site ---------- */
// Fichiers du site : dossier public/, ou à défaut la racine (liste fermée, pour ne jamais exposer le code serveur)
const PUB=path.join(__dirname,'public'),DIR=fs.existsSync(path.join(PUB,'index.html'))?PUB:__dirname;
if(DIR===PUB)app.use(express.static(PUB,{maxAge:'1h'}));
else['sw.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png'].forEach(f=>app.get('/'+f,(q,r)=>r.sendFile(path.join(DIR,f))));
if(!fs.existsSync(path.join(DIR,'index.html')))console.error('index.html introuvable : ajoute-le au dépôt GitHub.');
app.get('*',(q,r)=>r.sendFile(path.join(DIR,'index.html')));
init().then(()=>app.listen(PORT,()=>console.log('Mon Français sur le port '+PORT))).catch(e=>{console.error(e);process.exit(1)});

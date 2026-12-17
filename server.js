const express = require('express');
const helmet = require('helmet');
const crypto = require('crypto');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || '').replace(/\/$/, '');
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_PUBLIC_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const supabase = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
const token = () => crypto.randomBytes(24).toString('hex');
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const base = req => BASE_URL || `${req.protocol}://${req.get('host')}`;
const cleanName = v => String(v || '').trim().replace(/\s+/g, ' ').slice(0, 50);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/config', (req,res) => res.json({supabaseUrl:SUPABASE_URL,supabasePublicKey:SUPABASE_PUBLIC_KEY}));

async function eventById(eventId) {
  const { data, error } = await supabase.from('events').select('*').eq('id', eventId).maybeSingle();
  if (error) throw error;
  return data;
}
async function signedInUser(req) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const { data, error } = await supabase.auth.getUser(match[1]);
  if (error || !data.user) return null;
  return data.user;
}
async function requireUser(req,res) {
  const user = await signedInUser(req);
  if (!user) { res.status(401).json({error:'Please sign in to your organizer account.'}); return null; }
  return user;
}
function fail(res, error) { console.error(error); return res.status(500).json({ error: 'A server/database error occurred. Please try again.' }); }

app.get('/api/my-events', async (req,res) => {
  try {
    const user = await requireUser(req,res); if (!user) return;
    const {data,error} = await supabase.from('events').select('id,title,event_date,status,created_at').eq('owner_id',user.id).order('created_at',{ascending:false});
    if(error) throw error;
    res.json({events:data || []});
  } catch(e) { fail(res,e); }
});
app.post('/api/events', async (req, res) => {
  try {
    const user = await requireUser(req,res); if (!user) return;
    const title = String(req.body.title || 'Friends Secret Santa').trim().slice(0, 70);
    const eventDate = String(req.body.eventDate || '2026-12-22');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return res.status(400).json({error:'Choose a valid event date.'});
    const eventId = id(), adminToken = token(), inviteToken = token();
    const { error } = await supabase.from('events').insert({ id:eventId, title, event_date:eventDate, admin_token:adminToken, invite_token:inviteToken, owner_id:user.id, created_at:now() });
    if (error) throw error;
    res.json({ eventId, adminToken, inviteUrl:`${base(req)}/join/${eventId}?key=${inviteToken}`, adminUrl:`${base(req)}/admin/${eventId}?key=${adminToken}` });
  } catch(e) { fail(res,e); }
});
app.get('/api/events/:id/public', async (req,res) => {
  try {
    const e = await eventById(req.params.id);
    if (!e || req.query.key !== e.invite_token) return res.status(404).json({error:'Invitation not found.'});
    const { count, error } = await supabase.from('participants').select('*',{count:'exact',head:true}).eq('event_id',e.id);
    if (error) throw error;
    res.json({title:e.title,eventDate:e.event_date,status:e.status,count});
  } catch(e) { fail(res,e); }
});
app.post('/api/events/:id/join', async (req,res) => {
  try {
    const e = await eventById(req.params.id);
    if (!e || req.body.key !== e.invite_token) return res.status(404).json({error:'Invitation not found.'});
    if (e.status !== 'open') return res.status(409).json({error:'Registration is closed.'});
    const name = cleanName(req.body.name);
    if (name.length < 2) return res.status(400).json({error:'Please enter a name with at least 2 characters.'});
    const revealToken = token();
    const { error } = await supabase.from('participants').insert({id:id(),event_id:e.id,name,reveal_token:revealToken,created_at:now()});
    if (error) return res.status(409).json({error:'That name has already joined. Use a distinct name.'});
    res.json({name,revealUrl:`${base(req)}/reveal/${revealToken}`});
  } catch(e) { fail(res,e); }
});
async function authorizeAdmin(req,res) {
  const e = await eventById(req.params.id);
  if (!e) { res.status(404).json({error:'Group not found.'}); return null; }
  const user = await signedInUser(req);
  if (user && e.owner_id && e.owner_id === user.id) return e;
  if (req.get('x-admin-key') === e.admin_token) return e;
  res.status(403).json({error:'Please sign in with the organizer account or use your private organizer link.'});
  return null;
}
app.get('/api/events/:id/admin', async (req,res) => {
  try {
    const e = await authorizeAdmin(req,res); if (!e) return;
    const {data,error} = await supabase.from('participants').select('id,name,reveal_token,created_at').eq('event_id',e.id).order('created_at');
    if(error) throw error;
    res.json({title:e.title,eventDate:e.event_date,status:e.status,inviteUrl:`${base(req)}/join/${e.id}?key=${e.invite_token}`,participants:data.map(p=>({id:p.id,name:p.name,created_at:p.created_at,revealUrl:e.status==='drawn'?`${base(req)}/reveal/${p.reveal_token}`:null}))});
  } catch(e) { fail(res,e); }
});
app.post('/api/events/:id/close', async (req,res) => {
  try { const e=await authorizeAdmin(req,res); if(!e)return; if(e.status!=='open') return res.status(409).json({error:'Registration is not open.'}); const {error}=await supabase.from('events').update({status:'closed'}).eq('id',e.id); if(error)throw error; res.json({status:'closed'}); }
  catch(e){fail(res,e);}
});
app.post('/api/events/:id/draw', async (req,res) => {
  try {
    const e=await authorizeAdmin(req,res); if(!e)return;
    if(e.status!=='closed') return res.status(409).json({error:'Close registration before drawing.'});
    const {data:people,error}=await supabase.from('participants').select('id').eq('event_id',e.id); if(error)throw error;
    if(people.length<2)return res.status(400).json({error:'At least two participants are needed.'});
    let shuffled, attempts=0;
    do { shuffled=[...people]; for(let i=shuffled.length-1;i>0;i--){const j=crypto.randomInt(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];} attempts++; }
    while(shuffled.some((p,i)=>p.id===people[i].id)&&attempts<10000);
    if(shuffled.some((p,i)=>p.id===people[i].id))return res.status(500).json({error:'Could not create a valid draw. Please try again.'});
    for(let i=0;i<people.length;i++){const {error:updateError}=await supabase.from('participants').update({recipient_id:shuffled[i].id}).eq('id',people[i].id).eq('event_id',e.id);if(updateError)throw updateError;}
    const {error:statusError}=await supabase.from('events').update({status:'drawn'}).eq('id',e.id);if(statusError)throw statusError;
    res.json({status:'drawn',message:'Draw complete. Share each participant\'s private reveal link.'});
  } catch(e){fail(res,e);}
});
app.get('/api/reveal/:revealToken', async (req,res) => {
  try {
    const {data:p,error}=await supabase.from('participants').select('name,recipient_id,event_id').eq('reveal_token',req.params.revealToken).maybeSingle(); if(error)throw error;
    if(!p)return res.status(404).json({error:'This reveal link is invalid.'});
    const e=await eventById(p.event_id);
    if(!e||e.status!=='drawn'||!p.recipient_id)return res.status(409).json({error:'Your Secret Santa draw is not ready yet.'});
    const {data:r,error:re}=await supabase.from('participants').select('name').eq('id',p.recipient_id).maybeSingle();if(re)throw re;
    if(!r)return res.status(404).json({error:'Your assignment could not be found.'});
    res.json({yourName:p.name,recipient:r.name,eventTitle:e.title,eventDate:e.event_date});
  } catch(e){fail(res,e);}
});
app.get('/join/:id',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.get('/admin/:id',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.get('/reveal/:token',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`Secret Santa running on port ${PORT}`));

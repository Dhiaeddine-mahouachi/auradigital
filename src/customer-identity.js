import { menuOrigin } from './auramenu-connect.js';
import { verifyTurnstile, turnstileSiteKey } from './turnstile.js';
import { customerReturnPath } from './customer-return.js';
import { ApiError, json, readJson } from './http.js';
import { authenticatedCustomer, tokenHash, signInCustomer, ensureCustomers } from './customer-accounts.ts';
import { sameOrigin, hashPassword, validatePassword, verifyPassword } from './security.js';
const now=()=>Math.floor(Date.now()/1000);
export const randomToken=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),x=>x.charCodeAt(0));
export async function isEmailVerified(db,user) {
 return !!await db.prepare('SELECT customer_id FROM customer_verified_emails WHERE customer_id=? AND email=? COLLATE NOCASE').bind(user.id,user.email).first();
}
export async function requireVerified(db,user) {if(!await isEmailVerified(db,user))throw new ApiError(403,'Verify your email before this action.');}
// Google sign-in runs as full-page navigations, so failures go back to AuraHub
// with a short reason the page explains, instead of a raw JSON error.
const googleError=(status,message,code,target='/hub/login')=>Object.assign(new ApiError(status,message),{googleCode:code,googleTarget:target});
export const GOOGLE_NOTICE_CODES=['off','terms','verify_first','canceled','expired','failed','link_required','link_mismatch','unavailable','busy'];
export function identityOrigin(env) {
 let u;try{u=new URL(env.CUSTOMER_AUTH_ORIGIN);}catch{throw new ApiError(503,'Customer identity origin is not configured.');}
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new ApiError(503,'Customer identity origin is not configured.');
 return u.origin;
}
function customerEmailEnabled(env) {
 return env.CUSTOMER_EMAIL_ENABLED==='true'&&!!env.RESEND_API_KEY&&
  (env.AURA_ENVIRONMENT!=='staging'||!!env.CUSTOMER_EMAIL_STAGING_RECIPIENT?.trim());
}
export async function sendIdentityEmail(env,email,subject,text,key) {
 if(!customerEmailEnabled(env))throw new ApiError(503,'Customer email delivery is not configured and verified.');
 if(env.AURA_ENVIRONMENT==='staging'&&email.trim().toLowerCase()!==env.CUSTOMER_EMAIL_STAGING_RECIPIENT.trim().toLowerCase()){
  throw new ApiError(403,'This address is not approved for staging email.');
 }
 let response;
 try{response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify({from:'AuraDigital <noreply@auradigitalworks.com>',to:[email],subject,text}),signal:AbortSignal.timeout(10000)});}catch{throw new ApiError(503,'Email delivery is temporarily unavailable.');}
 if(!response.ok){await response.body?.cancel();throw new ApiError(503,'Email delivery is temporarily unavailable.');}
 await response.body?.cancel();
}
async function rate(request,env,suffix) {
 if(!env.LOGIN_RATE_LIMITER)throw new ApiError(503,'Identity service unavailable.');
 const result=await env.LOGIN_RATE_LIMITER.limit({key:'identity:'+suffix+':'+(request.headers.get('CF-Connecting-IP')||'unknown')});
 if(!result.success)throw new ApiError(429,'Too many attempts. Please wait.',{'Retry-After':'60'});
}
// app 'auramenu' sends links to AuraMenu's own branded pages (validated origin); tokens and accounts are shared.
const appLink=(env,app,purpose,token)=>app==='auramenu'?`${menuOrigin(env)}/signin.html?mode=${purpose}#token=${token}`:`${identityOrigin(env)}/hub/${purpose}#token=${token}`;
export async function issueActionToken(env,user,purpose,app=null) {
 const origin=identityOrigin(env),token=randomToken(),hash=await tokenHash(token);
 await env.DB.prepare('INSERT INTO customer_action_tokens(token_hash,customer_id,email,purpose,expires_at,created_at) VALUES(?,?,?,?,?,?)').bind(hash,user.id,user.email,purpose,now()+(purpose==='verify'?86400:1800),now()).run();
 try{await sendIdentityEmail(env,user.email,app==='auramenu'?(purpose==='verify'?'AuraMenu: verify your email':'AuraMenu: reset your password'):(purpose==='verify'?'Verify your AuraDigital email':'Reset your AuraDigital password'),`Open this secure link: ${appLink(env,app,purpose,token)}\n\nThis link is single-use and expires in ${purpose==='verify'?'24 hours':'30 minutes'}. If you did not request it, ignore this message.`,hash);}catch(error){await env.DB.prepare('DELETE FROM customer_action_tokens WHERE token_hash=?').bind(hash).run();throw error;}
}
async function consumeAction(env,body,purpose,sessionUser=null) {
 if(typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))throw new ApiError(400,'Invalid or expired link.');
 const hash=await tokenHash(body.token),operation=crypto.randomUUID();
 let password;
 if(purpose==='reset'){try{validatePassword(body.password);}catch(e){throw new ApiError(400,e.message);}password=await hashPassword(body.password);}
 const consume=env.DB.prepare(`UPDATE customer_action_tokens SET consumed_by=? WHERE token_hash=? AND purpose=? AND expires_at>? AND consumed_by IS NULL AND EXISTS(SELECT 1 FROM customer_users u WHERE u.id=customer_id AND u.email=customer_action_tokens.email COLLATE NOCASE AND u.active=1)`).bind(operation,hash,purpose,now());
 const valid=`SELECT customer_id FROM customer_action_tokens WHERE token_hash=? AND consumed_by=?`;
 const statements=[consume];
 if(purpose==='verify')statements.push(env.DB.prepare(`INSERT INTO customer_verified_emails(customer_id,email,source) SELECT customer_id,email,'email' FROM customer_action_tokens WHERE token_hash=? AND consumed_by=? ON CONFLICT(customer_id) DO UPDATE SET email=excluded.email,verified_at=datetime('now'),source='email'`).bind(hash,operation));
 else {
  statements.push(env.DB.prepare(`UPDATE customer_users SET password_hash=? WHERE id IN (${valid})`).bind(password,hash,operation));
  statements.push(env.DB.prepare(`DELETE FROM customer_sessions WHERE customer_id IN (${valid})`).bind(hash,operation));
  // All outstanding reset links become invalid after a successful reset.
  statements.push(env.DB.prepare(`UPDATE customer_action_tokens SET consumed_by=? WHERE purpose='reset' AND consumed_by IS NULL AND customer_id IN (${valid})`).bind(operation,hash,operation));
 }
 const result=await env.DB.batch(statements);
 if(!result[0].meta.changes)throw new ApiError(400,'Invalid or expired link.');
 if(purpose==='verify'&&sessionUser){
  const own=await env.DB.prepare(`SELECT customer_id FROM customer_action_tokens WHERE token_hash=? AND consumed_by=? AND customer_id=?`).bind(hash,operation,sessionUser.id).first();
  return json({success:true,currentAccount:Boolean(own)},200,{'Cache-Control':'no-store'});
 }
 return json({success:true});
}
let cachedKeys=null,keyExpiry=0;
export async function validateGoogleToken(jwt,clientId,nonce,keys) {
 try {
  if(typeof jwt!=='string'||jwt.length>20000)throw Error();
  const parts=jwt.split('.');if(parts.length!==3)throw Error();
  const header=JSON.parse(new TextDecoder().decode(decode(parts[0]))),claims=JSON.parse(new TextDecoder().decode(decode(parts[1])));
  if(header.alg!=='RS256'||typeof header.kid!=='string')throw Error();
  const jwk=keys.find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));if(!jwk)throw Error();
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])))throw Error();
  if(!['https://accounts.google.com','accounts.google.com'].includes(claims.iss)||claims.aud!==clientId||(claims.azp&&claims.azp!==clientId)||!Number.isFinite(claims.exp)||claims.exp<=now()||!Number.isFinite(claims.iat)||claims.iat>now()+60||claims.exp-claims.iat>7200||(claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>now()+60))||claims.nonce!==nonce||typeof claims.sub!=='string'||!claims.sub||claims.sub.length>255||claims.email_verified!==true||typeof claims.email!=='string'||!/^\S+@\S+\.\S+$/.test(claims.email)||claims.email.length>254)throw Error();
  const email=claims.email.toLowerCase(),domain=email.split('@')[1];
  // Google is authoritative for Gmail and verified Workspace domains. Other
  // third-party email accounts must prove mailbox ownership through our email link.
  const authoritativeEmail=domain==='gmail.com'||(typeof claims.hd==='string'&&claims.hd.toLowerCase()===domain);
  return {subject:claims.sub,email,name:String(claims.name||claims.email).slice(0,100),authoritativeEmail};
 }catch{throw new ApiError(401,'Google identity verification failed.');}
}
async function googleKeys() {
 if(cachedKeys&&keyExpiry>Date.now())return cachedKeys;
 const response=await fetch('https://www.googleapis.com/oauth2/v3/certs',{signal:AbortSignal.timeout(10000),redirect:'manual'});
 if(!response.ok)throw new ApiError(503,'Google identity service unavailable.');
 const result=await readJson(response,64000);if(!Array.isArray(result.keys))throw new ApiError(503,'Google identity service unavailable.');
 cachedKeys=result.keys;keyExpiry=Date.now()+300000;return cachedKeys;
}
const flowCookie=(value,age=600)=>`__Host-aura_oidc=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const appCookie=(value,age=600)=>`__Host-aura_oidc_app=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const menuGoogleReturn=url=>/^\/api\/auramenu\/connect\?/.test(url.searchParams.get('next')||'');
const flowApp=request=>/(?:^|;\s*)__Host-aura_oidc_app=auramenu(?:;|$)/.test(request.headers.get('Cookie')||'')||menuGoogleReturn(new URL(request.url))?'auramenu':null;
async function google(request,env) {
 const url=new URL(request.url),origin=identityOrigin(env),callback=origin+'/api/customer/google/callback';
 if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||env.GOOGLE_LOGIN_ENABLED!=='true')throw googleError(503,'Google sign-in is not configured and verified.','off');
 if(url.origin!==origin)throw googleError(400,'Use the configured account origin.','failed');
 await rate(request,env,'google');
 if(url.pathname.endsWith('/start')) {
  if(url.searchParams.get('acceptTerms')!=='true')throw googleError(400,'Accept the account conditions before using Google sign-in.','terms');
  const user=menuGoogleReturn(url)?null:await authenticatedCustomer(request,env);
  if(user&&!await isEmailVerified(env.DB,user))throw googleError(403,'Verify your email before this action.','verify_first','/hub/settings');
  const state=randomToken(),binding=randomToken(),verifier=randomToken(),nonce=randomToken();
  await env.DB.batch([env.DB.prepare('DELETE FROM customer_oidc_flows WHERE expires_at<=?').bind(now()),env.DB.prepare('INSERT INTO customer_oidc_flows(state_hash,binding_hash,verifier,nonce,customer_id,expires_at,return_path) VALUES(?,?,?,?,?,?,?)').bind(await tokenHash(state),await tokenHash(binding),verifier,nonce,user?.id||null,now()+600,customerReturnPath(url.searchParams.get('next'), env.GROWTH_OS_ENABLED==='true'?'/hub':'/account'))]);
  const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for(const [k,v] of Object.entries({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:callback,response_type:'code',scope:'openid email profile',state,nonce,code_challenge:encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))),code_challenge_method:'S256',prompt:'select_account'}))u.searchParams.set(k,v);
  const startHeaders=new Headers({Location:u.toString(),'Cache-Control':'no-store'});startHeaders.append('Set-Cookie',flowCookie(binding));
  if(menuGoogleReturn(url))startHeaders.append('Set-Cookie',appCookie('auramenu'));
  return new Response(null,{status:303,headers:startHeaders});
 }
 if(url.searchParams.get('error'))throw googleError(401,'Google sign-in was canceled.','canceled');
 const state=url.searchParams.get('state')||'',binding=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-aura_oidc='))?.slice('__Host-aura_oidc='.length)||'';
 if(!/^[a-f0-9]{64}$/.test(state)||!/^[a-f0-9]{64}$/.test(binding))throw googleError(401,'Invalid Google sign-in state.','expired');
 const flow=await env.DB.prepare('DELETE FROM customer_oidc_flows WHERE state_hash=? AND binding_hash=? AND expires_at>? RETURNING *').bind(await tokenHash(state),await tokenHash(binding),now()).first();
 if(!flow||!url.searchParams.get('code'))throw googleError(401,'Google sign-in expired or canceled.','expired');
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:callback,grant_type:'authorization_code',code:url.searchParams.get('code'),code_verifier:flow.verifier}),redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(!response.ok){await response.body?.cancel();throw googleError(401,'Google sign-in failed.','failed');}
 const result=await readJson(response,64000),identity=await validateGoogleToken(result.id_token,env.GOOGLE_CLIENT_ID,flow.nonce,await googleKeys());
 await ensureCustomers(env.DB);
 let user;
 const existing=await env.DB.prepare("SELECT u.id,u.email,u.full_name AS name,u.profile_json,u.active FROM customer_external_identities i JOIN customer_users u ON u.id=i.customer_id WHERE i.provider='google' AND i.subject=?").bind(identity.subject).first();
 if(flow.customer_id) {
  // Lax flow cookie survives Google's callback; the Strict customer cookie may not.
  // The initiation was bound to an authenticated, verified user. Recheck eligibility.
  user=await env.DB.prepare('SELECT id,email,full_name AS name,profile_json,active FROM customer_users WHERE id=?').bind(flow.customer_id).first();
  if(!user?.active||user.email.toLowerCase()!==identity.email||!await isEmailVerified(env.DB,user)||(existing&&existing.id!==user.id))throw googleError(409,'Sign in with your verified invited email to link this identity.','link_mismatch','/hub/settings');
  await env.DB.prepare("INSERT INTO customer_external_identities(provider,subject,customer_id) VALUES('google',?,?) ON CONFLICT(provider,subject) DO NOTHING").bind(identity.subject,user.id).run();
 }else if(existing){if(!existing.active)throw googleError(401,'Account unavailable.','unavailable');user=existing;}
 else {
  const collision=await env.DB.prepare('SELECT id FROM customer_users WHERE email=? COLLATE NOCASE').bind(identity.email).first();
  if(collision)throw googleError(409,'Sign in with email first, verify it, then link Google from Settings.','link_required');
  const id=crypto.randomUUID();
  const statements=[env.DB.prepare("INSERT INTO customer_users(id,email,full_name,password_hash) VALUES(?,?,?,'!google-only')").bind(id,identity.email,identity.name),env.DB.prepare("INSERT INTO customer_external_identities(provider,subject,customer_id) VALUES('google',?,?)").bind(identity.subject,id)];
  if(identity.authoritativeEmail)statements.push(env.DB.prepare("INSERT INTO customer_verified_emails(customer_id,email,source) VALUES(?,?,'google')").bind(id,identity.email));
  await env.DB.batch(statements);
  user={id,email:identity.email,name:identity.name,profile_json:'{}'};
 }
 // Never overwrite a changed email on an established account merely from Google's email.
 const signed=await signInCustomer(env,{id:user.id,email:user.email,name:user.name,profile:JSON.parse(user.profile_json)});
 const headers=new Headers({'Location':origin+customerReturnPath(flow.return_path, env.GROWTH_OS_ENABLED==='true'?'/hub':'/account'),'Cache-Control':'no-store'});headers.append('Set-Cookie',signed.headers.get('Set-Cookie'));headers.append('Set-Cookie',flowCookie('',0));headers.append('Set-Cookie',appCookie('',0));
 return new Response(null,{status:303,headers});
}
async function googleRedirecting(request,env) {
 try{return await google(request,env);}
 catch(error){
  let origin;try{origin=identityOrigin(env);}catch{throw error;}
  const code=error?.googleCode||(error?.status===429?'busy':'failed');
  if(!error?.googleCode&&error?.status!==429)console.error('Google sign-in failed',error?.message||error);
  const target=flowApp(request)==='auramenu'?`${menuOrigin(env)}/signin.html#google=${code}`:`${origin}${error?.googleTarget||'/hub/login'}?google=${code}`;
  const headers=new Headers({Location:target,'Cache-Control':'no-store'});
  headers.append('Set-Cookie',flowCookie('',0));headers.append('Set-Cookie',appCookie('',0));
  return new Response(null,{status:303,headers});
 }
}
async function verifyCurrentPassword(env,user,password) {
 const row=await env.DB.prepare('SELECT password_hash FROM customer_users WHERE id=? AND email=? COLLATE NOCASE AND active=1')
  .bind(user.id,user.email).first();
 if(typeof password!=='string'||!row||!await verifyPassword(password,row.password_hash))throw new ApiError(403,'Enter your current password.');
 return row.password_hash;
}
async function changePassword(env,user,body,current) {
 if(typeof body.password!=='string')throw new ApiError(400,'Enter a new password.');
 let password;
 try{password=await hashPassword(body.password);}catch(error){throw new ApiError(400,error.message);}
 const updated='SELECT id FROM customer_users WHERE id=? AND password_hash=? AND active=1';
 const [result]=await env.DB.batch([
  env.DB.prepare('UPDATE customer_users SET password_hash=? WHERE id=? AND email=? COLLATE NOCASE AND password_hash=? AND active=1').bind(password,user.id,user.email,current),
  env.DB.prepare(`UPDATE customer_action_tokens SET consumed_by=? WHERE purpose='reset' AND consumed_by IS NULL AND customer_id IN (${updated})`).bind(crypto.randomUUID(),user.id,password),
  env.DB.prepare(`DELETE FROM customer_sessions WHERE customer_id IN (${updated})`).bind(user.id,password),
 ]);
 if(!result.meta.changes)throw new ApiError(409,'Account changed. Sign in again.');
 return json({success:true});
}
async function requestEmailChange(env,user,body,current) {
 const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
 if(!email||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||email===user.email.toLowerCase())throw new ApiError(400,'Enter a different valid email address.');
 if(env.CUSTOMER_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY)throw new ApiError(503,'Email confirmation is unavailable.');
 if(await env.DB.prepare('SELECT id FROM customer_users WHERE email=? COLLATE NOCASE').bind(email).first())throw new ApiError(409,'That address cannot be used.');
 const origin=identityOrigin(env),oldToken=randomToken(),newToken=randomToken();
 const [oldHash,newHash,fingerprint]=await Promise.all([tokenHash(oldToken),tokenHash(newToken),tokenHash(current)]);
 const saved=await env.DB.prepare(`INSERT INTO customer_email_changes(customer_id,current_email,new_email,credential_fingerprint,current_token,new_token,expires_at)
 SELECT id,email,?,?,?,?,? FROM customer_users WHERE id=? AND email=? COLLATE NOCASE AND password_hash=? AND active=1
 ON CONFLICT(customer_id) DO UPDATE SET current_email=excluded.current_email,new_email=excluded.new_email,
 credential_fingerprint=excluded.credential_fingerprint,current_token=excluded.current_token,new_token=excluded.new_token,
 expires_at=excluded.expires_at,current_confirmed=0,new_confirmed=0,completed_by=NULL`)
  .bind(email,fingerprint,oldHash,newHash,now()+1800,user.id,user.email,current).run();
 if(!saved.meta.changes)throw new ApiError(409,'Account changed. Sign in again.');
 try{
  const message=token=>`Confirm your AuraDigital email change: ${origin}/hub/confirm-email#token=${token}\nConfirm from both addresses within 30 minutes. Ignore this if you did not request the change.`;
  await Promise.all([
   sendIdentityEmail(env,user.email,'Approve your AuraDigital email change',message(oldToken),oldHash),
   sendIdentityEmail(env,email,'Confirm your new AuraDigital email',message(newToken),newHash),
  ]);
 }catch(error){
  await env.DB.prepare('DELETE FROM customer_email_changes WHERE customer_id=? AND current_token=?').bind(user.id,oldHash).run();
  throw error;
 }
 return json({sent:true});
}
async function confirmEmailChange(env,body) {
 if(typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))throw new ApiError(400,'Invalid or expired link.');
 const hash=await tokenHash(body.token),operation=crypto.randomUUID();
 const row=await env.DB.prepare(`SELECT c.*,u.password_hash FROM customer_email_changes c JOIN customer_users u ON u.id=c.customer_id
  WHERE (c.current_token=? OR c.new_token=?) AND c.expires_at>? AND c.completed_by IS NULL
  AND u.active=1 AND u.email=c.current_email COLLATE NOCASE`).bind(hash,hash,now()).first();
 if(!row||await tokenHash(row.password_hash)!==row.credential_fingerprint)throw new ApiError(400,'Invalid or expired link.');
 const old=row.current_token===hash;
 const confirmation=old?'current_confirmed':'new_confirmed';
 const tokenColumn=old?'current_token':'new_token';
 const completed='SELECT customer_id FROM customer_email_changes WHERE completed_by=?';
 const [confirmed,ready,changed]=await env.DB.batch([
  env.DB.prepare(`UPDATE customer_email_changes SET ${confirmation}=1 WHERE ${tokenColumn}=? AND ${confirmation}=0 AND expires_at>? AND completed_by IS NULL
   AND EXISTS(SELECT 1 FROM customer_users WHERE id=customer_id AND email=current_email COLLATE NOCASE AND password_hash=? AND active=1)`).bind(hash,now(),row.password_hash),
  env.DB.prepare(`UPDATE customer_email_changes SET completed_by=? WHERE changes()=1 AND ${tokenColumn}=? AND current_confirmed=1 AND new_confirmed=1
   AND NOT EXISTS(SELECT 1 FROM customer_users WHERE email=new_email COLLATE NOCASE)`).bind(operation,hash),
  env.DB.prepare(`UPDATE customer_users SET email=? WHERE id IN (${completed})`).bind(row.new_email,operation),
  env.DB.prepare(`INSERT INTO customer_verified_emails(customer_id,email,source) SELECT customer_id,new_email,'email' FROM customer_email_changes WHERE completed_by=?
   ON CONFLICT(customer_id) DO UPDATE SET email=excluded.email,verified_at=datetime('now'),source='email'`).bind(operation),
  env.DB.prepare(`DELETE FROM customer_sessions WHERE customer_id IN (${completed})`).bind(operation),
  env.DB.prepare(`UPDATE customer_action_tokens SET consumed_by=? WHERE consumed_by IS NULL AND customer_id IN (${completed})`).bind(operation,operation),
 ]);
 if(!confirmed.meta.changes)throw new ApiError(400,'Invalid or expired link.');
 if(ready.meta.changes&&!changed.meta.changes)throw new ApiError(409,'Email could not be changed.');
 const entry=await env.DB.prepare(`SELECT current_confirmed,new_confirmed,completed_by FROM customer_email_changes WHERE ${tokenColumn}=?`).bind(hash).first();
 if(!changed.meta.changes&&entry?.current_confirmed&&entry?.new_confirmed&&!entry?.completed_by)throw new ApiError(409,'That address cannot be used. Start a new email change.');
 return json({success:true,complete:!!changed.meta.changes});
}
const appOf=request=>request.headers.get('X-Aura-App')==='auramenu'?'auramenu':null;
export async function handleCustomerIdentity(request,env) {
 const path=new URL(request.url).pathname;
 if(!path.startsWith('/api/customer/'))return null;
 if(path==='/api/customer/verification-status'&&request.method==='GET') {
  const user=await authenticatedCustomer(request,env);
  if(!user)throw new ApiError(401,'Sign in to your AuraDigital account.');
  return json({verified:await isEmailVerified(env.DB,user)});
 }
 if(path==='/api/customer/capabilities'&&request.method==='GET')return json({growth:env.GROWTH_OS_ENABLED==='true',google:env.GOOGLE_LOGIN_ENABLED==='true'&&!!env.GOOGLE_CLIENT_ID&&!!env.GOOGLE_CLIENT_SECRET,email:customerEmailEnabled(env),turnstile:turnstileSiteKey(env)});
 if(['/api/customer/google/start','/api/customer/google/callback'].includes(path)) {
  if(request.method!=='GET')throw new ApiError(405,'Method not allowed.');return googleRedirecting(request,env);
 }
 const actions={'/api/customer/send-verification':'send','/api/customer/verify':'verify','/api/customer/forgot-password':'forgot','/api/customer/reset-password':'reset','/api/customer/change-password':'changePassword','/api/customer/change-email':'changeEmail','/api/customer/confirm-email-change':'confirmEmail'};
 const action=actions[path];if(!action)return null;
 if(request.method!=='POST')throw new ApiError(405,'Method not allowed.');if(!sameOrigin(request))throw new ApiError(403,'Forbidden origin.');
 await rate(request,env,action);const body=await readJson(request,4096);
 if(action==='verify'||action==='reset'){
  const user=action==='verify'&&appOf(request)?await authenticatedCustomer(request,env):null;
  return consumeAction(env,body,action,user);
 }
 if(action==='confirmEmail')return confirmEmailChange(env,body);
 if(action==='changePassword'||action==='changeEmail'){
  const user=await authenticatedCustomer(request,env);
  if(!user)throw new ApiError(401,'Sign in to your AuraDigital account.');
  const current=await verifyCurrentPassword(env,user,body.currentPassword);
  return action==='changePassword'?changePassword(env,user,body,current):requestEmailChange(env,user,body,current);
 }
 if(action==='send'){
  const user=await authenticatedCustomer(request,env);if(!user)throw new ApiError(401,'Sign in to verify your email.');
  if(!await isEmailVerified(env.DB,user))await issueActionToken(env,user,'verify',appOf(request));return json({sent:true});
 }
 if(env.CUSTOMER_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY)throw new ApiError(503,'Password recovery email is not configured and verified.');
 await verifyTurnstile(request,env,body.turnstileToken);
 if(typeof body.email!=='string'||body.email.length>254)throw new ApiError(400,'Enter your email.');
 const user=await env.DB.prepare('SELECT id,email FROM customer_users WHERE email=? COLLATE NOCASE AND active=1').bind(body.email.trim().toLowerCase()).first();
 // Reply identically for unknown accounts and provider failures; never log tokens or emails.
 if(user)try{await issueActionToken(env,user,'reset',appOf(request));}catch{console.warn(JSON.stringify({event:'identity_email_unavailable'}));}
 return json({message:'If an eligible account exists, a reset link will be sent.'});
}

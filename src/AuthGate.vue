<script setup lang="ts">
import {defineAsyncComponent, onBeforeUnmount, ref, shallowRef} from 'vue';
import type {Session, User} from '@supabase/supabase-js';
import {ArrowRight, Eye, EyeOff, MessagesSquare} from 'lucide-vue-next';
import {neonAuth,supabase,recovery,recoveryActive,resetting,verifyRecovery} from './lib/cloud';

const Workspace=defineAsyncComponent(()=>import('./App.vue'));
const screens={
 login:{title:'欢迎回到拾语',hint:'登录后继续查看你的聊天与回忆。',action:'登录'},
 signup:{title:'创建拾语账号',hint:'使用邮箱注册，开启你的聊天空间。',action:'注册账号'},
 forgot:{title:'找回密码',hint:'输入注册邮箱，我们会向该邮箱发送密码重置链接。',action:'发送重置邮件'},
 reset:{title:'设置新密码',hint:'设置至少 8 位的新密码，完成后请重新登录。',action:'保存新密码'},
};
type Mode=keyof typeof screens;
const mode=ref<Mode>('login');
const user=shallowRef<Pick<User,'id'|'email'>|null>(null);
const checking=ref(!!supabase||!!neonAuth);
const email=ref('');
const password=ref('');
const confirmation=ref('');
const reveal=ref(false);
const busy=ref(false);
const updated=ref(false);
const error=ref('');
const notice=ref('');
function switchMode(next:Mode){
 mode.value=next;
 password.value='';
 confirmation.value='';
 reveal.value=false;
 error.value='';
 notice.value='';
}

let version=0;
let verifiedToken='';
async function verify(session:Session|null){
 const current=++version;
 if(!session||!supabase){
  verifiedToken='';
  if(user.value){
   switchMode('login');
   email.value='';
  }
  user.value=null;
  checking.value=false;
  return;
 }
 if(verifiedToken===session.access_token&&user.value)return;
 if(session.user.id!==user.value?.id)user.value=null;
 checking.value=!user.value;
 try{
  const result=await supabase.auth.getUser(session.access_token);
  if(current!==version)return;
  if(result.error||!result.data.user?.email)throw Error();
  const account=result.data.user;
  switchMode('login');
  user.value=account;
  verifiedToken=session.access_token;
 }catch{
  if(current!==version)return;
  verifiedToken='';
  user.value=null;
  switchMode('login');
  error.value='登录状态验证失败，请重新登录或申请新链接。';
 }finally{
  if(current===version)checking.value=false;
 }
}

function invalidLink(){
 user.value=null;
 switchMode('forgot');
 error.value='重置链接无效或已过期，请重新申请。';
}

let resetToken='';
async function refreshNeon(){
 if(!neonAuth||resetting)return;
 const current=++version;
 try{
  const result=await (await neonAuth).getSession();
  if(current!==version)return;
  user.value=result.data?.user??null;
  if(result.error)error.value='登录状态验证失败，请重试。';
 }catch{
  if(current===version){
   user.value=null;
   error.value='认证服务暂时不可用。';
  }
 }finally{
  if(current===version)checking.value=false;
 }
}

if(!resetting&&sessionStorage.getItem('shiyu-password-updated')){
 sessionStorage.removeItem('shiyu-password-updated');
 notice.value='密码已更新，请使用新密码登录。';
}
if(resetting&&neonAuth){
 const query=new URLSearchParams(location.search);
 resetToken=query.get('token')??'';
 history.replaceState(null,'','/reset-password');
 if(resetToken&&!query.has('error'))switchMode('reset');
 else invalidLink();
 checking.value=false;
}else if(resetting){
 verifyRecovery().then(account=>{
  if(!account?.email)return invalidLink();
  user.value=account;
  switchMode('reset');
 }).catch(invalidLink).finally(()=>{checking.value=false;});
}else if(neonAuth){
 void refreshNeon();
 window.addEventListener('focus',refreshNeon);
 onBeforeUnmount(()=>window.removeEventListener('focus',refreshNeon));
}else if(supabase){
 const listener=supabase.auth.onAuthStateChange((_,session)=>{void verify(session);});
 onBeforeUnmount(()=>{
  version++;
  listener.data.subscription.unsubscribe();
 });
}

const recoveryNotice='如果该邮箱已注册，请查收重置邮件。如未收到，请稍后重试。';

// The Neon SDK can throw a normalized AuthApiError instead of returning {error}.
function neonFailure(reason:unknown){
 const {code,status}=(reason??{}) as {code?:string;status?:number};
 if(mode.value==='forgot'&&status&&status>=400&&status<500){
  notice.value=recoveryNotice;
 }else if(mode.value==='reset'&&(status===401||['bad_jwt','INVALID_TOKEN','TOKEN_EXPIRED'].includes(code??''))){
  invalidLink();
 }else{
  error.value=failure({code,status});
 }
}

function failure({code,status}:{code?:string;status?:number}){
 if(status===429)return '请求过于频繁，请稍后再试。';
 if(code==='email_not_confirmed'||code==='EMAIL_NOT_VERIFIED')return '请先打开邮箱中的确认链接，再登录。';
 if(code==='user_already_exists')return '这个邮箱已注册，请返回登录。';
 if(code==='same_password')return '请选择与原密码不同的新密码。';
 if(code==='weak_password')return '密码强度不足，请使用更长的密码并组合字母和数字。';
 if(!status||status>=500)return '暂时无法连接登录服务，请稍后重试。';
 return {
  login:'邮箱或密码有误。请重试、找回密码或注册新账号。',
  signup:'注册失败，请检查邮箱和密码后重试。',
  forgot:'邮件发送失败，请检查邮箱后重试。',
  reset:'密码更新失败，请检查密码或重新申请重置链接。',
 }[mode.value];
}

async function finishReset(){
 if(!neonAuth&&(!supabase||!recovery))return;
 busy.value=true;
 try{
  if(neonAuth){
   const client=await neonAuth;
   try{
    const result=await client.signOut();
    if(result.error)throw result.error;
   }catch(reason){
    if((reason as {status?:number})?.status!==401)throw reason;
   }
  }else if(recovery&&supabase){
   const resetLogout=await recovery.auth.signOut();
   const localLogout=await supabase.auth.signOut({scope:'local'});
   if(resetLogout.error||localLogout.error)throw Error();
  }
  sessionStorage.setItem('shiyu-password-updated','1');
  location.replace('/');
 }catch{
  error.value='退出会话失败，请检查网络后重试。无需再次修改密码。';
 }finally{
  busy.value=false;
 }
}

async function submitNeon(){
 if(!neonAuth)return;
 const client=await neonAuth;
 const address=email.value.trim();
 if(mode.value==='forgot'){
  const result=await client.requestPasswordReset({email:address,redirectTo:location.origin+'/reset-password'});
  if(result.error)return neonFailure(result.error);
  notice.value=recoveryNotice;
 }else if(mode.value==='reset'){
  if(!resetToken)return invalidLink();
  const result=await client.resetPassword({token:resetToken,newPassword:password.value});
  if(result.error)return neonFailure(result.error);
  resetToken='';
  updated.value=true;
  password.value=confirmation.value='';
  await finishReset();
 }else{
  const credentials={email:address,password:password.value,callbackURL:location.origin+location.pathname};
  const signup=mode.value==='signup';
  const result=signup?await client.signUp.email({...credentials,name:'拾语用户'}):await client.signIn.email(credentials);
  if(result.error){error.value=failure(result.error);return;}
  switchMode('login');
  await refreshNeon();
  if(!user.value&&signup)notice.value='请查收确认邮件，完成验证后登录。';
  else if(!user.value&&!error.value)error.value='未能建立登录会话，请检查浏览器 Cookie 设置。';
 }
}

async function submit(){
 if(busy.value)return;
 error.value='';
 notice.value='';
 if(mode.value==='reset'&&password.value!==confirmation.value){
  error.value='两次输入的密码不一致。';
  return;
 }
 busy.value=true;
 try{
  if(neonAuth)return await submitNeon();
  if(!supabase)return;
  const redirectTo=location.origin+location.pathname;
  if(mode.value==='forgot'){
   const {error:sendError}=await supabase.auth.resetPasswordForEmail(email.value.trim(),{
    redirectTo:location.origin+'/reset-password'
   });
   if(sendError&&(!sendError.status||sendError.status>=500))error.value=failure(sendError);
   else notice.value=recoveryNotice;
   return;
  }
  if(mode.value==='reset'){
   if(!recovery||!user.value||!recoveryActive())return invalidLink();
   const {data:{session}}=await recovery.auth.getSession();
   if(!session?.expires_at||session.expires_at<=Date.now()/1000||session.user.id!==user.value.id)return invalidLink();
   const result=await recovery.auth.updateUser({password:password.value});
   if(result.error){
    if([401,403].includes(result.error.status??0)||result.error.code==='session_not_found')return invalidLink();
    error.value=failure(result.error);
    return;
   }
   updated.value=true;
   password.value='';
   confirmation.value='';
   await finishReset();
   return;
  }
  const credentials={email:email.value.trim(),password:password.value};
  const result=mode.value==='signup'
   ?await supabase.auth.signUp({...credentials,options:{emailRedirectTo:redirectTo}})
   :await supabase.auth.signInWithPassword(credentials);
  if(result.error)error.value=failure(result.error);
  else if(!result.data.session){
   switchMode('login');
   notice.value='请查收确认邮件，完成验证后登录。如果已有账号，可直接登录。';
  }
 }catch(e){
  if(neonAuth)return neonFailure(e);
  error.value="暂时无法连接登录服务，请检查网络后重试。";
 }finally{
  busy.value=false;
 }
}

function back(){
 if(resetting)location.replace('/');
 else switchMode('login');
}
</script>

<template>
 <Workspace v-if="!resetting&&user?.email" :key="user.id" :user-email="user.email"/>
 <div v-else class="welcome">
  <div class="intro">
   <div class="identity"><span class="brand-icon"><MessagesSquare :size="25"/></span>拾语</div>
   <p>在对话里，<br/>发现我们的故事。</p>
  </div>
  <section aria-labelledby="welcome-title" class="auth-card">
   <h1 id="welcome-title">{{updated?'密码已更新':screens[mode].title}}</h1>
   <p v-if="checking" role="status">正在验证登录状态…</p>
   <p v-else-if="!supabase&&!neonAuth" role="alert">登录服务尚未配置，请联系管理员。</p>
   <div v-else-if="updated">
    <p v-if="error" role="alert">{{error}}</p>
    <p v-else role="status">正在退出登录…</p>
    <button class="submit" :disabled="busy" @click="finishReset">退出并重新登录</button>
   </div>
   <form v-else @submit.prevent="submit">
    <p>{{screens[mode].hint}}</p>
    <template v-if="mode!=='reset'">
     <label for="login-email">邮箱</label>
     <input id="login-email" type="email" v-model.trim="email" autocomplete="username" placeholder="you@example.com" :disabled="busy" required/>
    </template>
    <p v-else>{{user?.email}}</p>
    <template v-if="mode!=='forgot'">
     <label for="login-password">{{mode==='reset'?'新密码':'密码'}}</label>
     <div class="secret">
      <input id="login-password" v-model="password" :type="reveal?'text':'password'" :autocomplete="mode==='login'?'current-password':'new-password'" :minlength="mode==='login'?1:8" :placeholder="mode==='login'?'请输入密码':'请设置至少 8 位密码'" :disabled="busy" required/>
      <button type="button" :aria-label="reveal?'隐藏密码':'显示密码'" @click="reveal=!reveal"><EyeOff v-if="reveal" :size="18"/><Eye v-else :size="18"/></button>
     </div>
     <button v-if="mode==='login'" type="button" class="forgot" :disabled="busy" @click="switchMode('forgot')">忘记密码？</button>
    </template>
    <template v-if="mode==='reset'">
     <label for="confirmation">确认新密码</label>
     <input id="confirmation" v-model="confirmation" :type="reveal?'text':'password'" autocomplete="new-password" minlength="8" :disabled="busy" required/>
    </template>
    <p v-if="error" role="alert">{{error}}</p>
    <p v-if="notice" role="status">{{notice}}</p>
    <button class="submit" :disabled="busy">{{busy?'请稍候…':screens[mode].action}}<ArrowRight :size="18"/></button>
    <div v-if="mode==='login'" class="switch">还没有账号？<button type="button" :disabled="busy" @click="switchMode('signup')">去注册</button></div>
    <div v-else class="switch"><button type="button" :disabled="busy" @click="back">返回登录</button></div>
   </form>
  </section>
 </div>
</template>
<style scoped>
.welcome{min-height:100vh;min-height:100dvh;display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,430px);align-items:center;gap:clamp(32px,6vw,88px);padding:calc(clamp(32px,6vh,64px) + var(--safe-top)) calc(clamp(24px,8vw,112px) + var(--safe-right)) calc(clamp(32px,6vh,64px) + var(--safe-bottom)) calc(clamp(24px,8vw,112px) + var(--safe-left));background:linear-gradient(180deg,rgba(18,14,34,.36),rgba(18,14,34,.64)),url('./assets/sunset.jpg') 25% center/cover #3a324f}
.intro{align-self:stretch;display:flex;flex-direction:column;justify-content:space-between;color:#fff;max-width:560px}
.identity{display:inline-flex;align-items:center;gap:12px;font-size:24px;letter-spacing:.08em;font-weight:700;text-shadow:0 2px 16px rgba(14,10,28,.3)}
.intro p{font-size:clamp(32px,3.8vw,56px);font-weight:650;line-height:1.35;letter-spacing:.02em;margin:0 0 6vh;text-shadow:0 4px 24px rgba(14,10,28,.35)}
.auth-card{color-scheme:light;color:#1d1c26;background:rgba(255,255,255,.86);backdrop-filter:saturate(180%) blur(28px);-webkit-backdrop-filter:saturate(180%) blur(28px);border:1px solid rgba(255,255,255,.72);border-radius:26px;box-shadow:0 24px 72px rgba(14,10,30,.28),inset 0 1px 0 rgba(255,255,255,.85);padding:clamp(28px,3.8vw,44px);overflow-wrap:anywhere}
:root[data-theme] .auth-card h1{color:#231d3b;font-size:26px;font-weight:700;letter-spacing:-.015em;margin:0}
.auth-card p,.switch{line-height:1.6;font-size:14px;color:#5c5770;margin:10px 0}
.auth-card [role=alert]{color:#b42848;background:rgba(214,59,92,.1);padding:10px 12px;border-radius:10px}
.auth-card [role=status]{color:#4d38a3;background:rgba(109,85,207,.1);padding:10px 12px;border-radius:10px}
label{display:block;font-weight:600;font-size:13px;color:#35304a;margin:20px 0 8px}
input{display:block;width:100%;padding:13px 14px;border-radius:12px;border:1px solid rgba(45,39,74,.16);background:rgba(255,255,255,.92);color:#1d1c26;font-size:16px;transition:border-color .18s,box-shadow .18s}
input:focus{border-color:#6d55cf;box-shadow:0 0 0 3px rgba(109,85,207,.16);outline:none}
.secret{position:relative}
.secret input{padding-right:48px}
.secret button{position:absolute;right:0;top:0;height:100%;width:46px;background:none;color:#6c6684;display:grid;place-items:center}
.submit{display:flex;align-items:center;justify-content:center;gap:8px;margin:24px 0 10px;width:100%;min-height:48px;border-radius:999px;background:#6d55cf;color:#fff;font-size:15px;font-weight:600;box-shadow:0 6px 18px rgba(109,85,207,.28)}
.submit:hover:not(:disabled){filter:brightness(1.06)}
.forgot{display:block;margin:8px 0 -10px auto;padding:6px 2px;background:none;color:#5840b5;font-size:13px;font-weight:500}
.switch{text-align:center;margin:14px 0 0}
.switch button{background:none;color:#5840b5;font-weight:650;padding:10px 6px}
@media(max-width:820px){
 .welcome{grid-template-columns:minmax(0,420px);justify-content:center;align-content:center;gap:24px;padding:calc(32px + var(--safe-top)) 18px calc(32px + var(--safe-bottom))}
 .intro{align-self:auto}
 .intro p{display:none}
 .auth-card{padding:28px 22px;border-radius:22px}
 .identity{justify-content:center}
}
</style>

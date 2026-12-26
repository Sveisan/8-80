/* global document, localStorage, matchMedia, fetch, setInterval, clearInterval */
const $=s=>document.querySelector(s),modal=$('dialog'),inside=$('#inside')
let no=false,t,choice
try{no=localStorage.getItem('lang')==='no'}catch{/* Language choice stays in memory when storage is unavailable. */}
const tr=(en,nb)=>no?nb:en
const products=['Your Year Ahead','Your Extraordinary Self','Unblock','8&80']
const arrow='<svg><use href="#arrow"/></svg>'
const cta=(action,label)=>'<button class="primary" data-action="'+action+'">'+label+arrow+'</button>'

const modules=[
 [3,'A regular call with someone who remembers what you set out to do and asks how it went.','En fast samtale med en som husker hva du bestemte deg for, og spør hvordan det gikk.'],
 [2,'Revisit a moment you held back. Find the thought that stopped you and try another way through.','Gå tilbake til et øyeblikk da du holdt igjen. Finn tanken som stoppet deg, og prøv en annen vei.'],
 [1,'Imagine what you could achieve if you spent ten years doing what you do best.','Se for deg hva du kan få til om du bruker ti år på det du er aller best til.']
]
function render(){
 t={
  nav:tr('Coming later','Kommer senere'),story:tr('Our story','Historien vår'),calls:tr('My calls','Mine samtaler'),
  above:tr('Your Year Ahead · Free and open now','Your Year Ahead · Gratis og åpent nå'),
  title:tr('What would make','Hva vil gjøre'),future:tr('2027 your year?','2027 til ditt år?'),
  lead:tr('Imagine it’s December 2027. Tell the story of what you finally dared to do and get a letter from your future self.','Tenk deg at det er desember 2027. Fortell om det du endelig våget å gjøre, og få et brev fra deg selv ett år frem i tid.'),
  start:tr('Start Your Year Ahead','Start samtalen'),
  why:tr('Why eight and eighty?','Hvorfor åtte og åtti?'),whyText:tr('At eight, what did you want to be before anyone told you how hard it was? At eighty, what would you regret never trying?','Hva ville du bli da du var åtte, før noen fortalte deg hvor vanskelig det var? Når du er åtti, hva vil du angre på at du aldri prøvde?'),privacy:tr('Privacy','Personvern'),top:tr('Back to top ↑','Til toppen ↑'),join:tr('Join the waitlist','Sett meg på venteliste')
 }
 document.documentElement.lang=no?'nb':'en'
 document.querySelectorAll('[data-t]').forEach(e=>e.textContent=t[e.dataset.t])
 $('.close').ariaLabel=tr('Close','Lukk');$('#menu').ariaLabel=tr('Menu','Meny')

 $('.modules').innerHTML=modules.map(([id,en,nb])=>'<div class="module">'+icon(id)+'<h3>'+products[id]+'</h3><p>'+tr(en,nb)+'</p><button data-action="join" data-product="'+id+'">'+t.join+'</button></div>').join('')
 motion()
 loadVoices()
}
function show(label,title,content){
 inside.innerHTML='<div class="eyebrow">'+label+'</div><h2 tabindex="-1" id="modalTitle">'+title+'</h2>'+content
 if(!modal.open)modal.showModal()
 $('#modalTitle').focus({preventScroll:true});modal.scrollTop=0
}
const privacyText=()=>'<p>'+tr('Your Year Ahead is guided by AI.','Your Year Ahead ledes av KI.')+'</p><p>'+tr('For early access, Nerd Valley AS keeps your email address, the experience you chose, your language and signup time until you’re invited or leave the list. To ask for access or deletion, contact','For tidlig tilgang lagrer Nerd Valley AS e-postadresse, valgt opplevelse, språk og tidspunkt til du inviteres eller melder deg av. For innsyn eller sletting kontakt')+' <a href="mailto:hei@8and80.me">hei@8and80.me</a>.</p>'
function join(){
 show(tr('Early access','Tidlig tilgang'),products[choice],'<form id="signup"><label>'+tr('Email','E-post')+'<input name="email" autocomplete="email" type="email" required maxlength="254"></label><p role="alert"></p><button class="primary">'+t.join+arrow+'</button></form><details class="signup-privacy"><summary>'+t.privacy+'</summary>'+privacyText()+'</details>')
 $('#signup').onsubmit=async e=>{
  e.preventDefault();const form=e.target,b=form.querySelector('button'),name=products[choice];b.disabled=true
  try{
   const res=await fetch('/api/waitlist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({product:choice,email:form.email.value.trim(),lang:no?'no':'en'})})
   if(!res.ok||!(await res.json()).saved)throw Error()
   if(!form.isConnected||!modal.open)return
   show(name,tr('You’re on the list.','Du står på listen.'),'<p>'+tr('We’ll email you when a place opens.','Du får en e-post når det blir plass.')+'</p>'+cta('close',tr('Done','Ferdig')))
  }catch{b.disabled=false;form.querySelector('[role=alert]').textContent=tr('Couldn’t save your email. Check the address and try again.','Kunne ikke lagre e-postadressen. Kontroller den og prøv igjen.')}
 }
}
let paused=matchMedia('(prefers-reduced-motion: reduce)').matches
function motion(){
 scheduleVoice()

 document.documentElement.classList.toggle('paused',paused)
 const s=$('.orbit');if(paused)s.pauseAnimations();else s.unpauseAnimations()
 $('.motion').textContent=paused?'▷':'Ⅱ';$('.motion').ariaLabel=paused?tr('Play animation','Spill av animasjon'):tr('Pause animation','Sett animasjon på pause')
}
function menu(open){$('nav').classList.toggle('shown',open);$('#menu').ariaExpanded=String(open);$('#menu').textContent=open?'×':'☰'}
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)})
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-action]'),a=b?.dataset.action
 if(a!=='menu')menu(false)
 if(e.target===modal)modal.close()
 if(!a)return
 const actions={
  close:()=>modal.close(),menu:()=>menu(!$('nav').classList.contains('shown')),
  lang:()=>{no=!no;try{localStorage.setItem('lang',no?'no':'en')}catch{/* Language choice stays in memory when storage is unavailable. */}render()},
  join:()=>{choice=Number(b.dataset.product);join()},
  motion:()=>{paused=!paused;motion()},privacy:()=>show('8 & 80',t.privacy,privacyText())
 }
 actions[a]?.()
})
const dots=$('#dust')
let seed=80;const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
for(let i=0;i<195;i++){
 const p=$('#trail').getPointAtLength(rand()*$('#trail').getTotalLength()),r=.35+rand()**4*1.9
 dots.insertAdjacentHTML('beforeend','<circle fill="#ffe3ad" opacity="'+(.3+rand()*.65)+'" cx="'+(p.x+(rand()-.5)*60)+'" cy="'+(p.y+(rand()-.5)*75)+'" r="'+r+'"/>')
}
function icon(i){
 const d=[
 'M4 26H36M11 26a9 9 0 0118 0M20 6v6M5 14l5 4M35 14l-5 4M11 31h18M17 35h6',
 'M20 2Q21 18 35 20Q21 22 20 38Q19 22 5 20Q19 18 20 2ZM29 9h7M32.5 5.5v7',
 'M4 30C31 30 29 6 17 9S6 32 23 30Q32 29 36 15M30 17l6-2 1 6',
 'M20 20C0-7-3 47 20 20S42 47 20 20Z'
 ][i]
 return '<svg viewBox="0 0 40 40" aria-hidden="true"><path stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" stroke-linecap="round" d="'+d+'"/></svg>'
}
// The feed contains only reviewed, consented quotes. An empty feed leaves the hero untouched.
let request=0,rotation,quotes=[],position=0
const voices=$('.voices'),sentence=$('.voices blockquote')
function scheduleVoice(){
 clearInterval(rotation)
 if(paused||document.hidden||quotes.length<2)return
 rotation=setInterval(()=>{
  position=(position+1)%quotes.length
  sentence.textContent='“'+quotes[position]+'”'
  sentence.animate([{opacity:0},{opacity:1}],650)
 },8000)
}
async function loadVoices(){
 const current=++request
 quotes=[];position=0;voices.hidden=true;sentence.textContent=''
 scheduleVoice()
 try{
  const response=await fetch('https://year.8and80.me/voices/'+(no?'no':'en'),{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
  if(!response.ok)return
  const items=await response.json()
  if(current!==request||!Array.isArray(items))return
  quotes=[...new Set(items.filter(v=>typeof v==='string'&&v.trim()&&v.length<=160))]
  if(!quotes.length)return
  $('.voices figcaption').textContent=tr('In their own words','Med egne ord')
  sentence.textContent='“'+quotes[0]+'”'
  voices.hidden=false
  scheduleVoice()
 }catch{/* The homepage works independently of the quote feed. */}
}
document.addEventListener('visibilitychange',()=>document.hidden?scheduleVoice():loadVoices())
render()

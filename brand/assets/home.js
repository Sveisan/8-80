/* global document, localStorage, navigator, location, matchMedia, clearInterval, setInterval, performance, fetch */
const $=s=>document.querySelector(s),modal=$('dialog'),inside=$('#inside')
let no=(localStorage.getItem('lang')||navigator.language).match(/^(nb|nn|no)/i),t,part=0,choice=0
const tr=(en,nb)=>no?nb:en
const products=['Your Year Ahead','Your Extraordinary Self','Unblock','8&80']
const arrow='<svg><use href="#arrow"/></svg>'
const cta=(action,label)=>'<button class="primary" data-action="'+action+'">'+label+arrow+'</button>'
const link=(action,label)=>'<button class="how" data-action="'+action+'">'+label+'</button>'
function render(){
 t={year:products[0],nav:tr('Experiences','Opplevelser'),story:tr('Our story','Historien vår'),calls:tr('My calls','Mine samtaler'),above:tr('8 & 80','8 & 80'),title:tr(questionsEN[0][0],'Hvor langt'),future:tr(questionsEN[0][1],'kan du nå?'),lead:tr('Somewhere between the life you live and the life you dream about are answers worth finding','Hva ville du satset alt på hvis du visste at du hadde en sjanse? Finn ut hva som skal til.'),start:tr('Where do I start?','Hvor begynner jeg?'),invited:tr('Start Your Year Ahead','Start Your Year Ahead'),open:tr('Read a sample letter','Les et eksempelbrev'),explore:tr('Explore four experiences','Se de fire opplevelsene'),choose:tr('How big is your dream?','Hva er din største drøm?'),bridge:tr('Pick an ambition. See how each conversation takes it further.','Velg en ambisjon. Se hvordan du kan jobbe med den i fire ulike samtaler.'),why:tr('Why eight and eighty?','Hvorfor åtte og åtti?'),whyText:tr('At eight, what did you want to be before anyone told you how hard it was? At eighty, what would you regret never trying?','Hva ville du bli da du var åtte, før noen fortalte deg hvor vanskelig det var? Når du er åtti, hva vil du angre på at du aldri prøvde?'),privacy:tr('Privacy','Personvern'),top:tr('Back to top ↑','Til toppen ↑'),join:tr('Join the waitlist','Sett meg på venteliste'),next:tr('Keep reading','Les videre'),back:tr('Back','Tilbake')}
 questionIndex=0
 document.documentElement.lang=no?'nb':'en'
 document.querySelectorAll('[data-t]').forEach(e=>e.textContent=t[e.dataset.t])
 $('.close').ariaLabel=tr('Close','Lukk');$('#menu').ariaLabel=tr('Menu','Meny')
 $('#stars').innerHTML=products.map((name,i)=>'<button class="star" data-action="select" data-index="'+i+'">'+icon(i)+'<span>'+name+'</span></button>').join('')
 update()
 motion()
}
let timer,playing=false,remaining=0,stamp
function stop(){clearInterval(timer);playing=false}
modal.addEventListener('close',()=>{if(!modal.open){stop();inside.replaceChildren()}})
function play(){
 const control=$('#play')
 if(!control)return
 if(playing){
  stop()
  control.textContent=tr('Resume','Fortsett')
  return
 }
 playing=true
 stamp=performance.now()
 timer=setInterval(()=>{
  const now=performance.now()
  if(!document.hidden)remaining-=now-stamp
  stamp=now
  if(remaining<=0){
   stop()
   if(part<3){part++;letter();play()}
   else control.hidden=true
   return
  }
  const secs=Math.ceil(remaining/1000)+(3-part)*22.5
  control.textContent=tr('Pause','Pause')+' · '+Math.floor(secs/60)+':'+String(Math.floor(secs%60)).padStart(2,'0')
 },200)
}
function show(label,title,content,paper=false){
 stop()
 modal.classList.toggle('paper',paper)
 inside.innerHTML='<div class="eyebrow">'+label+'</div><h2 tabindex="-1" id="modalTitle">'+title+'</h2>'+content
 if(!modal.open)modal.showModal()
 $('#modalTitle').focus({preventScroll:true});modal.scrollTop=0
}
function letter(){
 remaining=22500
 const paragraphs=no?[
 ["Kjære meg,", "I går kveld sto vi på brygga og slo av lyset i verkstedet. Så dro vi ut støpselet.", "Maja så på meg. «Nå får vi se om du har rett.»"],
 ["Du husker den gule bøya?", "Den vi tegnet på baksiden av en fergebillett. Den som skulle gjøre bølger til strøm.", "Den første sank. Den andre holdt i fire timer. I går lå nummer sju der ute i mørket."],
 ["Så slo Maja på lyset igjen.", "Gjennom vinduet så jeg kaffetrakteren, de våte vottene på ovnen og alle de seks forsøkene våre på gulvet.", "I elleve minutter gikk hele verkstedet på bølgene fra fjorden."],
 ["Elleve minutter.", "Vi vil gi en hel øy strøm. Akkurat nå er jeg mest stolt av at du gikk bort til Maja på ferga i januar og spurte om hun hadde en penn.", "Ta vare på billetten.", "Hilsen deg i desember 2027."]
 ]:[
 ["Dear me,", "Last night we stood on the pier and switched off the workshop lights. Then we unplugged the mains.", "Maya looked at me. “Let’s see if you were right.”"],
 ["Remember the yellow buoy?", "The one we sketched on the back of a ferry ticket. The one that was going to turn waves into electricity.", "The first one sank. The second lasted four hours. Last night, number seven was out there in the dark."],
 ["Maya flipped the switch.", "Through the window I could see the coffee maker, our wet mittens on the radiator and six failed attempts lying on the floor.", "For eleven minutes, the whole workshop ran on waves from the fjord."],
 ["Eleven minutes.", "We want to power an entire island. Right now I’m proudest of you for walking up to Maya on that ferry in January and asking if she had a pen.", "Keep the ticket.", "Love, you in December 2027."]
 ]
 const [heading,...body]=paragraphs[part]
 show(tr('A sample letter · December 2027','Et eksempelbrev · Desember 2027'),heading,body.map(p=>'<p>'+p+'</p>').join('')+'<div class="bar">'+paragraphs.map((_,i)=>'<span class="'+(i<=part?'read':'')+'"></span>').join('')+'</div><div class="row">'+link(part?'prev':'close',part?t.back:tr('Close','Lukk'))+ '<button id="play" data-action="play">'+tr('▷ Auto-turn pages','▷ Bla automatisk')+' · '+['1:30','1:08','0:45','0:23'][part]+'</button><small>'+(part+1)+' / 4</small></div>'+cta(part===3?'how':'next',part===3?tr('How it works','Slik foregår det'):t.next)+(part===3?link('explore',t.explore):''),true)
}
const how=()=>show(products[0],tr('It’s December 2027.','Det er desember 2027.'),tr('<p>What happened this year that once felt impossible? Walk back from that moment to the decisions that got you there. Leave with a plan for 2027 and a letter from your future self.</p>','<p>Hva fikk du til i år som en gang virket umulig? Gå tilbake fra det øyeblikket til valgene som tok deg dit. Du sitter igjen med en plan for 2027 og et brev fra deg selv.</p>')+cta('begin',t.invited))
const privacyText=()=>'<p>'+tr('The examples are fictional. The conversations are guided by AI. You can explore the examples without sharing personal details.','Eksemplene er oppdiktet. Samtalene ledes av KI. Du trenger ikke oppgi noe om deg selv for å se eksemplene.')+'</p><p>'+tr('For early access, Nerd Valley AS keeps your email address, the experience you chose, your language and signup time until you’re invited or leave the list. To ask for access or deletion, contact','For tidlig tilgang lagrer Nerd Valley AS e-postadresse, valgt opplevelse, språk og tidspunkt til du inviteres eller melder deg av. For innsyn eller sletting kontakt')+' <a href="mailto:hei@8and80.me">hei@8and80.me</a>.</p>'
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
const questionsEN=[
 ['Who would you be','without your limits?'],
 ['What if you’re','aiming too low?'],
 ['How extraordinary','could your life be?'],
 ['Who could','you become?']
]
let questionIndex=0,questionTimer,fade
function rotateQuestions(){
 clearInterval(questionTimer)
 fade?.cancel()
 if(no||paused||document.hidden)return
 const heading=$('.hero h1')
 questionTimer=setInterval(()=>{
  fade=heading.animate([{opacity:1},{opacity:0}],{duration:300,fill:'forwards'})
  fade.onfinish=()=>{
   questionIndex=(questionIndex+1)%questionsEN.length
   const [first,last]=questionsEN[questionIndex]
   heading.querySelector('span').textContent=first
   heading.querySelector('i').textContent=last
   fade.cancel()
   fade=heading.animate([{opacity:0},{opacity:1}],450)
  }
 },6000)
}
document.addEventListener('visibilitychange',rotateQuestions)
function motion(){
 rotateQuestions()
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
 const actions={choose:()=>select(0),select:()=>select(+b.dataset.index),topic:()=>{topic=+b.dataset.index;update();$('#topics button[aria-pressed=true]').focus({preventScroll:true})},path:()=>{selected=+b.dataset.index;update();$('#paths button[aria-pressed=true]').focus({preventScroll:true})},forward:()=>advance(),play,explore:()=>{modal.close();location.hash='explore'},close:()=>modal.close(),menu:()=>menu(!$('nav').classList.contains('shown')),lang:()=>{no=!no;localStorage.setItem('lang',no?'no':'en');render()},read:()=>{part=0;letter()},next:()=>{part++;letter()},prev:()=>{part--;letter()},how,begin:()=>location.assign('https://year.8and80.me/'),join:()=>{choice=Number(b.dataset.product||0);join()},motion:()=>{paused=!paused;motion()},story:()=>show('8 & 80',t.why,'<p>'+t.whyText+'</p><p>'+tr('At eight, you built a rocket out of cardboard. Today you could design the engine, lead the mission or fly it. Which part of that dream still belongs to you?','Da du var åtte, bygde du en rakett av papp. I dag kunne du konstruert motoren, ledet oppdraget eller fløyet selv. Hvilken del av drømmen er fortsatt din?')+'</p>'+cta('explore',t.explore)),privacy:()=>show('8 & 80',t.privacy,privacyText())}
 actions[a]?.()
})
const dots=$('#dust')
let seed=80;const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
for(let i=0;i<195;i++){
 const p=$('#trail').getPointAtLength(rand()*$('#trail').getTotalLength()),r=.35+rand()**4*1.9
 dots.insertAdjacentHTML('beforeend','<circle fill="#ffe3ad" opacity="'+(.3+rand()*.65)+'" cx="'+(p.x+(rand()-.5)*60)+'" cy="'+(p.y+(rand()-.5)*75)+'" r="'+r+'"/>')
}
let selected=0,topic=0
function icon(i){
 const d=[
 'M4 26H36M11 26a9 9 0 0118 0M20 6v6M5 14l5 4M35 14l-5 4M11 31h18M17 35h6',
 'M20 2Q21 18 35 20Q21 22 20 38Q19 22 5 20Q19 18 20 2ZM29 9h7M32.5 5.5v7',
 'M4 30C31 30 29 6 17 9S6 32 23 30Q32 29 36 15M30 17l6-2 1 6',
 'M20 20C0-7-3 47 20 20S42 47 20 20Z'
 ][i]
 return '<svg viewBox="0 0 40 40" aria-hidden="true"><path stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" stroke-linecap="round" d="'+d+'"/></svg>'
}
function select(i){
 selected=i;update()
 $('#topics').scrollIntoView({block:'start'})
 $('#paths button[aria-pressed=true]').focus({preventScroll:true})
}
function advance(){
 selected=(selected+1)%4
 update()
 $('#paths').scrollIntoView({block:'start'})
 $('#paths button[aria-pressed=true]').focus({preventScroll:true})
}
function update(){
 const names=no?['Bygg et globalt selskap','Slå en verdensrekord','Bli astronaut']:['Build a global company','Break a world record','Become an astronaut']
 const questions=(no?[
 ["Det er desember 2027. For første gang lyser verkstedet med strøm fra bølgene. Hvem står ved siden av deg på brygga?", "Du ser energi der andre ser uvær. Om ti år får en million hjem strøm fra havet. Hva fant du ut som de store kraftselskapene overså?", "Hvorfor må du ha en doktorgrad før du tør å vise tegningen til en ingeniør?", "Du skulle be verftet om å få teste prototypen. Hva svarte de?"],
 ["Du har akkurat slått din egen rekord på 1 500 meter. Hva gjorde du annerledes i år?", "Du tar alltid igjen de andre på siste runde. Hva om du la opp hele løpet slik at den spurten kunne gi deg verdensrekorden?", "Når begynte du å si at du satser for moro skyld? Hvem er du redd skal høre hvor mye du vil dette?", "Du ville be treneren om en plan for å nå VM. Hvordan gikk praten?"],
 ["I desember søker du om å bli astronaut. Hva kan du skrive om deg selv nå som du ikke kunne i januar?", "Når alle snakker i munnen på hverandre, er det du som får folk til å lytte. Hva om det er derfor de velger deg til å lede den første ferden til Mars?", "Hvem lærte deg å le litt når du sier at du vil bli astronaut?", "Du ville finne ut hvilke krav du allerede oppfyller. Hvilket krav vil du ta tak i først?"]
 ]:[
 ["It’s December 2027. For the first time, waves are powering your workshop. Who’s standing beside you on the pier?", "You see energy where others see a storm. Ten years from now, a million homes run on your wave technology. What did you spot that the big utilities missed?", "Why do you need a PhD before you can show an engineer your sketch?", "You were going to ask the shipyard to let you test your prototype. What did they say?"],
 ["You just ran the fastest 1,500 metres of your life. What did you change this year?", "You always catch people on the last lap. How would you run the first three if you knew your kick could break the world record?", "When did you start saying you run for fun? Who are you afraid to tell how badly you want this?", "You wanted to ask your coach for a plan to qualify for the world championships. How did that conversation go?"],
 ["It’s December and you’re applying to be an astronaut. What can you put on your application that you couldn’t in January?", "When everyone talks at once, you get them listening to each other. What if that’s why they pick you to command the first mission to Mars?", "Who taught you to laugh a little when you say you want to be an astronaut?", "You were going to check which requirements you already meet. Which gap do you want to close first?"]
 ])[topic]
 const roles=no?['Hva vil jeg huske?','Hvor langt kan jeg nå?','Hva vil jeg bli fri fra?','Hvordan gikk det?']:['What will I remember?','How far could I go?','What can I let go of?','How did it go?']
 const descriptions=no?[
 "Velg det store gjennombruddet du vil huske fra 2027. Jobb deg bakover til det første valget du må ta i januar.",
 "Det du tar for gitt ved deg selv, kan være det du er aller best på. Oppdag hva det er, se hvor langt det kan ta deg på ti år, og finn ut hvor du begynner.",
 'Bli fri fra det som holder deg igjen. Finn den gamle regelen du fortsatt følger, prøv den mot det du vet i dag, og velg én ting du vil gjøre annerledes.',
 'En fast telefon hver uke. Samtalen fortsetter der du slapp, også de ukene du ikke fikk gjort det du hadde tenkt. Sammen finner dere ut hva som passer nå.'
 ]:[
 "Choose the breakthrough you want to remember from 2027. Work backwards to the first decision you’ll make in January.",
 "What comes so naturally to you that you barely count it as a talent? Discover what sets you apart, picture where it could take you in ten years and work out how to get there.",
 'Let go of what’s holding you back. Find the old rule you still live by, test it against what you know today, and choose one thing you’ll do differently.',
 'Every week, the phone rings. You pick up where you left off. If the week went sideways, you can talk about what happened and choose a smaller step.'
 ]
 const buttons=(action,items,n)=>items.map((v,i)=>'<button data-action="'+action+'" data-index="'+i+'" aria-pressed="'+(n===i)+'">'+v+'</button>').join('')
 $('#topics').innerHTML=buttons('topic',names,topic)
 $('#paths').innerHTML=buttons('path',products.map((name,i)=>icon(i)+'<span>'+name+'<small>'+roles[i]+'</small></span>'),selected)
 const i=selected
 const connections=(no?[
 ["Hvor mange hjem kan du gi strøm?", "Hva holder deg fra å vise fram ideen?", "Hvordan gikk det med verftet?", "Hva vil du ha bygget om et år?"],
 ["Hvor rask kan du bli?", "Tør du å si målet høyt?", "Hvem følger opp etter praten med treneren?", "Hva skal klokka vise om et år?"],
 ["Kunne du ledet en ferd til Mars?", "Hvorfor ler du bort drømmen?", "Hvem følger opp søknaden?", "Hva vil du kunne om et år?"]
 ]:[
 ["How many homes could you power?", "What keeps you from sharing your idea?", "How did it go at the shipyard?", "What will you have built a year from now?"],
 ["How fast could you be?", "Can you say your goal out loud?", "Who checks in after you talk to your coach?", "What will the clock say a year from now?"],
 ["Could you lead a mission to Mars?", "Why do you laugh off the dream?", "Who checks in about your application?", "What will you know how to do in a year?"]
 ])[topic]
 $('#detail').innerHTML='<div class="scene"><img src="/brand/'+['year','self','unblock','partner'][i]+'.jpg'+(i<2?'?v=3964d7a':'')+'" alt=""></div><div class="answer" aria-live="polite"><div class="eyebrow">'+products[i]+'</div><blockquote>“'+questions[i]+'”</blockquote><p>'+descriptions[i]+'</p><div class="options">'+(i===0?cta('how',tr('How it works','Slik foregår det'))+link('read',t.open):'<button class="primary" data-action="join" data-product="'+i+'">'+t.join+arrow+'</button>')+'</div></div><button id="connection" data-action="forward"><span>'+connections[i]+'</span><strong>'+products[(i+1)%4]+arrow+'</strong></button>'
}
render()

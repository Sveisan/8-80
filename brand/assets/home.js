/* global document, localStorage, navigator, location, matchMedia, clearInterval, setInterval, performance, fetch */
const $=s=>document.querySelector(s),modal=$('dialog'),inside=$('#inside')
let no=(localStorage.getItem('lang')||navigator.language).match(/^(nb|nn|no)/i),t,part=0,choice=0
const tr=(en,nb)=>no?nb:en
const products=['Your Year Ahead','Your Extraordinary Self','Unblock','8&80']
const arrow='<svg><use href="#arrow"/></svg>'
const cta=(action,label)=>'<button class="primary" data-action="'+action+'">'+label+arrow+'</button>'
const link=(action,label)=>'<button class="how" data-action="'+action+'">'+label+'</button>'
function render(){
 t={year:products[0],nav:tr('Experiences','Opplevelser'),story:tr('Our story','Historien vår'),calls:tr('My calls','Mine samtaler'),above:tr('A little time for yourself','Litt tid til deg selv'),title:tr('What do you','Hva savner du'),future:tr('miss doing?','å gjøre?'),lead:tr('Playing guitar until your fingers hurt. Having friends over on a Thursday. What would it take to do it again?','Spille gitar til du blir øm i fingrene. Ha venner på middag en helt vanlig torsdag. Hva skal til for å gjøre det igjen?'),start:tr('Where do I start?','Hvor begynner jeg?'),invited:tr('I have an invite','Jeg er invitert'),open:tr('Read a sample letter','Les et eksempelbrev'),explore:tr('Find your way in','Finn din inngang'),choose:tr('What keeps getting put off?','Hva utsetter du stadig?'),bridge:tr('Choose something you’d like to make time for. Then try the four questions.','Velg et eksempel og prøv de fire spørsmålene.'),why:tr('Why eight and eighty?','Hvorfor åtte og åtti?'),whyText:tr('At eight, what made you lose track of time? At eighty, who will you be glad you spent it with?','Hva fikk deg til å glemme tiden da du var åtte? Når du er åtti, hvem er du glad for at du brukte den sammen med?'),privacy:tr('Privacy','Personvern'),top:tr('Back to top ↑','Til toppen ↑'),join:tr('Join the waitlist','Sett meg på venteliste'),access:tr('I have an invitation','Jeg har en invitasjon'),next:tr('Keep reading','Les videre'),back:tr('Back','Tilbake')}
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
 ['Kjære meg,','Du husker kanskje den torsdagen da du sto i gangen med mobilen i hånda. Om et kvarter skulle seks mennesker komme til middag. Du hadde glemt å handle.','Du hadde allerede skrevet «Kan vi ta det neste uke?» da det ringte på.'],
 ['Det var søsteren din.','Hun hadde med seg to brød og kom tidlig fordi hun hadde lyst til å sitte litt på kjøkkenet med deg før de andre kom.','Dere lagde ostesmørbrød. Den kvelden ble alle til over midnatt.'],
 ['I går skjedde det igjen.','Jeg kom hjem litt over seks. Det lyste allerede i vinduene. Hun sto ved benken og skar opp purre. «Du», sa hun, «hvor har vi lagt stavmikseren?»','Vi.','Det var det lille ordet jeg ville fortelle deg om. Hun har begynt å si vi om det som finnes på kjøkkenet mitt.'],
 ['Takk for at du åpnet døra.','Det er jeg aller mest glad for i år. At vi sluttet å vente til alt var på stell før vi ba folk komme inn.','Med kjærlighet,','deg, ett år senere.']
 ]:[
 ['Dear me,','Do you remember that Thursday in February? You were standing in the hallway, phone in hand. Six people were due for dinner in fifteen minutes. You’d forgotten to buy groceries.','You’d already typed “Can we do next week instead?” when the doorbell rang.'],
 ['It was your sister.','She’d brought two loaves of bread. She came early because she wanted a little time with you in the kitchen before everyone else arrived.','You made grilled cheese. Nobody went home until after midnight.'],
 ['Last night, I came home late.','The lights were already on. She was at the counter slicing leeks. “Hey,” she said, “where do we keep the hand blender?”','We.','That’s the little word I wanted to tell you about. She’s started saying “we” about the things in my kitchen.'],
 ['Thank you for opening the door.','That’s what I’m happiest about this year. We stopped waiting for everything to be perfect before we invited people in.','With love,','you, a year from now.']
 ]
 const [heading,...body]=paragraphs[part]
 show(tr('A sample letter · December 2027','Et eksempelbrev · Desember 2027'),heading,body.map(p=>'<p>'+p+'</p>').join('')+'<div class="bar">'+paragraphs.map((_,i)=>'<span class="'+(i<=part?'read':'')+'"></span>').join('')+'</div><div class="row">'+link(part?'prev':'close',part?t.back:tr('Close','Lukk'))+ '<button id="play" data-action="play">'+tr('▷ Auto-turn pages','▷ Bla automatisk')+' · '+['1:30','1:08','0:45','0:23'][part]+'</button><small>'+(part+1)+' / 4</small></div>'+cta(part===3?'how':'next',part===3?tr('How it works','Slik foregår det'):t.next)+(part===3?link('explore',t.explore):''),true)
}
const how=()=>show(products[0],tr('It’s December 2027.','Det er desember 2027.'),tr('<p>Think of a day you’d love to have had. Where did you wake up? Who was there? What did you finally say yes to?</p><p>As you talk, you’ll start to see what made that day possible. You can keep the details in a letter from your future self.</p><p>For now, you’ll need an invitation.</p>','<p>Tenk på en dag du gjerne skulle ha opplevd. Hvor våknet du? Hvem var der? Hva sa du endelig ja til?</p><p>Mens du forteller, ser du hva som skulle til for at dagen ble sånn. Du kan ta vare på den i et brev fra deg selv.</p><p>Foreløpig trenger du en invitasjon.</p>')+cta('join',t.join)+link('invite',t.access))
function join(){
 show(tr('Early access','Tidlig tilgang'),products[choice],'<p>'+tr('Leave your email for an invitation when a place opens.','Legg igjen e-postadressen din for å få en invitasjon når det blir plass.')+' '+tr('An AI guide leads the conversation.','Du snakker med en KI-guide.')+'</p><form id="signup"><label>'+tr('Email address','E-postadresse')+'<input name="email" autocomplete="email" type="email" required maxlength="254" placeholder="you@example.com"></label><small>'+tr('Nerd Valley AS saves your email and language for this list only. To leave, email ','Nerd Valley AS lagrer e-post og språk kun for denne listen. For å melde deg av, skriv til ')+'<a href="mailto:hei@8and80.me">hei@8and80.me</a>.</small><p role="alert"></p><button class="primary">'+t.join+arrow+'</button></form>')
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
function invite(){
 show(products[0],t.access,'<form id="invite"><label>'+tr('Paste your invitation link','Lim inn invitasjonslenken din')+'<input type="url" required autocomplete="off" spellcheck="false" placeholder="https://year.8and80.me/i/…"></label><p role="alert"></p><button class="primary">'+tr('Begin','Start')+arrow+'</button></form>')
 $('#invite').onsubmit=e=>{e.preventDefault();let url=e.target.querySelector('input').value.trim()
 if(/^https:\/\/year\.8and80\.me\/i\/[A-Za-z0-9_-]{8,40}$/.test(url))location.assign(url)
 else e.target.querySelector('[role=alert]').textContent=tr('Check your original invitation link.','Kontroller den opprinnelige lenken din.')}
}
let paused=matchMedia('(prefers-reduced-motion: reduce)').matches
function motion(){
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
 const actions={choose:()=>select(0),select:()=>select(+b.dataset.index),topic:()=>{topic=+b.dataset.index;update();$('#topics button[aria-pressed=true]').focus({preventScroll:true})},path:()=>{selected=+b.dataset.index;update();$('#paths button[aria-pressed=true]').focus({preventScroll:true})},forward:()=>advance(),play,explore:()=>{modal.close();location.hash='explore'},close:()=>modal.close(),menu:()=>menu(!$('nav').classList.contains('shown')),lang:()=>{no=!no;localStorage.setItem('lang',no?'no':'en');render()},read:()=>{part=0;letter()},next:()=>{part++;letter()},prev:()=>{part--;letter()},how,invite,join:()=>{choice=Number(b.dataset.product||0);join()},motion:()=>{paused=!paused;motion()},story:()=>show('8 & 80',t.why,'<p>'+t.whyText+'</p><p>'+tr('Maybe the answer to both questions is your sister. You used to play together for hours. Now you send each other photos of your kids. What are you both doing on Thursday?','Kanskje du tenker på søsteren din begge gangene. Før kunne dere leke i timevis. Nå sender dere hverandre bilder av barna. Hva skal dere på torsdag?')+'</p>'+cta('explore',t.explore)),privacy:()=>show('8 & 80',t.privacy,'<p>'+tr('The examples are fictional. The conversations are guided by AI. You can explore the examples without sharing personal details. Your language choice stays in this browser.','Eksemplene er oppdiktet. Samtalene ledes av KI. Du trenger ikke oppgi noe om deg selv for å se eksemplene. Språkvalget blir i nettleseren.')+'</p><p>'+tr('For early access, Nerd Valley AS keeps your email address, the experience you chose, your language and signup time until you’re invited or leave the list. To ask for access or deletion, contact','For tidlig tilgang lagrer Nerd Valley AS e-postadresse, valgt opplevelse, språk og tidspunkt til du inviteres eller melder deg av. For innsyn eller sletting kontakt')+' <a href="mailto:hei@8and80.me">hei@8and80.me</a>.</p>')}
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
 const names=no?['Middager med venner','Spille musikk','Bytte jobb']:['Friends around the table','Playing music','Changing careers']
 const questions=(no?[
 ['Det er desember 2027. Hvem har begynt å åpne kjøleskapet ditt uten å spørre?','Tenk om middagene dine ble en tradisjon i hundre byer. Hva måtte skje rundt det aller første bordet?','Når ble det en regel at du må servere en ordentlig middag for å kunne invitere noen?','Du ville invitere to venner på suppe. Fikk du sendt den meldingen?'],
 ['Det er desember 2027. Hvilken låt kan de hjemme utenat fordi du har spilt den så mange ganger?','Om ti år synger et fullsatt stadion med på låta di. Hva handler den om?','Hvem bestemte at du må være like god som før for å få lov til å begynne igjen?','Du ville la gitaren stå fremme denne uka. Når fikk du lyst til å ta den opp?'],
 ['Det er desember 2027. Hva gleder du deg til på mandager nå?','Om ti år kommer folk fra hele verden for å lære av deg. Hva lærer du dem?','Hva får deg til å tro at et karriereskifte betyr at du må begynne på null?','Du ville ta en kaffe med en lærer før du bestemte deg. Hva ble du nysgjerrig på?']
 ]:[
 ['It’s December 2027. Who’s started opening your fridge without asking?','Imagine your dinners became a tradition in a hundred cities. What would have to happen at that first table?','When did a proper dinner become the price of asking friends over?','You were going to invite two friends over for soup. Did you send that text?'],
 ['It’s December 2027. Which song does everyone at home know by heart because you played it so often?','Ten years from now, a stadium full of people is singing your song. What’s it about?','Who said you had to be as good as you used to be before you could play again?','You wanted to leave the guitar out this week. When did you find yourself reaching for it?'],
 ['It’s December 2027. What do you look forward to on Monday mornings now?','Ten years from now, people fly across the world to learn from you. What do you teach them?','What makes you think changing careers means starting from scratch?','You wanted to talk to a teacher before you decided. What stayed with you from that coffee?']
 ])[topic]
 const roles=no?['Hva vil jeg huske?','Hvor langt kan jeg nå?','Hva vil jeg bli fri fra?','Hvordan gikk det?']:['What will I remember?','How far could I go?','What can I let go of?','How did it go?']
 const descriptions=no?[
 'Se for deg at 2027 ble et skikkelig godt år. Hvilke dager ville du gjerne opplevd én gang til? Det kan si mye om hva du vil ha mer av allerede nå.',
 'Hva drømmer du om som du nesten ikke tør å si høyt? Ta utgangspunkt i det du er uvanlig god til. I workshopen ser du for deg hvor langt du kan nå på ti år og velger et første steg som krever litt mot.',
 'Bli fri fra det som holder deg igjen. Finn den gamle regelen du fortsatt følger, prøv den mot det du vet i dag, og velg én ting du vil gjøre annerledes.',
 'En fast telefon hver uke. Samtalen fortsetter der du slapp, også de ukene du ikke fikk gjort det du hadde tenkt. Sammen finner dere ut hva som passer nå.'
 ]:[
 'Imagine 2027 went wonderfully well. Talk through the days you’d want to live twice. You’ll see what deserves a place on your calendar now.',
 'What ambition feels almost embarrassing to say out loud? In this workshop, take something you’re unusually good at and see how far it could take you in ten years. Choose a first move that takes a little nerve.',
 'Let go of what’s holding you back. Find the old rule you still live by, test it against what you know today, and choose one thing you’ll do differently.',
 'Every week, the phone rings. You pick up where you left off. If the week went sideways, you can talk about what happened and choose a smaller step.'
 ]
 const buttons=(action,items,n)=>items.map((v,i)=>'<button data-action="'+action+'" data-index="'+i+'" aria-pressed="'+(n===i)+'">'+v+'</button>').join('')
 $('#topics').innerHTML=buttons('topic',names,topic)
 $('#paths').innerHTML=buttons('path',products.map((name,i)=>icon(i)+'<span>'+name+'<small>'+roles[i]+'</small></span>'),selected)
 const i=selected
 const connections=(no?[
 ['Hva er det du gjør som får folk til å føle seg hjemme?', 'Hva står i veien for å invitere oftere?', 'Vil du ha noen som spør hvordan middagen gikk?', 'Hvordan ville et helt år med slike middager se ut?'],
 ['Hva om et helt stadion sang låta di?', 'Hva hindrer deg i å spille med andre?', 'Hvem følger opp når gitaren blir stående?', 'Hva vil du ha spilt før året er omme?'],
 ['Hva gjør du allerede som du kunne levd av?', 'Hvilken tanke får deg til å bli værende?', 'Vil du ha hjelp til å følge opp den kaffekoppen?', 'Hva vil du at en arbeidsdag skal romme om et år?']
 ]:[
 ['What do you do that makes people feel at home?', 'What gets in the way of inviting people more often?', 'Want someone to ask how dinner went?', 'What would a whole year of those dinners look like?'],
 ['What if you wrote the song a whole stadium sings?', 'What stops you from playing with others?', 'Who will check in when the guitar starts gathering dust?', 'What would you love to have played by December?'],
 ['Which of your strengths could become a career?', 'What belief keeps you in your current job?', 'Want someone to follow up on that coffee?', 'What would you want a workday to look like a year from now?']
 ])[topic]
 $('#detail').innerHTML='<div class="scene"><img src="/brand/'+['year','self','unblock','partner'][i]+'.jpg" alt=""></div><div class="answer" aria-live="polite"><div class="eyebrow">'+products[i]+'</div><blockquote>“'+questions[i]+'”</blockquote><p>'+descriptions[i]+'</p><div class="options">'+(i===0?cta('how',tr('How it works','Slik foregår det'))+link('read',t.open):'<button class="primary" data-action="join" data-product="'+i+'">'+t.join+arrow+'</button>')+'</div></div><button id="connection" data-action="forward"><span>'+connections[i]+'</span><strong>'+products[(i+1)%4]+arrow+'</strong></button>'
}
render()

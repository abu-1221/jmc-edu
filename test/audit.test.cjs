const fs=require('fs'),assert=require('assert'),puppeteer=require('puppeteer-core'),{init}=require('./server.cjs');
(async()=>{
process.env.PORT='0';const {server,db}=await init(),base='http://127.0.0.1:'+server.address().port;
const login=async(mobile)=>(await(await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mobile,password:'Pass@123'})})).json());
await login('9000000002');await db.query("INSERT INTO users(mobile,password_hash,role,name) SELECT '9000000008',password_hash,'parent','Parent Test' FROM users WHERE id=2");await db.query("INSERT INTO parent_links(user_id,student_id) SELECT id,1 FROM users WHERE mobile='9000000008'");
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-gpu']});fs.mkdirSync('/downloads/edu-audit',{recursive:true});const results=[];
for(const [role,mobile] of [['student','9000000001'],['parent','9000000008'],['staff','9000000002'],['incharge','9000000003'],['admin','9000000004'],['superadmin','9000000005']]){
 const d=await login(mobile);assert(d.token,role+' login');const ctx=await browser.createBrowserContext(),p=await ctx.newPage();p.setDefaultTimeout(25000);await p.goto(base+'/#/login');await p.evaluate(d=>{localStorage.setItem('et_token',d.token);localStorage.setItem('et_user',JSON.stringify(d.user));},d);await p.reload();await p.waitForFunction(()=>!document.getElementById('splash'));await p.waitForSelector('.hd');await p.evaluate(()=>document.querySelector('[data-menu]').click());await p.waitForSelector('#drawer a');const routes=await p.$$eval('#drawer a[href]',as=>[...new Set(as.map(a=>a.getAttribute('href')))]);await p.evaluate(()=>document.querySelector('[data-close]').click());
 if(role!=='parent' && role!=='student'){await p.goto(base+'/#/more');await p.waitForSelector('.hd');await p.waitForNetworkIdle({idleTime:200,concurrency:2});const extra=await p.$$eval('#app a[href]',as=>as.map(a=>a.getAttribute('href')));for(const r of extra)if(r.startsWith('#/')&&!routes.includes(r))routes.push(r);}
 for(const mode of ['mobile-light','desktop-dark']){
 await p.setViewport(mode==='mobile-light'?{width:390,height:844}:{width:1280,height:800});await p.evaluate(dark=>{localStorage.setItem('et_dark',dark?'1':'0');document.body.classList.toggle('dark',dark);},mode==='desktop-dark');
 for(let i=0;i<routes.length;i++){
 const route=routes[i];await p.goto(base+'/'+route);await p.waitForNetworkIdle({idleTime:200,timeout:20000,concurrency:2});await p.waitForFunction(()=>!document.getElementById('app').innerText.startsWith('Loading...'));
 const check=await p.evaluate(()=>({title:document.querySelector('.hd .ttl')?.innerText,error:[...document.querySelectorAll('#app .err')].map(e=>e.innerText),overflow:document.documentElement.scrollWidth>innerWidth}));const path='/downloads/edu-audit/'+role+'-'+mode+'-'+i+'.png';await p.screenshot({path});results.push({role,mode,route,path,...check});if(check.error.length||check.overflow)console.log('FINDING',JSON.stringify(results.at(-1)));
 }
 }
 await ctx.close();console.log('AUDITED',role,routes.length,'routes in both modes');
}
fs.writeFileSync('/downloads/edu-audit/results.json',JSON.stringify(results,null,2));await browser.close();await new Promise(r=>server.close(r));await db.close();console.log('TOTAL',results.length);
})().catch(e=>{console.error(e);process.exit(1)});

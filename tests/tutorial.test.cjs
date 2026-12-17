const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('tutorial advances on real actions, supports Back, and removes listeners on exit',()=>{
  class Element {
    constructor(){this.style={};this.listeners={};this.isConnected=true;this.offsetHeight=240;}
    setAttribute(){}
    addEventListener(type,fn){(this.listeners[type]??=new Set()).add(fn);}
    removeEventListener(type,fn){this.listeners[type]?.delete(fn);}
    fire(type){for(const fn of [...this.listeners[type]||[]])fn({key:'Escape'});}
    getBoundingClientRect(){return {left:900,right:1100,top:100,bottom:140,width:200,height:40};}
    scrollIntoView(){}
    focus(){this.focused=true;}
    showPopover(){this.visible=true;}
    remove(){this.isConnected=false;}
    attachShadow(){return ui;}
  }
  const buttons=[new Element(),new Element(),new Element()];
  const parts=Object.fromEntries(['.card','.spot','.missing','.progress','h2','.copy'].map(s=>[s,new Element()]));
  const ui={querySelector:s=>parts[s],querySelectorAll:()=>buttons};
  const targets=Object.fromEntries(['.finder-toggle-row','.scan','.scan-status','.finder-toolbar','.apply-filters','.finder-sort select','.finder-sort-direction','.finder-results'].map(s=>[s,new Element()]));
  const root={host:new Element(),querySelector:s=>targets[s]};
  const launcher=new Element(),window=new Element();
  let overlay,disposer,disconnected=false;
  const context={location:{pathname:'/sch/i.html'},document:{createElement:()=>overlay=new Element(),documentElement:{append(){}}},window,
    innerWidth:1200,innerHeight:800,requestAnimationFrame:()=>1,cancelAnimationFrame(){},
    MutationObserver:class{observe(){}disconnect(){disconnected=true;}},EbayRuntime:{onDispose:fn=>disposer=fn}};
  vm.createContext(context);vm.runInContext(fs.readFileSync(`${__dirname}/../js/tutorial.js`,'utf8'),context);
  context.EbayTutorial.start(root,launcher);
  assert.equal(parts.h2.textContent,'Find your cheapest filament');
  assert.equal(targets['.scan'].listeners.click,undefined,'starting the tutorial never clicks Scan');
  buttons[2].fire('click');assert.equal(parts.h2.textContent,'Collect listing variants');
  targets['.scan'].fire('click');assert.equal(parts.h2.textContent,'Wait for useful results');
  buttons[1].fire('click');assert.equal(parts.h2.textContent,'Collect listing variants');
  buttons[0].fire('click');assert.equal(overlay.isConnected,false);assert.equal(launcher.focused,true);
  assert.equal(targets['.scan'].listeners.click.size,0);assert.equal(window.listeners.scroll.size,0);assert.equal(disconnected,true);
  disposer(); // Runtime disposal after an ordinary exit remains harmless.
  context.EbayTutorial.start(root,launcher);
  disposer();assert.equal(overlay.isConnected,false);
});

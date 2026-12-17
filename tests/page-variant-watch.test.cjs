const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

const source=fs.readFileSync(`${__dirname}/../js/page-variant-watch.js`,'utf8');

function setup(){
  const listeners=new Map();
  const events=[];
  const attributes={};
  const intervals=[];
  const window={
    addEventListener(type,listener){listeners.set(type,listener);},
    dispatchEvent(event){events.push(event.type);return true;},
    setInterval(callback){intervals.push(callback);return intervals.length;},
    clearInterval(){}
  };
  const history={
    calls:[],
    pushState(...args){this.calls.push(['pushState',...args]);return 'pushed';},
    replaceState(...args){this.calls.push(['replaceState',...args]);return 'replaced';}
  };
  const document={
    documentElement:{setAttribute(name,value){attributes[name]=value;}},
    addEventListener(type,listener){listeners.set(type,listener);}
  };
  const location={href:'https://www.ebay.co.uk/itm/1?var=1'};
  vm.runInNewContext(source,{window,history,document,location,Event:class{constructor(type){this.type=type;}},Reflect});
  return {window,history,listeners,events,attributes,location,intervals};
}

test('page-world watcher notifies after pushState and replaceState with native return and arguments preserved',()=>{
  const {history,events,attributes,location}=setup();
  location.href='https://www.ebay.co.uk/itm/1?var=2';
  assert.equal(history.pushState({state:1},'', '?var=2'),'pushed');
  location.href='https://www.ebay.co.uk/itm/1?var=3';
  assert.equal(history.replaceState({state:2},'', '?var=3'),'replaced');
  assert.deepEqual(history.calls,[['pushState',{state:1},'', '?var=2'],['replaceState',{state:2},'', '?var=3']]);
  assert.deepEqual(events,['ebay-finder-variant-url-change','ebay-finder-variant-url-change','ebay-finder-variant-url-change']);
  assert.equal(attributes['data-ebay-finder-variant-url'],'https://www.ebay.co.uk/itm/1?var=3');
});

test('page-world watcher notifies on browser history navigation',()=>{
  const {listeners,events,location}=setup();
  location.href='https://www.ebay.co.uk/itm/1?var=2';
  listeners.get('popstate')();
  assert.deepEqual(events,['ebay-finder-variant-url-change','ebay-finder-variant-url-change']);
});

test('page-world watcher detects URL changes if eBay replaces history methods',()=>{
  const {intervals,events,attributes,location}=setup();
  location.href='https://www.ebay.co.uk/itm/1?var=4';
  intervals[0]();
  assert.equal(attributes['data-ebay-finder-variant-url'],location.href);
  assert.deepEqual(events,['ebay-finder-variant-url-change','ebay-finder-variant-url-change']);
});

test('listing watcher is installed in the page world at document start',()=>{
  const scripts=JSON.parse(fs.readFileSync(`${__dirname}/../manifest.json`,'utf8')).content_scripts;
  const watcher=scripts.find(item=>item.js?.includes('js/page-variant-watch.js'));
  assert.equal(watcher.world,'MAIN');
  assert.equal(watcher.run_at,'document_start');
  assert.deepEqual(watcher.matches,['https://*.ebay.co.uk/itm/*','https://*.ebay.com/itm/*']);
});

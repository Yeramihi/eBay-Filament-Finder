const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('clear button clears input then applies its filter in the same click',()=>{
  const context={Intl,URL,Event:class{constructor(type){this.type=type;}}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/variants.js','utf8'),context);
  let click,applied=0,focused=false;
  const input={value:'PETG yellow',addEventListener(){},dispatchEvent(){},focus(){focused=true;}};
  const button={hidden:false,addEventListener(type,listener){click=listener;}};
  context.EbayVariants.attachClearInput(input,button,()=>{assert.equal(input.value,'');applied++;});
  click();
  assert.equal(applied,1);assert.equal(focused,true);
});

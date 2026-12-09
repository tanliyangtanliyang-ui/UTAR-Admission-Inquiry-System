'use strict';
const {validateModel}=require('./model-validation');
const DEFAULT_PROGRAMME='utar-ise-kampar';
const operations=['courses','trimester','programme','transfers','exemptions','scholarships','comparison','timeline'];
function freeze(value){if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
function createProgrammeRegistry(entries){
 const rows=new Map();const loaded=new Map();
 for(const entry of entries){if(typeof entry.programmeId!=='string'||!entry.programmeId||typeof entry.variantId!=='string'||!entry.variantId||typeof entry.simulationAvailable!=='boolean'||!Array.isArray(entry.operations)||entry.operations.some(op=>!operations.includes(op)))throw new TypeError('Invalid registry descriptor');
  const key=entry.programmeId+':'+entry.variantId;if(rows.has(key))throw new TypeError('Ambiguous registry model');rows.set(key,{...entry,operations:[...entry.operations]});}
 function resolve(selection={}){
  const id=selection.programmeId===undefined?DEFAULT_PROGRAMME:selection.programmeId;
  const candidates=[...rows.values()].filter(e=>e.programmeId===id&&(selection.variantId===undefined||e.variantId===selection.variantId));
  if(candidates.length!==1)throw new RangeError(candidates.length?'Ambiguous model selection':'Programme or variant outside model registry');
  const entry=candidates[0];if(!entry.simulationAvailable)throw new RangeError('Programme is reference-only; simulation unavailable');
  if(selection.modelVersion!==undefined&&selection.modelVersion!==entry.modelVersion)throw new RangeError('Incompatible model version');
  const key=id+':'+entry.variantId;
  if(!loaded.has(key)){if(typeof entry.load!=='function')throw new TypeError('Missing enabled model');const input=entry.load();validateModel(input.model,input.catalogue,entry);
   const model=structuredClone(input.model);model.programme.variantId=entry.variantId;
   loaded.set(key,freeze({descriptor:publicDescriptor(entry),model,catalogue:structuredClone(input.catalogue)}));}
  return loaded.get(key);
 }
 function publicDescriptor(e){return {programmeId:e.programmeId,variantId:e.variantId,programmeName:e.programmeName,campus:e.campus,modelVersion:e.modelVersion??null,classification:e.classification??null,simulationAvailable:e.simulationAvailable,operations:e.simulationAvailable?[...e.operations]:[],academicReferenceAvailable:e.academicReferenceAvailable===true};}
 return Object.freeze({resolve,capabilities:()=>[...rows.values()].map(publicDescriptor)});
}
const registry=createProgrammeRegistry([
 {programmeId:DEFAULT_PROGRAMME,variantId:'conventional',programmeName:'Bachelor of Information Systems (Honours) (Information Systems Engineering)',campus:'Kampar, Perak',modelVersion:'ig-hybrid-v1',classification:'synthetic_simulation',simulationAvailable:true,academicReferenceAvailable:true,operations,
  load:()=>({model:require('../../data/simulation/ig-model.portable.json'),catalogue:require('../../data/simulation/award-fixtures')})},
 {programmeId:'utar-cs-kampar',variantId:'conventional',programmeName:'Computer Science',campus:'Kampar',simulationAvailable:false,academicReferenceAvailable:true,operations:[]},
 {programmeId:'utar-se-sungai-long',variantId:'conventional',programmeName:'Software Engineering',campus:'Sungai Long',simulationAvailable:false,academicReferenceAvailable:true,operations:[]},
 {programmeId:'utar-se-sungai-long',variantId:'2u2i',programmeName:'Software Engineering (2u2i)',campus:'Sungai Long',simulationAvailable:false,academicReferenceAvailable:true,operations:[]}
]);
module.exports={DEFAULT_PROGRAMME,createProgrammeRegistry,resolveProgramme:registry.resolve,programmeCapabilities:registry.capabilities};

'use strict';
const { browserFile } = require('../config/frontend-assets');
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const root=path.join(__dirname,'..');
const datasetPath=path.join(root,'nlp/inquiries.json');const modelPath=browserFile('nlp-model.js');
const read=()=>JSON.parse(fs.readFileSync(datasetPath,'utf8'));
async function primitives(){return import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(browserFile('nlp-core.js'),'utf8')).toString('base64'));}
function validate(dataset){
  const seen=new Set(),familySplits=new Map();
  for(const split of ['train','validation','test'])for(const row of dataset[split]){
    if(!dataset.labels.includes(row.intent)||!row.family||typeof row.text!=='string'||!row.text.trim())throw new Error('Invalid labelled inquiry');
    const key=row.text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();if(seen.has(key))throw new Error('Duplicate inquiry: '+row.text);seen.add(key);
    if(familySplits.has(row.family)&&familySplits.get(row.family)!==split)throw new Error('Paraphrase family crosses splits: '+row.family);familySplits.set(row.family,split);
  }
  // Families are manually authored. Detect strong lexical overlap as an additional
  // review guard, not a claim that an algorithm can prove semantic independence.
  const overlap=[];const trigrams=s=>{const a=s.toLowerCase().match(/[a-z0-9]+/g)||[];return new Set(a.slice(2).map((_,i)=>a.slice(i,i+3).join(' ')));};
  for(const held of [...dataset.validation,...dataset.test])for(const training of dataset.train){const a=trigrams(held.text),b=trigrams(training.text);const n=[...a].filter(x=>b.has(x)).length;if(Math.min(a.size,b.size)>=4&&n/Math.min(a.size,b.size)>=0.75)overlap.push([held.text,training.text]);}
  if(overlap.length)throw new Error('Review possible paraphrase leakage: '+JSON.stringify(overlap));
}
async function train(dataset){
  validate(dataset);const {features,vectorize,decide}=await primitives();const docs=dataset.train;
  const df=new Map();for(const row of docs)for(const word of new Set(features(row.text)))df.set(word,(df.get(word)||0)+1);
  const words=[...df].filter(([w,n])=>n>=2||!w.includes(' ')).map(([w])=>w).sort();const vocabulary=Object.fromEntries(words.map((w,i)=>[w,i]));
  const model={format:1,algorithm:'tfidf-multinomial-naive-bayes',labels:[...dataset.labels],vocabulary,idf:words.map(w=>Math.log((1+docs.length)/(1+df.get(w)))+1),logPrior:dataset.labels.map(()=>-Math.log(dataset.labels.length)),logLikelihood:[],thresholds:{score:0,margin:0,coverage:0},trainingDigest:crypto.createHash('sha256').update(JSON.stringify(dataset.train)).digest('hex'),alpha:0.5};
  for(const intent of model.labels){const counts=words.map(()=>model.alpha);for(const row of docs.filter(r=>r.intent===intent))for(const [i,v] of vectorize(row.text,model).values)counts[i]+=v;const total=counts.reduce((a,b)=>a+b,0);model.logLikelihood.push(counts.map(n=>Math.log(n/total)));}
  // Validation only: maximize supported macro-F1 minus false OOS acceptance.
  // Conservative tie-breaks prefer greater rejection thresholds.
  let best=null;
  for(const score of [0.10,0.14,0.18,0.22,0.26])for(const margin of [0.02,0.04,0.06,0.08])for(const coverage of [0.12,0.20,0.28]){
    const thresholds={score,margin,coverage};const metrics=evaluate(dataset.validation,model,decide,thresholds);const objective=metrics.macroF1-0.35*(1-metrics.outOfScope.recall);
    if(!best||objective>best.objective+1e-12||(Math.abs(objective-best.objective)<1e-12&&score+margin+coverage>best.sum))best={objective,sum:score+margin+coverage,thresholds,metrics};
  }
  model.thresholds=best.thresholds;return {model,validation:best.metrics};
}
function evaluate(rows,model,predict,thresholds=model.thresholds){
  const labels=[...model.labels.filter(x=>x!=='out_of_scope'),'out_of_scope'];const matrix=labels.map(()=>labels.map(()=>0));let rawCorrect=0,supportedRaw=0,supported=0,accepted=0,acceptedCorrect=0;const errors=[];
  for(const row of rows){const p=predict(row.text,model,thresholds);const raw=p.intent||'out_of_scope';const intent=p.accepted?raw:'out_of_scope';if(raw===row.intent)rawCorrect++;if(row.intent!=='out_of_scope'){supported++;if(raw===row.intent)supportedRaw++;}if(p.accepted){accepted++;if(intent===row.intent)acceptedCorrect++;}matrix[labels.indexOf(row.intent)][labels.indexOf(intent)]++;if(intent!==row.intent)errors.push({text:row.text,expected:row.intent,predicted:intent,top:raw,reason:p.reason});}
  const perIntent=labels.map((intent,i)=>{const tp=matrix[i][i],support=matrix[i].reduce((a,b)=>a+b,0),predicted=matrix.reduce((s,r)=>s+r[i],0),precision=predicted?tp/predicted:0,recall=support?tp/support:0;return {intent,support,precision,recall,f1:precision+recall?2*precision*recall/(precision+recall):0};});
  return {size:rows.length,accuracy:matrix.reduce((s,r,i)=>s+r[i],0)/rows.length,rawAccuracy:rawCorrect/rows.length,supportedIntentAccuracy:supportedRaw/supported,accepted,acceptedAccuracy:accepted?acceptedCorrect/accepted:0,macroPrecision:perIntent.reduce((s,r)=>s+r.precision,0)/labels.length,macroRecall:perIntent.reduce((s,r)=>s+r.recall,0)/labels.length,macroF1:perIntent.reduce((s,r)=>s+r.f1,0)/labels.length,outOfScope:perIntent.at(-1),labels,matrix,perIntent,errors};
}
const serialize=model=>'// Generated by npm run nlp:train; synthetic utterances only. Scores are not calibrated correctness probabilities.\nexport default '+JSON.stringify(model)+';\n';
function browserModule(name,cache=new Map()){
  if(cache.has(name))return cache.get(name);let code=fs.readFileSync(browserFile(name),'utf8');code=code.replace(/from '(\.\/[^']+\.js)'/g,(_m,ref)=>'from '+JSON.stringify(browserModule(ref.slice(2),cache)));const url='data:text/javascript;base64,'+Buffer.from(code).toString('base64');cache.set(name,url);return url;
}
function interpretationPrediction(p){let intent=p.inquiry||'out_of_scope';if(intent==='fees')intent=p.entities.scope==='courses'?'fees_courses':p.entities.scope==='trimester'?'fees_trimester':'module3_ask_tuition';if(intent==='scholarships')intent='module3_find_scholarship';if(intent==='assistance')intent='module3_ask_funding';return {intent,accepted:intent!=='out_of_scope',reason:p.nlp?.path||'deterministic'};}
async function main(){
  const data=read(),{model,validation}=await train(data);const source=serialize(model);
  if(process.argv.includes('--check')){if(fs.readFileSync(modelPath,'utf8')!==source)throw new Error('Model does not reproduce from training and validation data');console.log('NLP model reproduces exactly.');return;}
  if(process.argv.includes('--evaluate')){
    if(fs.readFileSync(modelPath,'utf8')!==source)throw new Error('Train the reproducible artifact before evaluating');
    const core=await primitives(),grammar=await import(browserModule('chat-interpret.js')),hybrid=await import(browserModule('nlp-runtime.js'));
    const result=evaluate(data.test,model,core.decide),baseline=evaluate(data.test,model,text=>interpretationPrediction(grammar.interpret(text))),combined=evaluate(data.test,model,text=>interpretationPrediction(hybrid.interpretHybrid(text)));
    const ambiguous={size:data.ambiguous.length,hybridRejected:data.ambiguous.filter(t=>hybrid.interpretHybrid(t).nlp.path==='rejected').length,statisticalRejected:data.ambiguous.filter(t=>!core.decide(t,model).accepted).length};
    console.log(JSON.stringify({sizes:Object.fromEntries(['train','validation','test'].map(k=>[k,data[k].length])),heldOutDigest:crypto.createHash('sha256').update(JSON.stringify(data.test)).digest('hex'),thresholds:model.thresholds,artifactBytes:Buffer.byteLength(source),validation,heldOut:result,hybrid:combined,deterministicBaseline:baseline,ambiguous},null,2));return;
  }
  fs.writeFileSync(modelPath,source);console.log('Trained '+data.train.length+' synthetic inquiries; validation '+data.validation.length+'; held-out not evaluated. Model '+Buffer.byteLength(source)+' bytes.');
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={validate,train,evaluate,serialize,read,primitives};

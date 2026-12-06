// Pure inference primitives, shared with the offline trainer. No I/O or actions.
const stop = new Set('a an the is are was were be been do does did can could would should i me my we our you your it its this that of for to at in on with please tell show know about want need how what which when will have has get'.split(' '));
export function normalize(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/\b(?:programme|programs|programmes)\b/g,'program').replace(/\b(?:scholarships)\b/g,'scholarship').replace(/\b(?:fees)\b/g,'fee').replace(/\b(?:semesters|trimesters|terms)\b/g,'trimester').replace(/\bsemester\b/g,'trimester').replace(/[^a-z0-9]+/g,' ').trim();
}
export function tokens(text) { return normalize(text).split(' ').filter(t=>t.length>1&&!stop.has(t)); }
export function features(text) { const words=tokens(text);return [...words,...words.slice(1).map((w,i)=>words[i]+' '+w)]; }
export function vectorize(text,model) {
  const counts=new Map();const words=features(text);let known=0;
  for(const word of words){if(Object.hasOwn(model.vocabulary,word)){const index=model.vocabulary[word];counts.set(index,(counts.get(index)||0)+1);known++;}}
  const values=[...counts].map(([i,n])=>[i,(1+Math.log(n))*model.idf[i]]);const length=Math.hypot(...values.map(([,v])=>v));
  return {values:values.map(([i,v])=>[i,length?v/length:0]),coverage:words.length?known/words.length:0,known};
}
export function rank(text,model) {
  const vector=vectorize(text,model);
  if(!vector.known)return {ranking:[],coverage:0,known:0};
  const rows=model.labels.map((intent,c)=>({intent,logScore:model.logPrior[c]+vector.values.reduce((sum,[i,v])=>sum+v*model.logLikelihood[c][i],0)}));
  rows.sort((a,b)=>b.logScore-a.logScore||a.intent.localeCompare(b.intent));
  const maximum=rows[0].logScore,denominator=rows.reduce((sum,r)=>sum+Math.exp(r.logScore-maximum),0);
  return {ranking:rows.map(r=>({...r,score:Math.exp(r.logScore-maximum)/denominator})),coverage:vector.coverage,known:vector.known};
}
export function decide(text,model,thresholds=model.thresholds) {
  const result=rank(text,model),top=result.ranking[0],second=result.ranking[1];
  const margin=top&&second?top.score-second.score:0;
  const reason=!top?'unknown_vocabulary':result.coverage<thresholds.coverage?'insufficient_vocabulary':top.intent==='out_of_scope'?'out_of_scope':top.score<thresholds.score?'low_score':margin<thresholds.margin?'ambiguous':'accepted';
  return {...result,intent:top?.intent??null,margin,accepted:reason==='accepted',reason};
}

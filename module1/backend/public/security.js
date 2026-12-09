(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.UniChatSecurity=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
function safeUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:null;}catch{return null;}}
function privacyGate(value,activeDomain='module1'){
 if(activeDomain!=='module1')return{module:activeDomain,reason:'active_domain'};
 const t=String(value).normalize('NFKC').replace(/[’‘]/g,"'");
 if(/\bADM[- ]?\d{6}[- ]?\d{4}\b/i.test(t)||/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/.test(t)||/\b\d{6}[- ]?\d{2}[- ]?\d{4}\b/.test(t)||/\b(?:passport|identity card|bank account|application (?:id|number|reference))\b/i.test(t))return{module:null,reason:'private_identifier'};
 const numeric=/\d/.test(t);
 const personal=/\b(?:i|i'm|i've|we|we've|my|our|parents?|family|guardian|sponsor)\b/i.test(t);
 const finance=/\b(?:afford|affordability|spend|spending|pay|paying|contribute|contributes|contributing|contribution|borrow|borrowing|fund|funds|funding|save|saved|savings|income|budget|scholarship|loan|expenses?|rent|allowance|money|financial|deposit)\b/i.test(t);
 const earnings=/\bearn(?:ing)?\b/i.test(t)&&personal&&!/\b(?:credits?|credit hours?|points?|marks?)\b/i.test(t);
 const currency=/\b(?:RM|MYR|USD|GBP|EUR)\s*[\d.,]+|[$€£]\s*[\d.,]+|\b\d[\d.,]*\s*(?:ringgit|dollars)\b/i.test(t);
 const academic=/\b(?:cgpa|gpa|grades?|credits?|credit hours?|years?|months?|semesters?|trimester|qualification|programme code|program code|intake|cohort|batch|stpm|uec|a.level|foundation|2u2i)\b/i.test(t)||/\b\d+\s*(?:As|Bs|Cs)\b/.test(t);
 const holding=/\b(?:i|we)\s+(?:(?:only|just|currently|now)\s+)?have\b|\b(?:available|remaining|left)\s+(?:for|towards?)\s+(?:university|studies|college|education)\b/i.test(t);
 const substantial=/\b(?:\d{4,}(?:[.,]\d+)*|\d+(?:[.,]\d+)?\s*[km])\b/i.test(t);
 if(currency||earnings||personal&&finance||numeric&&finance||/\b(?:assume|assuming|hypothetical)\b.{0,60}\b(?:scholarship|loan|funding)\b/i.test(t)||holding&&substantial&&!academic)return{module:'module3',reason:'financial_private_context'};
 if(numeric&&/\b(?:my (?:cgpa|gpa|grades?|results?)|i (?:scored|obtained))\b/i.test(t))return{module:'module2',reason:'academic_private_context'};
 if(numeric&&/\b(?:increase|decrease|change|adjust|reduce|raise|make it|set it)\b/i.test(t))return{module:null,reason:'context_required'};
 if(/^\s*[\d.,]+\s*[km]?\s*$/i.test(t)||numeric&&substantial&&!academic&&/\b(?:studies|degree|university|college|education|available|left|remaining)\b/i.test(t))return{module:null,reason:'potentially_sensitive_amount'};
 return null;
}
function financialEntry(value){return /\b(?:fees?|tuition|scholarships?|financial|budget|afford|affordability|loans?|funding|study costs?|living expenses?)\b/i.test(String(value));}
return Object.freeze({safeUrl,privacyGate,financialEntry});
});

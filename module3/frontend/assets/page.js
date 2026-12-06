import { initChatbot } from './chat-ui.js';
import { initAdmissionNavigation } from './shell.js';
import { initFinancialTools } from './financial.js';
import { initOfficialInformation } from './official-tools.js';
import { createAdmissionProvider } from './admission-provider.js';

for (const root of document.querySelectorAll('.m3-site')) {
  const academic=new URLSearchParams(globalThis.location.search).get('reference')==='academic';
  const notice=document.createElement('section');notice.className='m3-mode-notice';notice.setAttribute('aria-label','Information source selection');
  const label=document.createElement('strong');label.textContent=academic?'Academic prototype · Not an official quotation.':'Official publication mode';notice.append(label);
  const about=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Source & mode details';about.append(summary);
  const scope=document.createElement('p');scope.textContent=academic?'Retained official source information, not independently reviewed. Exact intake fees and current availability need confirmation.':'Only genuinely reviewed and published information is returned.';about.append(scope);
  const switcher=document.createElement('a');switcher.href=globalThis.location.pathname+(academic?'':'?reference=academic');switcher.textContent=academic?'Switch to official publication mode':'Explore academic reference information';about.append(switcher);notice.append(about);root.prepend(notice);

  initAdmissionNavigation(root);
  initFinancialTools(root);
  initOfficialInformation(root);
  for (const host of root.querySelectorAll('[data-m3-chat-host]')) initChatbot(host, {provider:createAdmissionProvider(),embedded:host.hasAttribute('data-m3-embedded')});
  const tools=root.querySelector('#m3-secondary-tools');
  const reveal=(hash=location.hash)=>{if(tools&&/^#[A-Za-z][A-Za-z0-9_-]*$/.test(hash)&&root.querySelector(hash)?.closest('#m3-secondary-tools'))tools.open=true;};
  root.addEventListener('click',event=>{const link=event.target.closest('a');if(link?.getAttribute('href')?.startsWith('#'))reveal(link.getAttribute('href'));});
  window.addEventListener('hashchange',()=>reveal());reveal();
}

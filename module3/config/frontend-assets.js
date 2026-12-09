'use strict';
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const routes=Object.freeze({
  "/assets/budget-dialogue.js": "frontend/assets/budget-dialogue.js",
    "/assets/budget-intelligence.js": "frontend/assets/budget-intelligence.js",
  "/assets/reference-intelligence.js": "frontend/assets/reference-intelligence.js",
  "/assets/reference-core.js": "frontend/assets/reference-core.js",
  "/assets/reference-dialogue.js": "frontend/assets/reference-dialogue.js",
  "/": "frontend/pages/index.html",
  "/fees": "frontend/pages/fees.html",
  "/assets/api.js": "frontend/assets/api.js",
  "/assets/financial-core.js": "frontend/assets/financial-core.js",
  "/assets/renderers.js": "frontend/assets/renderers.js",
  "/assets/financial.js": "frontend/assets/financial.js",
  "/assets/official-tools.js": "frontend/assets/official-tools.js",
  "/assets/page.js": "frontend/assets/page.js",
  "/assets/shell.js": "frontend/assets/shell.js",
  "/assets/styles.css": "frontend/assets/styles.css",
  "/assets/chat-ui.js": "frontend/chatbot/chat-ui.js",
  "/assets/chat-window.js": "frontend/chatbot/chat-window.js",
  "/assets/chat-provider.js": "frontend/chatbot/chat-provider.js",
  "/assets/admission-provider.js": "frontend/chatbot/admission-provider.js",
  "/assets/chat-interpret.js": "frontend/chatbot/chat-interpret.js",
  "/assets/chat.css": "frontend/chatbot/chat.css",
  "/assets/nlp-core.js": "nlp/nlp-core.js",
  "/assets/nlp-model.js": "nlp/nlp-model.js",
  "/assets/nlp-runtime.js": "nlp/nlp-runtime.js"
});
function browserFile(name){const relative=routes['/assets/'+name];if(!relative)throw new Error('Browser asset is not allowlisted: '+name);return path.join(root,relative);}
module.exports={root,routes,browserFile};

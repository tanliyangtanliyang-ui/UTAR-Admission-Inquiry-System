# UTAR-Admission-Inquiry-System
UCCA2513 Mini Project — Integrated web-based admission inquiry system with five functional modules and a unified conversational web page.

## Modules

| Module | Responsibility | Status in this repository |
|---|---|---|
| 1 | Programme and faculty information | Awaiting teammate contribution |
| 2 | Admission requirements and applications | Awaiting teammate contribution |
| 3 | Tuition fees and scholarships | Portable API and simulation |
| 4 | Facilities and student life | Awaiting teammate contribution |
| 5 | Application status and contact information | Awaiting teammate contribution |

The shared repository keeps each module in its own directory. A shared frontend, chatbot and integration code can be added as the team agrees on their contracts. Use the matching feature branch for module work, open a pull request into develop and use main for stable integrated revisions.

## Run Module 3

Use Node.js 26 (the tested version is in [module3/.node-version](module3/.node-version)). From the repository root in Windows PowerShell, run

~~~powershell
cd module3
npm.cmd ci
npm.cmd run test:portable
$env:MODULE3_RUNTIME = 'simulation'
npm.cmd start
~~~

The API listens on localhost port 3000 by default. See [Module 3 API documentation](module3/API.md) for endpoints and response examples. Simulation estimates and fictional scholarships are for demonstration. Unsupported official information is returned as unavailable.

The portable tests require neither a database nor private evidence. Keep local MySQL files, credentials, backups, retained source documents and private academic records in the private workspace. Run full evidence and database checks there. Bring reviewed application changes across deliberately.

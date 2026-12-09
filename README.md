# UniChat academic admission advisory prototype

One UniChat interface and composer with five internal capabilities: programme discovery, hypothetical admissions assessment, financial information/planning, campus life and fictional application support. Module1 owns the interface/orchestration; specialists retain their logic.

## Windows quick start

Prerequisites: Windows10/11 x64, Node.js26.x (tested26.13.1), Python3.10 x64 (tested3.10.22), internet for first dependency installation, and a browser. TensorFlow on native Windows also requires the [Microsoft Visual C++ x64 Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) described in the [TensorFlow installation guide](https://www.tensorflow.org/install/pip). Use a short local extraction folder to avoid Windows package path limits; no security setting changes are performed. Git is optional for a downloaded ZIP. Use the standard CPython distribution or a verified Python-build-standalone release. Python3.11–3.13 is not compatible with this pinned Rasa environment.

1. Sign in to GitHub with access to the private repository. Download [UniChat ZIP](https://github.com/tanliyangtanliyang-ui/UTAR-Admission-Inquiry-System/archive/refs/heads/UniChat.zip) and extract it, or clone only this branch:

   ```powershell
   git clone --branch UniChat --single-branch https://github.com/tanliyangtanliyang-ui/UTAR-Admission-Inquiry-System.git
   ```

   Open a terminal in the extracted/cloned repository root. Keep the whole repository together. The [UniChat branch](https://github.com/tanliyangtanliyang-ui/UTAR-Admission-Inquiry-System/tree/UniChat) is the team distribution source.
2. Run `setup.cmd` once. It selects `py -3.10`; alternatively run `setup.cmd "path to your Python3.10 python.exe"`. The executable path is a local argument, never committed. Setup creates only the repository-local virtual environment, installs locked Node dependencies in module1/backend and module3, installs the pinned Rasa environment, and applies the fingerprint-checked Windows archive compatibility adapter. It never trains a model or initializes a database.
3. Run `start.cmd`. Wait for all five providers and Rasa to be ready, then open [UniChat](http://127.0.0.1:3200/).
4. Run `start.cmd --status` to check readiness; `stop.cmd` stops only identity-verified launcher-owned processes. `start.cmd --check` checks prerequisites without starting anything.

Commands are CMD/Node launchers and require no PowerShell execution-policy change. Start from the downloaded/cloned repository root every session; no Codex folder is required. Initial dependencies can take10–30minutes and severalGB depending on hardware/network; model startup may take up to3minutes. These are estimates, not timings measured on teammates' laptops. Setup is explicit and is not run on every launch.

## Runtime and ports

Gateway3200; Module1 Express4 on3201; admissions3202; Module3 Express5 on3203; campus3204; support3205; approved Rasa3.6.21 on5005 with Rasa SDK3.6.2. Services bind loopback and the browser uses only the allowlisted same-origin gateway. Occupied ports cause a safe refusal; no unrelated process is killed. If a recorded healthy session already exists, start reports it instead of duplicating services.

No MySQL, SQLite server, schema migrations, real applicant account, email credentials, API key or .env file is required. Module1 uses the retained catalogue; Module2 uses in-memory retained rule rows; Module4 uses a screened JSON projection; Module5 uses two fictional applicants. Do not run the original seeding/import/admin utilities for this demonstration. integration/.env.example documents the credential-free configuration. Do not distribute node_modules, .venv, local Python binaries, runtime logs or private workspace files.

## Demonstration

Use [the40-question demonstration guide](integration/demo-guide.md):24 continuous student questions,11 special demonstrations and5 alternative questions. Guided facts/actions are separate. Follow the explicit confirmation and fictional-data instructions.

Programme/fee/scholarship/campus information is retained evidence with disclosed scope/date limitations, not current official verification. Recommendations use title mappings; verified detailed curricula and career outcomes are unavailable. Admissions results are hypothetical, not admission decisions. Earlier assessment answers may require an explicit fresh assessment.

Programme budgets support qualified undergraduate and postgraduate fee scopes. Detailed course/trimester/programme simulation remains ISE-only, ig-hybrid-v1. Awards, transfers and assumptions in that model are synthetic. Loans add funding, not tuition reductions. Private plans require all six assumptions and current explicit confirmation; acknowledgements are not consent. Switching private tasks, withdrawal, reset or reload clears the relevant private state; no persistent private transcript.

Status lookup supports only Fictional ApplicantA (Under Review) and B (Additional Documents Required). Escalation is a local simulated queue. No real officer, email, booking, payment or application submission is connected.

## Model and dependency integrity

The active model is module1/rasa-bot/models/nlu-20261130-121847-marked-app.tar.gz. SHA256: d7b38b89f6a78076b789c1b3fbe2fb3eea0de99b5e90a487fccb80e842386ad7. Startup selects it explicitly; inactive candidates are excluded from release. integration/requirements-rasa.lock.txt reproduces the accepted environment; the two existing package-lock.json files remain unchanged. Never substitute or retrain a model automatically.

## Verification and release

`node integration/package-release.cjs --verify` verifies the relative-path release manifest. `node integration/tests/demo-verify.cjs` runs the bounded actual-provider scenarios against an already running system and updates the local ignored verification receipt; it is scripted development verification, not independent acceptance. Preserve financial and privacy failures rather than forcing a pass. Historical standalone Module3 tests remain under module3/tests; three private/nonportable suites are excluded from portable acceptance. See module3/README.md and module3/API.md for standalone details.

An isolated export on the development Windows host passed fresh pinned Python/Rasa and both locked Node installations, approved-model loading and inference, 41 focused finance/privacy tests, and six offline schema checks. The complete seven-service stack was not started in parallel because the live demonstration owns the fixed ports. Installation and launch on teammates' laptops still require team confirmation. Full WCAG, all native zoom/keyboard combinations, current official-source validation and production readiness are not established.

Git release remains approval-gated. No private databases or historical local artifacts belong in the allowlist. Do not stage directories indiscriminately, force-push, rewrite history or merge into main. Future module integration should preserve provider ownership, validated offering IDs, same-origin allowlists, request cancellation and private-state clearing.

Setup retains TLS verification and uses the existing Windows certificate store through Node --use-system-ca and pip --use-feature=truststore (pip22.2+). It does not add certificates or change system security settings. If corporate certificates remain untrusted, ask the machine administrator; never disable verification.

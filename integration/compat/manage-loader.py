"""Apply or restore the integration-local Rasa Windows loader patch; no dependency changes."""
import hashlib, pathlib, sys, json
ROOT=pathlib.Path(__file__).resolve().parents[2]
TARGET=ROOT/"module1/rasa-bot/.venv/Lib/site-packages/rasa/engine/storage/local_model_storage.py"
BACKUP=ROOT/"integration/runtime/rasa-loader-original.py.bak"
ORIGINAL="1f9aa9fa448428648b1128450ef926d0e67cd97e32a1c467f46f47d55d3d8eee"
HELPER="fbae6be66d50480d1e894df0ccc0ac44c3b029066a70d3b3a62ab00b4270bfc4"
sha=lambda b:hashlib.sha256(b).hexdigest()
assert TARGET.resolve().is_relative_to(ROOT)
assert sha((ROOT/"integration/compat/windows_rasa_loader.py").read_bytes())==HELPER
action=sys.argv[1] if len(sys.argv)==2 else ""
assert action in ("--apply","--restore")
raw=BACKUP.read_bytes() if BACKUP.exists() else TARGET.read_bytes()
assert sha(raw)==ORIGINAL,"Unexpected original loader"
matches=[line for line in raw.splitlines(keepends=True) if b"tar.extractall(f" in line]
assert len(matches)==1
newline="\r\n" if b"\r\n" in raw else "\n"
lines=[
"                import hashlib, runpy",
'                adapter = Path(__file__).resolve().parents[8] / "integration/compat/windows_rasa_loader.py"',
'                if hashlib.sha256(adapter.read_bytes()).hexdigest() != "'+HELPER+'":',
'                    raise ValueError("Integration extraction adapter fingerprint mismatch")',
'                runpy.run_path(str(adapter))["extract_windows_archive"](tar, temporary_directory)'
]
patched=raw.replace(matches[0],(newline.join(lines)+newline).encode("ascii"))
current=TARGET.read_bytes()
if action=="--apply":
    assert sha(current) in (ORIGINAL,sha(patched)),"Unexpected installed loader"
    if not BACKUP.exists():BACKUP.write_bytes(raw)
    TARGET.write_bytes(patched)
else:
    assert sha(current)==sha(patched),"Unexpected patched loader"
    TARGET.write_bytes(raw)
print(json.dumps({"action":action,"originalSHA256":ORIGINAL,"patchedSHA256":sha(patched),"helperSHA256":HELPER,"target":str(TARGET),"backup":str(BACKUP)}))

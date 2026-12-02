#!/usr/bin/env python3
"""Build/verify the standalone Go Sync API handoff using only the standard library."""

import argparse
import hashlib
import io
import json
import os
import re
import stat
import tempfile
import subprocess
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs/sync-api"
SERVER = ROOT / "sync-server"
ARCHIVE = ROOT / "download/dietledger-sync-api-agent-kit.zip"
BACKEND_SOURCE = DOCS / "backend-source.json"
BASE_REVISION = "83285f5efb8460327bce1eeba52d4999e87457f2"
DOC_NAMES = (
    "AGENTS.md", "BUILD.md", "README.md", "connection.md", "operations.md",
    "recipe-transfer.md", "wire-types.md", "workflows.md", "personal-keys.md",
)
TYPE_SOURCES = (
    "models.go", "custom_recipe_nutrition.go", "dietary_assessment.go",
    "handlers_food.go", "handlers_instance.go", "handlers_recipe_bundle.go",
    "import_bundle.go", "import_quarantine.go", "import_book_decisions.go",
    "personal_key_auth.go", "personal_key_management.go", "profile_diet.go",
)


def wire_catalog(sources, roots):
    # This intentionally reads the small, known Go DTO style (one tagged field
    # per line). Reachable declarations only: e.g. no retired RefreshRequest.
    declarations = {}
    embedded = {}
    for file in TYPE_SOURCES:
        contents = sources[file]
        for match in re.finditer(r"(?ms)^[ \t]*type (\w+) struct \{\n(.*?)^[ \t]*\}", contents):
            name, body = match.groups()
            fields = {}
            embedded[name] = []
            for line in body.splitlines():
                if '`json:"' not in line:
                    embed = re.fullmatch(r"\s*\*?([A-Z_a-z]\w*)\s*(?://.*)?", line)
                    if embed:
                        embedded[name].append(embed[1])
                    continue
                field = re.fullmatch(r'\s*\w+\s+(\S+)\s+`json:"([^" ,]+)(,omitempty)?"`(?:\s*//.*)?\s*', line)
                require(field is not None, f"Unsupported DTO field: {file}: {line}")
                go_type, key, omitted = field.groups()
                if key != "-":
                    fields[key] = {"goType": go_type, "omitEmpty": bool(omitted)}
            declarations[name] = {"source": f"sync-server/{file}", "fields": fields}

    def flattened(name, active=()):
        require(name not in active, f"Recursive embedded Go DTO: {name}")
        # Only the source-reviewed single-embed style is supported. Multiple
        # embeddings need Go field-dominance review, not last-writer guessing.
        require(len(embedded[name]) <= 1, f"Multiple embedded Go DTOs: {name}")
        fields = {}
        for embed in embedded[name]:
            require(embed in declarations, f"Missing embedded Go DTO: {embed}")
            fields.update(flattened(embed, (*active, name)))
        fields.update(declarations[name]["fields"])
        return fields

    # Resolve after parsing every source; direct fields override embedded fields.
    resolved = {name: flattened(name) for name in declarations}
    for name, fields in resolved.items():
        declarations[name]["fields"] = fields
    declarations["importPlacements"] = {
        "source": "sync-server/import_quarantine.go", "goType": "map[string]map[string]string",
    }
    require(re.search(r"(?m)^type importPlacements map\[string\]map\[string\]string$", sources["import_quarantine.go"]),
            "Pending-import placements declaration changed")
    pending = set(roots) | {"APIResponse", "IngredientGroupJSON"}
    reachable = {}
    while pending:
        name = pending.pop()
        if name in reachable:
            continue
        require(name in declarations, f"Missing Go DTO: {name}")
        entry = reachable[name] = declarations[name]
        for field in entry.get("fields", {}).values():
            pending.update(set(re.findall(r"\w+", field["goType"])) & declarations.keys())
    return dict(sorted(reachable.items()))


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def safe_source_path(name):
    require(isinstance(name, str) and name.startswith("sync-server/")
            and not any(ord(c) < 32 or c in (chr(92), ":") for c in name)
            and all(part not in {"", ".", ".."} for part in name.split("/"))
            and PurePosixPath(name).as_posix() == name,
            "Unsafe backend source path")


def source_sha256(files):
    # Canonical UTF-8 JSON file-name -> SHA-256 map; no timestamps/host paths.
    return hashlib.sha256(json.dumps(files, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def source_inventory(root):
    server = root / "sync-server"
    require(not server.is_symlink(), "Backend source directory is a symlink")
    require(server.is_dir(), "Backend source directory missing")
    names = set()
    for flags in (("--cached",), ("--others", "--exclude-standard")):
        raw = subprocess.check_output(["git", "ls-files", "-z", *flags, "--", "sync-server"], cwd=root)
        names.update(name.decode("utf-8") for name in raw.split(b"\0") if name)
    # Git ignores do not remove physical Go/native compiler inputs from review,
    # including ignored subpackages. These are the source/object extensions
    # recognized by go/build; do not sweep unrelated ignored env/executable files.
    compiler_suffixes = {".go", ".c", ".cc", ".cpp", ".cxx", ".m", ".h", ".hh", ".hpp", ".hxx",
                         ".f", ".F", ".for", ".f90", ".s", ".S", ".swig", ".swigcxx", ".syso"}
    for directory, dirs, files in os.walk(server, followlinks=False):
        dirs[:] = [name for name in dirs if name != ".git"]
        for name in dirs:
            require(not (Path(directory) / name).is_symlink(), "Backend compiler directory is a symlink")
        names.update((Path(directory) / name).relative_to(root).as_posix()
                     for name in files if Path(name).suffix in compiler_suffixes)
    names.update({"sync-server/go.mod", "sync-server/go.sum"})
    migrations = server / "migrations"
    require(not migrations.is_symlink(), "Backend migrations directory is a symlink")
    require(migrations.is_dir(), "Backend migrations directory missing")
    for directory, dirs, files in os.walk(migrations, followlinks=False):
        for name in dirs:
            require(not (Path(directory) / name).is_symlink(), "Backend migrations directory is a symlink")
        names.update((Path(directory) / name).relative_to(root).as_posix() for name in files)
    inventory = {}
    for name in sorted(names):
        safe_source_path(name)
        path = root / name
        for parent in (path, *path.parents):
            if parent == root:
                break
            require(not parent.is_symlink(), f"Backend source symlink: {name}")
        require(path.exists() and stat.S_ISREG(path.stat().st_mode), f"Backend source missing or not a regular file: {name}")
        inventory[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    return inventory


def validate_base(root, revision):
    require(isinstance(revision, str) and re.fullmatch(r"[0-9a-f]{40}", revision), "Invalid backend base commit")
    result = subprocess.run(["git", "cat-file", "-t", revision], cwd=root, capture_output=True, text=True)
    require(result.returncode == 0 and result.stdout.strip() == "commit", "Backend base commit must be available locally")


def validate_manifest(manifest, revision):
    require(isinstance(manifest, dict) and set(manifest) == {"formatVersion", "baseRevision", "sourceSha256", "files"}
            and manifest["formatVersion"] == 1, "Invalid backend source manifest format")
    require(manifest["baseRevision"] == revision, "Backend source manifest base commit differs from approved anchor")
    files = manifest["files"]
    require(isinstance(files, dict) and files, "Empty backend source inventory")
    for name, digest in files.items():
        safe_source_path(name)
        require(isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest), "Invalid backend source file SHA-256")
    require(manifest["sourceSha256"] == source_sha256(files), "Backend source manifest self-hash differs")


def atomic_write(path, data):
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(prefix=f".{path.name}.", dir=path.parent, delete=False) as output:
            temporary = Path(output.name)
            output.write(data)
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def review_backend_source(root, path, revision):
    validate_base(root, revision)
    require(not path.is_symlink(), "Backend source manifest is a symlink")
    files = source_inventory(root)
    manifest = {"formatVersion": 1, "baseRevision": revision, "sourceSha256": source_sha256(files), "files": files}
    atomic_write(path, (json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    return manifest


def verify_backend_source(root, path, revision):
    validate_base(root, revision)
    require(path.is_file() and not path.is_symlink(), "Missing or symlink backend-source.json; explicit source review required")
    manifest = json.loads(path.read_text(encoding="utf-8"))
    validate_manifest(manifest, revision)
    actual, approved = source_inventory(root), manifest["files"]
    require(actual == approved,
            "Backend source inventory differs; review required. "
            f"Missing: {sorted(approved.keys() - actual.keys())}; "
            f"extra: {sorted(actual.keys() - approved.keys())}; "
            f"changed: {sorted(name for name in actual.keys() & approved.keys() if actual[name] != approved[name])}")
    return manifest


def archive_bytes(encoded):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as kit:
        for name, data in sorted(encoded.items()):
            info = zipfile.ZipInfo(name)
            info.create_system = 3  # Fixed Unix metadata, including on Windows.
            kit.writestr(info, data)
    return output.getvalue()


def verify_key_share_source(sources):
    # A focused, source-reviewed exception, not a general dispatch proof.
    require(re.search(r'add\("/api/custom-foods/\{foodId\}/share", "", "sharing:publish", "POST", '
                      r'func\(w http.ResponseWriter, r \*http.Request\) \{ s.customFoodItemRouter\(w, r, r.PathValue\("foodId"\)\) \}\)',
                      sources["personal_key_routes.go"]), "Changed personal-key custom-food share dispatch")
    handler = sources["handlers_crud.go"].split("func (s *Server) customFoodItemRouter(", 1)[1].split('switch r.Method', 1)[0]
    require('strings.HasSuffix(path, "/share")' in handler and 'r.Method != "POST"' in handler
            and 's.store.ShareCustomFood(user.ID, id)' in handler
            and 'writeJSON(w, http.StatusOK, APIResponse{OK: true})' in handler,
            "Changed personal-key custom-food share success contract")


def operations(text, sources):
    registry = set(re.findall(r'mux\.HandleFunc\("([^"\n]+)"', sources["server.go"]))
    require(registry, "Could not read Go registrations")
    handlers = {}
    for file, contents in sources.items():
        for match in re.finditer(r"(?m)^func \(s \*Server\) (\w+)\(", contents):
            handlers[match[1]] = {"file": f"sync-server/{file}", "line": contents.count("\n", 0, match.start()) + 1,
                                  "symbol": match[1]}
    verify_key_share_source(sources)
    result = []
    section = ""
    seen, registered = set(), set()
    roots = set()
    for line in text.splitlines():
        if line.startswith("## "):
            section = line[3:]
        if not re.match(r"\| (?:GET|POST|PUT|PATCH|DELETE)\b", line):
            continue
        cells = [cell.strip().strip("`") for cell in line.strip("|").split("|")]
        require(len(cells) == 8 and section, f"Bad operation table row: {line}")
        methods, path, access, query, body, response, handler, notes = cells
        require(handler in handlers, f"Unrecognized Go handler: {handler}")
        require(access in {"Public", "Optional", "Session", "Admin", "Origin", "Cookie", "PersonalKey"}, f"Unknown access: {access}")
        if access == "PersonalKey":
            require(path == "/api/auth/key" and f'personalKeyDiscoveryPath = "{path}"' in sources["personal_key_auth.go"],
                    f"Missing dedicated Go discovery dispatch for {path}")
            registration = path
        else:
            matches = [p for p in registry if p == path or p.endswith("/") and path.startswith(p)]
            require(matches, f"No Go registration for {path}")
            registration = max(matches, key=len)
            registered.add(registration)
        status, shape = response.split(" ", 1)
        query_params = [] if query == "—" else query.replace("page/perPage", "page, perPage").split(", ")
        for parameter in query_params:
            require(re.fullmatch(r"[a-z][a-zA-Z0-9]*!?", parameter), f"Invalid query parameter at {path}: {parameter}")
        for method in methods.split(", "):
            require(method in {"GET", "POST", "PUT", "PATCH", "DELETE"}, f"Invalid method: {method}")
            require((method, path) not in seen, f"Duplicate operation: {method} {path}")
            seen.add((method, path))
            result.append({"group": section, "method": method, "path": path, "access": access,
                           "query": [{"name": key.removesuffix("!"), "required": key.endswith("!")}
                                     for key in query_params],
                           "body": None if body == "—" else body,
                           "response": {"status": int(status), "shape": shape}, "notes": notes,
                           "source": {**handlers[handler], "registration": registration}})
        if path == "/api/custom-foods/{foodId}/share":
            result[-1]["personalKeyResponse"] = {"status": 200, "shape": "OK"}
        # Ignore inline keys, envelope markers and transport terms. The few
        # lower-case Go structs used by handlers are rooted explicitly.
        wire_shapes = shape.split(" + ", 1)[0]
        roots.update(re.findall(r"\b[A-Z][a-z]\w*\b", f"{body} {wire_shapes}"))
    roots -= {"Envelope", "Page"}
    roots.update({"resetRequest", "recipeBundleExportRequest", "datasetStatus", "nutrientThreshold",
                  "personalKeyDiscovery", "personalKeyMetadata", "createPersonalKeyRequest", "issuedPersonalKey",
                  "personProfileResponse"})
    require(registered == registry, f"Undocumented Go registrations: {sorted(registry - registered)}")
    return result, roots, len(registry)


def key_scope_markdown(ops):
    spec = (ROOT / "docs/specs/scoped-personal-sync-api-keys.md").read_text(encoding="utf-8")
    table = spec.split("| Scope | Methods | Exact paths |", 1)[1].split("### Boundaries", 1)[0].strip()
    catalog = {(op["method"], op["path"]): op for op in ops}
    for line in table.splitlines():
        if line.startswith("| ---"):
            continue
        scope, methods, paths = (field.strip().strip("`") for field in line.strip("|").split("|"))
        for method in methods.split(", "):
            for path in re.findall(r"`(/api/[^`]+)`", line):
                op = catalog.get((method, path))
                require(op is not None, f"Personal key operation absent from the catalog: {method} {path}")
                if "optional live fallback" in paths:
                    require(op.get("personalKeyScope") == "catalog:read", f"Missing catalog read scope for {path}")
                    op["personalKeyLiveFallbackScope"] = "catalog:live"
                else:
                    require("personalKeyScope" not in op and op["access"] not in {"Admin", "Cookie", "Origin"},
                            f"Duplicate or privileged personal key grant: {method} {path}")
                    op["personalKeyScope"] = None if scope == "Valid personal key" else scope
    return ("# Exact personal-key scopes\n\nGenerated from the approved scoped personal-key spec. "
            "Use with [personal keys](personal-keys.md) and [wire operations](operations.md). "
            "No unlisted method, path or administrator operation is granted.\n\n"
            "| Scope | Methods | Exact paths |\n" + table + "\n")


def wire_markdown(catalog):
    lines = ["# Go wire type reference", "", "Generated from the reviewed working-tree Go DTO declarations by `scripts/build-sync-api-kit.py`. "
             "Use with [HTTP operations](operations.md) and [workflow rules](workflows.md). Types alone do not imply requiredness, "
             "validation, or update semantics.", "",
             "`*T` is a nullable Go pointer; `[]T` is an array that can be null when nil. `omitempty` may omit a zero/empty "
             "value during encoding; it does not specify whether a caller must send a field. `time.Time` encodes an RFC 3339 "
             "string, `json.RawMessage` is a raw JSON value, and `interface{}` holds route-specific JSON. `string` fields "
             "with embedded JSON stay strings on the wire. Hidden (`json:\"-\"`) and Go-internal fields are not listed. "
             "Inline request/response shapes are in the operation catalog.", "",
             "`personProfileResponse` flattens embedded `PersonProfile` fields. Its `dietaryProfileId` is `**string` "
             "with `omitempty`: a nil outer pointer omits the key; a non-nil outer pointer with nil inner pointer emits "
             "`null`; otherwise it emits the assigned string. Sessions see the field; personal keys require both "
             "`profiles:read` and `dietary:read`, including write responses. Hidden `PersonProfile.DietaryProfileID` "
             "never appears in portable records. `CreateProfileRequest.dietaryProfileId` uses `json.RawMessage`: "
             "omission preserves the assignment on PUT, explicit `null` clears, an owned ID assigns. Other omitted "
             "optional profile targets do not share that preservation rule: profile PUT otherwise replaces editable fields. "
             "The HTTP wrapper also supplies opaque `revision`; retain the editor-open value and send it as "
             "`CreateProfileRequest.expectedRevision` on PUT. Stale saves return 409 with `code:profile_conflict`, "
             "no state change and no automatic retry. Omitted/null preconditions keep legacy behavior; older servers "
             "without `revision` are compatible but not conflict-protected."]
    for name, entry in catalog.items():
        lines.extend(["", f"## `{name}`", "", f"Source: `{entry['source']}`.", ""])
        if "goType" in entry:
            lines.append(f"`{entry['goType']}`")
            continue
        lines.extend(["| JSON field | Go type | Omit empty on encode |", "| --- | --- | --- |"])
        for key, field in entry["fields"].items():
            lines.append(f"| `{key}` | `{field['goType']}` | {'yes' if field['omitEmpty'] else 'no'} |")
    return "\n".join(lines) + "\n"


def check_local_links(files):
    for name, text in files.items():
        for target in re.findall(r"\]\(([^):\s]+\.md(?:#[^\s)]+)?)\)", text):
            path, _, anchor = target.partition("#")
            require(path in files, f"Broken kit link from {name}: {target}")
            if anchor:
                headings = re.findall(r"(?m)^#+ (.+)$", files[path])
                slugs = {re.sub(r"[^\w -]", "", h.lower()).replace(" ", "-") for h in headings}
                require(anchor in slugs, f"Broken kit anchor from {name}: {target}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--check", action="store_true", help="fail instead of regenerating stale files")
    action.add_argument("--review-backend-source", action="store_true",
                        help="explicitly approve current backend inventory after human source review; writes only the manifest")
    args = parser.parse_args()
    overview = (DOCS / "README.md").read_text(encoding="utf-8")
    pin = re.search(r"\*\*Backend base commit:\*\* `([0-9a-f]{40})`", overview)
    require(pin, "Missing backend base commit in the handoff README")
    revision = pin[1]
    require(revision == BASE_REVISION, "README backend base commit differs from approved anchor")
    if args.review_backend_source:
        manifest = review_backend_source(ROOT, BACKEND_SOURCE, revision)
        print(f"Reviewed {len(manifest['files'])} backend files; base {revision}; source SHA-256 {manifest['sourceSha256']}. "
              "Now regenerate and check artifacts separately.")
        return
    manifest = verify_backend_source(ROOT, BACKEND_SOURCE, revision)

    sources = {p.name: p.read_text(encoding="utf-8") for p in SERVER.glob("*.go") if not p.name.endswith("_test.go")}
    docs = {n: (DOCS / n).read_text(encoding="utf-8") for n in DOC_NAMES if n != "wire-types.md"}
    ops, roots, registrations = operations(docs["operations.md"], sources)
    types = wire_catalog(sources, roots)
    docs["wire-types.md"] = wire_markdown(types)
    docs["key-scopes.md"] = key_scope_markdown(ops)
    check_local_links(docs)
    encoded = {name: text.encode("utf-8") for name, text in docs.items()}
    metadata = {"backendRevision": revision, "backendSourceSha256": manifest["sourceSha256"]}
    encoded["backend-source.json"] = BACKEND_SOURCE.read_bytes()
    encoded["operations.json"] = (json.dumps({**metadata, "operations": ops}, ensure_ascii=False, indent=2) + "\n").encode()
    encoded["wire-types.json"] = (json.dumps({**metadata, "types": types}, ensure_ascii=False, indent=2) + "\n").encode()
    output = archive_bytes(encoded)
    # Refuse a backend edit during generation before publishing any artifacts.
    require(verify_backend_source(ROOT, BACKEND_SOURCE, revision) == manifest, "Backend review changed during generation")
    for path, data in ((DOCS / "wire-types.md", encoded["wire-types.md"]),
                       (DOCS / "key-scopes.md", encoded["key-scopes.md"]), (ARCHIVE, output)):
        if args.check:
            require(path.exists() and path.read_bytes() == data, f"Stale artifact: {path.relative_to(ROOT)}")
        else:
            atomic_write(path, data)
    print(f"Verified catalog freshness: {len(ops)} operations, {registrations} Go registrations, {len(types)} wire types, "
          f"{len(encoded)} kit files; backend source SHA-256 {manifest['sourceSha256']}. "
          "Static registration/DTO checks are not proof of every nested dispatch; run focused adapter/handler tests.")


if __name__ == "__main__":
    main()

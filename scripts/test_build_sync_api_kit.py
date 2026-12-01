"""Offline regressions for the source-derived client handoff (stdlib only)."""

import hashlib
import importlib.util
import json
import re
import tempfile
import zipfile
import io
import unittest
from pathlib import Path
from unittest.mock import patch
import subprocess
import sys

SPEC = importlib.util.spec_from_file_location(
    "build_sync_api_kit", Path(__file__).with_name("build-sync-api-kit.py")
)
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)
ROOT = BUILDER.ROOT
REVISION = "83285f5efb8460327bce1eeba52d4999e87457f2"


class WireCatalogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sources = {
            p.name: p.read_text(encoding="utf-8")
            for p in (ROOT / "sync-server").glob("*.go")
            if not p.name.endswith("_test.go")
        }

    def test_profile_response_flattens_actual_embedded_profile_and_scoped_pointer(self):
        catalog = BUILDER.wire_catalog(
            self.sources, {"PersonProfile", "personProfileResponse", "CreateProfileRequest"}
        )
        base = catalog["PersonProfile"]["fields"]
        response = catalog["personProfileResponse"]
        self.assertEqual(response["source"], "sync-server/profile_diet.go")
        self.assertNotIn("dietaryProfileId", base)  # json:"-" in the portable model
        self.assertNotIn("DietaryProfileID", base)
        self.assertEqual(response["fields"], {
            **base, "revision": {"goType": "string", "omitEmpty": False},
            "dietaryProfileId": {"goType": "**string", "omitEmpty": True}
        })
        self.assertNotIn("revision", base)  # Revision belongs to the scoped HTTP wrapper.
        self.assertEqual(catalog["CreateProfileRequest"]["fields"]["expectedRevision"],
                         {"goType": "*string", "omitEmpty": True})
        self.assertIn("name", response["fields"])
        self.assertIn("proteinGoalG", response["fields"])
        self.assertEqual(catalog["CreateProfileRequest"]["fields"]["dietaryProfileId"],
                         {"goType": "json.RawMessage", "omitEmpty": True})

    def test_all_four_profile_operations_reference_the_actual_response_wrapper(self):
        text = (ROOT / "docs/sync-api/operations.md").read_text(encoding="utf-8")
        ops, roots, _ = BUILDER.operations(text, self.sources)
        profiles = {
            (op["method"], op["path"]): op["response"]["shape"] for op in ops
            if op["path"] in {"/api/profiles", "/api/profiles/{profileId}"}
            and op["method"] != "DELETE"
        }
        self.assertEqual(profiles, {
            ("GET", "/api/profiles"): "Envelope<personProfileResponse[]>",
            ("POST", "/api/profiles"): "Envelope<personProfileResponse>",
            ("GET", "/api/profiles/{profileId}"): "Envelope<personProfileResponse>",
            ("PUT", "/api/profiles/{profileId}"): "Envelope<personProfileResponse>",
        })
        self.assertIn("personProfileResponse", roots)
        self.assertIn("personProfileResponse", BUILDER.wire_catalog(self.sources, roots))

    def test_embedding_is_not_dependent_on_declaration_order_and_hidden_stays_hidden(self):
        sources = {name: "" for name in BUILDER.TYPE_SOURCES}
        sources["import_quarantine.go"] = "type importPlacements map[string]map[string]string\n"
        sources["models.go"] = '''type response struct {
    *Base
    Value **string `json:"value,omitempty"`
}
type Base struct {
    ID string `json:"id"`
    Value *string `json:"value"`
    Hidden *string `json:"-"`
}
type APIResponse struct {
    OK bool `json:"ok"`
}
type IngredientGroupJSON struct {
    Name string `json:"name"`
}
'''
        catalog = BUILDER.wire_catalog(sources, {"response"})
        self.assertEqual(catalog["response"]["fields"], {
            "id": {"goType": "string", "omitEmpty": False},
            "value": {"goType": "**string", "omitEmpty": True},
        })

    def test_existing_personal_key_embedding_is_preserved(self):
        catalog = BUILDER.wire_catalog(self.sources, {"issuedPersonalKey", "personalKeyMetadata"})
        self.assertEqual(catalog["issuedPersonalKey"]["fields"], {
            **catalog["personalKeyMetadata"]["fields"],
            "key": {"goType": "string", "omitEmpty": False},
        })

    def test_double_pointer_omission_and_null_are_explained(self):
        text = BUILDER.wire_markdown(BUILDER.wire_catalog(self.sources, {"personProfileResponse"}))
        self.assertIn("outer pointer", text)
        self.assertIn("inner pointer", text)

    def test_unreviewed_multiple_embeddings_fail_instead_of_guessing_go_conflicts(self):
        sources = dict(self.sources)
        sources["profile_diet.go"] += '''
type ambiguousResponse struct {
    PersonProfile
    personalKeyMetadata
}
'''
        with self.assertRaisesRegex(SystemExit, "Multiple embedded Go DTOs"):
            BUILDER.wire_catalog(sources, {"ambiguousResponse"})

    def test_custom_food_share_models_key_success_separately_from_session_failure(self):
        ops, _, _ = BUILDER.operations((ROOT / "docs/sync-api/operations.md").read_text(), self.sources)
        share = next(op for op in ops if op["path"] == "/api/custom-foods/{foodId}/share")
        self.assertEqual(share["response"], {"status": 404, "shape": "error"})
        self.assertEqual(share["personalKeyResponse"], {"status": 200, "shape": "OK"})

    def test_key_share_contract_rejects_dispatch_or_success_status_drift(self):
        for file, old, new in (
            ("personal_key_routes.go", 'r.PathValue("foodId")', 'r.PathValue("wrongId")'),
            ("handlers_crud.go", 'writeJSON(w, http.StatusOK, APIResponse{OK: true})',
             'writeJSON(w, http.StatusCreated, APIResponse{OK: true})'),
        ):
            with self.subTest(file=file):
                sources = dict(self.sources)
                self.assertIn(old, sources[file])
                sources[file] = sources[file].replace(old, new)
                with self.assertRaisesRegex(SystemExit, "personal-key custom-food share"):
                    BUILDER.operations((ROOT / "docs/sync-api/operations.md").read_text(), sources)

    def test_deterministic_archive_freshness_is_platform_independent(self):
        files = {"z.md": b"last", "a.json": b"first"}
        native = BUILDER.archive_bytes(files)
        with patch.object(sys, "platform", "win32"):
            self.assertEqual(native, BUILDER.archive_bytes(dict(reversed(list(files.items())))))
        with zipfile.ZipFile(io.BytesIO(native)) as archive:
            self.assertEqual(archive.namelist(), ["a.json", "z.md"])
            for info in archive.infolist():
                self.assertEqual(info.create_system, 3)
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))

    def test_handoff_pin_matches_reviewed_candidate(self):
        text = (ROOT / "docs/sync-api/README.md").read_text(encoding="utf-8")
        self.assertEqual(re.search(r"\*\*Backend base commit:\*\* `([0-9a-f]{40})`", text)[1], REVISION)


class BackendSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git("init", "-q")
        self.put(".gitignore", "*.env\nignored*\n")
        self.put("sync-server/main.go", "package main\n")
        self.put("sync-server/go.mod", "module fixture\n")
        self.put("sync-server/go.sum", "")
        self.put("sync-server/migrations/001.sql", "SELECT 1;\n")
        self.git("add", ".")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
        self.revision = self.git("rev-parse", "HEAD").strip()
        self.manifest = self.root / "backend-source.json"

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True)

    def put(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def review(self):
        return BUILDER.review_backend_source(self.root, self.manifest, self.revision)

    def verify(self):
        return BUILDER.verify_backend_source(self.root, self.manifest, self.revision)

    def test_reviewed_dirty_inventory_is_exact_and_deterministic_without_commit(self):
        self.put("sync-server/main.go", "package main // reviewed dirty bytes\n")
        self.put("sync-server/new.txt", "included untracked\n")
        manifest = self.review()
        original = self.manifest.read_bytes()
        self.assertEqual(self.verify(), manifest)
        self.assertEqual(manifest["baseRevision"], self.revision)
        self.assertIn("sync-server/new.txt", manifest["files"])
        expected = hashlib.sha256(json.dumps(manifest["files"], sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertEqual(manifest["sourceSha256"], expected)
        self.review()
        self.assertEqual(self.manifest.read_bytes(), original)

    def test_changed_missing_and_extra_inputs_fail_without_reapproving(self):
        for mode in ("changed", "missing", "extra"):
            with self.subTest(mode=mode):
                self.review()
                approved = self.manifest.read_bytes()
                path = self.root / "sync-server/main.go"
                if mode == "changed":
                    path.write_bytes(b"changed")
                elif mode == "missing":
                    path.unlink()
                else:
                    path = self.put("sync-server/extra.txt", "extra")
                with self.assertRaisesRegex(SystemExit, "inventory|missing"):
                    self.verify()
                self.assertEqual(self.manifest.read_bytes(), approved)
                if mode == "extra":
                    path.unlink()
                self.put("sync-server/main.go", "package main\n")

    def test_ignored_compile_and_embed_inputs_cannot_bypass_inventory(self):
        for name in (
            "ignored.go", "ignored.s", "ignored.S", "ignored.syso", "ignored.c", "ignored.h",
            "ignored.hh", "ignored.hpp", "ignored.hxx", "ignored.cc", "ignored.cpp", "ignored.cxx",
            "ignored.m", "ignored.f", "ignored.F", "ignored.for", "ignored.f90", "ignored.swig", "ignored.swigcxx",
            "ignored-package/extra.go", "ignored-package/extra.s", "migrations/ignored.sql", "migrations/ignored/data.txt",
        ):
            with self.subTest(name=name):
                self.review()
                path = self.put("sync-server/" + name, "compile or embed input")
                with self.assertRaisesRegex(SystemExit, "inventory"):
                    self.verify()
                path.unlink()
        self.put("sync-server/private.env", "not inventoried")
        self.put("sync-server/ignored-binary", "not inventoried")
        self.review()
        self.assertFalse(any("private.env" in name or "ignored-binary" in name for name in self.verify()["files"]))

    def test_manifest_self_hash_path_and_anchor_tampering_fail(self):
        self.review()
        original = self.manifest.read_bytes()
        for mutation in ("hash", "base", "path", "unsafe"):
            with self.subTest(mutation=mutation):
                manifest = json.loads(original)
                if mutation == "hash":
                    manifest["sourceSha256"] = "0" * 64
                elif mutation == "base":
                    manifest["baseRevision"] = "0" * 40
                else:
                    key = "../outside" if mutation == "path" else "sync-server/../outside"
                    manifest["files"][key] = "0" * 64
                    manifest["sourceSha256"] = BUILDER.source_sha256(manifest["files"])
                self.manifest.write_text(json.dumps(manifest))
                with self.assertRaises(SystemExit):
                    self.verify()
        self.manifest.write_bytes(original)
        with self.assertRaisesRegex(SystemExit, "base commit"):
            BUILDER.verify_backend_source(self.root, self.manifest, "0" * 40)

    def test_symlinks_rejected_for_source_directory_and_embed_tree(self):
        outside = self.put("outside", "outside")
        for name in ("ignored.go", "migrations/ignored.sql", "migrations/ignored-dir"):
            with self.subTest(name=name):
                path = self.root / "sync-server" / name
                path.symlink_to(outside)
                with self.assertRaisesRegex(SystemExit, "symlink"):
                    self.review()
                path.unlink()
        self.git("mv", "sync-server", "real-server")
        (self.root / "sync-server").symlink_to(self.root / "real-server", target_is_directory=True)
        with self.assertRaisesRegex(SystemExit, "symlink"):
            self.review()

    def test_atomic_manifest_replace_preserves_previous_review_on_failure(self):
        self.review()
        approved = self.manifest.read_bytes()
        self.put("sync-server/new.go", "package main")
        with patch.object(BUILDER.os, "replace", side_effect=OSError("synthetic replace failure")):
            with self.assertRaises(OSError):
                self.review()
        self.assertEqual(self.manifest.read_bytes(), approved)
        self.assertEqual(list(self.root.glob(".backend-source.json.*")), [])

    def test_check_and_review_are_mutually_exclusive_and_never_write(self):
        with patch("sys.argv", ["builder", "--check", "--review-backend-source"]), patch.object(BUILDER, "atomic_write") as write:
            with self.assertRaises(SystemExit) as error:
                BUILDER.main()
            self.assertEqual(error.exception.code, 2)
            write.assert_not_called()

    def test_normal_build_and_check_reject_drift_before_artifact_writes(self):
        for args in ([], ["--check"]):
            with patch("sys.argv", ["builder", *args]), patch.object(BUILDER, "verify_backend_source", side_effect=SystemExit("inventory drift")), patch.object(BUILDER, "atomic_write") as write:
                with self.assertRaisesRegex(SystemExit, "inventory drift"):
                    BUILDER.main()
                write.assert_not_called()


if __name__ == "__main__":
    unittest.main()

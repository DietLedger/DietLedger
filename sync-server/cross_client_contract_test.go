package main

import (
	"net/http/httptest"
	"testing"
)

// These exercise the actual Go dispatch with synthetic owner data, not a client
// fetch mock. Client adapter tests separately assert these exact parent paths.
func TestCrossClientDiaryAndMeasurementContracts(t *testing.T) {
	env := securityServer(t)
	const origin = "https://ledger.example.invalid"
	env.server.corsOrigin = origin
	account, err := env.auth.Register("cross-client@example.invalid", "Password123", "Fixture", securityClaim)
	if err != nil {
		t.Fatal(err)
	}
	h := env.server.Routes()
	call := func(method, path string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := managedKeyRequest(h, method, path, account.AccessToken, origin, "dietledger", body)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body)
		}
		return w
	}
	data := func(w *httptest.ResponseRecorder) map[string]any { return decodeJSON(t, w)["data"].(map[string]any) }
	person := data(call("POST", "/api/profiles", map[string]any{"name": "Person", "sex": "female"}, 201))
	profilePath := "/api/profiles/" + person["id"].(string)
	snapshot := map[string]any{"date": "2026-11-30", "mealSlot": "noon", "name": "Consumed portion", "sourceType": "manual", "servings": 1.5, "calories": 450, "protein": 15}
	entry := data(call("POST", profilePath+"/log", snapshot, 201))
	path := profilePath + "/log/" + entry["id"].(string)
	snapshot["name"] = "Metadata edit only"
	call("PUT", path, snapshot, 200)
	rows := decodeJSON(t, call("GET", profilePath+"/log?date=2026-11-30", nil, 200))["data"].([]any)
	if len(rows) != 1 {
		t.Fatalf("diary rows: %v", rows)
	}
	stored := rows[0].(map[string]any)
	if stored["calories"] != float64(450) || stored["servings"] != 1.5 || stored["name"] != "Metadata edit only" {
		t.Fatalf("consumed snapshot changed: %v", stored)
	}
	call("PUT", "/api/log/"+entry["id"].(string), snapshot, 404)
	call("DELETE", "/api/log/"+entry["id"].(string), nil, 404)
	call("DELETE", path, nil, 200)
	if rows := decodeJSON(t, call("GET", profilePath+"/log?date=2026-11-30", nil, 200))["data"].([]any); len(rows) != 0 {
		t.Fatal("nested diary delete did not persist")
	}
	weight := data(call("POST", profilePath+"/weight", map[string]any{"date": "2026-11-30", "weightKg": 70}, 201))
	weightPath := profilePath + "/weight/" + weight["id"].(string)
	call("PUT", weightPath, map[string]any{"date": "2026-11-30", "weightKg": 71}, 200)
	call("PUT", "/api/weight/"+weight["id"].(string), map[string]any{"date": "2026-11-30", "weightKg": 72}, 404)
	call("DELETE", weightPath, nil, 200)
}

func TestCrossClientMealGroupDeleteIsOneParentScopedOperation(t *testing.T) {
	env := securityServer(t)
	const origin = "https://ledger.example.invalid"
	env.server.corsOrigin = origin
	account, err := env.auth.Register("group-contract@example.invalid", "Password123", "Fixture", securityClaim)
	if err != nil {
		t.Fatal(err)
	}
	h := env.server.Routes()
	call := func(method, path string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := managedKeyRequest(h, method, path, account.AccessToken, origin, "dietledger", body)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body)
		}
		return w
	}
	data := func(w *httptest.ResponseRecorder) map[string]any { return decodeJSON(t, w)["data"].(map[string]any) }
	plan := data(call("POST", "/api/meal-plans", map[string]any{"name": "Fixture week", "weekStart": "2026-11-30"}, 201))
	base := "/api/meal-plans/" + plan["id"].(string)
	group := data(call("POST", base+"/groups", map[string]any{"name": "Fixture group", "date": "2026-11-30", "slot": "noon", "position": 0}, 201))
	groupID := group["id"].(string)
	entry := data(call("POST", base+"/entries", map[string]any{"date": "2026-11-30", "slot": "noon", "foodName": "Fixture food", "sourceType": "manual", "servings": 1, "calories": 100, "groupId": groupID}, 201))
	call("DELETE", "/api/meal-plans/_/groups?id="+groupID, nil, 404)
	before := decodeJSON(t, call("GET", base+"/entries", nil, 200))["data"].([]any)
	if len(before) != 1 || before[0].(map[string]any)["groupId"] != groupID {
		t.Fatal("invalid parent changed entries")
	}
	call("DELETE", base+"/groups?id="+groupID, nil, 200)
	after := decodeJSON(t, call("GET", base+"/entries", nil, 200))["data"].([]any)
	if len(after) != 1 || after[0].(map[string]any)["id"] != entry["id"] || after[0].(map[string]any)["groupId"] != nil {
		t.Fatalf("group delete did not atomically preserve and ungroup entry: %v", after)
	}
}

func TestCrossClientCustomFoodShareResponseDependsOnCredentialPath(t *testing.T) {
	env := securityServer(t)
	const origin = "https://ledger.example.invalid"
	env.server.corsOrigin = origin
	account, err := env.auth.Register("share-contract@example.invalid", "Password123", "Fixture", securityClaim)
	if err != nil {
		t.Fatal(err)
	}
	h := env.server.Routes()
	call := func(method, path, credential string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := managedKeyRequest(h, method, path, credential, origin, "dietledger", body)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body)
		}
		return w
	}
	data := func(w *httptest.ResponseRecorder) map[string]any { return decodeJSON(t, w)["data"].(map[string]any) }
	food := data(call("POST", "/api/custom-foods", account.AccessToken, map[string]any{"name": "Fixture food", "calories": 100}, 201))
	key := data(call("POST", "/api/personal-keys", account.AccessToken, map[string]any{"name": "Fixture publisher", "password": "Password123", "scopes": []string{"sharing:publish"}}, 201))["key"].(string)
	path := "/api/custom-foods/" + food["id"].(string) + "/share"
	call("POST", path, account.AccessToken, nil, 404)
	if result := decodeJSON(t, call("POST", path, key, nil, 200)); result["ok"] != true {
		t.Fatal("key publish did not acknowledge success")
	}
}

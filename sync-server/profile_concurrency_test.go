package main

import (
	"net/http/httptest"
	"reflect"
	"testing"
	"time"
)

func profileCASData(t *testing.T, w *httptest.ResponseRecorder, status int) map[string]any {
	t.Helper()
	if w.Code != status {
		t.Fatalf("status=%d want=%d body=%s", w.Code, status, w.Body)
	}
	return decodeJSON(t, w)["data"].(map[string]any)
}

func profileCASRevision(t *testing.T, row map[string]any) string {
	t.Helper()
	revision, ok := row["revision"].(string)
	if !ok || revision == "" {
		t.Fatalf("profile response missing opaque revision: %v", row)
	}
	stamp, err := time.Parse(time.RFC3339Nano, revision)
	updatedAt, updatedErr := time.Parse(time.RFC3339Nano, row["updatedAt"].(string))
	if err != nil || updatedErr != nil || stamp.UTC().Format(time.RFC3339Nano) != revision || !stamp.Equal(updatedAt) {
		t.Fatalf("revision must be persisted updatedAt in UTC RFC3339Nano: %q updatedAt=%v err=%v", revision, row["updatedAt"], err)
	}
	return revision
}

func profileCASDraft(name string) map[string]any {
	return map[string]any{
		"name": name, "sex": "female", "birthDate": "1985-06-12", "heightCm": 168,
		"activityLevel": "moderate", "goalWeightKg": 65, "goalDate": "2027-01-01",
		"bmrEquation": "mifflin", "manualBmrValue": 1500, "calorieTarget": 2100,
		"proteinGoalG": 95, "carbsGoalG": 210, "fatGoalG": 70, "fiberGoalG": 30,
		"sodiumMaxMg": 2000, "sugarMaxG": 45, "vitaminDGoalUg": 15,
		"calciumGoalMg": 1000, "ironGoalMg": 18, "potassiumGoalMg": 2700,
	}
}

func assertProfileCASConflict(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != 409 {
		t.Fatalf("stale update status=%d want=409: %s", w.Code, w.Body)
	}
	want := map[string]any{"ok": false, "code": "profile_conflict", "error": "profile has changed; reload before saving"}
	if got := decodeJSON(t, w); !reflect.DeepEqual(got, want) {
		t.Fatalf("conflict body=%v want=%v", got, want)
	}
}

func TestProfileCASStaleClientsAndNewRevision(t *testing.T) {
	env := newTestEnv(t)
	diet := profileCASData(t, env.doRequest("POST", "/api/dietary-profiles", map[string]any{"name": "Original diet"}), 201)["id"]
	draft := profileCASDraft("Original")
	draft["dietaryProfileId"] = diet
	created := profileCASData(t, env.doRequest("POST", "/api/profiles", draft), 201)
	path := "/api/profiles/" + created["id"].(string)
	base := profileCASRevision(t, created)
	// Both clients opened this same persisted version.
	for i := 0; i < 2; i++ {
		if got := profileCASRevision(t, profileCASData(t, env.doRequest("GET", path, nil), 200)); got != base {
			t.Fatal("clients did not read the same base revision")
		}
	}
	list := decodeJSON(t, env.doRequest("GET", "/api/profiles", nil))["data"].([]any)
	if got := profileCASRevision(t, list[0].(map[string]any)); got != base {
		t.Fatal("list revision differs from item/create revision")
	}
	draft["name"], draft["proteinGoalG"], draft["expectedRevision"] = "Winner", 105, base
	winner := profileCASData(t, env.doRequest("PUT", path, draft), 200)
	next := profileCASRevision(t, winner)
	if next == base {
		t.Fatal("successful CAS did not advance revision")
	}
	// A stale full replacement would clear every omitted target and the diet.
	stale := map[string]any{"name": "Loser", "sex": "male", "activityLevel": "sedentary", "dietaryProfileId": nil, "expectedRevision": base}
	assertProfileCASConflict(t, env.doRequest("PUT", path, stale))
	if got := profileCASData(t, env.doRequest("GET", path, nil), 200); !reflect.DeepEqual(got, winner) {
		t.Fatalf("conflict changed persisted fields/diet/revision: got=%v want=%v", got, winner)
	}
	// The returned version is immediately usable; explicit null still clears diet.
	draft["name"], draft["expectedRevision"], draft["dietaryProfileId"] = "Reviewed", next, nil
	reviewed := profileCASData(t, env.doRequest("PUT", path, draft), 200)
	if profileCASRevision(t, reviewed) == next || reviewed["dietaryProfileId"] != nil || reviewed["proteinGoalG"] != float64(105) {
		t.Fatal("fresh precondition or explicit diet clear failed")
	}
}

func TestProfileCASSimultaneousOneWinner(t *testing.T) {
	env := newTestEnv(t)
	created := profileCASData(t, env.doRequest("POST", "/api/profiles", profileCASDraft("Base")), 201)
	path := "/api/profiles/" + created["id"].(string)
	base := profileCASRevision(t, created)
	start := make(chan struct{})
	results := make(chan *httptest.ResponseRecorder, 2)
	for _, name := range []string{"Client A", "Client B"} {
		go func(name string) {
			<-start
			draft := profileCASDraft(name)
			draft["expectedRevision"] = base
			results <- env.doRequest("PUT", path, draft)
		}(name)
	}
	close(start)
	var winner map[string]any
	wins, conflicts := 0, 0
	for i := 0; i < 2; i++ {
		w := <-results
		if w.Code == 200 {
			wins++
			winner = profileCASData(t, w, 200)
		} else {
			assertProfileCASConflict(t, w)
			conflicts++
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatalf("wins=%d conflicts=%d", wins, conflicts)
	}
	if got := profileCASData(t, env.doRequest("GET", path, nil), 200); !reflect.DeepEqual(got, winner) {
		t.Fatal("stored profile is not exactly the winning write")
	}
}

func TestProfileCASInvalidMissingForeignAndLegacy(t *testing.T) {
	env := newTestEnv(t)
	created := profileCASData(t, env.doRequest("POST", "/api/profiles", profileCASDraft("Base")), 201)
	path := "/api/profiles/" + created["id"].(string)
	base := profileCASRevision(t, created)
	for _, invalid := range []any{"", "not-a-revision", "2026-12-01", "2026-12-01T00:00:00.123456789Z", "2026-12-01T00:00:00.1234560001Z", "2026-12-01T00:00:00.000000000001Z", 123, true} {
		draft := profileCASDraft("Invalid")
		draft["expectedRevision"] = invalid
		if w := env.doRequest("PUT", path, draft); w.Code != 400 {
			t.Fatalf("invalid revision %v: status=%d body=%s", invalid, w.Code, w.Body)
		}
	}
	if got := profileCASData(t, env.doRequest("GET", path, nil), 200); !reflect.DeepEqual(got, created) {
		t.Fatal("invalid precondition changed the profile")
	}
	other := createUser(t, env.store, "foreign-cas")
	foreign, err := env.store.CreateProfile(other.ID, &CreateProfileRequest{Name: "Foreign", Sex: "female", ActivityLevel: "moderate"})
	if err != nil {
		t.Fatal(err)
	}
	for _, revision := range []any{nil, base, "2000-01-01T00:00:00Z"} {
		for _, id := range []string{"missing", foreign.ID} {
			draft := profileCASDraft("Hidden")
			draft["expectedRevision"] = revision
			w := env.doRequest("PUT", "/api/profiles/"+id, draft)
			if w.Code != 404 || decodeJSON(t, w)["error"] != "profile not found" {
				t.Fatalf("missing/foreign must remain hidden: status=%d body=%s", w.Code, w.Body)
			}
		}
	}
	if got, err := env.store.GetProfile(other.ID, foreign.ID); err != nil || !reflect.DeepEqual(got, foreign) {
		t.Fatal("foreign write changed profile")
	}
	// Omitted and null preconditions keep legacy last-write-wins/full-replacement behavior.
	for _, null := range []bool{false, true} {
		draft := map[string]any{"name": "Legacy", "sex": "female", "activityLevel": "moderate"}
		if null {
			draft["expectedRevision"] = nil
		}
		updated := profileCASData(t, env.doRequest("PUT", path, draft), 200)
		if profileCASRevision(t, updated) == base || updated["calorieTarget"] != nil {
			t.Fatal("legacy full replacement/precondition compatibility failed")
		}
	}
}

func TestProfileCASMonotonicAndTimestampPrecision(t *testing.T) {
	env := newTestEnv(t)
	created := profileCASData(t, env.doRequest("POST", "/api/profiles", profileCASDraft("Base")), 201)
	id := created["id"].(string)
	path := "/api/profiles/" + id
	// A persisted time ahead of the current clock must still advance by a microsecond.
	future := time.Now().UTC().Add(time.Hour).Truncate(time.Microsecond)
	if _, err := env.store.(*PostgresStore).DB().Exec(`UPDATE person_profiles SET updated_at=$1 WHERE id=$2`, future, id); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		row := profileCASData(t, env.doRequest("GET", path, nil), 200)
		revision := profileCASRevision(t, row)
		if revision != future.Format(time.RFC3339Nano) {
			t.Fatal("GET did not use the persisted timestamp")
		}
		draft := profileCASDraft("Monotonic")
		// Timestamp comparison, not string formatting equality, including UTC offsets.
		draft["expectedRevision"] = future.In(time.FixedZone("offset", 3600)).Format(time.RFC3339Nano)
		updated := profileCASData(t, env.doRequest("PUT", path, draft), 200)
		future = future.Add(time.Microsecond)
		if profileCASRevision(t, updated) != future.Format(time.RFC3339Nano) {
			t.Fatal("revision failed to advance at PostgreSQL microsecond precision")
		}
	}
}

func TestProfileCASScopedKeysPreserveDietOmission(t *testing.T) {
	env := newTestEnv(t)
	const origin = "https://ledger.example.invalid"
	env.server.corsOrigin = origin
	h := env.server.Routes()
	issue := func(scopes ...string) string {
		w := managedKeyRequest(h, "POST", "/api/personal-keys", env.token, origin, "dietledger", map[string]any{
			"name": "CAS phone", "password": "Password123", "scopes": scopes,
		})
		return profileCASData(t, w, 201)["key"].(string)
	}
	key := issue("profiles:read", "profiles:write")
	readOnly := issue("profiles:read")
	diet := profileCASData(t, env.doRequest("POST", "/api/dietary-profiles", map[string]any{"name": "Diet"}), 201)["id"]
	draft := profileCASDraft("Base")
	draft["dietaryProfileId"] = diet
	created := profileCASData(t, env.doRequest("POST", "/api/profiles", draft), 201)
	path := "/api/profiles/" + created["id"].(string)
	call := func(method, token string, body any) *httptest.ResponseRecorder {
		return managedKeyRequest(h, method, path, token, origin, "dietledger", body)
	}
	read := profileCASData(t, call("GET", key, nil), 200)
	base := profileCASRevision(t, read)
	if _, present := read["dietaryProfileId"]; present {
		t.Fatal("revision response leaked the scoped diet")
	}
	delete(draft, "dietaryProfileId")
	draft["name"], draft["expectedRevision"] = "Scoped", base
	updated := profileCASData(t, call("PUT", key, draft), 200)
	profileCASRevision(t, updated)
	if _, present := updated["dietaryProfileId"]; present {
		t.Fatal("CAS response leaked the scoped diet")
	}
	assertProfileCASConflict(t, call("PUT", key, draft))
	for _, token := range []string{key, readOnly} {
		draft["expectedRevision"] = profileCASRevision(t, updated)
		if token == key {
			draft["dietaryProfileId"] = nil
		}
		if w := call("PUT", token, draft); w.Code != 403 {
			t.Fatalf("CAS bypassed existing scopes: %d %s", w.Code, w.Body)
		}
	}
	stored := profileCASData(t, env.doRequest("GET", path, nil), 200)
	if stored["dietaryProfileId"] != diet || stored["name"] != "Scoped" {
		t.Fatal("scoped omission/rejected writes changed diet or fields")
	}
}

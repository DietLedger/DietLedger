package main

import (
	"net/http/httptest"
	"testing"
)

func TestProfileDietPhoneContract(t *testing.T) {
	env := securityServer(t)
	const origin = "https://ledger.example.invalid"
	env.server.corsOrigin = origin
	a, err := env.auth.Register("person-owner@example.invalid", "Password123", "Owner", securityClaim)
	if err != nil {
		t.Fatal(err)
	}
	b, err := env.auth.Register("other-owner@example.invalid", "Password123", "Other")
	if err != nil {
		t.Fatal(err)
	}
	h := env.server.Routes()
	call := func(method, path, token string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := managedKeyRequest(h, method, path, token, origin, "dietledger", body)
		if w.Code != want {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, want, w.Body)
		}
		return w
	}
	data := func(w *httptest.ResponseRecorder) map[string]any {
		return decodeJSON(t, w)["data"].(map[string]any)
	}
	issue := func(scopes ...string) string {
		return data(call("POST", "/api/personal-keys", a.AccessToken, map[string]any{"name": "Phone", "password": "Password123", "scopes": scopes}, 201))["key"].(string)
	}
	phone := issue("profiles:read", "profiles:write", "dietary:read", "diary:read", "diary:write")
	oldPhone := issue("profiles:read", "profiles:write")
	writeOnly := issue("profiles:write", "dietary:read")
	const dietsPath = "/api/dietary-profiles"
	diet := data(call("POST", dietsPath, a.AccessToken, map[string]any{"name": "Diet"}, 201))["id"].(string)
	foreignDiet := data(call("POST", dietsPath, b.AccessToken, map[string]any{"name": "Foreign"}, 201))["id"].(string)
	call("GET", dietsPath, phone, nil, 200)
	call("GET", dietsPath+"/"+diet, phone, nil, 200)
	call("GET", dietsPath+"/"+diet, oldPhone, nil, 403)
	profile := map[string]any{
		"name": "Person", "sex": "female", "activityLevel": "moderate", "goalWeightKg": 65, "goalDate": "2027-01-01",
		"calorieTarget": 2100, "proteinGoalG": 95, "carbsGoalG": 210, "fatGoalG": 70, "fiberGoalG": 30,
		"sodiumMaxMg": 2000, "sugarMaxG": 45, "vitaminDGoalUg": 15, "calciumGoalMg": 1000, "ironGoalMg": 18, "potassiumGoalMg": 2700,
	}
	assertDiet := func(record map[string]any, want any, present bool) {
		t.Helper()
		got, ok := record["dietaryProfileId"]
		if ok != present || got != want {
			t.Fatalf("diet=%v present=%v; want %v present=%v", got, ok, want, present)
		}
	}
	created := data(call("POST", "/api/profiles", phone, profile, 201))
	assertDiet(created, nil, true)
	path := "/api/profiles/" + created["id"].(string)
	profile["dietaryProfileId"] = diet
	assertDiet(data(call("PUT", path, phone, profile, 200)), diet, true)
	assertDiet(data(call("POST", "/api/profiles", phone, profile, 201)), diet, true)
	assertDiet(data(call("PUT", path, writeOnly, profile, 200)), nil, false)
	assertDiet(data(call("GET", path, oldPhone, nil, 200)), nil, false)
	for _, tc := range []struct {
		key     string
		visible bool
	}{{phone, true}, {oldPhone, false}} {
		list := decodeJSON(t, call("GET", "/api/profiles", tc.key, nil, 200))["data"].([]any)
		if len(list) != 2 {
			t.Fatalf("profiles: %v", list)
		}
		var want any
		if tc.visible {
			want = diet
		}
		for _, row := range list {
			assertDiet(row.(map[string]any), want, tc.visible)
		}
	}
	call("PUT", path, oldPhone, profile, 403)
	profile["dietaryProfileId"] = nil
	call("PUT", path, oldPhone, profile, 403)
	delete(profile, "dietaryProfileId")
	profile["proteinGoalG"] = 100
	assertDiet(data(call("PUT", path, oldPhone, profile, 200)), nil, false)
	stored := data(call("GET", path, phone, nil, 200))
	assertDiet(stored, diet, true)
	for field, want := range profile {
		if n, ok := want.(int); ok {
			want = float64(n)
		}
		if stored[field] != want {
			t.Errorf("field %s: got %v want %v", field, stored[field], want)
		}
	}
	profile["proteinGoalG"] = 75
	for _, rejected := range []any{foreignDiet, "missing", "", 123} {
		profile["dietaryProfileId"] = rejected
		call("PUT", path, a.AccessToken, profile, 400)
		call("POST", "/api/profiles", phone, profile, 400)
	}
	stored = data(call("GET", path, phone, nil, 200))
	assertDiet(stored, diet, true)
	if stored["proteinGoalG"] != float64(100) {
		t.Fatal("rejected writes changed profile targets")
	}
	profile["dietaryProfileId"] = nil
	assertDiet(data(call("PUT", path, phone, profile, 200)), nil, true)
	profile["dietaryProfileId"] = diet
	assertDiet(data(call("PUT", path, phone, profile, 200)), diet, true)
	call("POST", path+"/log", phone, map[string]any{"date": "2026-01-01", "mealSlot": "noon", "sourceType": "manual", "name": "Food", "servings": 1}, 201)
	call("DELETE", dietsPath+"/"+diet, a.AccessToken, nil, 200)
	assertDiet(data(call("GET", path, phone, nil, 200)), nil, true)
	if logs := decodeJSON(t, call("GET", path+"/log?date=2026-01-01", phone, nil, 200))["data"].([]any); len(logs) != 1 {
		t.Fatal("deleting a diet changed the food log")
	}
}

func TestProfileDietMigrationPreservesExistingData(t *testing.T) {
	store := testStore(t).(*PostgresStore)
	db := store.DB()
	user := createUser(t, store, "diet-upgrade")
	down, err := migrationFS.ReadFile("migrations/000038_person_diet_assignment.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(string(down) + `DELETE FROM schema_migrations WHERE version=38;`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO person_profiles (id,user_id,name,sex,calorie_target,protein_goal_g,sodium_max_mg) VALUES ('existing',$1,'Existing','female',2100,95,2000)`, user.ID); err != nil {
		t.Fatal(err)
	}
	if err := RunMigrations(db, migrationFS, "migrations"); err != nil {
		t.Fatal(err)
	}
	profile, err := store.GetProfile(user.ID, "existing")
	if err != nil || profile == nil {
		t.Fatalf("read existing profile: %v", err)
	}
	if profile.DietaryProfileID != nil || profile.CalorieTarget == nil || *profile.CalorieTarget != 2100 ||
		profile.ProteinGoalG == nil || *profile.ProteinGoalG != 95 || profile.SodiumMaxMg == nil || *profile.SodiumMaxMg != 2000 {
		t.Fatalf("upgrade changed existing profile: %+v", profile)
	}
	diets, err := store.ListDietaryProfiles(user.ID)
	if err != nil || len(diets) != 1 {
		t.Fatalf("upgrade changed existing diets: %v, %v", diets, err)
	}
}

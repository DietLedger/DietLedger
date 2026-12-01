package main

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"
	"time"
)

func TestProfileDietDeleteAdvancesRevision(t *testing.T) {
	env := newTestEnv(t)
	diet := profileCASData(t, env.doRequest("POST", "/api/dietary-profiles", map[string]any{"name": "Deleted diet"}), 201)["id"].(string)
	draft := profileCASDraft("Assigned")
	draft["dietaryProfileId"] = diet
	assigned := profileCASData(t, env.doRequest("POST", "/api/profiles", draft), 201)
	second := profileCASData(t, env.doRequest("POST", "/api/profiles", draft), 201)
	unassigned := profileCASData(t, env.doRequest("POST", "/api/profiles", profileCASDraft("Unassigned")), 201)
	path := "/api/profiles/" + assigned["id"].(string)
	// A clock that is behind a persisted revision must not move it backward.
	future := time.Now().UTC().Add(time.Hour).Truncate(time.Microsecond)
	if _, err := env.store.(*PostgresStore).db.Exec(`UPDATE person_profiles SET updated_at=$1 WHERE id=$2`, future, assigned["id"]); err != nil {
		t.Fatal(err)
	}
	assigned = profileCASData(t, env.doRequest("GET", path, nil), 200)
	base := profileCASRevision(t, assigned)
	other := createUser(t, env.store, "diet-delete-other")
	if err := env.store.DeleteDietaryProfile(other.ID, diet); err != nil {
		t.Fatal(err)
	}
	if got := profileCASData(t, env.doRequest("GET", path, nil), 200); !reflect.DeepEqual(got, assigned) {
		t.Fatal("foreign diet deletion changed the assigned profile")
	}
	if err := env.store.DeleteDietaryProfile(env.userID, diet); err != nil {
		t.Fatal(err)
	}
	for _, before := range []map[string]any{assigned, second} {
		row := profileCASData(t, env.doRequest("GET", "/api/profiles/"+before["id"].(string), nil), 200)
		if row["dietaryProfileId"] != nil || profileCASRevision(t, row) == profileCASRevision(t, before) {
			t.Fatal("diet deletion cleared assignment without advancing profile revision")
		}
		if before["id"] == assigned["id"] && profileCASRevision(t, row) != future.Add(time.Microsecond).Format(time.RFC3339Nano) {
			t.Fatal("diet deletion did not advance future profile revision monotonically")
		}
		before["dietaryProfileId"], before["updatedAt"], before["revision"] = nil, row["updatedAt"], row["revision"]
		if !reflect.DeepEqual(before, row) {
			t.Fatal("diet deletion changed unrelated profile fields")
		}
	}
	if got := profileCASData(t, env.doRequest("GET", "/api/profiles/"+unassigned["id"].(string), nil), 200); !reflect.DeepEqual(got, unassigned) {
		t.Fatal("diet deletion changed an unassigned profile")
	}
	delete(draft, "dietaryProfileId")
	draft["expectedRevision"] = base
	assertProfileCASConflict(t, env.doRequest("PUT", path, draft))
}

func TestProfileDietDeleteSerializesNewAssignments(t *testing.T) {
	for _, operation := range []string{"create", "update"} {
		t.Run(operation, func(t *testing.T) {
			env := newTestEnv(t)
			s := env.store.(*PostgresStore)
			diet, err := s.CreateDietaryProfile(env.userID, &CreateDietaryProfileRequest{Name: "Deleting diet", Allergens: "[]", DietaryTags: "[]", NutrientThresholds: "{}"})
			if err != nil || diet == nil {
				t.Fatalf("diet: %v", err)
			}
			dietJSON, _ := json.Marshal(diet.ID)
			if _, err := s.CreateProfile(env.userID, &CreateProfileRequest{Name: "Assigned", Sex: "female", DietaryProfileID: dietJSON}); err != nil {
				t.Fatal(err)
			}
			unassigned, err := s.CreateProfile(env.userID, &CreateProfileRequest{Name: "Unassigned", Sex: "female"})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.db.Exec(`CREATE FUNCTION pause_diet_clear() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.dietary_profile_id IS NOT NULL AND NEW.dietary_profile_id IS NULL THEN PERFORM pg_advisory_xact_lock(781250); END IF; RETURN NEW; END $$; CREATE TRIGGER pause_diet_clear AFTER UPDATE ON person_profiles FOR EACH ROW EXECUTE FUNCTION pause_diet_clear()`); err != nil {
				t.Fatal(err)
			}
			blocker, err := s.db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.Exec(`SELECT pg_advisory_xact_lock(781250)`); err != nil {
				t.Fatal(err)
			}
			deleted := make(chan error, 1)
			go func() { deleted <- s.DeleteDietaryProfile(env.userID, diet.ID) }()
			waitMealGroupLock(t, s, "%UPDATE person_profiles SET dietary_profile_id=NULL%", deleted)
			written := make(chan error, 1)
			go func() {
				req := &CreateProfileRequest{Name: "New assignment", Sex: "female", ActivityLevel: "moderate", DietaryProfileID: dietJSON}
				var err error
				if operation == "create" {
					_, err = s.CreateProfile(env.userID, req)
				} else {
					_, err = s.UpdateProfile(env.userID, unassigned.ID, req)
				}
				if !errors.Is(err, errInvalidProfileDiet) {
					if err != nil {
						written <- err
						return
					}
					written <- errors.New("new assignment was not rejected after diet deletion")
					return
				}
				written <- nil
			}()
			pattern := "%INSERT INTO person_profiles%"
			if operation == "update" {
				pattern = "%UPDATE person_profiles SET name=%"
			}
			waitMealGroupLock(t, s, pattern, written)
			if err := blocker.Rollback(); err != nil {
				t.Fatal(err)
			}
			for _, result := range []<-chan error{deleted, written} {
				select {
				case err := <-result:
					if err != nil {
						t.Fatal(err)
					}
				case <-time.After(3 * time.Second):
					t.Fatal("diet deletion/assignment did not finish")
				}
			}
			if got, err := s.GetProfile(env.userID, unassigned.ID); err != nil || !reflect.DeepEqual(got, unassigned) {
				t.Fatal("rejected assignment changed profile or revision")
			}
			profiles, err := s.ListProfiles(env.userID)
			if err != nil || len(profiles) != 2 {
				t.Fatal("failed concurrent assignment persisted a new profile")
			}
			for _, profile := range profiles {
				if profile.DietaryProfileID != nil {
					t.Fatal("concurrent assignment survived diet deletion")
				}
			}
		})
	}
}

func TestProfileDietDeleteRevisionRollback(t *testing.T) {
	env := newTestEnv(t)
	diet := profileCASData(t, env.doRequest("POST", "/api/dietary-profiles", map[string]any{"name": "Retained diet"}), 201)["id"].(string)
	draft := profileCASDraft("Assigned")
	draft["dietaryProfileId"] = diet
	before := profileCASData(t, env.doRequest("POST", "/api/profiles", draft), 201)
	s := env.store.(*PostgresStore)
	if _, err := s.db.Exec(`CREATE FUNCTION reject_diet_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic diet deletion commit failure'; END $$; CREATE CONSTRAINT TRIGGER reject_diet_delete AFTER DELETE ON dietary_profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_diet_delete()`); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteDietaryProfile(env.userID, diet); err == nil {
		t.Fatal("diet deletion ignored commit failure")
	}
	if got := profileCASData(t, env.doRequest("GET", "/api/profiles/"+before["id"].(string), nil), 200); !reflect.DeepEqual(got, before) {
		t.Fatal("failed diet deletion changed assignment or revision")
	}
	if got, err := s.GetDietaryProfile(env.userID, diet); err != nil || got == nil {
		t.Fatal("failed diet deletion did not restore diet")
	}
}

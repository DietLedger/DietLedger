package main

import (
	"database/sql"
	"errors"
	"reflect"
	"testing"
	"time"
)

func mealGroupFixture(t *testing.T) (*PostgresStore, string, *MealPlan, *MealGroup, *DayPlanEntry) {
	t.Helper()
	s := testStore(t).(*PostgresStore)
	u := createUser(t, s, "group-delete")
	plan, err := s.CreateMealPlan(u.ID, &CreateMealPlanRequest{Name: "Week", WeekStart: "2026-11-30"})
	if err != nil || plan == nil {
		t.Fatalf("plan: %v", err)
	}
	group, err := s.CreateMealGroup(u.ID, plan.ID, "Lunch", "2026-11-30", "noon", 0)
	if err != nil || group == nil {
		t.Fatalf("group: %v", err)
	}
	entry, err := s.CreateDayPlanEntry(u.ID, plan.ID, mealGroupEntryRequest(group.ID))
	if err != nil || entry == nil {
		t.Fatalf("entry: %v", err)
	}
	return s, u.ID, plan, group, entry
}

func mealGroupEntryRequest(groupID string) *CreateDayPlanEntryRequest {
	return &CreateDayPlanEntryRequest{Date: "2026-11-30", Slot: "noon", GroupID: &groupID, Servings: 1.5, SourceType: "manual", FoodName: strPtr("Lunch"), Calories: 450, Protein: 15}
}

func mealGroupSnapshot(t *testing.T, s *PostgresStore, userID, planID string) ([]MealGroup, []DayPlanEntry) {
	t.Helper()
	groups, err := s.ListMealGroups(userID, planID)
	if err != nil {
		t.Fatal(err)
	}
	entries, err := s.ListDayPlanEntries(userID, planID)
	if err != nil {
		t.Fatal(err)
	}
	return groups, entries
}

func TestMealGroupDeleteOwnedParentAndPreservedEntries(t *testing.T) {
	s, owner, plan, group, entry := mealGroupFixture(t)
	other := createUser(t, s, "other-group-owner")
	otherPlan, err := s.CreateMealPlan(owner, &CreateMealPlanRequest{Name: "Other parent", WeekStart: "2026-12-07"})
	if err != nil {
		t.Fatal(err)
	}
	otherGroup, err := s.CreateMealGroup(owner, plan.ID, "Other group", "2026-11-30", "noon", 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateDayPlanEntry(owner, plan.ID, mealGroupEntryRequest(otherGroup.ID)); err != nil {
		t.Fatal(err)
	}
	// Deliberately malformed legacy cross-parent data must not be rewritten.
	if _, err := s.db.Exec(`INSERT INTO day_plan_entries(id,meal_plan_id,date,slot,group_id) VALUES ('legacy-cross-parent',$1,'2026-11-30','noon',$2)`, otherPlan.ID, group.ID); err != nil {
		t.Fatal(err)
	}
	groupsBefore, entriesBefore := mealGroupSnapshot(t, s, owner, plan.ID)
	for _, tc := range []struct{ user, parent, group string }{
		{owner, otherPlan.ID, group.ID}, {other.ID, plan.ID, group.ID},
		{owner, "missing-parent", group.ID}, {owner, plan.ID, "missing-group"},
	} {
		if err := s.DeleteMealGroup(tc.user, tc.parent, tc.group); !errors.Is(err, sql.ErrNoRows) {
			t.Fatalf("unauthorized/missing delete: %v", err)
		}
		groups, entries := mealGroupSnapshot(t, s, owner, plan.ID)
		if !reflect.DeepEqual(groups, groupsBefore) || !reflect.DeepEqual(entries, entriesBefore) {
			t.Fatal("rejected delete changed groups or entries")
		}
	}
	if err := s.DeleteMealGroup(owner, plan.ID, group.ID); err != nil {
		t.Fatal(err)
	}
	groups, entries := mealGroupSnapshot(t, s, owner, plan.ID)
	if len(groups) != 1 || groups[0].ID != otherGroup.ID || len(entries) != len(entriesBefore) {
		t.Fatal("delete removed unrelated groups or entries")
	}
	for i := range entries {
		want := entriesBefore[i]
		if want.ID == entry.ID {
			want.GroupID = nil
			// Ungrouping may advance metadata, never the consumed facts.
			want.UpdatedAt = entries[i].UpdatedAt
		}
		if !reflect.DeepEqual(entries[i], want) {
			t.Fatalf("unexpected entry mutation: got=%+v want=%+v", entries[i], want)
		}
	}
	legacy, err := s.GetDayPlanEntryByID(owner, otherPlan.ID, "legacy-cross-parent")
	if err != nil || legacy == nil || legacy.GroupID == nil || *legacy.GroupID != group.ID {
		t.Fatal("delete modified an entry outside its parent")
	}
}

func TestMealGroupDeleteRollsBackBothWrites(t *testing.T) {
	for _, phase := range []string{"ungroup", "commit"} {
		t.Run(phase, func(t *testing.T) {
			s, owner, plan, group, _ := mealGroupFixture(t)
			groupsBefore, entriesBefore := mealGroupSnapshot(t, s, owner, plan.ID)
			trigger := `CREATE TRIGGER reject_group_delete BEFORE UPDATE ON day_plan_entries FOR EACH ROW EXECUTE FUNCTION reject_group_delete()`
			if phase == "commit" {
				trigger = `CREATE CONSTRAINT TRIGGER reject_group_delete AFTER DELETE ON meal_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_group_delete()`
			}
			if _, err := s.db.Exec(`CREATE FUNCTION reject_group_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic group deletion failure'; END $$;` + trigger); err != nil {
				t.Fatal(err)
			}
			if err := s.DeleteMealGroup(owner, plan.ID, group.ID); err == nil {
				t.Fatal("injected failure was not returned")
			}
			groups, entries := mealGroupSnapshot(t, s, owner, plan.ID)
			if !reflect.DeepEqual(groups, groupsBefore) || !reflect.DeepEqual(entries, entriesBefore) {
				t.Fatal("failed deletion did not roll back both group and entry changes")
			}
		})
	}
}

func TestMealGroupEntryRejectsWrongRelationship(t *testing.T) {
	s, owner, plan, _, entry := mealGroupFixture(t)
	other := createUser(t, s, "foreign-group")
	otherPlan, err := s.CreateMealPlan(other.ID, &CreateMealPlanRequest{Name: "Foreign", WeekStart: "2026-12-07"})
	if err != nil {
		t.Fatal(err)
	}
	foreign, err := s.CreateMealGroup(other.ID, otherPlan.ID, "Foreign", "2026-12-07", "noon", 0)
	if err != nil {
		t.Fatal(err)
	}
	_, before := mealGroupSnapshot(t, s, owner, plan.ID)
	for _, group := range []string{foreign.ID, "missing-group"} {
		req := mealGroupEntryRequest(group)
		if got, err := s.CreateDayPlanEntry(owner, plan.ID, req); err != nil || got != nil {
			t.Fatalf("create admitted invalid group: %+v %v", got, err)
		}
		if got, err := s.UpdateDayPlanEntry(owner, plan.ID, entry.ID, req); err != nil || got != nil {
			t.Fatalf("update admitted invalid group: %+v %v", got, err)
		}
	}
	_, after := mealGroupSnapshot(t, s, owner, plan.ID)
	if !reflect.DeepEqual(before, after) {
		t.Fatal("invalid group relationship changed entries")
	}
}

func waitMealGroupLock(t *testing.T, s *PostgresStore, pattern string, done <-chan error) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case err := <-done:
			t.Fatalf("operation completed instead of waiting for lock: %v", err)
		default:
		}
		var waiting bool
		if err := s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE $1)`, pattern).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("operation did not reach expected lock")
}

func TestMealGroupDeleteWaitsForAdmittedReferences(t *testing.T) {
	for _, operation := range []string{"create", "update"} {
		t.Run(operation, func(t *testing.T) {
			s, owner, plan, group, _ := mealGroupFixture(t)
			req := mealGroupEntryRequest(group.ID)
			req.GroupID = nil
			ungrouped, err := s.CreateDayPlanEntry(owner, plan.ID, req)
			if err != nil || ungrouped == nil {
				t.Fatalf("ungrouped: %v", err)
			}
			if _, err := s.db.Exec(`CREATE FUNCTION pause_group_reference() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.group_id IS NOT NULL THEN PERFORM pg_advisory_xact_lock(781249); END IF; RETURN NEW; END $$; CREATE TRIGGER pause_group_reference AFTER INSERT OR UPDATE ON day_plan_entries FOR EACH ROW EXECUTE FUNCTION pause_group_reference()`); err != nil {
				t.Fatal(err)
			}
			blocker, err := s.db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.Exec(`SELECT pg_advisory_xact_lock(781249)`); err != nil {
				t.Fatal(err)
			}
			written := make(chan error, 1)
			go func() {
				var row *DayPlanEntry
				var err error
				if operation == "create" {
					row, err = s.CreateDayPlanEntry(owner, plan.ID, mealGroupEntryRequest(group.ID))
				} else {
					row, err = s.UpdateDayPlanEntry(owner, plan.ID, ungrouped.ID, mealGroupEntryRequest(group.ID))
				}
				if err == nil && row == nil {
					err = errors.New("admitted entry unexpectedly rejected")
				}
				written <- err
			}()
			pattern := "%INSERT INTO day_plan_entries%"
			if operation == "update" {
				pattern = "%UPDATE day_plan_entries e SET%"
			}
			waitMealGroupLock(t, s, pattern, written)
			deleted := make(chan error, 1)
			go func() { deleted <- s.DeleteMealGroup(owner, plan.ID, group.ID) }()
			waitMealGroupLock(t, s, "%DELETE FROM meal_groups%", deleted)
			if err := blocker.Rollback(); err != nil {
				t.Fatal(err)
			}
			for _, result := range []<-chan error{written, deleted} {
				select {
				case err := <-result:
					if err != nil {
						t.Fatal(err)
					}
				case <-time.After(3 * time.Second):
					t.Fatal("admitted write/delete did not finish")
				}
			}
			groups, entries := mealGroupSnapshot(t, s, owner, plan.ID)
			wantCount := 2
			if operation == "create" {
				wantCount++
			}
			if len(groups) != 0 || len(entries) != wantCount {
				t.Fatal("delete lost an admitted entry or retained group")
			}
			for _, entry := range entries {
				if entry.GroupID != nil {
					t.Fatal("delete missed a concurrently committed reference")
				}
			}
		})
	}
}

func TestMealGroupDeleteSerializesNewReferences(t *testing.T) {
	for _, operation := range []string{"create", "update"} {
		t.Run(operation, func(t *testing.T) {
			s, owner, plan, group, _ := mealGroupFixture(t)
			// A separate ungrouped entry can be assigned while deletion is running.
			req := mealGroupEntryRequest(group.ID)
			req.GroupID = nil
			ungrouped, err := s.CreateDayPlanEntry(owner, plan.ID, req)
			if err != nil || ungrouped == nil {
				t.Fatalf("ungrouped: %v", err)
			}
			if _, err := s.db.Exec(`CREATE FUNCTION pause_group_ungroup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.group_id IS NOT NULL AND NEW.group_id IS NULL THEN PERFORM pg_advisory_xact_lock(781248); END IF; RETURN NEW; END $$; CREATE TRIGGER pause_group_ungroup AFTER UPDATE ON day_plan_entries FOR EACH ROW EXECUTE FUNCTION pause_group_ungroup()`); err != nil {
				t.Fatal(err)
			}
			blocker, err := s.db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.Exec(`SELECT pg_advisory_xact_lock(781248)`); err != nil {
				t.Fatal(err)
			}
			deleted := make(chan error, 1)
			go func() { deleted <- s.DeleteMealGroup(owner, plan.ID, group.ID) }()
			waitMealGroupLock(t, s, "%UPDATE day_plan_entries%", deleted)
			written := make(chan error, 1)
			go func() {
				var row *DayPlanEntry
				var err error
				if operation == "create" {
					row, err = s.CreateDayPlanEntry(owner, plan.ID, mealGroupEntryRequest(group.ID))
				} else {
					row, err = s.UpdateDayPlanEntry(owner, plan.ID, ungrouped.ID, mealGroupEntryRequest(group.ID))
				}
				if err == nil && row != nil {
					err = errors.New("admitted reference to deleting group")
				}
				written <- err
			}()
			pattern := "%INSERT INTO day_plan_entries%"
			if operation == "update" {
				pattern = "%UPDATE day_plan_entries e SET%"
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
					t.Fatal("group/reference mutation did not finish")
				}
			}
			groups, entries := mealGroupSnapshot(t, s, owner, plan.ID)
			if len(groups) != 0 || len(entries) != 2 {
				t.Fatal("concurrent deletion lost entries or retained group")
			}
			for _, row := range entries {
				if row.GroupID != nil {
					t.Fatal("concurrent mutation left dangling group reference")
				}
			}
		})
	}
}
